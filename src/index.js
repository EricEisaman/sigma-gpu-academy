import {setupInteractions} from './interactions.js';
import {EXAMPLES} from './examples.js';
import {Attribute, Geometry, Index} from './geometry.js';
import {Material, ShaderMaterial} from './material.js';
import {Color, Euler, Vector3} from './math.js';
import WGPURenderer from './renderer.js';
import {
  Node,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Scene
} from './scene.js';
import {
  createBoxGeometry,
  createPlaneGeometry,
  toRadians
} from './utils.js';
import './wgsl-mode.js';

const DOM_ELEMENTS_ID = {
  addGeometryButton: 'addGeometryButton',
  cameraSelect: 'cameraSelect',
  closeTraceButton: 'closeTraceButton',
  copyTraceButton: 'copyTraceButton',
  defaultShader: 'defaultShader',
  editorFullscreenButton: 'editorFullscreenButton',
  editorWrap: 'editorWrap',
  errorTrace: 'errorTrace',
  exampleDescription: 'exampleDescription',
  exampleSelect: 'exampleSelect',
  geometrySelect: 'geometrySelect',
  javascriptTextarea: 'javascriptTextarea',
  jsTabButton: 'jsTabButton',
  previewFullscreenButton: 'previewFullscreenButton',
  previewMount: 'previewMount',
  rotationCheckbox: 'rotationCheckbox',
  shaderTextarea: 'shaderTextarea',
  statusButton: 'statusButton',
  statusDetail: 'statusDetail',
  statusText: 'statusText',
  traceEmpty: 'traceEmpty',
  traceList: 'traceList',
  traceSummary: 'traceSummary',
  wgslTabButton: 'wgslTabButton'
};

export const GEOMETRY_TYPE = {
  plane: 0,
  box: 1
};

export const CAMERA_TYPE = {
  orthographic: 0,
  perspective: 1
};

const SEGMENT_NUM = 64;
const _tmpRotation = Euler.create();

const elementById = id => {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required element #${id}`);
  }
  return element;
};

const countLabel = (count, singular) => {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
};

const formatTraceEntry = entry => {
  const location = entry.lineNum
    ? ` line ${entry.lineNum}:${entry.linePos || 1}`
    : '';
  return `[${entry.timestamp}] ${entry.severity.toUpperCase()} ${entry.phase}${location} ${entry.message}`;
};

