clea<p align="center">
  <img src="assets/readme-hero.webp" alt="SigmaGPU Academy hero banner with the Sigma logo and a WGSL editor preview" width="100%">
</p>

<h1 align="center">SigmaGPU Academy</h1>

<p align="center">
  <strong>Learn WGSL by editing, running, and debugging WebGPU shaders in your browser.</strong>
</p>

<p align="center">
  <a href="https://ericeisaman.github.io/online-wgsl-editor/"><img alt="Live demo on GitHub Pages" src="https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white"></a>
  <img alt="WebGPU enabled" src="https://img.shields.io/badge/WebGPU-Enabled-2563eb?style=for-the-badge">
  <img alt="WGSL shader language" src="https://img.shields.io/badge/WGSL-Shader%20Language-7c3aed?style=for-the-badge">
  <img alt="JavaScript ES modules" src="https://img.shields.io/badge/JavaScript-ES%20Modules-f7df1e?style=for-the-badge&logo=javascript&logoColor=black">
  <a href="https://opensource.org/license/mit"><img alt="MIT license" src="https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge"></a>
  <img alt="Active development" src="https://img.shields.io/badge/Status-Active%20Development-ec4899?style=for-the-badge">
</p>

<p align="center">
  <a href="https://ericeisaman.github.io/online-wgsl-editor/">Live Demo</a>
  ·
  <a href="#features">Features</a>
  ·
  <a href="#examples">Examples</a>
  ·
  <a href="#interactions">Interactions</a>
  ·
  <a href="#javascript-geometry-helpers">Geometry Helpers</a>
  ·
  <a href="#quick-start">Quick Start</a>
  ·
  <a href="#contributing">Contributing</a>
</p>

> [!NOTE]
> SigmaGPU Academy requires a browser with WebGPU enabled. Chrome and Edge are the safest choices today. Support in other browsers depends on their current WebGPU implementation and flags.

## Live demo

Try it here: **https://ericeisaman.github.io/online-wgsl-editor/**

Edit the WGSL, watch the preview update, break something on purpose, then open the error trace and click a diagnostic to jump back to the source line.

## Why SigmaGPU Academy

WGSL is easier to learn when the feedback loop is short. SigmaGPU Academy keeps the editor, preview, geometry, camera, examples, interaction uniforms, and diagnostics in one focused page so students can connect shader code to visible results without setting up a full graphics project first.

## Features

- **Responsive editor shell**: preview, controls, and editor adapt cleanly across desktop and smaller screens.
- **WGSL and JS tabs**: edit shaders in the WGSL tab and geometry builders in the JS tab.
- **Preview fullscreen**: expand only the canvas when presenting or inspecting output.
- **Editor fullscreen**: expand only the editor when writing longer shaders or geometry helpers.
- **Examples menu**: start from six focused examples instead of a blank file.
- **Interaction uniforms**: opt into pointer, drag, wheel, keyboard, and action inputs from the sidebar.
- **Custom geometry helpers**: click **+** beside Geometry to create a new JS helper with editable vertex data.
- **WGSL error trace**: compile, pipeline, and runtime diagnostics appear in a toggleable overlay.
- **JavaScript error trace**: geometry helper errors use the same status and trace system.
- **Click to source**: trace entries jump to the WGSL or JS line that caused the diagnostic.
- **Last good preview kept**: when a shader edit fails, the previous working preview remains visible.

## Examples

| # | Example | Focus |
| --- | --- | --- |
| 1 | UV Lerp | The original default shader, lerping color from UV coordinates and time |
| 2 | Pointer glow | Pointer position driving a glow effect |
| 3 | Drag pan | Drag input moving the shader view |
| 4 | Keyboard mover | Keyboard input moving a shape |
| 5 | Wheel zoom | Wheel input controlling zoom |
| 6 | Combined interactions | Multiple interaction uniforms working together |

## Interactions

Open **Interactions** in the sidebar and enable only the inputs your shader needs. Each option adds a uniform set driven by user interaction.

| Interaction | Uniform | Typical use |
| --- | --- | --- |
| Pointer | `iPointer` | Hover position, glow, distance fields |
| Pointer down | `iPointerDown` | Press state and click driven effects |
| Drag | `iDrag` | Panning, scrubbing, offset control |
| Wheel | `iWheel` | Zoom and scale control |
| Keys | `iKeys` | Keyboard movement |
| Action | `iAction` | Action key state or pulse effects |

## JavaScript geometry helpers

