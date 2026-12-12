# RoarList

Shot lists and storyboards for shoots, for Mac and Windows, in the THEMADLIONS look. TheMadlions Lab, Experiment 04.

- Scenes and shots: size, angle, movement, lens, description, cast, duration, notes, a tick when it is shot.
- A frame per shot (reference still or sketch): drop, paste or choose an image. List view and storyboard view.
- **Plan & lights** (10 Dec 2026): a third view beside List and Storyboard. Each scene gets a floor plan: a recce photo or a sketch of the space underneath (or a grid), the scene's recce photos, and marks dragged onto it: cameras (lens, height, the shots taken from there, what they see), lights (fixture, Kelvin shown as colour, level and gels, role, beam), actors, props, numbered notes. Under it the camera and lighting tables. `Scene.plan` (`src/shared/api.ts`), the drawing in `src/shared/plan.ts` (the same in the app and the PDF), the screen in `components/Plan.tsx`. Export > PDF floor plans & lights: one page per scene. The Roar connector writes plans straight in (`roarlist_plan`).
- **Script view: taken out** (12 Dec 2026, Alex: "take it out completely"). The tab, its PDF and the On set Script view are gone; `Scene.script` stays in the data (Shots from script still fills it, the connector's `roarlist_script` still writes it) but nothing shows it.
- Export: PDF list, PDF storyboard (A4 landscape), a self-contained web page, or a `.roarlist` file someone else opens in RoarList.
- On the web: sign in with your Roar Account (one sign-in for every Roar app, allowed in the browser at themadlions.com/account) or with email and password; two-step verification asks for the authenticator's code.
- **On set** (web, 10 Dec 2026): the On set button opens the open list at `/roarlist/set/` full screen, read only, built for a tablet; only the tick on each shot works (Exit is held). Offline: a list opened once stays on the device with its pictures (`src/renderer/set/`, `public/set-sw.js`), ticks made with no signal go up when it is back, onto the newest copy. Installable from Chrome's Add to home screen (`public/set.webmanifest`). The hub's copy (themadlions-projects `roarlist/set/`) is the same page on the hub's table.
  - On set has List, Storyboard (frames as tiles, the tick in each frame's corner), **Plan** (each scene's floor plan read only: tap a camera, a light, an actor or a note, or its card beside the plan, to read it; the plan and the recce photos open full screen, two fingers zoom). `src/renderer/set/views.tsx`. **Shooting order** (the button beside On set): put the scenes in the order you shoot them; On set follows it, the list and the scene numbers stay in the script's order (`Project.order`, `components/OrderSheet.tsx`).
- **RoarSet, the studio** (web, 11 Dec 2026, rebuilt 12 Dec as a studio): `/roarlist/roarset/` (themadlions.com/roarset/ leads there). One glass bar on top with the tabs **Script**, **Shot list**, **Storyboard**, **Light plan**, **Ordino** (the sliding glass lens marks the open one); a tab further right slides its page in from the right, one further left from the left. Every tab opens on its **projects home**: Script on RoarWriter's own list of scripts, the three RoarList tabs on a grid of shot-list cards (first frame, shoot day chip, ticked shots, duplicate and delete); **Projects** on the left of the bar goes back to it. Script = RoarWriter's web version in a frame (`?suite`, message `home`); Shot list, Storyboard, Light plan = RoarList in one frame (`?suite`, its sidebar and tabs hidden there, messages `view` with `dir`, `home`, `open`); Ordino = Roardino App (themadlions.com/roardino/, the ordino maker) in a frame, `?embed=1&suite=1`: RoarSet hands it the account's token (`roardino:session`), it tells which ordino is open (`roardino:at`) and goes back to its list on `roardino:home`; its source is themadlions-projects public/site/roardino/. One account, RoarList's sign-in on this site, handed to RoarWriter by postMessage. **Shots from script** turns the script open in Script into a shot list or brings the list made from it up to date, keeping shots, plans, ticks and ties (`M.fromScript`, `Project.writer`, `Scene.src`). `src/renderer/roarset/`.
- Everything stays on this computer (`<userData>/projects/<id>/project.json` + `images/`). No account, no server.

## Layout

- `src/main` window, storage (`store.ts`), PDF, menu, updater
- `src/preload` the desktop implementation of `ListApi`
- `src/shared` `ListApi` and the types (`api.ts`), the printed page (`print.ts`)
- `src/renderer` the screens (React); `src/renderer/set` On set (a second page of the web build)

## Build

`npm install`, then `npm start` to run, `npm run dist:mac` / `npm run dist:win` for installers.
Releases: bump `version` in package.json, push, then push a tag `desktop-vX.Y.Z`.