export default class App {
  constructor(renderer, canvas) {
    this._renderer = renderer;
    this._canvas = canvas;
    this._autoRotation = false;
    this._compileTrace = [];
    this._runtimeTrace = [];
    this._javascriptTrace = [];
    this._activeEditorTab = 'wgsl';
    this._currentGeometryId = 'plane';
    this._customGeometryCount = 0;
    this._javascriptChangeTimer = null;
    this._geometryHelpers = new Map([
      ['plane', {id: 'plane', label: 'Plane', create: createPlaneGeometry}],
      ['box', {id: 'box', label: 'Box', create: createBoxGeometry}]
    ]);
    this._traceOpen = false;
    this._compileSequence = 0;
    this._hasCompiledShader = false;
    this._pixelRatio = window.devicePixelRatio;
    this._editorChangeTimer = null;
    this._copyTraceTimer = null;

    this._previewMount = elementById(DOM_ELEMENTS_ID.previewMount);
    this._editorWrap = elementById(DOM_ELEMENTS_ID.editorWrap);
    this._exampleSelect = elementById(DOM_ELEMENTS_ID.exampleSelect);
    this._exampleDescription = elementById(DOM_ELEMENTS_ID.exampleDescription);
    this._geometrySelect = elementById(DOM_ELEMENTS_ID.geometrySelect);
    this._addGeometryButton = elementById(DOM_ELEMENTS_ID.addGeometryButton);
    this._wgslTabButton = elementById(DOM_ELEMENTS_ID.wgslTabButton);
    this._jsTabButton = elementById(DOM_ELEMENTS_ID.jsTabButton);
    this._statusButton = elementById(DOM_ELEMENTS_ID.statusButton);
    this._statusText = elementById(DOM_ELEMENTS_ID.statusText);
    this._statusDetail = elementById(DOM_ELEMENTS_ID.statusDetail);
    this._previewFullscreenButton = elementById(
      DOM_ELEMENTS_ID.previewFullscreenButton);
    this._editorFullscreenButton = elementById(
      DOM_ELEMENTS_ID.editorFullscreenButton);
    this._errorTrace = elementById(DOM_ELEMENTS_ID.errorTrace);
    this._traceSummary = elementById(DOM_ELEMENTS_ID.traceSummary);
    this._traceList = elementById(DOM_ELEMENTS_ID.traceList);
    this._traceEmpty = elementById(DOM_ELEMENTS_ID.traceEmpty);
    this._copyTraceButton = elementById(DOM_ELEMENTS_ID.copyTraceButton);
    this._closeTraceButton = elementById(DOM_ELEMENTS_ID.closeTraceButton);

    const scene = new Scene();
    Color.set(scene.backgroundColor, 0.0, 0.0, 0.0);
    this._sceneNode = new Node(scene);

    this._orthographicCamera = new OrthographicCamera();
    this._perspectiveCamera = new PerspectiveCamera(
      toRadians(60),
      1.0,
      2000.0,
      0.001
    );
    this._cameraNode = new Node(this._orthographicCamera);
    Vector3.set(this._cameraNode.position, 0.0, 0.0, 2.0);
    this._sceneNode.add(this._cameraNode);

    const mesh = new Mesh(
      createPlaneGeometry(2.0, 2.0, SEGMENT_NUM, SEGMENT_NUM), new Material());
    this._meshNode = new Node(mesh);
    this._sceneNode.add(this._meshNode);

    this._diagnosticMarks = [];
    this._editor = this._createEditor();
    this._jsEditor = this._createJavaScriptEditor();
    this._setEditorTab('wgsl');
    this._setupDomElements();
    this._renderer.addTraceListener(entry => {
      this._handleRuntimeTrace(entry);
    });
    this._resizeObserver = new ResizeObserver(() => {
      this.resize();
    });
    this._resizeObserver.observe(this._previewMount);
  }

  static async create() {
    if (!navigator.gpu) {
      throw new UnsupportedWebGPUError('Your browser does not seem to support WebGPU API');
    }

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgpu');

    if (!context) {
      throw new UnsupportedWebGPUError('Your browser does not seem to support WebGPU API');
    }

    canvas.setAttribute('aria-label', 'WebGPU shader preview');
    const previewMount = elementById(DOM_ELEMENTS_ID.previewMount);
    const previewFullscreenButton = elementById(
      DOM_ELEMENTS_ID.previewFullscreenButton);
    previewMount.insertBefore(canvas, previewFullscreenButton);

    const renderer = await WGPURenderer.create(context);
    renderer.setPixelRatio(window.devicePixelRatio);

    const app = new App(renderer, canvas);

    await app._updateShader();
    app.resize();

    window.addEventListener('resize', app.resize.bind(app));

    return app;
  }

  resize() {
    const rect = this._previewMount.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const pixelRatio = window.devicePixelRatio;

    this._canvas.width = Math.floor(width * pixelRatio);
    this._canvas.height = Math.floor(height * pixelRatio);
    this._canvas.style.width = '100%';
    this._canvas.style.height = '100%';

    this._perspectiveCamera.aspect = width / height;
    this._perspectiveCamera.updateProjectionMatrix();

    if (pixelRatio !== this._pixelRatio) {
      this._pixelRatio = pixelRatio;
      this._renderer.setPixelRatio(pixelRatio);
    }
    this._renderer.setSize(width, height);
    this._render();
  }

  _createEditor() {
    const area = elementById(DOM_ELEMENTS_ID.shaderTextarea);
    area.value = elementById(DOM_ELEMENTS_ID.defaultShader).innerText.trim();

    const editor = CodeMirror.fromTextArea(area, {
      lineNumbers: true,
      matchBrackets: true,
      indentWithTabs: true,
      tabSize: 4,
      indentUnit: 4,
      mode: 'wgsl',
      theme: 'ayu-dark'
    });
    editor.getWrapperElement().classList.add(
      'editor-surface', 'editor-surface--wgsl');
    editor.on('change', () => {
      window.clearTimeout(this._editorChangeTimer);
      this._editorChangeTimer = window.setTimeout(() => {
        this._updateShader();
      }, 350);
    });

    return editor;
  }

