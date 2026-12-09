# /mars-ask: how the page is put together

The MARS FAQ assistant at `/mars-ask` opens with a 14-second WebGL film and ends on a terminal whose screen holds the chat. The look is the Bureau: MARS imagined as a 1970s space bureau designed in 1962, in moulded mustard plastic, tangerine lacquer, tungsten light and board-marked concrete, set in Michroma and IBM Plex Mono. The chat never depends on the film: if WebGL is missing or fails, the same chat appears over a flat poster of the same dusk.

The look is specified in `art-direction.md` (the brief for the second pass, December 2026). The module layout, interfaces, events and budgets are in `intro-design.md`, except where `art-direction.md` overrides it. This note is the short version for whoever changes it next.

## The film, shot by shot

| Time (s) | Shot | What we see |
|---|---|---|
| 0 to 1.7 | black | A title card on true black in the 2.39:1 letterbox: the Bureau roundel, `CAMBRIDGE AI SAFETY HUB`, a hairline, `BUREAU OF MENTORED RESEARCH`. |
| 1.7 to 3.9 | flyby | A locked-off camera on the axis to Mars, a warm point dead centre. The craft (M-6, the Bureau motor pool's Mars car) drifts in from the right, turns through broadside in the middle of the frame, then fires its jets and pulls away below the planet. |
| 3.9 to 6.3 | approach | Mars grows dead centre with Great Britain on it. Supers in the lower bar: `DESTINATION: MARS`, then `SECTOR: SOUTH-EAST`. |
| 6.3 to 8.0 | descent | The camera tips down over the south-east of the island and the entry dust closes over the cut. |
| 8.0 to 9.8 | touchdown | A locked-off wide through the arch of a concrete skyway: the craft comes down on its jets in front of the Radcliffe Camera and the low sun. |
| 9.8 to 13.4 | egress and walk | One push on the axis: over the craft's nose, a held beat on the Oxford skyline with `OXFORD, MARS` in the lower bar, then the long push into the terminal. Its CRT warms up (a line, a bloom, the raster) and the letterbox opens. |
| 13.4 to 14.0 | dock | The camera is still. The chat fades in over the 3D screen, which is the same rectangle in the same colour. |
| after | idle | The scene stays behind the chat: dust drifting, the mast's lamp beating slowly, the pilot lamp reacting to the conversation. |

## The pieces

- `mars-ask.html` is the page shell: the fonts (IBM Plex Mono 400, 400 italic, 500, 600 and Michroma from Google Fonts, the two regular weights preloaded), the terminal's CSS, the letterbox's CSS, an import map that points `three` at the vendored file, `#scene`, `#frame` (the letterbox and supers), `#terminal` and the Skip button.
- `mars-ask/main.js` starts the chat first, then the 3D director. Anything that goes wrong with the 3D falls back to the flat chat.
- `mars-ask/terminal/` is the chat on the CRT: the password gate (which checks the password with the server before opening the chat), questions and answers, the six-question limit, the "This didn't answer my question" form. It talks to `/api/faq/chat` and `/api/faq/flag` in `worker/index.js`. Answers are untrusted text and are built by `format.js` from text nodes only. `diffuse.js` is the reveal of a streamed answer, built line by line in the same shape `format.js` produces so the swap moves nothing.
- `mars-ask/core/` runs the film and holds the shared look:
  - `director.js` owns the one renderer and camera, plays the shots, handles Skip, context loss and slow loading, and at the end holds the camera where the 3D screen sits exactly behind the chat panel (`fit.js`).
  - `timeline.js` holds every time in the film: the shots, the dust curve, the supers, the letterbox and the lift of the blacks.
  - `palette.js` holds every colour. `materials.js` is the shared material set (plastic, lacquer, enamel, chrome, rubber, glass, concrete, phosphor). `environment.js` builds the reflection maps (`studio` in space, `dusk` on the surface). `lights.js` is the warm key, teal fill and tangerine bounce, with soft shadows on the high tier.
  - `pass.js` is the grade, drawn as a final screen pass: filmic tone, blacks lifted to walnut, halation, grain, vignette and the entry dust. `frame.js` and `frame.css` are the letterbox and the supers.
- `mars-ask/scenes/space.js` (and `space/`: the planet, the island mask, stars and effects) is the film up to the dust cut at 8 s. `mars-ask/scenes/surface.js` (and `surface/`: layout, sky, terrain, Oxford in concrete, the skyway, rocks, dust) is everything after it, including the calm scene behind the chat.
- `mars-ask/props/rover.js` builds the craft and `props/terminal3d.js` (with `terminal3d/`) the terminal, both from code. `mars-ask/data/gb-outline.js` is the coastline. `mars-ask/vendor/` is three.js r187 and its `RoundedBoxGeometry` add-on (MIT, licence beside it). There is no build step.

## Preview it locally

Run `bash tools/faq-bot/dev.sh` from the repository root and open http://localhost:8787/mars-ask. The chat answers from a fake model, so it costs nothing. Test passwords: `mentor-pass-1` and `fellow-pass-1`. Adding `#p=mentor-pass-1` to the address signs in straight away.

Useful address flags:

- `?intro=1` plays the film even if you have already seen it in this browser. `?intro=0` goes straight to the chat with the scene behind it.
- `?t=8.5` starts the film at 8.5 s (use it with `?intro=1`).
- `?tier=high` or `?tier=low` forces a quality tier. Software WebGL (headless browsers) otherwise always gets the low tier, so judge the look with `?tier=high`.
- `?clock=manual` is for capture scripts: the film only advances when `window.__marsDirector.advance(seconds)` is called, in steps of 1/30 s (`&clockstep=0.1` for coarser, faster steps), and `window.__marsDirector.pending()` says how much is still queued. Slow software rendering then shows exactly the frames a real GPU would.

The film plays once per browser (`localStorage['mars-ask-intro-seen']`, set as soon as it starts, so a reload in the middle does not start it again). To see it again, use `?intro=1` or clear the site's data. The password is kept per tab (`sessionStorage`), so a new tab opened without the `#p=` link asks for it again. The gate checks a password by sending an empty question to `/api/faq/chat`: the server checks the password before it reads the question, so a right password comes back as a 400 "message is empty" and a wrong one as a 401, without the model being called. The browser console shows that 400 as a failed request on every visit by link: it is expected. A question containing `FAIL500` or `REFUSE` makes the fake model fail on purpose. The fake backend allows 10 questions a minute: a "too many requests" message after that is expected.

## Change the timings

All times live in `mars-ask/core/timeline.js`: the shot list (`SHOTS`), the dust curve that hides the cut (`hazeAt`), the fade of the grain and vignette (`overlayAt`), the supers (`SUPERS`), the letterbox opening (`barsAt`) and the lift of the blacks after the title (`liftAt`). The scenes move the camera by fraction of each shot, so lengthening or shortening a shot stretches its motion, and SPACE reads the title card's end from `SUPERS`. Some things are tied to fixed seconds and must move with the shots:

- the dust must be solid across the cut from `descent` to `touchdown`.
- SURFACE's touchdown happens 1.3 s into its shot (`LAND_AT`), the push runs from 9.8 to 13.22 s (`PUSH_START`, `PUSH_END`), the beat on the skyline is `HOLD` (a fraction of the push), and the screen starts to power on 1.2 s into the walk (`POWER_ON`), all in `scenes/surface.js`.
- the `OXFORD, MARS` super is timed to that beat.

After any change, watch the whole film with `?intro=1&tier=high`.

## Turn the film off

To keep the scene behind the chat but never play the film, change one line in `mars-ask/main.js`:

```js
const playIntro = false;
```

To remove the 3D altogether and keep only the flat chat, delete the `import('./core/director.js')` block in `main.js` and call `flat('the film is turned off')` instead. The chat works the same either way.

## Things to know

- Skip intro, Escape, Enter, Space or simply starting to type skips the film. A typed letter lands in the question box.
- **The hand-off.** The terminal's screen colour lives in two places that must agree: `screen` in `core/palette.js` (= `ink`, `#17100b`) and `--screen` in `terminal/terminal.css`. The 3D glass is unlit and passes its colour through `ungrade()` so that it lands on screen as exactly that colour after the grade. The corners must agree too: the 3D glass has a radius of 3% of its width (`SCREEN_CORNER` in `props/terminal3d.js`) and `--radius` in `terminal.css` is 3% of the panel's width.
- **The dock.** The camera at the end is fitted to the chat panel's box (`core/fit.js`). It looks square at the glass, so the terminal's lean decides where the horizon falls behind the chat: `aim()` in `scenes/surface.js` stands the terminal more upright on laptops (so the Radcliffe Camera stands whole left of the panel) and leans it back on tall phones (so the skyline stands in the strip of sky above it), and turns it on landscape screens so the Camera lands beside the panel. Tall screens also get a wider dock lens (`dockFov` in `fit.js`, 35 degrees up to 45). If the panel's size or position changes in `terminal.css`, retune `aim()`.
- Visitors who ask for reduced motion never see the film. They get the chat at once over a still scene, which only redraws when something changes.
- Slow devices are dropped to the low tier automatically (no bloom, no shadow maps, fewer particles, while the grade, grain and vignette stay). If the scenes are not built within 2.5 s, the visitor gets the chat at once and the scene joins behind it.
- The Content-Security-Policy in `_headers` allows scripts only from this site and fonts only from Google Fonts, so nothing can be loaded from a CDN. A new library must be a single file under `mars-ask/vendor/` with its licence.
- To check the look, use a headless browser with software WebGL (see section 7 of `intro-design.md`), force `?tier=high`, use `?clock=manual`, and look at screenshots taken at film times.

## Added on the night of 7 December 2026

- **The world's story** is in `world-bible.md`: what happened in this world, the tone, and the
  exact wording of every sign and easter egg. Read it before adding or rewording anything.
- **Blender models.** The craft (and the fleet and street furniture) are modelled in Blender by
  scripts in `tools/faq-bot/models/<name>/` (each has a README and rebuilds its `.glb` with one
  command) and exported to `mars-ask/models/`. `mars-ask/props/models.js` loads them and gives
  each named surface one of the shared materials from `core/materials.js`. `props/rover.js`
  still builds the craft from code first and swaps the Blender model in when it has arrived, so
  a slow connection or a missing file leaves a working film.
- **Set dressing.** `scenes/surface/dressing.js` places the signs, street furniture and
  vehicles. The few signs the film passes load at once. The rest load one at a time after the
  chat is in use, and fewer on phones. To move something, change its line there (x, z, turn).
- **Sound.** `core/audio.js` plays the files in `mars-ask/audio/`, which are generated by
  `tools/faq-bot/audio/generate.py` from text prompts (the prompts are the sound design). Sound
  is off until the visitor presses the Sound button, and nothing is downloaded before that.
  `main.js` starts the film's cues and the terminal's events drive the rest.
- **Screen furniture.** The three self-test lines at power-on and the property line at the foot
  of the screen are in `terminal/terminal.js` (`boot()` and the `.tag` element). They are
  decoration, hidden from screen readers, and never part of an answer.
- **What to do next** is in `NEXT.md`.

## Added on the night of 8 to 9 December 2026

The film is no longer 14 seconds: it runs on a story clock in real seconds and comes in three cuts. The shot list above is out of date. See `core/timeline.js` for the current one.

Every choice below sits behind a URL flag so that options can be compared on the live page. The first value listed is today's default. The review page (`python3 tools/faq-bot/review/serve.py`, then http://localhost:8790) shows each one with labelled pictures and records which is chosen. Once a choice is made, make it the default in the file named and delete the flag if nobody needs it.

| Flag | Values | What it changes | Where |
|---|---|---|---|
| `cut` | `standard`, `brisk`, `long` | Film length: 43 s, 26 s, 51 s | `core/timeline.js` |
| `isles` | `b`, `a`, `c` | How clearly the British Isles show on the planet | `scenes/space/planet.js` |
| `time` | `auto`, `day`, `dusk`, `night` | Time of day. `auto` follows the visitor's clock | `scenes/surface/daynight.js` |
| `ground` | `a`, `b`, `c` | Ground palette: rust, butterscotch, pale tan | `scenes/surface/sky.js` (one table) |
| `air` | `a`, `b`, `c` | Weather: dust devils, dust front, ice cirrus | `scenes/surface/atmosphere.js` |
| `sand` | `a`, `b` | Steady wind or gust fronts | `scenes/surface/sand.js` |
| `wear` | `1`, `0`, `2` | How worn objects are | `core/materials.js` |
| `desk` | `a`, `b`, `c` | Resting view: centred, off-centre, step back | `core/fit.js`, `core/director.js` |
| `look` | `a`, `b` | Free head turning, or a telescope with fixed stops | `core/lookaround.js` |
| `optic` | `a`, `b`, `c` | Binocular mask, single brass field, no mask | `core/lookaround.js` |
| `terminal` | (none), `a`, `b` | Coded cabinet or one of two Blender cabinets | `props/terminal3d/model.js` |
| `type` | `a` to `j` | Terminal type set (Alt+T cycles) | `terminal/type.js` |
| `sky` | (see file) | Which sky life flies: shoggoth, drones, both | `scenes/surface/skylife.js` |
| `shog` | `a`, `b`, `c` | Which flying creature: coded, filing-cabinet hermit, dirigible | `scenes/surface/skylife.js` |
| `finale` | `a`, `b`, `c`, `d`, `0` | Ending as questions run out: brownout, evacuation, creature, counter | `terminal/finale.js`, `scenes/surface/finale.js` |
| `finale-stage` | `1` to `4` | Test only: jump to a stage of the ending | same |
| `dc` | `a`, `b`, `0` | Datacentre behind the visitor: campus, block, none | `scenes/surface/dressing.js` |
| `statue` | `c`, `a`, `b`, `d`, `0` | Statue variant | `scenes/surface/dressing.js` |
| `tier` | (auto), `high`, `low` | Quality tier | `main.js` |

Things to know from this night:

- Check the page at 1280 by 800 or larger. The chat panel has a minimum size in pixels, so in a small window it covers more of the picture and hides the landscape.
- The page has its own Content-Security-Policy in `_headers` (rules `/mars-ask` and `/mars-ask.html`). It differs from the site's only by allowing `blob:` for images and fetches, which three.js needs to read pictures stored inside model files, and by forbidding frames and outside form targets.
- Heavy local jobs (headless captures, Blender, ffmpeg) go through `tools/faq-bot/heavy.sh`, which runs at most three at a time on the whole machine at low priority.
- Sound follows the picture: scenes emit `film:frame` each frame and `core/audio.js` sets loops and fires one-shots from it. No sound in the film or the endings has been listened to by a person yet.
- Raw generated images (`tools/faq-bot/lab/out/`, 390 MB) and the statue's reference photographs (`tools/faq-bot/lab/refs/`) are deliberately not in git.
