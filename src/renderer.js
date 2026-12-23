import {interactionUniforms} from './interactions.js';
import {ShaderMaterial} from './material.js';
import {
  Color,
  Matrix3,
  Matrix3GPU,
  Matrix4
} from './math.js';
import {
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Scene
} from './scene.js';

const DEFAULT_WIDTH = 640.0;
const DEFAULT_HEIGHT = 480.0;
const DEFAULT_PIXEL_RATIO = 1.0;

const ATTRIBUTE_NAMES = ['position', 'normal', 'uv'];

class CompileError extends Error {
  constructor(messages, trace, ...params) {
    super(...params);
    this.messages = messages;
    this.trace = trace;
  }
}

const createTraceEntry = ({
  phase,
  severity,
  message,
  lineNum = null,
  linePos = null,
  offset = null,
  length = null,
  sourceLine = '',
  fatal = false
}) => ({
  timestamp: new Date().toISOString(),
  phase,
  severity,
  message: String(message),
  lineNum,
  linePos,
  offset,
  length,
  sourceLine,
  fatal
});

const normalizeCompilationMessages = (messages, shaderCode) => {
  const lines = shaderCode.split(/\r?\n/);
  const seen = new Set();
  const trace = [];

  for (const message of messages) {
    const key = [
      message.type,
      message.lineNum,
      message.linePos,
      message.message
    ].join('|');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    trace.push(createTraceEntry({
      phase: 'compile',
      severity: message.type,
      message: message.message,
      lineNum: message.lineNum || null,
      linePos: message.linePos || null,
      offset: message.offset ?? null,
      length: message.length ?? null,
      sourceLine: message.lineNum ? (lines[message.lineNum - 1] ?? '') : ''
    }));
  }

  return trace;
};

export default class WGPURenderer {
  constructor(adapter, device, context) {
    this._adapter = adapter;
    this._device = device;
    this._width = DEFAULT_WIDTH;
    this._height = DEFAULT_HEIGHT;
    this._pixelRatio = DEFAULT_PIXEL_RATIO;
    this._context = context;
    this._swapChain = this._context.configure({
      alphaMode: 'opaque',
      device: this._device,
      format: 'bgra8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT
    });
    this._depthBuffer = createDepthBuffer(
      this._device,
      this._width,
      this._height,
      this._pixelRatio
    );
    this._renderPassDescriptor = {
      label: 'WGSL editor render pass',
      colorAttachments: [{
        loadOp: 'clear',
        clearValue: {r: 0.0, g: 0.0, b: 0.0, a: 1.0},
        storeOp: 'store',
        view: null // setup in render()
      }],
      depthStencilAttachment: {
        depthLoadOp: 'clear',
        depthClearValue: 1.0,
        depthStoreOp: 'store',
        stencilLoadOp: 'clear',
        stencilClearValue: 0.0,
        stencilStoreOp: 'store',
        view: null // setup in render()
      }
    };
    this._renderPipelines = new WGPURenderPipelines();
    this._attributes = new WGPUAttributes();
    this._indices = new WGPUIndices();
    this._bindings = new WGPUBindings();
    this._traceListeners = new Set();
    this._device.addEventListener('uncapturederror', event => {
      this._recordTrace({
        phase: 'device',
        severity: 'error',
        message: event.error?.message || 'Uncaptured WebGPU error'
      });
    });
    this._device.lost.then(info => {
      this._recordTrace({
        phase: 'device',
        severity: 'error',
        message: `WebGPU device lost (${info.reason}): ${info.message}`,
        fatal: true
      });
    });
  }

  addTraceListener(listener) {
    this._traceListeners.add(listener);
    return () => {
      this._traceListeners.delete(listener);
    };
  }

  _recordTrace(entry) {
    const traceEntry = createTraceEntry(entry);
    this._traceListeners.forEach(listener => {
      listener(traceEntry);
    });
    return traceEntry;
  }

  static async create(canvas) {
    const adapter = await navigator.gpu.requestAdapter();

    if (adapter === null) {
      throw new Error('WebGPU adapter is not available');
    }

    const device = await adapter.requestDevice({
      label: 'WGSL editor device'
    });

    return new WGPURenderer(adapter, device, canvas);
  }

  setSize(width, height) {
    this._width = width;
    this._height = height;
    this._recreateDepthBuffer();
  }

