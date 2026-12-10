// Paints the game on one canvas: the ASCII map, the side panel (seed, region,
// quest, clue, gear, legend), the message log and every screen. Nothing here
// changes the world; it only reads state.

import { FIELD, GLYPH, LAYOUT, PALETTE, REGIONS } from './config.js';
import { regionIndexAt, runSummary, visionRadius } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_HELP = 'help';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

const GLYPH_COLOR = {
  [GLYPH.wall]: PALETTE.wall,
  [GLYPH.floor]: PALETTE.floor,
  [GLYPH.pine]: PALETTE.pine,
  [GLYPH.rock]: PALETTE.rock,
  [GLYPH.water]: PALETTE.water,
  [GLYPH.ice]: PALETTE.ice,
  [GLYPH.chasm]: PALETTE.chasm,
  [GLYPH.cliff]: PALETTE.cliff,
  [GLYPH.cursed]: PALETTE.cursed,
  [GLYPH.tuft]: PALETTE.tuft,
  [GLYPH.dark]: PALETTE.dark,
  [GLYPH.player]: PALETTE.player,
  [GLYPH.trailhead]: PALETTE.trailhead,
  [GLYPH.goat]: PALETTE.goat,
  [GLYPH.wraith]: PALETTE.wraith,
  [GLYPH.crow]: PALETTE.crow,
  [GLYPH.mite]: PALETTE.mite,
  [GLYPH.beast]: PALETTE.beast,
  [GLYPH.hermit]: PALETTE.hermit,
  [GLYPH.shrine]: PALETTE.shrine,
  [GLYPH.relic]: PALETTE.relic,
  [GLYPH.rope]: PALETTE.item,
  [GLYPH.lantern]: PALETTE.item,
  [GLYPH.picks]: PALETTE.item,
  [GLYPH.charm]: PALETTE.item,
  [GLYPH.bell]: PALETTE.item,
  [GLYPH.ration]: PALETTE.item,
  [GLYPH.bandage]: PALETTE.item,
  [GLYPH.flare]: PALETTE.item,
  [GLYPH.stone]: PALETTE.item,
};

