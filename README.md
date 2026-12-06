# Moto Hunter

A 3D dirt bike game that runs in your web browser. Ride through big open hills on a 125cc or 80cc bike, jump, fly a hang glider, and fight armed AI riders. In Singleplayer, your mission is to take out the warehouse clan and their Commander. Just Ride lets you explore freely.

## ▶ Play

**[Play Moto Hunter](https://jkilgus.github.io/MotoHunter/)**

There's nothing to install. It works best in a desktop browser with a keyboard, and a game controller also works.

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

## Running it yourself

The game is plain HTML and JavaScript with no build step. It uses [three.js](https://threejs.org/) r128, loaded from a CDN. Browsers block the music and sound when you open the file directly, so serve the folder with a local web server, for example:

```
python3 -m http.server
```

Then open http://localhost:8000.

## Files

- `index.html` is the page, with the menus and the on-screen display.
- `Dirtbike3D_v4.4.8.js` is the game itself: terrain, physics, riders, AI, weapons and missions.
- `music/` and `sound/` hold the soundtrack and the title voice.
- `ChangeLog.txt` lists what changed in each version.

## License

See [LICENSE](LICENSE).