  setPixelRatio(pixelRatio) {
    this._pixelRatio = pixelRatio;
    this._recreateDepthBuffer();
  }

  async compile(material) {
    if (!(material instanceof ShaderMaterial)) {
      return {messages: [], trace: []};
    }

    this._device.pushErrorScope('validation');
    let module;
    let log;
    let compileError = null;
    try {
      module = new WGPUShaderModule(this._device, material.shaderCode);
      log = await module.getLog();
    } catch (error) {
      compileError = error;
    }
    const scopedCompileError = await this._device.popErrorScope();

    if (!log) {
      const error = compileError
        || scopedCompileError
        || new Error('WGSL compilation failed');
      const trace = [createTraceEntry({
        phase: 'compile',
        severity: 'error',
        message: error.message || String(error)
      })];
      throw new CompileError([], trace, 'Compile error');
    }

    const messages = log.messages.slice();
    const trace = normalizeCompilationMessages(messages, material.shaderCode);
    const errors = messages.filter(message => message.type === 'error');
    if (errors.length > 0) {
      // The scoped validation error duplicates these structured diagnostics.
      throw new CompileError(messages, trace, 'Compile error');
    }
    if (scopedCompileError) {
      trace.push(createTraceEntry({
        phase: 'compile',
        severity: 'error',
        message: scopedCompileError.message || String(scopedCompileError)
      }));
      throw new CompileError(messages, trace, 'Compile error');
    }

    this._bindings.update(this._device, material);
    const binding = this._bindings.get(material);

    this._device.pushErrorScope('validation');
    let validationError = null;
    try {
      this._renderPipelines.update(
        this._device, material, binding.layout, module);
    } catch (error) {
      validationError = error;
    }
    const scopedError = await this._device.popErrorScope();
    validationError = validationError || scopedError;

    if (validationError) {
      this._bindings.remove(material);
      this._renderPipelines.remove(material);
      trace.push(createTraceEntry({
        phase: 'pipeline',
        severity: 'error',
        message: validationError.message || String(validationError)
      }));
      throw new CompileError(messages, trace, 'Pipeline validation error');
    }

    return {messages, trace};
  }

  render(sceneNode, cameraNode) {
    const scene = sceneNode.object;
    const camera = cameraNode.object;

    if (!(scene instanceof Scene) ||
      (!(camera instanceof PerspectiveCamera) && !(camera instanceof OrthographicCamera))) {
      // @TODO: Error handling
      return;
    }

    // No graph but flat yet
    sceneNode.children.forEach(child => child.updateMatrix());

    const encoder = this._device.createCommandEncoder({
      label: 'WGSL editor command encoder'
    });

    const colorAttachment = this._renderPassDescriptor.colorAttachments[0];
    colorAttachment.view = this._context.getCurrentTexture().createView();
    colorAttachment.clearValue.r = scene.backgroundColor[0];
    colorAttachment.clearValue.g = scene.backgroundColor[1];
    colorAttachment.clearValue.b = scene.backgroundColor[2];

    this._renderPassDescriptor.depthStencilAttachment.view =
      this._depthBuffer.createView();

    const pass = encoder.beginRenderPass(this._renderPassDescriptor);

    sceneNode.children.forEach(node => {
      const mesh = node.object;

      if (!(mesh instanceof Mesh)) {
        return;
      }

      const material = mesh.material;

      this._bindings.update(this._device, material);
      this._bindings.upload(this._device, material, node, scene, cameraNode,
        camera, this._width, this._height, this._pixelRatio);
      const binding = this._bindings.get(material);
      pass.setBindGroup(0, binding.group);

      this._renderPipelines.update(this._device, material, binding.layout);
      const pipeline = this._renderPipelines.get(material).pipeline.pipeline;
      pass.setPipeline(pipeline);

      const geometry = mesh.geometry;

      for (let i = 0; i < ATTRIBUTE_NAMES.length; i++) {
        const attributeName = ATTRIBUTE_NAMES[i];
        if (geometry.hasAttribute(attributeName)) {
          const attribute = geometry.getAttribute(attributeName);
          this._attributes.update(this._device, attribute);
          pass.setVertexBuffer(i, this._attributes.get(attribute));
        }
      }

      if (geometry.hasIndex()) {
        const index = geometry.getIndex();
        this._indices.update(this._device, index);
        pass.setIndexBuffer(this._indices.get(index), 'uint16');
        pass.drawIndexed(index.count, 1);
      } else {
        pass.draw();
      }
    });

    pass.end();
    this._device.queue.submit([encoder.finish()]);
  }