  _createJavaScriptEditor() {
    const area = elementById(DOM_ELEMENTS_ID.javascriptTextarea);
    area.value = this._defaultJavaScriptGeometryCode();

    const editor = CodeMirror.fromTextArea(area, {
      lineNumbers: true,
      matchBrackets: true,
      indentWithTabs: true,
      tabSize: 4,
      indentUnit: 4,
      mode: 'javascript',
      theme: 'ayu-dark'
    });
    editor.getWrapperElement().classList.add(
      'editor-surface', 'editor-surface--js');
    editor.on('change', () => {
      window.clearTimeout(this._javascriptChangeTimer);
      this._javascriptChangeTimer = window.setTimeout(() => {
        this._evaluateJavaScriptGeometry();
      }, 450);
    });

    return editor;
  }

  _defaultJavaScriptGeometryCode() {
    return `// Geometry helpers
// Edit a helper and the current geometry rebuilds automatically.
// Available: Geometry, Attribute, Index, Vector3, toRadians.
// Register each helper with registerGeometry(id, label, builder).

registerGeometry('plane', 'Plane', ${createPlaneGeometry.toString()});

registerGeometry('box', 'Box', ${createBoxGeometry.toString()});
`;
  }

  _setEditorTab(tab) {
    this._activeEditorTab = tab;
    this._editorWrap.dataset.activeTab = tab;
    this._wgslTabButton.setAttribute(
      'aria-selected', String(tab === 'wgsl'));
    this._jsTabButton.setAttribute(
      'aria-selected', String(tab === 'js'));
    const editor = tab === 'js' ? this._jsEditor : this._editor;
    editor?.refresh();
  }

  _setupDomElements() {
    const cameraSelect = elementById(DOM_ELEMENTS_ID.cameraSelect);
    cameraSelect.addEventListener('change', event => {
      const option = event.target.options[event.target.selectedIndex];
      this._switchCamera(
        option.value === 'orthographic'
          ? CAMERA_TYPE.orthographic : CAMERA_TYPE.perspective
      );
    });

    this._geometrySelect.addEventListener('change', event => {
      this._switchGeometry(event.target.value);
    });
    this._addGeometryButton.addEventListener('click', () => {
      this._addCustomGeometryHelper();
    });
    this._wgslTabButton.addEventListener('click', () => {
      this._setEditorTab('wgsl');
      this._editor.focus();
    });
    this._jsTabButton.addEventListener('click', () => {
      this._setEditorTab('js');
      this._jsEditor.focus();
    });

    const rotationCheckbox = elementById(DOM_ELEMENTS_ID.rotationCheckbox);
    rotationCheckbox.addEventListener('change', event => {
      this._enableAutoRotation(event.target.checked);
    });

    const interactionController = setupInteractions({
      previewMount: this._previewMount,
      checkboxes: document.querySelectorAll('[data-interaction]')
    });
    this._exampleSelect.addEventListener('change', event => {
      const example = EXAMPLES.find(item => item.id === event.target.value)
        || EXAMPLES[0];
      this._exampleDescription.textContent = example.description;
      interactionController.reset();
      interactionController.setEnabled(example.interactions);
      const exampleShaderCode = example.shader
        ?? elementById(DOM_ELEMENTS_ID.defaultShader).innerText.trim();
      this._setEditorTab('wgsl');
      this._editor.setValue(exampleShaderCode);
      this._editor.refresh();
    });

    this._statusButton.addEventListener('click', () => {
      this._setTraceOpen(!this._traceOpen);
    });
    this._closeTraceButton.addEventListener('click', () => {
      this._setTraceOpen(false, {focusStatus: true});
    });
    this._copyTraceButton.addEventListener('click', () => {
      this._copyTrace();
    });
    this._fullscreenControls = [
      {
        button: this._previewFullscreenButton,
        target: this._previewMount,
        label: 'preview'
      },
      {
        button: this._editorFullscreenButton,
        target: this._editorWrap,
        label: 'editor'
      }
    ];
    this._fullscreenControls.forEach(control => {
      control.button.addEventListener('click', () => {
        this._toggleFullscreen(control.target);
      });
    });
    document.addEventListener('fullscreenchange', () => {
      this._syncFullscreenButtons();
      this._editor.refresh();
      this._jsEditor.refresh();
      this.resize();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this._traceOpen) {
        this._setTraceOpen(false, {focusStatus: true});
      }
    });