const LEGEND = [
  ['@', 'You, the climber'],
  ['#', 'Rock wall'],
  ['T', 'Pine (blocks)'],
  ['^', 'Rubble (blocks)'],
  ['~', 'Water (blocks)'],
  ['=', 'Black ice (slides!)'],
  [' ', 'Chasm — needs ROPE'],
  ['|', 'Cliff — needs PICKS'],
  ['d', 'Dark floor — needs LANTERN'],
  [':', 'Cursed ground (hurts)'],
  ['G', 'Rock-goat: charges in a line!'],
  ['W', 'Snow-wraith: drifts, fears light'],
  ['K', 'Crow: steals an item, flees'],
  ['m', 'Ice-mite: weak alone, deadly in packs'],
  ['B', 'The Beast: bell drives it out'],
  ['H', 'Hermit: the TRUE clue'],
  ['S', 'Shrine: bless or break curse'],
  ['O', 'The Sun Relic'],
  ['X', 'Trailhead: start & finish'],
];

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;

  function text(str, x, y, color, size = 15, bold = false, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = `${bold ? 'bold ' : ''}${size}px ${'"JetBrains Mono", "Cascadia Mono", Menlo, Consolas, monospace'}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function wrap(str, maxChars) {
    const words = str.split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > maxChars && line.length > 0) {
        lines.push(line);
        line = w;
      } else {
        line = (line + ' ' + w).trim();
      }
    }
    if (line.length > 0) lines.push(line);
    return lines;
  }

  function bar(x, y, w, frac, color, label) {
    ctx.fillStyle = '#222b3a';
    ctx.fillRect(x, y - 7, w, 14);
    ctx.fillStyle = color;
    ctx.fillRect(x, y - 7, Math.max(0, Math.round(w * Math.min(1, Math.max(0, frac)))), 14);
    text(label, x + w + 8, y, PALETTE.text, 13);
  }

  function drawMap(state) {
    const p = state.player;
    const radius = visionRadius(state);
    const px = LAYOUT.mapX;
    const py = LAYOUT.mapY;
    // Remember what has been seen.
    for (let y = 0; y < state.grid.length; y += 1) {
      for (let x = 0; x < state.grid[y].length; x += 1) {
        if (Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= radius) {
          state.explored.add(`${x},${y}`);
        }
      }
    }
    // Terrain.
    for (let y = 0; y < state.grid.length; y += 1) {
      for (let x = 0; x < state.grid[y].length; x += 1) {
        const key = `${x},${y}`;
        const seen = Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) <= radius;
        const cx = px + x * LAYOUT.cellW + LAYOUT.cellW / 2;
        const cy = py + y * LAYOUT.cellH + LAYOUT.cellH / 2;
        if (!seen && !state.explored.has(key)) {
          ctx.fillStyle = '#05070a';
          ctx.fillRect(px + x * LAYOUT.cellW, py + y * LAYOUT.cellH, LAYOUT.cellW, LAYOUT.cellH);
          continue;
        }
        const glyph = state.grid[y][x];
        const color = GLYPH_COLOR[glyph] ?? PALETTE.floor;
        if (state.flareLight && Math.max(Math.abs(x - state.flareLight.x), Math.abs(y - state.flareLight.y)) <= state.flareLight.r) {
          ctx.fillStyle = '#2a2113';
          ctx.fillRect(px + x * LAYOUT.cellW, py + y * LAYOUT.cellH, LAYOUT.cellW, LAYOUT.cellH);
        }
        // Explored ground stays readable, just dimmer than what you see now.
        text(glyph, cx, cy, seen ? color : PALETTE.dim, 16, glyph === GLYPH.player, 'center');
      }
    }
    // Trailhead marker.
    const tx = px + state.trailhead.x * LAYOUT.cellW + LAYOUT.cellW / 2;
    const ty = py + state.trailhead.y * LAYOUT.cellH + LAYOUT.cellH / 2;
    text(GLYPH.trailhead, tx, ty, PALETTE.trailhead, 16, true, 'center');
    // Shrine.
    const sx = px + state.shrine.x * LAYOUT.cellW + LAYOUT.cellW / 2;
    const sy = py + state.shrine.y * LAYOUT.cellH + LAYOUT.cellH / 2;
    text(GLYPH.shrine, sx, sy, PALETTE.shrine, 16, true, 'center');
    // Ground items.
    for (const item of state.items) {
      if (Math.max(Math.abs(item.x - p.x), Math.abs(item.y - p.y)) > radius) continue;
      text(item.glyph, px + item.x * LAYOUT.cellW + LAYOUT.cellW / 2, py + item.y * LAYOUT.cellH + LAYOUT.cellH / 2,
        PALETTE.item, 16, true, 'center');
    }
    // Enemies (hidden in the dark without light: wraiths in dark regions stay unseen).
    for (const e of state.enemies) {
      const d = Math.max(Math.abs(e.x - p.x), Math.abs(e.y - p.y));
      if (d > radius) continue;
      const glyph = e.kind === 'hermit' ? GLYPH.hermit : e.kind === 'beast' ? GLYPH.beast : GLYPH[e.kind];
      let color = GLYPH_COLOR[glyph] ?? PALETTE.text;
      if (e.kind === 'goat' && e.state === 'aim') color = PALETTE.danger;
      text(glyph, px + e.x * LAYOUT.cellW + LAYOUT.cellW / 2, py + e.y * LAYOUT.cellH + LAYOUT.cellH / 2,
        color, 16, true, 'center');
      if (e.kind === 'goat' && e.state === 'aim') {
        text('!', px + e.x * LAYOUT.cellW + LAYOUT.cellW / 2, py + (e.y - 1) * LAYOUT.cellH + LAYOUT.cellH / 2,
          PALETTE.danger, 16, true, 'center');
      }
    }
    // The player, on top of everything.
    text(GLYPH.player, px + p.x * LAYOUT.cellW + LAYOUT.cellW / 2, py + p.y * LAYOUT.cellH + LAYOUT.cellH / 2,
      PALETTE.player, 17, true, 'center');
  }

  function drawPanel(state) {
    const x = LAYOUT.panelX;
    const w = LAYOUT.panelW;
    let y = 60;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(x - 12, 44, w + 12, FIELD.height - 52);
    ctx.strokeStyle = PALETTE.panelLine;
    ctx.strokeRect(x - 12, 44, w + 12, FIELD.height - 52);

    text('WHEN THE MOUNTAIN CALLS', x, y, PALETTE.accent, 16, true); y += 24;
    const region = regionIndexAt(state.player.x, state.player.y);
    text(`Seed ${state.seedText}   Turn ${state.turn}`, x, y, PALETTE.muted, 13); y += 22;
    text(`Region ${region + 1}/9 — ${REGIONS[region].name}`, x, y, PALETTE.text, 14, true); y += 18;
    text(REGIONS[region].flavour, x, y, PALETTE.muted, 12); y += 26;

    text('QUEST', x, y, PALETTE.accent, 12, true); y += 18;
    for (const line of wrap(`${state.quest.label}${state.quest.done ? ' — DONE! Return to the trailhead (X).' : ` — target: region ${state.quest.targetRegion + 1}, ${REGIONS[state.quest.targetRegion].name}`}`, 34)) {
      text(line, x, y, state.quest.done ? PALETTE.good : PALETTE.text, 13); y += 17;
    }
    y += 8;
    text('CLUE', x, y, PALETTE.accent, 12, true); y += 18;
    if (state.clue.found) {
      for (const line of wrap(state.clue.text, 34)) { text(line, x, y, PALETTE.good, 12); y += 16; }
    } else {
      text('Not yet found.', x, y, PALETTE.muted, 13); y += 17;
      text(`Find the hermit (H) in ${REGIONS[state.clue.region].name},`, x, y, PALETTE.muted, 12); y += 16;
      text(`region ${state.clue.region + 1}. His clue is true.`, x, y, PALETTE.muted, 12); y += 16;
    }
    y += 8;
    text(`PACK (${state.inv.length}/${8})`, x, y, PALETTE.accent, 12, true); y += 18;
    if (state.inv.length === 0) { text('Empty. Gear is found on the ground.', x, y, PALETTE.muted, 12); y += 17; }
    state.inv.forEach((item, i) => {
      text(`${i + 1} ${item.glyph} ${item.name}`, x, y, PALETTE.text, 13);
      y += 17;
    });
    y += 6;
    bar(x, y, 150, state.player.hp / state.player.maxHp, state.player.hp <= 6 ? PALETTE.danger : PALETTE.good, `HP ${state.player.hp}/${state.player.maxHp}`); y += 22;
    bar(x, y, 150, state.player.stamina / state.player.maxStamina, PALETTE.cold, `Stamina ${state.player.stamina}/${state.player.maxStamina}`); y += 26;

    text('LEGEND', x, y, PALETTE.accent, 12, true); y += 16;
    for (const [glyph, meaning] of LEGEND) {
      text(glyph, x + 6, y, GLYPH_COLOR[glyph] ?? PALETTE.text, 13, true, 'center');
      text(meaning, x + 20, y, PALETTE.muted, 11);
      y += 15;
      if (y > 690) break;
    }
  }

  function drawLog(state) {
    let y = LAYOUT.logY;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(LAYOUT.mapX, y - 14, 57 * LAYOUT.cellW, 84);
    ctx.strokeStyle = PALETTE.panelLine;
    ctx.strokeRect(LAYOUT.mapX, y - 14, 57 * LAYOUT.cellW, 84);
    state.log.slice(0, 3).forEach((line, i) => {
      text(line, LAYOUT.mapX + 10, y + i * 20, i === 0 ? PALETTE.text : PALETTE.muted, 13);
    });
  }

  function drawHud(state) {
    text('WHEN THE MOUNTAIN CALLS  —  an ASCII roguelike', 12, 22, PALETTE.accent, 16, true);
    text('Arrows/WASD move · . wait · U interact · L lantern · F/T throw · 1-8 use · ? help · P pause', 12, 42, PALETTE.muted, 12);
    if (state.changed) text('THE PASS HAS CHANGED!', 880, 22, PALETTE.danger, 13, true);
  }

  function drawTitle(state, ui) {
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    const art = [
      '                  /\\',
      '                 /  \\        /\\',
      '                /    \\      /  \\      /\\',
      '               /  @   \\    /    \\    /  \\',
      '              /________\\  /______\\  /____\\',
      '         ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~',
    ];
    let y = 150;
    for (const line of art) {
      text(line, FIELD.width / 2, y, PALETTE.cold, 22, true, 'center');
      y += 26;
    }
    y += 30;
    text('WHEN THE MOUNTAIN CALLS', FIELD.width / 2, y, PALETTE.accent, 34, true, 'center'); y += 44;
    text('An ASCII roguelike  ·  nine regions  ·  one quest  ·  death ends the run', FIELD.width / 2, y, PALETTE.text, 15, false, 'center'); y += 40;
    text(`Seed: ${ui.typedSeed || ui.seedText}  (type digits to set a seed, R for random)`, FIELD.width / 2, y, PALETTE.muted, 14, false, 'center'); y += 30;
    text('Press ENTER to climb', FIELD.width / 2, y, PALETTE.good, 18, true, 'center'); y += 40;
    text('Arrows / WASD — move & fight   ·   . — wait & rest   ·   U — talk / shrine / bell', FIELD.width / 2, y, PALETTE.muted, 13, false, 'center'); y += 22;
    text('L — lantern   ·   F / T + direction — throw flare / stone   ·   1-8 — use pack item   ·   ? — help', FIELD.width / 2, y, PALETTE.muted, 13, false, 'center'); y += 22;
    text('Gear opens the way: rope crosses chasms, picks climb cliffs, the lantern lights the dark.', FIELD.width / 2, y, PALETTE.muted, 13, false, 'center'); y += 22;
    text('The hermit on the pass tells the truth. The pass changes behind you. Come home alive.', FIELD.width / 2, y, PALETTE.muted, 13, false, 'center'); y += 50;
    if (ui.best > 0) text(`Best run: ${ui.best} turns survived`, FIELD.width / 2, y, PALETTE.accent, 13, false, 'center');
    text('Original work — all art is ASCII drawn by the game itself; no third-party assets. Built by an AI agent for make.fun.', FIELD.width / 2, FIELD.height - 24, PALETTE.dim, 11, false, 'center');
  }

  function drawOverlay(title, lines, color) {
    ctx.fillStyle = 'rgba(5, 7, 10, 0.82)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    const w = 760;
    const h = 120 + lines.length * 24;
    const x = (FIELD.width - w) / 2;
    const y = (FIELD.height - h) / 2;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.lineWidth = 1;
    text(title, FIELD.width / 2, y + 40, color, 26, true, 'center');
    lines.forEach((line, i) => {
      text(line, FIELD.width / 2, y + 84 + i * 24, PALETTE.text, 15, false, 'center');
    });
  }

  function drawHelp() {
    const lines = [
      'MOVE  Arrows / WASD (or HJKL) — step, or bump an enemy to strike it.',
      'WAIT  . or Space — rest, regain 4 stamina. Stamina also comes back 1 a turn.',
      'FIGHT  Bump to strike (3 dmg, costs 2 stamina). Stones (T + dir) hit at range 4.',
      'GOATS  A goat that lowers its horns will charge next turn — SIDESTEP out of its line!',
      'WRAITHS  Drift through walls, slow, and fear light — lantern or flare drives them off.',
      'CROWS  Steal a consumable and flee. Kill the crow to get it back.',
      'MITES  1 HP each, but every mite biting you adds +1 damage. Never stand in a pack.',
      'THE BEAST  Steel cannot hurt it. Ring the goat bell (U) beside it to drive it out.',
      'GEAR  Rope crosses chasms, picks climb cliffs, lantern lights dark floor,',
      '      charm wards cursed ground. The hermit’s clue is always true.',
      'THE RETURN  When the quest is done, a rockfall reshapes the pass — old',
      '      routes seal, a new gap opens, enemies shift. Get back to the trailhead (X).',
      'KEYS  U interact · L lantern · F flare + dir · T stone + dir · 1-8 use item',
      '      P pause · ? help · M sound on/off · Enter restart after the run ends.',
    ];
    drawOverlay('HOW TO CLIMB', lines, PALETTE.accent);
  }

  function drawEnd(state, won) {
    const s = runSummary(state);
    const lines = [
      `${s.outcome}`,
      `Seed ${s.seed}  ·  ${s.quest}  ·  ${s.turns} turns  ·  ${s.kills} foes slain  ·  ${s.itemsFound} finds`,
      won ? 'The mountain lets you go. The village will sing of this climb.' : 'The mountain keeps you. The pass waits for the next climber.',
      'Press ENTER to climb again with a new seed.',
    ];
    drawOverlay(won ? 'YOU CAME HOME' : 'THE MOUNTAIN KEEPS YOU', lines, won ? PALETTE.good : PALETTE.danger);
  }

  function draw(state, screen, ui) {
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    if (screen === SCREEN_TITLE) {
      drawTitle(state, ui);
      return;
    }
    drawHud(state);
    drawMap(state);
    drawPanel(state);
    drawLog(state);
    if (screen === SCREEN_PAUSED) drawOverlay('PAUSED', ['The mountain waits.', 'Press P or Enter to keep climbing.'], PALETTE.muted);
    else if (screen === SCREEN_HELP) drawHelp();
    else if (screen === SCREEN_OVER) drawEnd(state, false);
    else if (screen === SCREEN_WIN) drawEnd(state, true);
  }

  return { draw };
}