  _recreateDepthBuffer() {
    this._depthBuffer.destroy();
    this._depthBuffer = createDepthBuffer(
      this._device,
      this._width,
      this._height,
      this._pixelRatio
    );
  }
}

const createDepthBuffer = (device, width, height, pixelRatio) => {
  return device.createTexture({
    label: 'WGSL editor depth buffer',
    format: 'depth24plus-stencil8',
    sampleCount: 1,
    size: {
      width: Math.floor(width * pixelRatio),
      height: Math.floor(height * pixelRatio),
      depthOrArrayLayers: 1
    },
    usage: GPUTextureUsage.RENDER_ATTACHMENT
  });
};

class WGPUShaderModule {
  constructor(device, shaderCode) {
    this.module = device.createShaderModule({
      label: 'WGSL editor shader module',
      code: shaderCode
    });
  }

  getLog(device) {
    // compilationInfo() has been renamed to getCompilationInfo()
    // in the WebGPU spec. Remove compilationInfo() when major
    // browsers support getCompilationInfo().
    return ('getCompilationInfo' in this.module)
      ? this.module.getCompilationInfo()
      : this.module.compilationInfo();
  }
}

class WGPURenderPipeline {
  constructor(device, shaderModule, bindGroupLayout) {
    this.pipeline = device.createRenderPipeline({
      label: 'WGSL editor render pipeline',
      depthStencil: {
        depthCompare: 'less-equal',
        depthWriteEnabled: true,
        format: 'depth24plus-stencil8'
      },
      fragment: {
        entryPoint: 'fs_main',
        module: shaderModule,
        targets: [{
          // @TODO: Support alpha blend
          format: 'bgra8unorm'
        }]
      },
      layout: device.createPipelineLayout({
        label: 'WGSL editor pipeline layout',
        bindGroupLayouts: [bindGroupLayout]
      }),
      multisample: {
        count: 1
      },
      primitive: {
        topology: 'triangle-list'
      },
      vertex: {
        buffers: [
          // position
          {
            arrayStride: 3 * 4,
            attributes: [{
              format: 'float32x3',
              offset: 0,
              shaderLocation: 0
            }],
            stepMode: 'vertex'
          },
          // normal
          {
            arrayStride: 3 * 4,
            attributes: [{
              format: 'float32x3',
              offset: 0,
              shaderLocation: 1
            }],
            stepMode: 'vertex'
          },
          // uv
          {
            arrayStride: 2 * 4,
            attributes: [{
              format: 'float32x2',
              offset: 0,
              shaderLocation: 2
            }],
            stepMode: 'vertex'
          }
        ],
        entryPoint: 'vs_main',
        module: shaderModule
      }
    });
  }
}

// @TODO: Implement correctly
class WGPURenderPipelines {
  constructor(device) {
    this._pipelines = new WeakMap();
  }

  get(material) {
    return this._pipelines.get(material);
  }

  // @TODO: Dispose unused pipelines
  update(device, material, bindGroupLayout, shaderModule = null) {
    if (!(material instanceof ShaderMaterial)) {
      return;
    }
    if (this._pipelines.has(material)) {
      return;
    }
    const module = shaderModule || new WGPUShaderModule(device, material.shaderCode);
    this._pipelines.set(material, {
      module: module,
      pipeline: new WGPURenderPipeline(device, module.module, bindGroupLayout),
    });
  }

  remove(material) {
    this._pipelines.delete(material);
  }
}

class WGPUAttributes {
  constructor() {
    this._attributes = new WeakMap();
  }

  get(attribute) {
    return this._attributes.get(attribute);
  }

  update(device, attribute) {
    if (this._attributes.has(attribute)) {
      return;
    }

    this._attributes.set(attribute, createAndInitBuffer(
      device,
      attribute.data,
      GPUBufferUsage.VERTEX,
      'WGSL editor vertex buffer'
    ));
  }
}

class WGPUIndices {
  constructor() {
    this._indices = new WeakMap();
  }

  get(index) {
    return this._indices.get(index);
  }

