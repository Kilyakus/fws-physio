/**
 * Reusable DOM input adapter for a character controller. No scene, animation,
 * Morphia module, global singleton or listeners are created at import time.
 * The host owns both the engine and the returned subscription.
 */
const DEFAULT_EXCLUDED = 'button, a[href], input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=button], [role=combobox], [role=listbox], [role=option], [role=tab], [role=toolbar], #animation-game-tool, #animation-preview-tool, #animationPlayer';

export function bindCharacterInput({engine, target = globalThis.window, root = globalThis.document,
  isEnabled = () => true, excludedSelector = DEFAULT_EXCLUDED, checkPointerEnabled = true} = {}) {
  if (!engine || typeof engine.pressKey !== 'function' || typeof engine.releaseKey !== 'function' ||
      typeof engine.clearKeys !== 'function' || typeof engine.jump !== 'function')
    throw new TypeError('Character input requires pressKey, releaseKey, clearKeys and jump');
  if (!target?.addEventListener || !root?.querySelectorAll || typeof isEnabled !== 'function')
    throw new TypeError('Character input requires an event target, root and isEnabled');
  let disposed = false;
  const releases = [], buttons = [...root.querySelectorAll('[data-move]')], pressedPointers = new Map();
  const clear = () => {
    if (disposed) return;
    for (const [button, pointerId] of pressedPointers) {
      try { if (button.hasPointerCapture?.(pointerId)) button.releasePointerCapture?.(pointerId); } catch {}
    }
    pressedPointers.clear();
    for (const button of buttons) button.classList.remove('pressed');
    engine.clearKeys();
  };
  const listen = (node, type, handler, options) => {
    node.addEventListener(type, handler, options);
    releases.push(() => node.removeEventListener(type, handler, options));
  };
  listen(target, 'keydown', event => {
    if (!isEnabled() || event.defaultPrevented) return;
    if (excludedSelector && event.target?.closest?.(excludedSelector)) return;
    if (event.code === 'KeyV' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && engine.gameCamera?.active) {
      event.preventDefault(); engine.gameCamera.toggleFirstPerson(); return;
    }
    if (event.code === 'KeyC') {
      if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault(); engine.toggleCrouch?.();
      }
      return;
    }
    if (event.code === 'KeyX') {
      if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        event.preventDefault(); engine.toggleProne?.();
      }
      return;
    }
    if (['ShiftLeft','ShiftRight'].includes(event.code)) { engine.pressKey(event.code); return; }
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code)) event.preventDefault();
    if (event.code === 'Space') {
      if (event.repeat) return;
      engine.pressKey(event.code); engine.jump(); return;
    }
    engine.pressKey(event.code);
  });
  listen(target, 'keyup', event => engine.releaseKey(event.code));
  listen(target, 'blur', clear);
  const doc = root.nodeType === 9 ? root : root.ownerDocument;
  if (doc?.addEventListener) listen(doc, 'visibilitychange', () => { if (doc.hidden) clear(); });
  for (const button of buttons) {
    const key = button.dataset.move;
    const start = event => {
      if (button.disabled || pressedPointers.has(button) || (checkPointerEnabled && !isEnabled())) return;
      event.preventDefault(); pressedPointers.set(button, event.pointerId); engine.pressKey(key); button.classList.add('pressed');
      try { button.setPointerCapture?.(event.pointerId); } catch {}
    };
    const stop = event => {
      if (!pressedPointers.has(button) || (event.pointerId != null && pressedPointers.get(button) !== event.pointerId)) return;
      pressedPointers.delete(button);engine.releaseKey(key);button.classList.remove('pressed');
    };
    listen(button, 'pointerdown', start);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(button, type, stop);
  }
  return Object.freeze({
    clear,
    dispose() {
      if (disposed) return false;
      clear();
      disposed = true;
      for (const release of releases.reverse()) release();
      return true;
    },
    get disposed() { return disposed; },
  });
}
