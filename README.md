# Moto Hunter

A 3D dirt bike game that runs in your web browser. Ride through big open hills on one of four bikes, from an 80cc to a 450cc four-stroke, jump, fly a hang glider, and fight armed AI riders. In **Story**, you ride for a small garage in Saltwell and take the roads back from the Cat Slash clan, over ten missions. **Just Ride** lets you explore freely in one click.

## ▶ Play

**[Play Moto Hunter](https://jkilgus.github.io/MotoHunter/)**

There's nothing to install. It works best in a desktop browser with an Xbox Controller. A keyboard also works, and so do phones and tablets, with touch controls.

## Inspirations

Moto Hunter is inspired by my favorite games and game mechanics:

- **Vehicle combat** from Interstate '76 and Twisted Metal
- **Flowing hills with satisfying landings** from jumping over hills, like in Tribes, Motocross Madness and Smuggler's Run
- **Beautiful sunsets and hang gliding** from Minecraft Java

## Engine design goals

The most important things to me during development, engine-wise, were keeping the framerate separate from the physics and allowing very high framerates for both the physics and the graphics, so that high-speed maneuvering never feels like you are being cheated. Tribes: Vengeance is such an incredibly fast-paced and precise game that the framerate and network connection start to hold you back. I want to reach those same super high speeds and that precision without those issues, which will be especially great for multiplayer.

Right now the physics runs on its own fixed clock at 144 steps per second, whatever framerate the graphics are drawing at.

Besides high framerates, super far view distances were very important, with minimal to no pop-in. I also tried to put in as much real-life physics as possible. It's not perfect, but it has a decent amount of physics. I have extensive experience racing cars in real life and riding motorcycles, dirt bikes and all kinds of off-road machines, so I know how they really work and what they really feel like to ride, and I tried to bring that into the game.

## The story

Ten missions, set in a 1970s that never quite happened. The Cat Slash clan charges everybody for using the road. Rosie runs the garage in Saltwell, and she has had enough.

- Your bike comes home the way you left it. Damage carries over to the next mission until you pay to fix it.
- Scrap from the road buys armor, tires, guns, rockets and a second jet at Rosie's garage, between missions.
- The bike has three hard points: two gun mounts up front and one at the back. Once Rosie sells you rockets, you can bolt rockets to any hard point in place of a gun, and that hard point fires three dead-straight rockets on its own trigger.
- Pike rides with you for most of it.
- Every mission has checkpoints, a story card before it and a receipt after it.
- The radio is spoken out loud, and everybody on it has a recorded voice of their own. The mute key turns it off with the rest of the sound.

## Movement first

One thing that bothers me, and I think a lot of other people, about a lot of games is that walking places can be boring. But fast travel is boring too. I wanted movement itself to be satisfying first and foremost in this game.

Everything else can be added on top of that to make an amazing game, with RPG, arcade and multiplayer features, story modes and more. But at the base of it all will be satisfying, fun travel: motorcycles, hang gliders, and probably in the future going on foot, skis and all other manner of fun travel.

## Roadmap

Planned features:

- **Hill climb mode**
- **RPG mode** with random tiered loot and upgrades
- **Auto mode**, like Gran Turismo: you set the objectives, settings and loadout, and the rider pilots the bike himself to go and complete them. You can just supervise, or take over or tweak the auto ride as needed.
- **Multiplayer**
- **More ways to travel**, such as on foot and on skis

## Controls

These are the default keys. You can change them from **Controls** on the title screen.

| Key | Action |
| --- | --- |
| **W** / **S** | Gas / Brake and reverse |
| **A** / **D** | Steer and lean |
| **B** | Rear brake (locks the rear wheel to skid) |
| **↑** / **↓** | Wheelie / Pitch in the air |
| **Z** / **X** | Shift down / up |
| **Enter** | Fire guns |
| **Q** / **E** | Punch left / right |
| **1** / **2** / **3** | Fire only gun 1 / gun 2 / the rear gun |
| **K** | Link or unlink the guns |
| **Space** | Hang glider out / in (**W** / **S** tilt it forward / back; pull back in a turn to turn tight) |
| **Shift** | Sweep the glider's wings back to dive, and light the jet boosters once you have found them (hold) |
| **F** | Lock on / next target. Hold it to aim at the target's tires, and hold it again to aim at the rider |
| **\\** | Cruise control |
| **C** | First-person view |
| **V** | Camera distance (drag with the left mouse button to orbit) |
| **N** | Rear-view mirror: full, only the glass, or off. Its crosshair shows where the rear gun points |
| **Tab** | Look behind (**Enter** fires the rear gun) |
| **H** | Enemy health bars |
| **I** | Engine on / off |
| **L** | Headlight and tail light |
| **M** | Mute / unmute |
| **R** | Reset bike |
| **Esc** / **P** | Pause and options |
| **Shift+V** | Hide / show the interface |

If one of these keys was already taken by your own key setup, the new action starts out unbound. Set it from **Controls**.

On a controller, the left stick steers, the right stick moves the camera, **Y** changes the camera distance, **B** locks on to a target (hold it to aim at the tires), **LB** fires the rear gun, **RB** punches the nearest enemy, D-pad right pulls a wheelie, D-pad down changes the mirror, and Start pauses the game. Xbox and Moga controllers work as they are. If another controller has its buttons mixed up, use **Set up controller** on the Controls page.

### Grip

Your rear tyre has only so much grip, and cornering, gas and brake all share it. A hard corner holds with up to about half throttle. With more, the back end slides out until you ease off. At walking pace, full steer and full throttle spin the bike round in a power turn. Patches of stony dirt with dry weeds have much less grip, so watch for them.

Hold the stick back and accelerate from a slower speed for a small wheelie. You can turn a little while the front wheel is up. Ease off the gas or the stick to set it down.

### On a phone

Hold the phone sideways. Your left thumb steers: put it down anywhere on the left side and a stick appears (push up or down to lean in the air or tilt the glider). Your right thumb works the throttle lever on the right edge. Above the line is gas, and it stays where you leave it, so your thumb is free for **FIRE** and **GLIDER**. Below the line is the brake, which springs back when you let go. In the story, **LOCK** picks a target and **JET** sweeps the wings back and lights the boosters. The buttons along the top pause, change the camera, switch to first person, reset the bike and go fullscreen. Drag an empty part of the screen to look around.

On iPhone, tap **Share > Add to Home Screen** to play full screen. Phones use a lighter **Phone** graphics setting automatically. You can change it, and the **Sharpness**, under **Graphics** in the pause menu.

## Running it yourself

The game is plain HTML and JavaScript with no build step. It uses [three.js](https://threejs.org/) r128, loaded from a CDN, so you need an internet connection. To run a local copy, download the repository and open `index.html` in your browser. Keep the `.js` files (the game and `trees.js`) and the `campaign`, `diagnostics`, `music`, `sound`, `textures` and `weapons` folders next to it.

Versions still being worked on (open pull requests) can be played from the [previews page](https://jkilgus.github.io/MotoHunter/preview/). They share saved settings and profiles with the live game in the same browser.

## Finding bugs and slowdowns

Open **Diagnostics** from the pause menu or **Settings**.

- **F8** marks a moment when something looks wrong, with a picture. **F3** shows live numbers while you ride.
- **Copy report** puts everything in one block of text: the device, problems found, frame rate, stutters and their likely cause, controller details and your settings. It leaves out player names and saved games. **Save report file** adds the pictures.
- **Test controller** shows what a controller really sends and what the game does with it.
- **Run check-up** tests the whole game by itself, in about five minutes. It looks for graphics glitches (flicker, surfaces fighting, holes in the ground, pop-in, black areas, a hidden bike) on every level and in every part of every mission, watches for stuck or sunken riders, measures the roads, checks the music files, and measures the frame rate on seven fixed routes and what each graphics feature costs. It also takes pictures and short clips of what your graphics card really draws. **Save everything** puts the pictures, the clips and the report in one zip file. The results page shows a picture of each glitch. Results are kept on your device, so a run can be compared with the one before.
- **Play log** remembers how missions really go: tries, wins, fails and why, how long each part takes, and where you crash or get stuck. It stays on your device, holds no player names, only leaves it inside a report you send, and can be cleared.

For scripts: `?benchmark=1` runs the check-up when the page opens (`&rides=wavy,town,features,glitches,missions,roads,sound,pictures` picks parts of it, `&views=0-9` some of the places and `&shots=wavy-noon,den3` some of the pictures), and `DIAG.bench.result`, `DIAG.report()` and `DIAG.text()` hold the results.

## Files

- `index.html` is the page, with the menus and the on-screen display.
- `Dirtbike3D_v4.7.4.js` is the game itself: terrain, physics, riders, AI, weapons and the first mission.
- `campaign/` holds the story:
  - `missions.js` is missions 2 to 10, written as short scripts: places, waves, radio lines and cutscenes. Start here to change a mission.
  - `engine.js` runs them: enemy behavior, radar, targeting, radio voices, trucks, jets, checkpoints.
  - `maps.js` adds Saltwell, the drive-in, the mountain fort, Red Quarry and Snowline Pass to the world.
  - `props.js` and `kit.js` are the buildings, trucks, signs and people, and the small toolkit that builds them.
  - `ui.js` and `campaign.css` are the title screen, road map, story cards, garage and receipts.
- `weapons/` holds the newer weapons: `tires.js` (tires that can be shot out) and `rockets.js`. The numbers to tune are at the top of each file.
- `diagnostics/` holds the reports, checks, controller test, check-up, picture taker and play log. It wraps the game's functions from outside, so the game runs without it.
- `trees.js` covers the Giant Tree and the big trees along the road in fir boughs. Its picture, `textures/boughs.webp`, holds four boughs painted from photographed twigs by `tools/trees/boughs.py`.
- `textures/` holds the photos on every surface: `surfaces.jpg` packs 18 of them (planks, tin, rust, brick, bark, mud, grass, snow and so on), `surfaces_normal.jpg` their bumps, and `planks*.jpg` are the Giant Tree's ramp. Browsers don't let a page opened straight from disk read them, so there the game falls back to its plain drawn surfaces.
- `music/` and `sound/` hold the soundtrack and the title voice. `sound/voice/` holds the recorded radio lines, one folder per character.
- `tools/voice/` makes those recordings. After changing or adding a radio line, run `node tools/voice/lines.js --check` to see what is missing and `render.py` to record it (the steps are at the top of that file). Until then the browser's own voice reads the new line.
- `manifest.json` and `icons/` let phones add the game to the home screen.
- `ChangeLog.txt` lists what changed in each version.
- `CREDITS.md` lists art, audio and code by other people, with their licenses.

## License

See [LICENSE](LICENSE).