  update(device, index) {
    if (this._indices.has(index)) {
      return;
    }

    this._indices.set(index, createAndInitBuffer(
      device,
      index.data,
      GPUBufferUsage.INDEX,
      'WGSL editor index buffer'
    ));
  }
}

const _modelViewMatrix = Matrix4.create();
const _cameraMatrixInverse = Matrix4.create();
const _normalMatrix = Matrix3.create();
const _normalMatrixGPU = Matrix3GPU.create();
const _resolution = new Float32Array(2);
const _elapsedTime = new Float32Array(1);

// @TODO: Implement correctly
class WGPUBindings {
  constructor() {
    this._bindings = new WeakMap();
  }

  get(material) {
    return this._bindings.get(material);
  }

  // @TODO: Dispose unused groups
  update(device, material, node, scene, cameraNode, camera) {
    if (this._bindings.has(material)) {
      return;
    }
    const layout = this._createLayout(device);
    // model matrix mat4x4
    // view matrix mat4x4
    // projection matrix mat4x4
    // normal matrix: mat3x3
    // resolution: vec2
    // elapsed time float
    // interaction uniforms: 12 floats appended after byte 256
    const buffer = createAndInitBuffer(
      device,
      new Float32Array(16 + 16 + 16 + 12 + 2 + 1 + 1 + 12),
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      'WGSL editor uniform buffer'
    );
    const group = device.createBindGroup({
      label: 'WGSL editor bind group',
      entries: [
        {
          binding: 0,
          resource: {
            buffer: buffer
          }
        }
      ],
      layout: layout
    });
    this._bindings.set(material, {
      buffer: buffer,
      layout: layout,
      group: group
    });
  }

  remove(material) {
    this._bindings.delete(material);
  }

  upload(device, material, node, scene, cameraNode, camera, width, height, pixelRatio) {
    Matrix4.copy(_cameraMatrixInverse, cameraNode.getMatrix());
    Matrix4.invert(_cameraMatrixInverse);
    Matrix4.multiply(_modelViewMatrix, _cameraMatrixInverse, node.getMatrix());
    Matrix3.makeNormalFromMatrix4(_normalMatrix, _modelViewMatrix);
    Matrix3GPU.copyFromMatrix3(_normalMatrixGPU, _normalMatrix);
    _resolution[0] = width * pixelRatio;
    _resolution[1] = height * pixelRatio;
    // in seconds
    _elapsedTime[0] = scene.elapsedTime * 0.001;

    // model matrix mat4x4
    // view matrix mat4x4
    // projection matrix mat4x4
    // normal matrix mat3x3
    // resolution vec2
    // elapsed time float
    const binding = this._bindings.get(material);
    device.queue.writeBuffer(binding.buffer, 0, node.getMatrix(), 0);
    device.queue.writeBuffer(binding.buffer, 64, _cameraMatrixInverse, 0);
    device.queue.writeBuffer(binding.buffer, 128, camera.projectionMatrix, 0);
    device.queue.writeBuffer(binding.buffer, 192, _normalMatrixGPU, 0);
    device.queue.writeBuffer(binding.buffer, 240, _resolution, 0);
    device.queue.writeBuffer(binding.buffer, 248, _elapsedTime, 0);
    device.queue.writeBuffer(binding.buffer, 256, interactionUniforms, 0);
  }

  _createLayout(device) {
    return device.createBindGroupLayout({
      label: 'WGSL editor bind group layout',
      entries: [
        // model matrix mat4x4
        // view matrix mat4x4
        // projection matrix mat4x4
        // normal matrix mat3x3
        // resolution vec2
        // elapsed time float
        // interaction uniforms: 12 floats appended after byte 256
        {
          binding: 0,
          buffer: {
            type: 'uniform',
            hasDynamicOffset: false,
            minBindingSize: (16 + 16 + 16 + 12 + 2 + 1 + 1 + 12) * 4,
          },
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
        }
      ]
    });
  }
}

const createAndInitBuffer = (device, array, usage, label = 'WGSL editor buffer') => {
  const buffer = device.createBuffer({
    label: label,
    size: array.byteLength,
    usage: usage,
    mappedAtCreation: true,
  });

  new array.constructor(buffer.getMappedRange()).set(array);
  buffer.unmap();
  return buffer;	
}
