// Keyboard (and click-to-start) input: each keypress becomes one action or one
// turn. Directions support arrows, WASD and HJKL. Number keys use pack slots.

export const ACTION_CONFIRM = 1 << 0;
export const ACTION_PAUSE = 1 << 1;
export const ACTION_HELP = 1 << 2;
export const ACTION_MUTE = 1 << 3;
export const ACTION_RANDOM = 1 << 4;

const DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1], KeyK: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1], KeyJ: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], KeyH: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0], KeyL: [1, 0],
};

export function createInput(canvas) {
  const queue = [];
  let actions = 0;
  let typedSeed = '';

  function onKey(event) {
    if (event.repeat) return;
    const code = event.code;
    if (DIRS[code]) {
      queue.push({ type: 'move', dx: DIRS[code][0], dy: DIRS[code][1] });
      event.preventDefault();
      return;
    }
    switch (code) {
      case 'Period':
      case 'Space':
        queue.push({ type: 'wait' });
        event.preventDefault();
        break;
      case 'KeyU':
        queue.push({ type: 'interact' });
        break;
      case 'KeyF':
        queue.push({ type: 'aim', kind: 'flare' });
        break;
      case 'KeyT':
        queue.push({ type: 'aim', kind: 'stone' });
        break;
      case 'Enter':
      case 'NumpadEnter':
        actions |= ACTION_CONFIRM;
        break;
      case 'KeyP':
      case 'Escape':
        actions |= ACTION_PAUSE;
        break;
      case 'Slash':
        actions |= ACTION_HELP;
        break;
      case 'KeyM':
        actions |= ACTION_MUTE;
        break;
      case 'KeyR':
        actions |= ACTION_RANDOM;
        break;
      default:
        if (/^Digit[1-8]$/.test(code)) {
          queue.push({ type: 'use', slot: Number(code.slice(5)) - 1 });
        } else if (/^Digit[0-9]$/.test(code)) {
          typedSeed += code.slice(5);
          if (typedSeed.length > 9) typedSeed = typedSeed.slice(-9);
        }
        break;
    }
  }

  window.addEventListener('keydown', onKey);
  canvas.addEventListener('pointerdown', () => { actions |= ACTION_CONFIRM; });

  return {
    /** Drain the queued turn actions (at most one per frame is taken by the loop). */
    take() {
      return queue.shift() ?? null;
    },
    hasQueued() {
      return queue.length > 0;
    },
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
    takeSeed() {
      const s = typedSeed;
      typedSeed = '';
      return s;
    },
    peekSeed() {
      return typedSeed;
    },
  };
}
