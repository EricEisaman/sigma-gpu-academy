const shader = fragmentBody => `struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
};

struct Uniform {
  model_matrix: mat4x4<f32>,
  view_matrix: mat4x4<f32>,
  projection_matrix: mat4x4<f32>,
  normal_matrix: mat3x3<f32>,
  resolution: vec2<f32>,
  elapsedTime: f32,
  iPointer: vec2<f32>,
  iDrag: vec2<f32>,
  iKeys: vec2<f32>,
  iPointerDown: f32,
  iWheel: f32,
  iAction: f32,
};

@group(0) @binding(0)
var<uniform> unif: Uniform;

@vertex
fn vs_main(
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
) -> VertexOutput {
  var out: VertexOutput;
  out.position = unif.projection_matrix * unif.view_matrix * unif.model_matrix * vec4<f32>(position, 1.0);
  out.normal = normalize(unif.normal_matrix * normal);
  out.uv = uv;
  return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
${fragmentBody}
}
`;

export const EXAMPLES = [
  {
    id: 'current',
    description: 'The original default shader, lerping color from UV coordinates and time.',
    interactions: [],
    shader: null
  },
  {
    id: 'pointer-glow',
    description: 'Move over the preview. Press to expand the ring.',
    interactions: ['pointer', 'pointerDown'],
    shader: shader(`
  let aspect = unif.resolution.x / max(unif.resolution.y, 1.0);
  var p = in.uv * 2.0 - vec2<f32>(1.0);
  p.x *= aspect;
  var pointer = unif.iPointer;
  pointer.x *= aspect;
  let d = distance(p, pointer);
  let glow = exp(-d * d * 6.0);
  let ringRadius = 0.18 + 0.12 * unif.iPointerDown;
  let ring = 1.0 - smoothstep(0.0, 0.035, abs(d - ringRadius));
  var color = mix(
    vec3<f32>(0.02, 0.03, 0.08),
    vec3<f32>(0.10, 0.70, 1.00),
    glow
  );
  color += ring * vec3<f32>(1.00, 0.35, 0.75)
    * (0.70 + unif.iPointerDown);
  return vec4<f32>(color, 1.0);`)
  },
  {
    id: 'drag-pan',
    description: 'Drag on the preview to pan the grid. Pressing warms the color.',
    interactions: ['drag', 'pointerDown'],
    shader: shader(`
  let aspect = unif.resolution.x / max(unif.resolution.y, 1.0);
  var p = in.uv * 2.0 - vec2<f32>(1.0);
  p.x *= aspect;
  p -= unif.iDrag;
  let gridDistance = min(
    abs(fract(p.x * 4.0) - 0.5),
    abs(fract(p.y * 4.0) - 0.5)
  );
  let grid = 1.0 - smoothstep(0.0, 0.045, gridDistance);
  let wave = 0.5 + 0.5 * sin(
    (p.x * 3.0 + p.y * 2.0) * 3.14159 + unif.elapsedTime
  );
  var color = mix(
    vec3<f32>(0.03, 0.05, 0.12),
    vec3<f32>(0.05, 0.35, 0.55),
    wave
  );
  color = mix(color, vec3<f32>(0.95, 0.45, 0.85), grid * 0.75);
  color += unif.iPointerDown * vec3<f32>(0.12, 0.05, 0.00);
  return vec4<f32>(color, 1.0);`)
  },
  {
    id: 'keyboard-mover',
    description: 'Click outside the editor, move with WASD or arrows, and hold Space.',
    interactions: ['keys', 'action'],
    shader: shader(`
  let aspect = unif.resolution.x / max(unif.resolution.y, 1.0);
  var p = in.uv * 2.0 - vec2<f32>(1.0);
  p.x *= aspect;
  var center = unif.iKeys;
  center.x *= aspect;
  let d = distance(p, center);
  let radius = 0.22 + 0.10 * unif.iAction
    + 0.03 * sin(unif.elapsedTime * 3.0);
  let orb = 1.0 - smoothstep(radius - 0.02, radius + 0.02, d);
  let ring = 1.0 - smoothstep(0.0, 0.03, abs(d - radius - 0.10));
  var color = vec3<f32>(0.02, 0.04, 0.10);
  color = mix(color, vec3<f32>(0.20, 0.85, 0.65), orb);
  color += ring * vec3<f32>(0.95, 0.75, 0.25)
    * (0.45 + unif.iAction);
  return vec4<f32>(color, 1.0);`)
  },
  {
    id: 'wheel-zoom',
    description: 'Scroll while hovering over the preview to zoom the rings.',
    interactions: ['wheel'],
    shader: shader(`
  let aspect = unif.resolution.x / max(unif.resolution.y, 1.0);
  var p = in.uv * 2.0 - vec2<f32>(1.0);
  p.x *= aspect;
  let scale = exp(clamp(unif.iWheel, -6.0, 6.0) * 0.22);
  p *= scale;
  let radius = length(p);
  let angle = atan2(p.y, p.x);
  let rings = 0.5 + 0.5 * sin(radius * 18.0 - unif.elapsedTime * 2.0);
  let spokes = 0.5 + 0.5 * sin(angle * 12.0);
  var color = mix(
    vec3<f32>(0.02, 0.03, 0.10),
    vec3<f32>(0.10, 0.55, 0.95),
    rings
  );
  color = mix(color, vec3<f32>(0.95, 0.35, 0.75), spokes * 0.35);
  return vec4<f32>(color, 1.0);`)
  },
  {
    id: 'combined',
    description: 'Pointer, press, drag, wheel, WASD or arrows, and Space together.',
    interactions: ['pointer', 'pointerDown', 'drag', 'wheel', 'keys', 'action'],
    shader: shader(`
  let aspect = unif.resolution.x / max(unif.resolution.y, 1.0);
  let scale = exp(clamp(unif.iWheel, -6.0, 6.0) * 0.18);
  var p = in.uv * 2.0 - vec2<f32>(1.0);
  p.x *= aspect;
  p = (p - unif.iDrag) * scale;

  let gridDistance = min(
    abs(fract(p.x * 3.0) - 0.5),
    abs(fract(p.y * 3.0) - 0.5)
  );
  let grid = 1.0 - smoothstep(0.0, 0.04, gridDistance);
  var color = mix(
    vec3<f32>(0.02, 0.03, 0.09),
    vec3<f32>(0.05, 0.28, 0.48),
    grid * 0.65
  );

  var pointer = unif.iPointer;
  pointer.x *= aspect;
  pointer = (pointer - unif.iDrag) * scale;
  let pointerDistance = distance(p, pointer);
  let glow = exp(-pointerDistance * pointerDistance * 5.0);
  color += glow * vec3<f32>(0.10, 0.55, 0.95)
    * (0.75 + unif.iPointerDown);

  var center = unif.iKeys;
  center.x *= aspect;
  center = (center - unif.iDrag) * scale;
  let orbDistance = distance(p, center);
  let radius = 0.20 + 0.09 * unif.iAction;
  let orb = 1.0 - smoothstep(radius - 0.02, radius + 0.02, orbDistance);
  color = mix(color, vec3<f32>(0.95, 0.45, 0.85), orb);
  color += unif.iAction * vec3<f32>(0.10, 0.06, 0.00);
  return vec4<f32>(color, 1.0);`)
  }
];
