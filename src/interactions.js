export const interactionUniforms = new Float32Array(12);

const FIELD_OFFSETS = {
  pointer: 0,
  drag: 2,
  keys: 4,
  pointerDown: 6,
  wheel: 7,
  action: 8
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const setupInteractions = ({previewMount, checkboxes}) => {
  const checkboxList = Array.from(checkboxes);
  const enabled = new Set(
    checkboxList.filter(checkbox => checkbox.checked)
      .map(checkbox => checkbox.dataset.interaction)
  );
  const pressedKeys = new Set();
  let state = freshState();
  let dragging = false;
  let lastClientX = 0;
  let lastClientY = 0;
  let lastFrameTime = performance.now();

  function freshState() {
    return {
      pointer: [0, 0],
      drag: [0, 0],
      keys: [0, 0],
      pointerDown: 0,
      wheel: 0,
      action: 0
    };
  }

  const sync = () => {
    interactionUniforms.fill(0);
    enabled.forEach(name => {
      const offset = FIELD_OFFSETS[name];
      const value = state[name];
      if (offset === undefined || value === undefined) {
        return;
      }
      if (Array.isArray(value)) {
        interactionUniforms[offset] = value[0];
        interactionUniforms[offset + 1] = value[1];
      } else {
        interactionUniforms[offset] = value;
      }
    });
  };

  const updatePointer = event => {
    const rect = previewMount.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return rect;
    }
    state.pointer[0] = clamp(
      ((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    state.pointer[1] = clamp(
      1 - ((event.clientY - rect.top) / rect.height) * 2, -1, 1);
    return rect;
  };

  checkboxList.forEach(checkbox => {
    checkbox.addEventListener('change', () => {
      const name = checkbox.dataset.interaction;
      if (checkbox.checked) {
        enabled.add(name);
      } else {
        enabled.delete(name);
      }
      sync();
    });
  });

  previewMount.addEventListener('pointermove', event => {
    const rect = updatePointer(event);
    if (dragging && enabled.has('drag') && rect.width > 0 && rect.height > 0) {
      state.drag[0] = clamp(
        state.drag[0] + ((event.clientX - lastClientX) / rect.width) * 2,
        -2, 2);
      state.drag[1] = clamp(
        state.drag[1] - ((event.clientY - lastClientY) / rect.height) * 2,
        -2, 2);
    }
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    sync();
  });

  previewMount.addEventListener('pointerdown', event => {
    if (event.target.closest('button')) {
      return;
    }
    updatePointer(event);
    dragging = true;
    lastClientX = event.clientX;
    lastClientY = event.clientY;
    state.pointerDown = 1;
    previewMount.setPointerCapture?.(event.pointerId);
    sync();
  });

  const endPointer = event => {
    dragging = false;
    state.pointerDown = 0;
    if (event?.pointerId !== undefined
        && previewMount.hasPointerCapture?.(event.pointerId)) {
      previewMount.releasePointerCapture(event.pointerId);
    }
    sync();
  };
  previewMount.addEventListener('pointerup', endPointer);
  previewMount.addEventListener('pointercancel', endPointer);

  previewMount.addEventListener('wheel', event => {
    if (!enabled.has('wheel')) {
      return;
    }
    event.preventDefault();
    const step = clamp(-event.deltaY / 120, -1, 1) * 0.35;
    state.wheel = clamp(state.wheel + step, -8, 8);
    sync();
  }, {passive: false});

  const isEditingTarget = target => Boolean(target?.closest?.(
    '.CodeMirror, input, select, textarea, button, [contenteditable="true"]'
  ));
  const keyCodes = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD',
    'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space'
  ]);

  window.addEventListener('keydown', event => {
    if (isEditingTarget(event.target) || !keyCodes.has(event.code)) {
      return;
    }
    pressedKeys.add(event.code);
    state.action = pressedKeys.has('Space') ? 1 : 0;
    if ((event.code === 'Space' && enabled.has('action'))
        || (event.code !== 'Space' && enabled.has('keys'))) {
      event.preventDefault();
    }
    sync();
  });

  window.addEventListener('keyup', event => {
    if (!keyCodes.has(event.code)) {
      return;
    }
    pressedKeys.delete(event.code);
    state.action = pressedKeys.has('Space') ? 1 : 0;
    sync();
  });

  window.addEventListener('blur', () => {
    pressedKeys.clear();
    dragging = false;
    state.pointerDown = 0;
    state.action = 0;
    sync();
  });

  const integrateKeys = now => {
    const deltaSeconds = clamp((now - lastFrameTime) / 1000, 0, 0.05);
    lastFrameTime = now;
    if (enabled.has('keys')) {
      const axisX = Number(pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight'))
        - Number(pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft'));
      const axisY = Number(pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp'))
        - Number(pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown'));
      if (axisX !== 0 || axisY !== 0) {
        state.keys[0] = clamp(state.keys[0] + axisX * deltaSeconds * 0.9, -1, 1);
        state.keys[1] = clamp(state.keys[1] + axisY * deltaSeconds * 0.9, -1, 1);
        sync();
      }
    }
    requestAnimationFrame(integrateKeys);
  };
  requestAnimationFrame(integrateKeys);

  sync();

  return {
    setEnabled(names = []) {
      enabled.clear();
      names.forEach(name => enabled.add(name));
      checkboxList.forEach(checkbox => {
        checkbox.checked = enabled.has(checkbox.dataset.interaction);
      });
      sync();
    },
    reset() {
      state = freshState();
      pressedKeys.clear();
      dragging = false;
      sync();
    }
  };
};
