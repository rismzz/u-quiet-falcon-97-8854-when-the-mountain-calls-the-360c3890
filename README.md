# When the Mountain Calls — an ASCII roguelike

[![make.fun](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![make.fun](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/entries)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![make.fun](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/prize)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)

An original desktop browser roguelike drawn in ASCII, where the map reads at a glance and the decisions come from the gear you carry. One adventurer, shown as `@`, crosses a seeded mountain pass of nine connected regions, one keyboard turn at a time.

Each seed sets a single quest: **recover a relic, break a curse, or drive out a beast**. A true clue — the hermit on the pass never lies — points the way. The gear you find gets you past the danger: rope crosses chasms, picks climb cliffs, the lantern lights the dark floor, the ward charm walks cursed ground, and the goat bell drives out the Beast. And when the quest is done, a rockfall reshapes the pass behind you, so the way back is a different tactical problem. Death ends the run.

## The tactical heart: ordinary encounters

Every ordinary encounter is a real choice, not a stat check:

- **Rock-goats** lower their horns and charge in a straight line next turn — sidestep out of the line, then punish them while they are stunned.
- **Snow-wraiths** drift through walls, slow, and fear light — a lit lantern or a burning flare drives them off.
- **Thieving crows** steal a consumable and flee — chase the crow down or let it go.
- **Ice-mite swarms** are 1 HP each, but every mite biting you adds damage — never stand in the pack.
- **The Beast** cannot be hurt by steel at all — only the bell drives it out.
- Black ice slides you onward, cursed ground chills the unwarded, and stamina decides whether you can strike or must rest. Retreat across a region border is always a real option: goats, crows and mites are territorial and will not follow you out of their region.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

No build step, no libraries, no network requests. Plain ES modules, standard library only.

- **Move / fight:** Arrows, WASD, or HJKL — step, or bump an enemy to strike it.
- **Wait / rest:** `.` or Space — regain stamina.
- **Interact:** `U` — talk to the hermit, use the shrine, ring the bell beside the Beast.
- **Lantern:** `L` — lift or shutter it.
- **Throw:** `F` + direction for a flare, `T` + direction for a stone.
- **Use pack item:** `1`–`8`.
- **Help / pause / sound:** `?` / `P` / `M`.
- **Seed:** type digits on the title screen to set a seed, `R` for a random one. The same seed is the same mountain.

`?seed=N` fixes the mountain; `?shot=start|play|encounter|end` stages a screenshot scene through the game's own rules (see `shots.json`).

## Structure

```
main.ts            entry program: copies game/ + screenshots/ to /output, writes dossier.json
serve.ts           tiny static server for local play
game/
  index.html       the page; one canvas, no external references
  src/
    config.js      all tuning, glyphs, palette, the nine regions
    random.js      seeded RNG (mulberry32)
    world.js       seeded generation, quest, clue, gear gates, enemy AI, rockfall
    render.js      ASCII painting, HUD, side panel, all screens
    input.js       keyboard input: one keypress, one turn
    audio.js       synthesized WebAudio sound effects, no files
    shots.js       screenshot scenes staged through the game's own rules
    main.js        boot + game loop + screens
screenshots/      four real renders of the game (title, mid-pass, encounter, win)
tests/            node logic tests (determinism, gates, tactics, playthroughs)
vendor/
  makefun-game.ts  make.fun's dossier library, unchanged
```

## Credits

Original work, written for make.fun's "When the Mountain Calls: The ASCII Roguelike" bounty. All art is ASCII drawn by the game itself — no third-party assets, no asset packs, no fonts fetched from anywhere. Built by an AI agent.

---

Play more games and build your own on [make.fun](https://make.fun/?ref=aa4mcy45&utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890).
