# Moto Hunter

A 3D dirt bike game that runs in your web browser. Ride through big open hills on a 125cc or 80cc bike, jump, fly a hang glider, and fight armed AI riders. In Singleplayer, your mission is to take out the Cat Slash clan and their Commander. Just Ride lets you explore freely in one click.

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

## Movement first

One thing that bothers me, and I think a lot of other people, about a lot of games is that walking places can be boring. But fast travel is boring too. I wanted movement itself to be satisfying first and foremost in this game.

Everything else can be added on top of that to make an amazing game, with RPG, arcade and multiplayer features, story modes and more. But at the base of it all will be satisfying, fun travel: motorcycles, hang gliders, and probably in the future going on foot, skis and all other manner of fun travel.

## Roadmap

Planned features:

- **Hill climb mode**
- **RPG mode** with random tiered loot and upgrades
- **A full set of story missions**, with cutscenes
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
| **Space** | Hang glider out / in (**W** / **S** tilt it forward / back) |
| **\\** | Cruise control |
| **C** | First-person view |
| **V** | Camera distance (drag with the left mouse button to orbit) |
| **Tab** | Look behind (**Enter** fires the rear gun) |
| **H** | Enemy health bars |
| **I** | Engine on / off |
| **L** | Headlight and tail light |
| **M** | Mute / unmute |
| **R** | Reset bike |
| **Esc** / **P** | Pause and options |
| **Shift+V** | Hide / show the interface |

On a controller, the left stick steers, the right stick moves the camera, and Start pauses the game.

### On a phone

Hold the phone sideways. Your left thumb steers: put it down anywhere on the left side and a stick appears (push up or down to lean in the air or tilt the glider). Your right thumb works the throttle lever on the right edge. Above the line is gas, and it stays where you leave it, so your thumb is free for **FIRE** and **GLIDER**. Below the line is the brake, which springs back when you let go. The buttons along the top pause, change the camera, switch to first person, reset the bike and go fullscreen. Drag an empty part of the screen to look around.

On iPhone, tap **Share > Add to Home Screen** to play full screen. Phones use a lighter **Phone** graphics setting automatically. You can change it, and the **Sharpness**, under **Graphics** in the pause menu.

## Running it yourself

The game is plain HTML and JavaScript with no build step. It uses [three.js](https://threejs.org/) r128, loaded from a CDN, so you need an internet connection. To run a local copy, download the repository and open `index.html` in your browser. Keep the `.js` file and the `music` and `sound` folders next to it.

Versions still being worked on (open pull requests) can be played from the [previews page](https://jkilgus.github.io/MotoHunter/preview/). They share saved settings and profiles with the live game in the same browser.

## Files

- `index.html` is the page, with the menus and the on-screen display.
- `Dirtbike3D_v4.5.0.js` is the game itself: terrain, physics, riders, AI, weapons and missions.
- `music/` and `sound/` hold the soundtrack and the title voice.
- `manifest.json` and `icons/` let phones add the game to the home screen.
- `ChangeLog.txt` lists what changed in each version.
- `CREDITS.md` lists art, audio and code by other people, with their licenses.

## License

See [LICENSE](LICENSE).
