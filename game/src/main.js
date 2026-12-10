// Boot and the one loop: one keypress is one turn, enemies answer, and the
// renderer paints what is there. Screens: title, play, paused, help, game over,
// win. ?seed=N fixes the mountain. ?shot=start|play|encounter|end (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.

import { BEST_KEY } from './config.js';
import { createRandom } from './random.js';
import { createWorld, act, resetWorld, EVENT_HIT, EVENT_OVER, EVENT_WIN, EVENT_QUEST, EVENT_CLUE, EVENT_PICKUP } from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_HELP, ACTION_MUTE, ACTION_RANDOM, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_HELP, SCREEN_WIN } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, { best: scene.best, seedText: world.state.seedText, typedSeed: '' });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let aiming = null; // 'flare' | 'stone': waiting on a direction key
  let typedSeed = '';

  function announce(message) {
    status.textContent = message;
  }

  function ui() {
    return { best, seedText: world.state.seedText, typedSeed: typedSeed || input.peekSeed() };
  }

  function startGame(newSeed) {
    const s = newSeed ?? world.seed;
    const fresh = createWorld(s);
    world.state = fresh.state;
    world.seed = s;
    screen = SCREEN_PLAY;
    aiming = null;
    announce(`Playing. ${world.state.quest.label}. Find the hermit — he knows the way.`);
  }

  function endGame(won) {
    screen = won ? SCREEN_WIN : SCREEN_OVER;
    if (world.state.turn > best) {
      best = world.state.turn;
      saveBest(best);
    }
    announce(won ? `Quest complete in ${world.state.turn} turns.` : `You died after ${world.state.turn} turns. Seed ${world.state.seedText}.`);
    if (won) audio.win();
    else audio.over();
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (actions & ACTION_RANDOM) {
      typedSeed = String(Math.floor(Math.random() * 4294967296));
    }
    if (actions & ACTION_HELP && screen === SCREEN_PLAY) {
      screen = SCREEN_HELP;
      announce('Help. Press question mark or P to return.');
      return;
    }
    if (screen === SCREEN_TITLE) {
      const typed = input.takeSeed();
      if (typed) typedSeed = typed;
      if (actions & ACTION_CONFIRM) {
        const s = typedSeed ? Number.parseInt(typedSeed, 10) : world.seed;
        startGame(Number.isInteger(s) ? s : world.seed);
        typedSeed = '';
      }
      return;
    }
    if (screen === SCREEN_OVER || screen === SCREEN_WIN) {
      if (actions & ACTION_CONFIRM) {
        screen = SCREEN_TITLE;
        announce('When the Mountain Calls. Press Enter to climb.');
      }
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) { screen = SCREEN_PAUSED; announce('Paused.'); }
      else if (screen === SCREEN_PAUSED) { screen = SCREEN_PLAY; announce('Playing.'); }
      else if (screen === SCREEN_HELP) { screen = SCREEN_PLAY; announce('Playing.'); }
      return;
    }
    if (actions & ACTION_CONFIRM && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function playTurn(action) {
    const events = act(world, action);
    if (events & EVENT_HIT) audio.hit();
    else if (events & EVENT_PICKUP) audio.pickup();
    else if (events & EVENT_CLUE) audio.clue();
    else if (events & EVENT_QUEST) audio.quest();
    else audio.move();
    if (events & EVENT_WIN) endGame(true);
    else if (events & EVENT_OVER) endGame(false);
  }

  function frame() {
    requestAnimationFrame(frame);
    handleActions();
    if (screen !== SCREEN_PLAY) {
      renderer.draw(world.state, screen, ui());
      return;
    }
    // One queued action per frame is one turn.
    let action = input.take();
    if (action && action.type === 'aim') {
      aiming = action.kind;
      action = null;
    } else if (action && aiming) {
      if (action.type === 'move') {
        playTurn({ type: 'throw', kind: aiming, dx: action.dx, dy: action.dy });
        aiming = null;
      }
      action = null;
    } else if (action && action.type === 'move' && aiming) {
      action = null;
    }
    if (action) playTurn(action);
    renderer.draw(world.state, screen, ui());
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('When the Mountain Calls. Press Enter to climb.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