    document.addEventListener('wgsl-runtime-error', event => {
      event.detail.handled = true;
      this._handleRuntimeTrace(event.detail);
    });

    this._syncFullscreenButtons();
    this._renderTrace();
  }

  start() {
    const run = () => {
      requestAnimationFrame(run);
      this._animate();
      this._render();
    };
    run();
  }

  _switchCamera(cameraType) {
    this._cameraNode.setObject(
      cameraType === CAMERA_TYPE.orthographic
        ? this._orthographicCamera
        : this._perspectiveCamera
    );
  }


  _switchGeometry(geometryId) {
    this._currentGeometryId = geometryId;
    this._rebuildCurrentGeometry();
    if (this._activeEditorTab === 'js') {
      this._revealGeometryHelper(geometryId);
    }
  }

  _rebuildCurrentGeometry() {
    const helper = this._geometryHelpers.get(this._currentGeometryId);
    if (!helper) {
      this._setJavaScriptTrace(new Error(
        `Geometry helper "${this._currentGeometryId}" is not registered.`));
      return false;
    }

    try {
      const geometry = this._createGeometryFromHelper(helper);
      this._validateGeometry(geometry, helper.label);
      const node = this._meshNode;
      node.object.geometry = geometry;
      if (helper.id === 'box') {
        Vector3.set(node.position, 0.0, 0.0, -2.0);
        Euler.set(node.rotation, toRadians(30.0), 0.0, 0.0);
      } else {
        Vector3.set(node.position, 0.0, 0.0, 0.0);
        Euler.set(node.rotation, 0.0, 0.0, 0.0);
      }
      this._render();
      return true;
    } catch (error) {
      this._setJavaScriptTrace(error);
      return false;
    }
  }

  _createGeometryFromHelper(helper) {
    if (helper.id === 'plane') {
      return helper.create(2.0, 2.0, SEGMENT_NUM, SEGMENT_NUM);
    }
    if (helper.id === 'box') {
      return helper.create(
        2.0, 2.0, 2.0, SEGMENT_NUM, SEGMENT_NUM, SEGMENT_NUM);
    }
    return helper.create();
  }

  _validateGeometry(geometry, label) {
    if (!geometry
        || typeof geometry.getAttribute !== 'function'
        || typeof geometry.getIndex !== 'function') {
      throw new Error(`${label} helper must return a Geometry.`);
    }
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = geometry.getAttribute(name);
      if (!attribute?.data || attribute.data.length === 0) {
        throw new Error(`${label} helper is missing ${name} vertex data.`);
      }
    }
    const index = geometry.getIndex();
    if (!index?.data || index.data.length === 0) {
      throw new Error(`${label} helper is missing index data.`);
    }
  }

  _evaluateJavaScriptGeometry({selectGeometryId = null} = {}) {
    const code = this._jsEditor.getValue();
    const registry = new Map();
    const registerGeometry = (id, label, create) => {
      if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/i.test(id)) {
        throw new Error(`Invalid geometry id "${id}".`);
      }
      if (typeof label !== 'string' || label.trim() === '') {
        throw new Error(`Geometry "${id}" needs a label.`);
      }
      if (typeof create !== 'function') {
        throw new Error(`Geometry "${id}" needs a builder function.`);
      }
      if (registry.has(id)) {
        throw new Error(`Geometry "${id}" is registered more than once.`);
      }
      registry.set(id, {id, label, create});
    };

    try {
      const factory = new Function(
        'Geometry',
        'Attribute',
        'Index',
        'Vector3',
        'toRadians',
        'registerGeometry',
        `${code}\n//# sourceURL=geometry-helpers.js`
      );
      factory(
        Geometry, Attribute, Index, Vector3, toRadians, registerGeometry);
      if (registry.size === 0) {
        throw new Error('Register at least one geometry helper.');
      }
      if (selectGeometryId && !registry.has(selectGeometryId)) {
        throw new Error(
          `Geometry helper "${selectGeometryId}" is not registered.`);
      }

      this._geometryHelpers = registry;
      this._javascriptTrace = [];
      if (selectGeometryId) {
        this._currentGeometryId = selectGeometryId;
      }
      this._syncGeometryOptions();
      if (this._rebuildCurrentGeometry()) {
        this._refreshStatusFromTrace();
        this._renderTrace();
      }
      return true;
    } catch (error) {
      this._setJavaScriptTrace(error);
      return false;
    }
  }

  _syncGeometryOptions() {
    const options = [...this._geometryHelpers.values()].map(helper => {
      const option = document.createElement('option');
      option.value = helper.id;
      option.textContent = helper.label;
      return option;
    });
    this._geometrySelect.replaceChildren(...options);
    if (!this._geometryHelpers.has(this._currentGeometryId)) {
      this._currentGeometryId = options[0].value;
    }
    this._geometrySelect.value = this._currentGeometryId;
  }

  _addCustomGeometryHelper() {
    this._customGeometryCount += 1;
    const id = `custom-${this._customGeometryCount}`;
    const label = `Custom ${this._customGeometryCount}`;
    const boilerplate = `
// ${id}.js
registerGeometry('${id}', '${label}', () => {
  const geometry = new Geometry();

  // Edit these vertex arrays to make your own geometry.
  const positions = new Float32Array([
     0.0,  0.0, 0.35, // center
     0.0,  1.0, 0.0,  // top
     1.0,  0.0, 0.0,  // right
     0.0, -1.0, 0.0,  // bottom
    -1.0,  0.0, 0.0   // left
  ]);
  const normals = new Float32Array([
    0.0, 0.0, 1.0,
    0.0, 0.0, 1.0,
    0.0, 0.0, 1.0,
    0.0, 0.0, 1.0,
    0.0, 0.0, 1.0
  ]);
  const uvs = new Float32Array([
    0.5, 0.5,
    0.5, 1.0,
    1.0, 0.5,
    0.5, 0.0,
    0.0, 0.5
  ]);
  const indices = new Uint16Array([
    0, 2, 1,
    0, 3, 2,
    0, 4, 3,
    0, 1, 4
  ]);

  geometry.setAttribute('position', new Attribute(positions, 3));
  geometry.setAttribute('normal', new Attribute(normals, 3));
  geometry.setAttribute('uv', new Attribute(uvs, 2));
  geometry.setIndex(new Index(indices));
  return geometry;
});
`;

    const doc = this._jsEditor.getDoc();
    const lastLine = doc.lastLine();
    doc.replaceRange(
      `\n${boilerplate}`,
      {line: lastLine, ch: doc.getLine(lastLine).length}
    );

    if (![...this._geometrySelect.options].some(option => option.value === id)) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      this._geometrySelect.appendChild(option);
    }
    this._geometrySelect.value = id;
    this._setEditorTab('js');
    this._evaluateJavaScriptGeometry({selectGeometryId: id});
    this._revealGeometryHelper(id);
    this._jsEditor.focus();
  }

  _revealGeometryHelper(geometryId) {
    const code = this._jsEditor.getValue();
    const pattern = new RegExp(
      `registerGeometry\\(\\s*['"]${geometryId}['"]`);
    const match = pattern.exec(code);
    if (!match) {
      return;
    }
    const before = code.slice(0, match.index);
    const lines = before.split('\n');
    const position = {
      line: lines.length - 1,
      ch: lines[lines.length - 1].length
    };
    this._jsEditor.setCursor(position);
    this._jsEditor.scrollIntoView(position, 80);
  }

  _setJavaScriptTrace(error) {
    const entry = this._createJavaScriptTraceEntry(error);
    this._javascriptTrace = [entry];
    this._setStatus(
      'error',
      'JavaScript error',
      entry.lineNum
        ? `line ${entry.lineNum}:${entry.linePos || 1} • view trace`
        : 'view trace'
    );
    this._renderTrace();
  }

  _createJavaScriptTraceEntry(error) {
    const code = this._jsEditor?.getValue() ?? '';
    const location = this._javaScriptErrorLocation(error, code);
    const lines = code.split('\n');
    return {
      timestamp: new Date().toISOString(),
      phase: 'javascript',
      severity: 'error',
      message: error?.message || String(error),
      lineNum: location?.lineNum ?? null,
      linePos: location?.linePos ?? null,
      offset: null,
      length: 1,
      sourceLine: location ? lines[location.lineNum - 1] ?? '' : '',
      fatal: false
    };
  }

  _javaScriptErrorLocation(error, code) {
    const stack = String(error?.stack || '');
    const matches = [...stack.matchAll(
      /(?:<anonymous>|geometry-helpers\.js):(\d+):(\d+)/g)];
    if (matches.length === 0) {
      return null;
    }
    const lineCount = code.split('\n').length;
    const lineNum = Math.min(
      lineCount, Math.max(1, Number(matches[0][1]) - 2));
    return {
      lineNum,
      linePos: Math.max(1, Number(matches[0][2]))
    };
  }

  _refreshStatusFromTrace() {
    if (this._javascriptTrace.length > 0) {
      const entry = this._javascriptTrace[0];
      this._setStatus(
        'error',
        'JavaScript error',
        entry.lineNum
          ? `line ${entry.lineNum}:${entry.linePos || 1} • view trace`
          : 'view trace'
      );
      return;
    }

    const compileErrors = this._compileTrace.filter(
      entry => entry.severity === 'error');
    if (compileErrors.length > 0) {
      const hasPipelineError = compileErrors.some(
        entry => entry.phase === 'pipeline');
      this._setStatus(
        'error',
        hasPipelineError ? 'Pipeline error' : 'Compile error',
        `${countLabel(compileErrors.length, 'error')} • ${
          this._hasCompiledShader ? 'preview kept' : 'preview unavailable'
        }`
      );
      return;
    }

    const warnings = this._compileTrace.filter(
      entry => entry.severity === 'warning');
    if (warnings.length > 0) {
      this._setStatus(
        'warning',
        'Compiled with warnings',
        `${countLabel(warnings.length, 'warning')} • view trace`
      );
    } else if (this._runtimeTrace.length > 0) {
      this._setStatus(
        'success',
        'Compiled',
        `${countLabel(this._runtimeTrace.length, 'runtime diagnostic')}`
      );
    } else {
      this._setStatus('success', 'Compiled', 'Ready');
    }
  }

  _enableAutoRotation(enabled) {
    this._autoRotation = enabled;
    Euler.setY(this._meshNode.rotation, 0.0);
  }

  async _updateShader() {
    const sequence = ++this._compileSequence;
    const shaderCode = this._editor.getValue();
    const material = new ShaderMaterial(shaderCode);

    this._setStatus('neutral', 'Compiling', 'Checking WGSL');

    try {
      const result = await this._renderer.compile(material);
      if (sequence !== this._compileSequence) {
        return;
      }

      this._compileTrace = result.trace;
      this._runtimeTrace = this._runtimeTrace.filter(entry => entry.fatal);
      this._removeDiagnosticHighlights();
      this._highlightDiagnostics(this._compileTrace);
      this._meshNode.object.material = material;
      this._hasCompiledShader = true;

      const warnings = this._compileTrace.filter(
        entry => entry.severity === 'warning');
      if (this._javascriptTrace.length > 0) {
        const entry = this._javascriptTrace[0];
        this._setStatus(
          'error',
          'JavaScript error',
          entry.lineNum
            ? `line ${entry.lineNum}:${entry.linePos || 1} • view trace`
            : 'view trace'
        );
      } else if (warnings.length > 0) {
        this._setStatus(
          'warning',
          'Compiled with warnings',
          `${countLabel(warnings.length, 'warning')} • view trace`
        );
      } else if (this._runtimeTrace.length > 0) {
        this._setStatus(
          'success',
          'Compiled',
          `${countLabel(this._runtimeTrace.length, 'runtime diagnostic')}`
        );
      } else {
        this._setStatus('success', 'Compiled', 'Ready');
      }
      this._renderTrace();
      this._render();
    } catch (error) {
      if (sequence !== this._compileSequence) {
        return;
      }

      this._compileTrace = error.trace || [{
        timestamp: new Date().toISOString(),
        phase: 'compile',
        severity: 'error',
        message: error.message || String(error),
        lineNum: null,
        linePos: null,
        offset: null,
        length: null,
        sourceLine: ''
      }];
      this._removeDiagnosticHighlights();
      this._highlightDiagnostics(this._compileTrace);

      const errors = this._compileTrace.filter(
        entry => entry.severity === 'error');
      const hasPipelineError = errors.some(entry => entry.phase === 'pipeline');
      this._setStatus(
        'error',
        hasPipelineError ? 'Pipeline error' : 'Compile error',
        `${countLabel(errors.length, 'error')} • ${
          this._hasCompiledShader ? 'preview kept' : 'preview unavailable'
        }`
      );
      this._renderTrace();
    }
  }

  _setStatus(state, text, detail) {
    this._statusButton.dataset.state = state;
    this._statusText.textContent = text;
    this._statusDetail.textContent = detail;
  }

  _traceEntries() {
    return [...this._compileTrace, ...this._runtimeTrace, ...this._javascriptTrace].sort(
      (a, b) => a.timestamp.localeCompare(b.timestamp));
  }

  _renderTrace() {
    const entries = this._traceEntries();
    this._statusButton.disabled = entries.length === 0;
    this._traceEmpty.hidden = entries.length !== 0;

    if (entries.length === 0) {
      this._traceSummary.textContent = 'No diagnostics.';
      this._traceList.replaceChildren();
      this._setTraceOpen(false);
      return;
    }

    const errors = entries.filter(entry => entry.severity === 'error').length;
    const warnings = entries.filter(entry => entry.severity === 'warning').length;
    const infos = entries.filter(entry => entry.severity === 'info').length;
    const parts = [];
    if (errors > 0) {
      parts.push(countLabel(errors, 'error'));
    }
    if (warnings > 0) {
      parts.push(countLabel(warnings, 'warning'));
    }
    if (infos > 0) {
      parts.push(countLabel(infos, 'info diagnostic'));
    }
    if (errors > 0 && this._hasCompiledShader) {
      parts.push('last good preview kept');
    }
    this._traceSummary.textContent = parts.join(' • ');
    this._traceList.replaceChildren(
      ...entries.map(entry => this._createTraceEntryElement(entry)));
  }

  _createTraceEntryElement(entry) {
    const item = document.createElement('div');
    item.setAttribute('role', 'listitem');

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'trace-entry';
    button.dataset.severity = entry.severity;

    const meta = document.createElement('span');
    meta.className = 'trace-entry__meta';
    const location = entry.lineNum
      ? `line ${entry.lineNum}:${entry.linePos || 1}`
      : 'no source location';
    const time = new Date(entry.timestamp).toLocaleTimeString([], {
      hour12: false
    });
    meta.textContent = `${entry.severity} • ${entry.phase} • ${location} • ${time}`;

    const message = document.createElement('span');
    message.className = 'trace-entry__message';
    message.textContent = entry.message;

    button.append(meta, message);

    if (entry.sourceLine) {
      const source = document.createElement('span');
      source.className = 'trace-entry__source';
      source.textContent = entry.sourceLine.replace(/\t/g, '    ');

      const caret = document.createElement('span');
      caret.className = 'trace-entry__caret';
      const prefix = entry.sourceLine
        .slice(0, Math.max(0, (entry.linePos || 1) - 1))
        .replace(/\t/g, '    ');
      caret.textContent = ' '.repeat(prefix.length)
        + '^'.repeat(Math.max(1, entry.length || 1));

      button.append(source, caret);
    }

    button.addEventListener('click', () => {
      if (!entry.lineNum) {
        return;
      }
      const position = {
        line: entry.lineNum - 1,
        ch: Math.max(0, (entry.linePos || 1) - 1)
      };
      const isJavaScript = entry.phase === 'javascript';
      const editor = isJavaScript ? this._jsEditor : this._editor;
      this._setEditorTab(isJavaScript ? 'js' : 'wgsl');
      editor.setCursor(position);
      editor.scrollIntoView(position, 80);
      this._setTraceOpen(false);
      editor.focus();
    });

    item.appendChild(button);
    return item;
  }

  _setTraceOpen(open, {focusStatus = false} = {}) {
    if (open && this._traceEntries().length === 0) {
      return;
    }
    this._traceOpen = open;
    this._errorTrace.hidden = !open;
    this._statusButton.setAttribute('aria-expanded', String(open));
    if (open) {
      this._closeTraceButton.focus();
    } else if (focusStatus) {
      this._statusButton.focus();
    }
  }

  async _copyTrace() {
    const entries = this._traceEntries();
    if (entries.length === 0) {
      return;
    }

    window.clearTimeout(this._copyTraceTimer);
    try {
      await navigator.clipboard.writeText(
        entries.map(formatTraceEntry).join('\n'));
      this._copyTraceButton.textContent = 'Copied';
    } catch (error) {
      this._copyTraceButton.textContent = 'Copy failed';
    }
    this._copyTraceTimer = window.setTimeout(() => {
      this._copyTraceButton.textContent = 'Copy';
    }, 1400);
  }

  async _toggleFullscreen(target) {
    try {
      if (document.fullscreenElement === target) {
        await document.exitFullscreen();
      } else {
        await target.requestFullscreen();
      }
    } catch (error) {
      this._handleRuntimeTrace({
        timestamp: new Date().toISOString(),
        phase: 'fullscreen',
        severity: 'error',
        message: error.message || String(error),
        lineNum: null,
        linePos: null,
        offset: null,
        length: null,
        sourceLine: ''
      });
    }
  }

  _syncFullscreenButtons() {
    this._fullscreenControls.forEach(control => {
      const isFullscreen = document.fullscreenElement === control.target;
      control.button.dataset.state = isFullscreen ? 'exit' : 'enter';
      const label = isFullscreen
        ? `Exit ${control.label} fullscreen`
        : `Enter ${control.label} fullscreen`;
      control.button.setAttribute('aria-label', label);
      control.button.title = label;
    });
  }

  _handleRuntimeTrace(entry) {
    const last = this._runtimeTrace[this._runtimeTrace.length - 1];
    if (last && last.phase === entry.phase && last.message === entry.message) {
      return;
    }
    this._runtimeTrace.push(entry);
    if (this._runtimeTrace.length > 50) {
      this._runtimeTrace.shift();
    }
    this._setStatus(
      'error',
      entry.phase === 'device' ? 'Device error' : 'Runtime error',
      entry.message
    );
    this._renderTrace();
  }

  _removeDiagnosticHighlights() {
    this._diagnosticMarks.forEach(mark => {
      mark.clear();
    });
    this._diagnosticMarks.length = 0;
  }

  _highlightDiagnostics(trace) {
    trace.forEach(entry => {
      if (!entry.lineNum || entry.severity === 'info') {
        return;
      }
      const line = entry.lineNum - 1;
      if (line < 0 || line >= this._editor.lineCount()) {
        return;
      }
      const lineLength = this._editor.getLine(line).length;
      const ch = Math.min(Math.max(0, (entry.linePos || 1) - 1), lineLength);
      const endCh = Math.min(
        lineLength,
        ch + Math.max(1, entry.length || 1)
      );
      this._diagnosticMarks.push(
        this._editor.markText(
          {line: line, ch: ch},
          {line: line, ch: endCh},
          {
            className: entry.severity === 'warning'
              ? 'warningMark' : 'errorMark',
            attributes: {title: entry.message}
          }
        )
      );
    });
  }

  _animate() {
    this._sceneNode.object.update();
    if (this._autoRotation) {
      Euler.add(this._meshNode.rotation, Euler.set(_tmpRotation, 0.0, 0.005, 0.0));
    }
  }

  _render() {
    if (!this._hasCompiledShader) {
      return;
    }
    this._renderer.render(this._sceneNode, this._cameraNode);
  }
}

export class UnsupportedWebGPUError extends Error {
  constructor(...params) {
    super(...params);
    this.name = 'UnsupportedWebGPUError';
  }
}