The **JS** tab contains editable geometry builders. Plane and Box are registered there, and the **+** button beside Geometry appends a new custom helper, adds it to the Geometry menu, selects it, and opens the JS tab.

```js
registerGeometry('custom-1', 'Custom 1', () => {
  const geometry = new Geometry();

  const positions = new Float32Array([
     0.0,  0.0, 0.35,
     0.0,  1.0, 0.0,
     1.0,  0.0, 0.0,
     0.0, -1.0, 0.0,
    -1.0,  0.0, 0.0
  ]);

  // Add normal, uv, and index data, then return the geometry.
  return geometry;
});
```

Available in the JS tab:

- `Geometry`
- `Attribute`
- `Index`
- `Vector3`
- `toRadians`
- `registerGeometry(id, label, builder)`

Helpers must return geometry with `position`, `normal`, and `uv` attributes plus index data. If a helper throws or returns incomplete vertex data, the status bar reports a JavaScript error and the trace overlay links back to the helper.

## Error traces

The status button is the entry point for diagnostics. When WGSL or JS errors exist, click the status to open the trace overlay.

Trace entries include:

- severity and phase
- source line and column when available
- diagnostic message
- source line preview with caret marker
- click target that jumps to the WGSL or JS editor line

Use **Copy** in the trace overlay to copy diagnostics for issues, pull requests, classroom help, or debugging notes.

## Quick start

### GitHub Codespaces

1. Open https://github.com/EricEisaman/online-wgsl-editor
2. Choose **Code**, then **Codespaces**, then create a codespace.
3. In the terminal, run:

```sh
npm install
npm start
```

4. Open the forwarded port `8080` in your browser.

### Local

```sh
git clone https://github.com/EricEisaman/online-wgsl-editor.git
cd online-wgsl-editor
npm install
npm start
```

Then open http://localhost:8080 in a WebGPU capable browser.

## Browser support

| Browser | Status |
| --- | --- |
| Chrome | Recommended |
| Edge | Recommended |
| Safari | Use a version with WebGPU enabled |
| 【entity-Firefox¦canonical_name=Firefox】 | Use a version or configuration with WebGPU enabled |

If WebGPU is unavailable, the app reports that the browser does not seem to support the WebGPU API.

## Project structure

```text
.
├── assets/
│   └── readme-hero.webp
├── index.html
├── src/
│   ├── examples.js
│   ├── geometry.js
│   ├── index.js
│   ├── interactions.js
│   ├── renderer.js
│   ├── utils.js
│   └── wgsl-mode.js
└── README.md
```

## Development

Run the dev server before committing UI changes and inspect the result in the browser.

```sh
npm start
```

Useful checks:

```sh
node --check src/index.js
node --check src/renderer.js
node --check src/examples.js
node --check src/interactions.js
git diff --check
git status --short --branch
```

There is no automated test suite yet. Validate changes in the browser, including:

- WGSL compile success and failure
- JS geometry helper success and failure
- preview fullscreen and editor fullscreen
- examples and interaction toggles
- responsive layout at narrow widths
- trace overlay open, close, copy, and click to source

## UI principles

1. **Keep it simple.** Show only necessary information and actions.
2. **Show, do not tell.** Prefer layout, spacing, and visual hierarchy over explanatory clutter.
3. **Be intuitive and predictable.** Keep behavior consistent and do not interrupt the user's work.

Preserve necessary control labels, accessible names, error messages, warnings, and decisions needed to use the interface safely.

## Contributing

Use English for new collaboration content. See the [development flow](docs/development-flow.md) for Issue authoring, implementation, validation, and PRs, and the [review and merge guidelines](docs/review-guidelines.md) for reviewing contributions. AI agents should start with [AGENTS.md](AGENTS.md).

Good contributions are focused, browser tested, and clear about the learning or debugging problem they solve.

## Credits

SigmaGPU Academy is adapted from [online-wgsl-editor](https://github.com/takahirox/online-wgsl-editor) by Takahiro.

Thanks also to:

- [Three.js](https://threejs.org/) for graphics API inspiration
- [glMatrix](https://glmatrix.net/) for math inspiration
- [CodeMirror](https://codemirror.net/) for the editor surface

## License

MIT. See [license](https://opensource.org/license/mit). Upstream copyright notices remain with their original authors.

<p align="center">
  <strong>SigmaGPU Academy</strong><br>
  Edit WGSL. Run WebGPU. Learn by seeing.
</p>
