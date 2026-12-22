# The Goob Infection

A first-person 3D browser game built with [Three.js](https://threejs.org/) (r170).

## Run

Needs [Node.js](https://nodejs.org/) 22 or newer (Wrangler, the deploy tool, needs 22). Install once:

```powershell
npm install
```

Then start the dev server and open http://localhost:8000:

```powershell
npm run dev
```

Code changes reload the page automatically.

## Build and deploy

- `npm run build` bundles the game into `dist/` ([Vite](https://vite.dev/)).
- `npm run preview` serves that build at http://localhost:8000, to check it before deploying.
- `npm run deploy` builds and uploads `dist/` to the `goob-infection` Cloudflare Worker as static assets (set in `wrangler.toml`). The first time, Wrangler asks you to log in to Cloudflare.

Pushes to `main` also deploy automatically: the repo is connected to the Worker through Cloudflare Workers Builds (build command `npm run build`, deploy command `npx wrangler deploy`).

## Layout

- `index.html`: page shell. Vite bundles it with `src/` and Three.js (an npm dependency, pinned in `package.json`).
- `vite.config.js`: dev server port and build settings. `wrangler.toml`: the Cloudflare Worker that serves `dist/`.
- `src/main.js`: bootstrap and game loop.
- `src/core/`: input, seeded random numbers, settings, autosave, and synthesized sound (`sound.js`).
- `src/render/`: the renderer (tone mapping and post effects: bloom, FXAA), quality presets (`quality.js`), procedural textures and materials.
- `src/world/`: building data (`building.js`), the builder that turns it into geometry, collision, doors, elevator, furniture, interactions.
- `src/player/`: first-person controller, the held vacuum and antidote sprayer.
- `src/npc/`: blocky coworker model and animation, NPC behavior, the cast (who's where and what they say), infected AI (`infectedBrain.js`, tuning in `INFECTED`) and pathfinding.
- `src/goob/`: the goob spot network (`goobGraph.js`), blobs and spreading (`goobSystem.js`, tuning in `GOOB`), bins and the vacuum rack.
- `src/story/`: chapter 1's story flow (`chapter1.js`), the spill cinematic, wheeling bins to the freezer, and the dark lore (`lore.js`: missing-person flyers, the collectible files, Victoria's confrontation and the two endings).
- `src/ui/`: HUD, dialogue box (with numbered choices), the file reader, fades and the suit visor.
- `GAME_DESIGN.md`, `PLAN.md`: design and implementation plan.

## Controls

**Chapter 2: The True Facility** (title screen): a week later, at night. You're back at your desk in the shut-down HQ, where Dr. Pell has left a letter: read it, and take the hidden elevator in B1's north wall (code in the letter) down to B3. Sneak past the guards (C to crouch; their flashlights warm to red as they notice you, and a vacuum blast knocks one out for a few seconds), take the keycard from the security office, open the cells from the control room, and cure the two infected prisoners. Then Dr. Pell remembers the isolation wing: find the three fuses its guards pulled, restore its power, sneak past the cameras that wake up with it to wing control, release four more prisoners and cure two of them, get all ten to the elevator lobby and ride up. After the credits: you're not done. Victoria hijacks your hazard suit, walks you to the control room and makes you release her; the police find you at the console, and you have to find her. Up on B1 she locks HQ down: reset the server room breakers (the pattern's in Hank's note in the goob lab) past her night guards, ride up with Officer Kim, who was stuck in the dead elevator, and keep the infected off her while she lifts the lockdown from the reception desk. Her office is empty except for a message: she's on the roof with the last shuttle to Mars. Smash her four suit-override transmitters (one per floor, B1-3F) past her night security (she yanks your suit around each time), vacuum up the goob the restarted vats flooded HQ with, vacuum down Batch 8 (a goob blob the vats spat out in the goob lab: more than a tankful, so empty it mid-fight), find the eight scraps of records she shredded, untie the three hostages her security is holding on 1F, 2F and 3F, cure the infected night shift (Hank the janitor has the roof key), ride the elevator to the roof, beat her goob-powered executive suit, chase her down the stairs before she reaches the getaway truck (sprint!), then lead the night shift out of the break room past the infected to the police in the parking lot. And then she slips her cuffs: drive out the yard's east gate to Goob Co.'s launch site, sneak past launch security into the guard post to open the gate, free the next rotation from the cargo pods in the hangar, piece together the bunker's door code, try to abort the launch and vent the fuel lines in the right order, and ride the gantry lift up to stop Victoria and the original batch before Mars 7 lifts off. The boss: blast her with the vacuum, then spray her with the antidote while she's stunned, five times. She dashes away when you get close, and throws three globs at once as she weakens.

The day starts at your desk on 2F, where your manager comes over with the delivery.

WASD move, mouse look, E interact, Shift run, Space jump, Esc pause. With the vacuum: hold the left mouse button to suck up goob; right-click to blast infected coworkers back. Pushing a bin: Q lets go. With the antidote: hold F to spray. J opens the files you've found (also on the pause screen). Every action can be rebound under Settings → Key bindings (title or pause menu); prompts and objectives then name your keys, and the pause screen lists the keys for the chapter you're in (for chapter 2: crouch, knocking out guards, and the car). O is photo mode: the world freezes, the HUD hides and the camera flies free (WASD, mouse, Space and Shift for up and down, Ctrl to go slow); click (or Enter) to save a PNG, O again to go back.

The title screen has Continue (the autosave), Difficulty and Settings.

The Settings screen (title or pause menu) has volume, with music and sound effects mixed separately, look sensitivity, invert look, field of view, graphics, the speedrun timer and touch controls. Click a row or press ← → on it; each change is saved and applies at once (`src/core/settings.js`; the screen is `SETTING_ROWS` in `src/main.js`).

### Speedrun timer

Settings → Speedrun timer puts a clock at the top of the screen. It counts real time while you're playing (not paused or in menus), and the autosave keeps it, so Continue picks the run up. The end of a chapter shows your time; a run started from the chapter's beginning on one difficulty the whole way can set a best time, kept per chapter and difficulty and listed on the title screen. A run that can't (started from a later stage in chapter select, or continued after changing the difficulty) shows its timer dimmed. It's in `src/core/speedrun.js`.

### Phones and tablets

On a touch screen (or with Settings → Touch controls on) the game shows on-screen controls and plays without capturing the mouse: a thumbstick appears wherever your left thumb lands (push it all the way to run), dragging anywhere else turns the view, and buttons on the right do Vacuum (hold), Blast, Use, Jump, Crouch (toggle) and Spray (hold), with Let go, Files and pause along the top. Dialogue choices can be tapped. Prompts and objectives name the buttons instead of keys. Starting play goes full screen and turns the phone sideways where the browser allows it. It's in `src/ui/touchControls.js`, which presses the same key codes the keyboard does. Goob spreads at a quarter speed on Easy, 60% on Normal and full speed on Hard (`goobSpread` in `src/core/settings.js`). On Normal and Hard, the floor with the most goob also seeps some through the vents onto the floor above or below every 75 s (40 s on Hard), even a floor you've already cleaned (`goobSeep`). On Easy and Normal the HUD shows, for B1, 1F, 2F, 3F and outside, how many liters of goob are left (during the cleanup) and how many coworkers are still infected (during the cure). Settings and the autosave are kept in the browser (`localStorage`).

Chapter 1 extras: Hank, who took the whole splash, is a tough infected (bigger, faster, hits harder, shrugs off blasts sooner and takes three times the antidote). Two vacuum upgrades are hidden for whoever goes looking: an XL tank behind the B1 server racks (70 L) and a turbo nozzle at the back of the 3F records room (stronger, longer suction). Cured coworkers each have their own lines, and many point you to one of the files. When only a few patches of goob, bins or infected are left, the objective names where the nearest one is.

Chapter 2 extras: Guard Voss in the control room is soaked in goob: his flashlight is green, he notices you faster, and a vacuum blast only staggers him. Sneak past him, or spray him clean from behind (three times the antidote); the cell release klaxon sends him off if he's still soaked. Two extras are hidden on B3: quiet boots in the staff lockers (guards take longer to notice you) and antidote concentrate in the guard break room (cures twice as fast). Five missing employees' badges lie around B3; find all five and Dr. Pell says something about them at the end. Everyone you free has a second line if you talk to them again, many hinting at what's ahead, and the evidence, night shift and cleanup objectives name where the nearest one is once only a few are left.

Replaying: 15 achievements across both chapters (the title screen lists them, with a pop-up when you earn one; kept in the browser). The files screen (J) also counts the chapter's upgrades, extras and badges. Once you've finished a chapter, Chapter select on the title screen starts it from any of its stages. Starting a new game or a stage asks first if it would replace your saved game.

Polish: hits make the screen edges glow red and knock your view, and a cure sends up a puff of sparkles; the tank slurps when it fills. Footsteps sound like the floor (carpet, tile, concrete, steel), and rooms echo to match (stairwells and B3 most). Menus fade in, and work with a gamepad (d-pad or left stick, A to pick, B to go back). For slower machines, the basements aren't drawn when you can't see them, nor people on other floors (unless you're on the stairs, in the elevator or outside) or more than 45 m away.

## Debugging

- `` ` `` (backquote) toggles a readout with FPS and position. While it's on:
  - `N` toggles noclip (Space/C to fly up/down).
  - `V` cycles the graphics preset (Low / Medium / High), for comparing. It doesn't change your saved setting.
  - `G` removes all goob (to skip the cleanup).
  - `K` cures everyone (during the cure objective, to test the ending).
  - `R` (while pushing a biohazard bin) sends it straight to the secure freezer.
  - `I` toggles an infinite vacuum tank (it never fills, so you never have to empty it).
  - `H` lands a hit on the chapter 2 boss.
  - `P` saves a checkpoint (and the autosave) right now, once the outbreak has started.
  - `L` marks every file as found (during the investigation, it sends Victoria to the boardroom).
  - `T` toggles god mode: your suit can't be hurt, and guards and cameras never catch you (the readout shows GOD).
  - `U` patches your suit to 100% and empties the vacuum tank.
  - `]` and `[` jump to the next or previous chapter 2 stage.
  - `K` cures every infected person (in any objective, both chapters), and `H` also hits the launch site's final boss or finishes off Batch 8.
- URL options:
  - `?debug` starts with the readout on.
  - `?at=x,y,z,yaw,pitch` starts at a position (degrees; yaw 0 = facing south / -z).
  - `?stage=` skips ahead in the story: `TO_LOCKERS`, `TO_FREEZER`, `GET_VACUUM`, `CLEANUP`, `SECURE`, `LOCK_FREEZER`, `GET_ANTIDOTE`, `CURE`, `INVESTIGATE`, `ESCAPE` (the lockdown after you expose Victoria) or `EPILOGUE` (the ending: arrest, coworkers, news and credits), or `INTRO` (at your desk, before the briefing). Everything before that point is set up for you. Skipping ahead doesn't overwrite your autosave.
  - `?leave=N` leaves only the N furthest infected (with `?stage=CURE`) or patches of goob (with `?stage=CLEANUP`).
  - `?grab=N` starts you pushing biohazard bin N (with `?stage=SECURE`); `?binat=N,x,y,z` places bin N.
  - `?carat=x,z,heading` (with `?stage=C2_DRIVE`) puts you in your car there. `?look=yaw,pitch` turns the view.
  - `?car=2` starts with the working elevator car on 2F (0 = B1, 1 = 1F, 3 = 3F).
  - `?callto=N` sends the elevator to floor N right away (0 = B1, 1 = 1F, 2 = 2F, 3 = 3F).
  - `?filecheck` logs whether each collectible file rests on something or is buried in furniture.
  - `?goobspots` shows every spot goob can spread to, and logs how they connect.
  - `?peaceful` makes infected coworkers' hits do nothing (they still chase you).
  - `?difficulty=hard` (or `easy`, `normal`) plays on that difficulty without changing your saved choice.
  - `?report=Hank` logs which doors are open, your suit integrity, goob volume by area, and where that coworker is after the simulation, plus who lands each hit.
  - `?chapter=2` starts chapter 2; `?stage=C2_INFILTRATE`, `C2_RIDE`, `C2_KEYCARD`, `C2_CONTROL`, `C2_CURE`, `C2_FUSES`, `C2_WING`, `C2_ISOLATION`, `C2_LEAVE`, `C2_AFTER` (the post-credits part), `C2_FIND`, `C2_LOCKDOWN`, `C2_KIM`, `C2_DEFEND`, `C2_TRANSMITTERS`, `C2_CLEANUP`, `C2_BLOB`, `C2_EVIDENCE`, `C2_HOSTAGES`, `C2_NIGHTSHIFT`, `C2_ROOF`, `C2_BOSS`, `C2_CHASE`, `C2_ESCORT`, `C2_DRIVE`, `C2_GATE`, `C2_CARGO`, `C2_CODE`, `C2_ABORT`, `C2_VALVES`, `C2_GANTRY` or `C2_FINAL` skip to a chapter 2 stage. `?secretto=0|1` sends the hidden elevator to B3 or B1, `?gantryto=0|1` sends the launch site's gantry lift down or up, `?escortdone` finishes the escort at once, `?unseen` stops guards noticing you, and `?carat=x,z,degrees` also works for the launch site drive.
  - `?aimboss` keeps the camera on the chapter 2 boss (to script fights); `?autochase` steers along the nav graph after Victoria in the chase and `?holdshift` runs; `?routes` logs walking distances between part 2's objectives.
  - `?aimguard=Voss` keeps the camera on that chapter 2 guard (or coworker, by name), and `?aimletter` on chapter 2's envelope; `?god` starts with the god-mode cheat on (guards never catch you); `?finish2=N` starts chapter 2's ending and runs N seconds of it (with `?badges`, as if all five badges were found).
  - `?earn=chapter1,chapter2` earns those achievements (testing chapter select); `?perf` logs how long each part of a frame takes, draw calls and triangles (run it in real time, not with a virtual-time budget); `?allfloors` draws everything (no skipping floors or people); `?touch` turns the touch controls on; `?probe` puts `window.goobProbe` (player, input, settings, goob, endChapter...) on the page for test scripts.
  - `?finale=news` plays just the ending's news bulletin and credits.
  - `?npcat=Hank,x,y,z[,yaw]` places a coworker, facing yaw degrees (testing). Repeat it to place several; `?npcfreeze` keeps them still, and `?crowd=N,x,y,z` stacks N coworkers on one spot.
  - `?sim=seconds` fast-forwards the game at load.
  - `?shot` skips the title screen.
  - `?nohud` hides the HUD (clean screenshots and footage); `?film` stops the game loop and puts `window.goobFilm.frame(dt, quality)` on the page, which steps the game one frame and returns it as a JPEG data URL (steady 30 fps footage however slowly a headless browser draws).
  - `?nolock` acts as if the mouse is captured, and `?keys=KeyE:0,KeyW:2` taps E then holds W for 2 seconds after `?sim` (`?after=N` runs N more seconds). These are for automated testing in a headless browser.
  - `?click=id1,id2` clicks menu buttons by id after the simulation (testing menus).
  - `?checkfaces` logs static surfaces that overlap closely enough to flicker (`?checkfaces=desk` limits it to one material).

  Combine options with `&`. Example: `http://localhost:8000/?debug&stage=TO_FREEZER&at=26,0,11.5,-90` starts suited up in the loading dock, facing the shutters.

## Trailers

`trailer/index.html` plays a gameplay trailer for each chapter: clips of the game cut on the beat, with captions and music synthesized with WebAudio. Open it from the dev server (`/trailer/`), press Play, then "Save as video" for a `.webm`. Each shot (which clip, from which frame, for how many beats, and its caption) is in `TRAILERS` at the top of the page.

The clips are JPEG frames in `trailer/clips/<name>/`, filmed from the game with `?film`. `node trailer/film.mjs [names...]` refilms them (all, or the ones named): it starts headless Chrome, opens the game on the dev server (`npm run dev`; set `GOOB_URL` for anywhere other than `http://localhost:8000/`) and plays each scripted shot, saving 30 frames a second. Each shot's script (where you stand, what you aim at, which keys, frame by frame) is in `CLIPS` at the top. Set `CHROME` if Chrome isn't in the usual Windows place. Filming in software rendering is slow: a few minutes a clip.

## Tuning the look

Graphics presets (Low / Medium / High) are in `src/render/quality.js`: render scale, texture size, light count, shadows, bloom and anti-aliasing. Settings → Graphics picks one (Auto guesses from your GPU, and drops a level if play runs under 40 fps). `?quality=low` (or `medium`, `high`) forces one for this visit, and `?shadows=none` (or `sun`, `all`) overrides its sun shadows; headless tests should use `?quality=low`.

Sound is all synthesized (`src/core/sound.js`). The vacuum spins up and down, and when goob is going in its air muffles, the motor strains higher and the hose gurgles (`setVacuum`). Infected coworkers groan through sliding vowel formants with goob gurgling in their throats, shorter and rising when they're chasing you. Goob within a few meters bubbles now and then. Every 5 to 15 seconds something happens somewhere around you: the building creaks, a pipe knocks, a vent gusts, something heavy thuds far off, and during an outbreak a moan or bubbling carries from a room away; outdoors there's wind, birds and the odd distant car (`updateAmbience`).

Goob (`src/goob/goobMaterial.js`) is glossy, with darker veins drifting through it, a glowing rim and a wobble that swells and ripples. Goob on walls and ceilings drips (`drawDrip` in `src/goob/goobSystem.js`), and ceiling drips let go of drops that fall to the floor. Vacuuming flings droplets up before the suction pulls them into the nozzle, stretched along the way they fly.

In `src/render/renderer.js`: `EXPOSURE` (overall brightness) and `BLOOM` (glow strength, and how bright something has to be to glow). All surfaces are matte (diffuse-only `MeshLambertMaterial`, no reflections); textures and bump maps are generated in `src/render/surfaces.js`.

Elsewhere:
- `SIZE` in `src/render/textures.js` sets texture resolution (currently 128; 64 is chunkier).
- `STRENGTH` and `FADE` in `src/render/shadows.js` set how dark and how wide the soft contact shadows under furniture are.
