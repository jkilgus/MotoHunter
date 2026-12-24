// MOTO HUNTER - 3D Dirtbike Hills | Dirtbike3D_v4.7.5.js | Version 4.7.5 | Built 2026-12-24 10:53 EST | Author: James Bjarne Kilgus
/* ============================================================================
   3D DIRTBIKE HILLS

   VERSION RULE: GAME_VERSION below goes up by one on every update that changes the game files:
   4.1.0, 4.1.1 ... 4.1.9, 4.2.0 ... 4.9.9, then 5.0.0 (each of the last two numbers counts 0 to 9).
   The delivered files carry the version in their names (Dirtbike3D_v4.2.1.js / .html) and in a header comment on line 1; release.py does both.

   TABLE OF CONTENTS
     1.  Constants & config
     2.  DOM references
     3.  Tuning panel (sliders)
     4.  Scene, camera, renderer, lights
     5.  Terrain (noise, height, grip, nested level-of-detail grids)
     6.  Bike model (one per rider)
     7.  Engine torque & power curves
     8.  Audio (player engine + crash sounds)
     9.  Riders & the player
    10.  Input (keyboard -> player controls)
    11.  Physics (works on any rider)
    12.  Visual sync (bike meshes, shadow light, chase camera)
    13.  HUD (stats + tachometer)
    14.  Wheel trails
    15.  AI riders (careful + reckless styles)
    16.  Main loop

   HOW RIDERS WORK
     Every bike on the hill is a "rider": { model, state, setup, onCrash, ai, trails }.
       - model : the 3D parts (see buildBike)
       - state : physics state (position, velocity, rpm, gear, ...)
       - setup : { power, gearRatio } engine tuning for this bike
       - ai    : null for the player, AI driving data for computer riders
       - trails: the track each wheel is currently laying (see section 14)
     The physics (stepRider) only needs a rider and a "controls" object:
       { gas, brake, steer (-1..1, + = left), pitchUp, pitchDown }
     The keyboard produces those controls for the player, the AI code produces
     them for computer riders. (Remote players could do the same later.)

   THE STORY CAMPAIGN lives in its own files (campaign/*.js, loaded after this one). This file only calls into it
   through the CAMP object below: every hook is optional, so the game still runs if those files are missing.
   ========================================================================== */


/* ============================================================================
   1. CONSTANTS & CONFIG
   ========================================================================== */

// --- Engine: 1,500 idle -> 7,000 peak power -> 9,000 redline
const IDLE_RPM = 1500;
const PEAK_RPM = 7000;             // (loudness curve only - see getEngineLoudnessFactor)
const REDLINE_RPM = 9000;

// --- 6-speed transmission
// Top speed (MPH) in each gear at 9,000 RPM, and torque multiplication per gear (index 0 unused)
const GEAR_TOP_MPH = [0, 22, 34, 47, 60, 74, 88];
const GEAR_TORQUE_MULT = [0, 1.48, 1.24, 1.06, 0.92, 0.82, 0.74];
const TOP_GEAR = 6;

// The bikes. Everything that differs between them lives here: power, gearbox, weight, suspension travel, wheel size and engine sound.
// (powerScale multiplies the power slider; travelScale scales how far the suspension can compress while keeping the same
// force at full compression, so it is shorter and stiffer, not just bottoming out; sound.sub = the second, deeper pulse;
// grunt = extra torque at low and middle revs, gone by the redline: it pulls harder up hills without a higher top speed;
// upshift = the revs at which the automatic gearbox changes up, if not AUTO_UPSHIFT_RPM;
// bite = how much more a slow, even pull gets out of the tyre on a steep climb before it spins;
// weight = how heavy it is next to the 125, see bikeHeft: a heavy bike is slower to answer the bars.)
const BIKES = {
  b125: {
    id: 'b125', name: '125cc 2-Stroke',
    powerScale: 1, grunt: 0.12, gears: 6, gearMph: [0, 22, 34, 47, 60, 74, 88],
    wheelRadius: 0.55, restLength: 0.65, travelScale: 1, tachMax: 9,
    susp: { travel: 0.55, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.1, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },       // tachMax: the dial's top number (thousands of rpm)
    sound: { sub: 1, pitch: 1, bright: 1, lowCut: 20, level: 1 }, light: { spot: 0xfff0d8, lens: 0xfff2cc, beam: [1.0, 0.93, 0.78] },     // two pulses per cycle, deep
  },
  b80: {
    id: 'b80', name: '80cc 4-Stroke',
    powerScale: 0.32, grunt: 0.6, gears: 3, gearMph: [0, 24, 50, 88],
    wheelRadius: 0.49, restLength: 0.372, travelScale: 0.5, tachMax: 7,
    susp: { travel: 0.30, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.0, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },   // the limiter is at 7,000           // wheels about 3 inches smaller, half the suspension travel
    sound: { sub: 0, pitch: 1.35, bright: 1.25, lowCut: 140, level: 0.8 }, light: { spot: 0xffd23a, lens: 0xffc82a, beam: [1.0, 0.8, 0.25] },   // a clearly yellow lamp   // a single pulse, higher and thinner
  },
  // The big four-strokes: they pull from low down and change up early, so a long climb is a low beat instead of a scream. The price is weight.
  b250: {
    id: 'b250', name: '250cc 4-Stroke', fourStroke: 1, weight: 1.25, bite: 0.12,
    powerScale: 0.82, grunt: 0.75, gears: 5, gearMph: [0, 27, 43, 58, 74, 90], upshift: 7000,
    wheelRadius: 0.55, restLength: 0.65, travelScale: 1, tachMax: 9,
    susp: { travel: 0.55, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.1, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },
    sound: { sub: 0.35, pitch: 0.55, bright: 0.9, lowCut: 20, level: 1.1 }, light: { spot: 0xfff0d8, lens: 0xfff2cc, beam: [1.0, 0.93, 0.78] },     // fires every second turn, so about half the 125's note
  },
  b450: {
    id: 'b450', name: '450cc 4-Stroke', fourStroke: 2, weight: 1.35, bite: 0.2,
    powerScale: 0.95, grunt: 0.95, gears: 5, gearMph: [0, 28, 45, 61, 77, 94], upshift: 6600,
    wheelRadius: 0.55, restLength: 0.65, travelScale: 1, tachMax: 9,
    susp: { travel: 0.55, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.1, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },
    sound: { sub: 0.45, pitch: 0.45, bright: 0.85, lowCut: 20, level: 1.2 }, light: { spot: 0xfff0d8, lens: 0xfff2cc, beam: [1.0, 0.93, 0.78] },
  },
};
const BIKE_LIST = [BIKES.b125, BIKES.b80, BIKES.b250, BIKES.b450];
const AUTO_UPSHIFT_RPM = 8000;      // just past the power peak (about 7,850 rpm)
const AUTO_DOWNSHIFT_RPM = 3400;
const CLUTCH_RPM = 4200;            // flat out from low speed the clutch slips and holds the engine about here, where it pulls hard
const AUTO_SHIFT_COOLDOWN = 18;    // physics steps
const MANUAL_SHIFT_COOLDOWN = 45;  // physics steps

// --- Physics
// Hooks filled in by campaign/*.js (see campaign/engine.js for what each one does)
const CAMP = { obstacles: [], obsVersion: 0 };
const BOT = { on: false, controls: null, god: false, auto: null, log: [] };
function botEvent(type, msg) { if (!BOT.on) return; BOT.log.push({ t: Math.round(simTime * 100) / 100, type, msg }); if (BOT.log.length > 3000) BOT.log.shift(); }   // the bot's event log (does nothing in normal play)   // the test interface, see the BOT INTERFACE section near the end
const GAME_VERSION = '4.7.5';        // shown on the title screen (see the version rule at the top of this file)
const GRAVITY = 0.34;
const BIKE_MASS = 2.5;             // heavier = engine/brake/drag forces change speed more slowly (more momentum feel)
const DRIVE_FORCE = 0.22;          // wheel push per step in top gear at peak torque (shorter gears multiply it)
const ROLLING_RESISTANCE = 0.0025; // constant slow-down per step while wheels touch the ground
const AERO_DRAG = 2.8e-6;          // slow-down per step = AERO_DRAG * speed^3 (barely anything slow, a soft wall up high)
const ENGINE_BRAKING = 0.008;      // off-throttle drag from the engine, grows with rpm and shorter gears
const AIR_COAST_SHARE = 0.1;      // how much of that kick a wheel merely coasting down gives (throttle and brake give all of it)
const AIR_THROTTLE_PITCH = 0.0006; // steady nose-up rock per step while on the throttle in the air
const AIR_WHEEL_REACTION = 0.1;   // frame pitch kick per unit of rear-wheel spin change in the air
const SPIN_COAST = 0.9985;         // wheel spin kept per step in the air (higher = wheel keeps spinning longer)
const FRONT_SPIN_COAST = 0.9993;   // the front wheel has no engine or brake dragging on it
// --- Steering & leaning
// The handlebars are the input. Their angle (with the wheelbase) sets how tightly the bike turns,
// and the lean follows from how hard it is cornering - like a real bike, but it can never tip over.
const STEERING = {
  lockAngle: 0.65,        // handlebar angle at full lock (rad) - used when crawling
  response: 0.2,          // how quickly the bars follow the key (per step)
  gripBase: 0.0095,       // sideways acceleration the tyres can hold when slow...
  gripGain: 0.0165,       // ...plus this much more at speed (world units per step^2)
  gripSpeed: 28,          // speed (units) at which that extra grip is fully available
  leanMax: 0.72,          // most the bike will ever lean from cornering (rad, ~41 degrees)
  leanResponse: 0.09,     // how quickly the lean builds up / straightens (per step) - lower = lazier
  airLeanPull: 0.04,      // how readily the bike leans over in the air
  barDisplay: 0.14,       // extra handlebar turn shown at speed so you can see the steering (visual only)
};
// Your own bike turns tighter and leans further than the AI riders' (their handling is what the missions are balanced around)
const PLAYER_STEERING = Object.assign({}, STEERING, {
  lockAngle: 0.75, gripBase: 0.0125, gripGain: 0.0215,      // about 30% more cornering grip at speed
  leanMax: 0.95,                                            // (rad, ~54 degrees)
});
// How the stick feels: near the middle it is gentle, so small moves make small corrections, and it catches up toward the edge (all the way
// over is still a full turn). The faster you ride, the gentler the middle. softness 0 = straight line, 1 = nothing at all near the middle.
const STICK_CURVE = { slow: 0.25, fast: 0.7, slowMph: 15, fastMph: 65 };
function stickCurve(x, mph) {
  const c = STICK_CURVE, soft = c.slow + (c.fast - c.slow) * smoothstep01((mph - c.slowMph) / (c.fastMph - c.slowMph));
  return x * (1 - soft + soft * x * x);
}
// --- Losing the rear tyre (your own bike only; see updateSlide)
// The rear tyre has one budget of grip, and cornering, throttle and brakes all spend from it. Inside the budget the bike goes exactly where the
// bars point. Past it the back end steps out: the bike turns faster than it changes direction, until you ease off and the tyre bites again.
const SLIDE = {
  corner: 0.82,           // share of the budget a full-lock turn uses on grass: it holds by itself, with a little left for the throttle
  power: 1.35, powerBend: 0.9, powerCurve: 1.25,   // what full throttle uses, by how strong the engine is in this gear (short gears spin the tyre, tall ones barely) and how far the trigger is pulled
  brake: 1.05,            // what a full pull on the brakes uses
  onOff: 0.86,            // the gas and brake KEYS (and cruise control) can't be eased, so they count for a little less
  window: 0.4,            // how far over the budget it is a full slide (wider = more progressive)
  hang: 0.12,             // a sliding tyre grips less than a rolling one, so you ease off a bit further to catch it than it took to lose it
  mu: 0.72, muPower: 0.7, // the grip that all of this is measured on (grass), and how much other surfaces change it
  climb: 1.3,             // uphill the weight sits back on the rear tyre: extra budget, by the steepness (so you can still steer on a climb)
  rise: 0.13, fall: 0.07, // how quickly it lets go / bites again (per step)
  rearHold: 0.035, frontHold: 0.09,   // sideways grip left in a full slide (share of normal)
  swing: 0.25,            // extra turning in a full slide
  pivot: 0.02,           // power turn: turning from the spinning wheel alone at walking pace (rad per step)
  slowMph: 8, fastMph: 26,   // a power turn is all there below the first speed, gone above the second
  spinLoss: 0.15, pivotLoss: 0.35,   // drive lost to a sliding tyre, and how much more in a power turn
  carry: 0.75,            // sliding sideways turns into going forward again as the tyre bites; the rest of that speed is lost to the dirt
  maxAngle: 0.7, maxPivot: 1.25,     // how far sideways the bike gets before the swing fades (rad), at speed / in a power turn
};
// --- A little wheelie (your own bike only; see applyPitchControls): hold back on the stick and accelerate from a slower speed
// How high the front comes up follows your lean, the throttle and how hard the bike is really pushing, so easing any of them sets it down again.
// It settles at an angle instead of tipping, so it can't throw you off. (The wheelie button is the hard pull that can.)
const LEAN_WHEELIE = {
  angle: 0.38,             // the most it aims for (rad above the ground's slope)
  stick: [0.3, 0.85],     // stick back: nothing below the first (so a sloppy turn stays on two wheels), all of it above the second
  steer: 0.7, steerUp: 0.25,   // how much of it a full turn takes away with the front wheel still down / once it is up
  turn: 0.35,             // how much of the normal turning is left with the front up (you steer it with your weight)
  mph: [24, 46],          // all of it below the first speed, gone above the second
  push: 0.13,             // the drive that counts as full (a short gear on grass, about three quarters of the throttle)
  response: 0.12,         // how quickly the rider's pull builds up and goes (per step)
  top: 1.0,               // never nearer to vertical than this, slope and all (rad)
};
// --- How the bike and rider sit on a slope
// A bike pushed fully flat against a hillside would sit exactly perpendicular to it (like a parked
// bike). Real riders stay much closer to upright. 0 = stays vertical, 1 = flat against the ground.
const BALANCE = {
  bikeRollFollow: 0.35,   // sideways slope: how much the BIKE tilts with the ground
  riderRollFollow: 0.10,  // sideways slope: how much the RIDER tilts (he balances closer to upright)
  riderPitchFollow: 0.55, // up/down slope: how much the rider's body pitches with the bike (the rest = leaning into the hill)
};
const POSITION_STEP = 0.05;        // how far velocity moves the bike per physics step
const G_POS = GRAVITY * POSITION_STEP;   // gravity in position units per tick^2
// Centre of gravity (bike + rider) relative to the rear contact patch, in bike units (the rider's weight shift moves it, see applyPitchControls)
const CG_AHEAD = 0.95, CG_HEIGHT = 1.08;
const CG_K2 = CG_AHEAD * CG_AHEAD + CG_HEIGHT * CG_HEIGHT;   // (radius of gyration)^2 about the patch
const LEAN = { back: 0.45, fwd: 0.25, riseBack: 0.04, response: 0.08, bodyBack: 0.32, bodyFwd: 0.18, tilt: 0.3, climb: 0.7 };
const BUMP_STOP = 3;              // suspension bump stop strength (multiples of the wheel's static load at full compression)
const FIXED_STEP = 1 / 144;        // physics runs at a fixed 144 Hz (the numbers below are rescaled for it, see TICK_SCALE)
const MAX_FRAME_TIME = 0.05;       // clamp so tab-switching never causes huge physics jumps

// --- Step-rate independence
// All the physics numbers in this file were tuned at 60 steps per second (one "tick"). These
// helpers rescale them so the bike behaves the same at ANY FIXED_STEP (for example 1/144):
//   perStep(x)       an amount ADDED every step (a force, drag, gravity...)
//   decayPerStep(f)  a factor MULTIPLIED in every step (damping, e.g. 0.86)
//   gainPerStep(g)   "move this fraction of the way to the target" every step
//   stepsFor(n)      a count of steps (timers, cooldowns) written as 60 Hz ticks
const TICK_SCALE = FIXED_STEP * 60;   // 1 at 60 Hz, 0.4167 at 144 Hz
const perStep = x => x * TICK_SCALE;
const decayPerStep = f => (TICK_SCALE === 1 ? f : Math.pow(f, TICK_SCALE));
const gainPerStep = g => (TICK_SCALE === 1 ? g : 1 - Math.pow(1 - g, TICK_SCALE));
const stepsFor = ticks => Math.max(1, Math.round(ticks / TICK_SCALE));
const MPH_PER_UNIT = 2.4;          // world speed units -> displayed MPH

// --- Terrain
const TRAIL_THRESHOLD = 0.08;      // trail "closeness" below this counts as packed dirt

// The ground is drawn as nested square grids that all follow the player (see section 5d).
const TERRAIN_LOD = {
  baseCell: 4,        // world units between vertices in the finest grid
  segments: 128,      // cells per side in EVERY grid (keep it a multiple of 4)
  levels: 9,          // each level doubles the cell size: 4, 8, 16 ... 1024 -> reaches +-65,536 units
  morphBand: 0.3,     // outer 30% of each grid glides into the next coarser grid
  hiddenDrop: 2500,   // coarse grids sink this far under finer ones (must beat the biggest height gap)
  trailFadeCell: 10,  // a map's thin painted markings fade once cells are wider than this
  dirtFadeCell: 40,   // the dirt trails (~10 units wide, drawn per pixel) fade once cells are wider than this
};

// --- Phones and tablets
// TOUCH_DEVICE: the main way in is a finger (a phone or tablet). It turns the touch controls on from the start (see section 10b).
// GFX_PHONE: the lighter "Phone" graphics preset (Graphics page > Quality; Auto picks it on touch devices). It keeps the full view
// distance, the fog and the 144 Hz physics, and saves the GPU work where a phone notices it most:
//   * the ground: 10 grids of 64 x 64 cells instead of 9 of 128 x 128 (the same 4-unit cells under the wheels and the same reach,
//     about a quarter of the triangles; the rings of detail just sit closer together)
//   * shadows: 1024 maps with plain filtering instead of 2048 soft ones, no hill shadows, no antialiasing
const TOUCH_DEVICE = (navigator.maxTouchPoints || 0) > 0 && !!window.matchMedia && matchMedia('(pointer: coarse)').matches;
const GFX_QUALITY = (() => { const q = loadSetting('quality', 'auto'); return q === 'full' || q === 'phone' ? q : 'auto'; })();
const GFX_PHONE = GFX_QUALITY === 'phone' || (GFX_QUALITY === 'auto' && TOUCH_DEVICE);
if (GFX_PHONE) { TERRAIN_LOD.segments = 64; TERRAIN_LOD.levels = 10; }

const TERRAIN_COLORS = {
  grassLow: new THREE.Color(0x386641),
  grassHigh: new THREE.Color(0x6a994e),
  dirt: new THREE.Color(0x8c5a3c),
  rock: new THREE.Color(0x6c757d),
  snow: new THREE.Color(0xf1f5f9),
};

// --- Chase camera
const CAMERA_CONFIG = {
  offset: new THREE.Vector3(0, 3.6, -7.8),  // relative to bike, rotated by yaw
  minHeightAboveGround: 1.8,
  positionLerp: 0.12,
  lookLerp: 0.18,
  lookAhead: 5,
  lookHeight: 1.2,
};

// Camera options (Graphics page): how far the chase camera trails at speed (0..1, where 1 = a quarter of the old full lag) and the two fields of view
const camSettings = { zoom: 0.25, fovChase: 50, fovFP: 60 };
// Holding the look-behind key swings the view round to the back (amt eases 0..1); the rear gun can fire while it is held
const look = { held: false, amt: 0 };

// --- Lighting
const SHADOW_EXTENT = 85;

// --- Engine sound (see section 8)
const AUDIO_CONFIG = {
  // Exhaust pipes: sound travels down a pipe and back (2 x length / speed of sound), and the
  // echo loop gives a resonance. Longer pipe = lower, boomier ring.
  pipes: [
    { length: 1.05, feedback: 0.50, damping: 2400, mix: 0.40 },
    { length: 1.60, feedback: 0.44, damping: 1800, mix: 0.30 },
  ],
  reverbSeconds: 0.6,   // length of the room/outdoor tail
  reverbMix: 0.16,      // how much of it is blended in
  engineLevel: 0.78,    // overall engine loudness trim
};

// --- Wheel trails (see section 14)
const TRAIL_CONFIG = {
  enabled: true,
  life: 30,              // seconds until a track has completely faded away
  maxSegments: 40000,    // pool size; when full, the oldest pieces are reused (~25,000 is the busiest case seen)
  spacing: 1.5,          // world units between track pieces (smaller = smoother curves, more pieces)
  width: 0.3,            // track width (the tire is ~0.28 wide)
  lift: 0.05,            // how far the track floats above the drawn ground
  opacity: 0.34,         // darkness of a fresh track (0..1)
  color: 0x140d08,       // near-black brown
  fadeNear: 140,         // fully visible closer than this to the camera...
  fadeFar: 240,          // ...and invisible beyond this (far rings are too coarse to drape tracks on)
  maxGap: 8,             // a jump bigger than this between points (a teleport) starts a new track
};

// --- Bike paint jobs: { bike body color, jersey, pants, helmet }
const PLAYER_PALETTE = { bike: 0xff6b35, jersey: 0xe63946, pants: 0x1d3557, helmet: 0x86ccff, backPatch: true };   // icy blue helmet, wildcat patch on the back
const AI_PALETTES = [
  { bike: 0x2f80ed, jersey: 0xf2c94c, pants: 0x222222, helmet: 0xf2f2f2 },  // blue / yellow
  { bike: 0x27ae60, jersey: 0xffffff, pants: 0x1b4332, helmet: 0x111111 },  // green / white
  { bike: 0x9b51e0, jersey: 0x4ecdc4, pants: 0x2d1b4e, helmet: 0xffffff },  // purple / teal
  { bike: 0xf2c94c, jersey: 0x222222, pants: 0x222222, helmet: 0xf2c94c },  // yellow / black
  { bike: 0xeb5757, jersey: 0xffffff, pants: 0x333333, helmet: 0xeb5757 },  // red / white
  { bike: 0x111111, jersey: 0xff6b35, pants: 0x111111, helmet: 0xff6b35 },  // black / orange
  { bike: 0x56ccf2, jersey: 0x1d3557, pants: 0xdddddd, helmet: 0x56ccf2 },  // sky / navy
  { bike: 0xf2994a, jersey: 0x6fcf97, pants: 0x1d3557, helmet: 0xffffff },  // tangerine / mint
];

// --- AI riders
const AI_CONFIG = {
  maxRiders: 8,                     // keep in sync with the slider's max in the HTML
  setup: { power: 2.0, gearRatio: 0.60 }, // fixed engine setup (the sliders only affect the player)

  // Staying near the player (so you actually run into them)
  leashRadius: 350,                 // beyond this, new waypoints point back toward the player
  respawnRadius: 700,               // beyond this, the rider is teleported back near the player
  spawnMinDist: 40,                 // respawn ring around the player
  spawnMaxDist: 220,
  viewConeCos: 0.5,                 // respawns avoid the ~120 degree cone in front of the player
  maxSpawnHeight: 60,               // don't spawn on mountain slopes
  respawnDelaySteps: 150,           // ~2.5 s lying in the dirt after a wipeout
  stuckSteps: 240,                  // ~4 s barely moving -> respawn

  // Wandering
  waypointReach: 25,                // close enough to count as "arrived"
  waypointMinDist: 80,
  waypointMaxDist: 220,
};

// How an AI rider drives. The "Reckless AI" checkbox switches between these two at any time.
const AI_STYLES = {
  careful: {
    cruiseMphMin: 30, cruiseMphMax: 55, // each rider gets its own cruising speed in this range
    waypointCandidates: 5,              // random routes tried; the gentlest one wins
    steerGain: 2.2,                     // heading error (rad) -> steering (-1..1)
    steerWobble: 0,                     // extra weaving
    lookAheadMin: 12,                   // how far ahead to look for steep ground
    steepGrade: 0.75,                   // ahead steeper than this -> pick a new route
    turnSlowdown: 0.5,                  // how much to slow for sharp turns (0 = not at all)
    gradeSlowdown: 0.45,                // max slowdown for steep ground
    overspeedBrake: 1.3,                // brake when faster than this x target speed
    pitchTolerance: 0.14,               // radians of wheelie/nose-dive before correcting
    stuntChancePerSec: 0,               // chance per second to pop a wheelie
    stuntSteps: 0,                      // how long a wheelie is held
  },
  reckless: {
    cruiseMphMin: 45, cruiseMphMax: 75,
    waypointCandidates: 2,              // barely checks the route
    steerGain: 3.2,
    steerWobble: 0.25,
    lookAheadMin: 6,
    steepGrade: 1.6,                    // rides straight at cliffs and crests
    turnSlowdown: 0.3,
    gradeSlowdown: 0.25,
    overspeedBrake: 1.5,
    pitchTolerance: 0.42,               // lets wheelies and nose-dives get big
    stuntChancePerSec: 0.18,
    stuntSteps: 60,
  },
};


/* ============================================================================
   2. DOM REFERENCES
   ========================================================================== */

const statsEl = document.getElementById('stats');
const crashBanner = document.getElementById('crash-banner');
const tachCanvas = document.getElementById('tachometer');
const tachCtx = tachCanvas.getContext('2d');

const powerSlider = document.getElementById('power-slider');
const powerVal = document.getElementById('power-val');
const gearSlider = document.getElementById('gear-slider');
const gearVal = document.getElementById('gear-val');
const aiSlider = document.getElementById('ai-slider');
const aiVal = document.getElementById('ai-val');
const enemySlider = document.getElementById('enemy-slider');
const enemyVal = document.getElementById('enemy-val');
const recklessToggle = document.getElementById('reckless-toggle');
const fpsToggle = document.getElementById('fps-toggle');
const detailToggle = document.getElementById('detail-toggle');
const pauseMenu = document.getElementById('pause-menu');
const successEl = document.getElementById('mission-success');
const failEl = document.getElementById('mission-fail');
const setupEl = document.getElementById('mission-setup');
const cloudShadowToggle = document.getElementById('cloud-shadows');
const dayCycleToggle = document.getElementById('day-cycle');
const dayLengthSlider = document.getElementById('day-length');
const dayLengthVal = document.getElementById('day-length-val');
const timeSlider = document.getElementById('time-slider');
const timeVal = document.getElementById('time-val');
const clockEl = document.getElementById('clock');
const statusEl = document.getElementById('status');
const helpEl = document.getElementById('help-lines');
const keysMenuEl = document.getElementById('keys-menu');
const keysResetBtn = document.getElementById('keys-reset-btn');
const keyRowsEl = document.getElementById('key-rows');
const leftPanel = document.getElementById('ui');
const rightPanel = document.getElementById('tuning');
const leftTab = document.getElementById('tab-left');
const rightTab = document.getElementById('tab-right');
const resumeBtn = document.getElementById('resume-btn');
const pauseLevelsBtn = document.getElementById('pause-levels-btn');
const soundMenuEl = document.getElementById('sound-menu');
const hubEl = document.getElementById('options-hub');
const pageEls = { bike: document.getElementById('page-bike'), sound: document.getElementById('sound-menu'), controls: document.getElementById('keys-menu'), graphics: document.getElementById('page-graphics'), settings: document.getElementById('page-settings') };
const cruiseEl = document.getElementById('cruise-ind');
const gunIndEl = document.getElementById('gun-ind');
const quitBtn = document.getElementById('quit-btn');
{ const vEl = document.getElementById('title-version'); if (vEl) vEl.textContent = 'v' + GAME_VERSION; }
const titleScreen = document.getElementById('title-screen');
const justRideBtn = document.getElementById('just-ride-btn');
const singleBtn = document.getElementById('single-btn');
const settingsBtn = document.getElementById('settings-btn');
const titleFadeEl = document.getElementById('title-fade');
const missionEl = document.getElementById('mission-select');
const missionGridEl = document.getElementById('mission-grid');
const missionBackBtn = document.getElementById('mission-back-btn');
const levelSelectEl = document.getElementById('level-select');
const levelGridEl = document.getElementById('level-grid');
const levelBackBtn = document.getElementById('level-back-btn');
const fpsEl = document.getElementById('fps');


/* ============================================================================
   3. TUNING PANEL (sliders)
   ========================================================================== */

// Live-adjustable values for the PLAYER's bike (read by physics + audio)
const tuning = {
  power: 2.0,       // 200% overall power
  gearRatio: 0.60,  // final drive ratio (higher = shorter gearing)
};

// Maps -100..0..100 -> 0.40 (40%) .. 2.00 (200%) .. 50.0 (5000%)
function mapPowerSlider(raw) {
  if (raw <= 0) {
    return 2.0 + (raw / 100) * 1.6; // 0.40 to 2.00
  }
  return 2.0 * Math.pow(25, raw / 100);   // 2.00 (200%, default) up to 50.0 (5000%), smoothly in multiples
}

// Maps -100..0..100 -> 0.20x (Ultra Tall) .. 0.60x (Base) .. 2.20x (Ultra Short)
function mapGearSlider(raw) {
  if (raw <= 0) {
    return 0.60 + (raw / 100) * 0.40; // 0.20 to 0.60
  }
  return 0.60 + (raw / 100) * 1.60;   // 0.60 to 2.20
}

powerSlider.addEventListener('input', e => {
  const raw = parseFloat(e.target.value);
  tuning.power = mapPowerSlider(raw);
  powerVal.textContent = Math.round(tuning.power * 100) + '%';
  e.target.blur(); // keep keyboard focus on the game
});

gearSlider.addEventListener('input', e => {
  const raw = parseFloat(e.target.value);
  tuning.gearRatio = mapGearSlider(raw);
  const base = BIKE_GEAR_RAW[player.bike && player.bike.id] || 0, tag = raw > base + 5 ? ' (Short)' : raw < base - 5 ? ' (Tall)' : ' (Base)';
  gearVal.textContent = tuning.gearRatio.toFixed(2) + 'x' + tag;
  e.target.blur();
});

aiSlider.addEventListener('input', e => {
  const count = parseInt(e.target.value, 10);
  aiVal.textContent = count;
  setAiRiderCount(count);
  e.target.blur();
});

// How many enemy riders the warehouse sends out (takes effect the next time they are triggered; raising it mid-ambush sends more)
function applyEnemyCount() { WAREHOUSE.enemyCount = parseInt(enemySlider.value, 10); enemyVal.textContent = enemySlider.value; }
enemySlider.addEventListener('input', e => { applyEnemyCount(); e.target.blur(); });

recklessToggle.addEventListener('change', e => {
  aiOptions.reckless = e.target.checked;
  e.target.blur();
});


fpsToggle.addEventListener('change', e => {
  setFpsVisible(e.target.checked);
  e.target.blur();
});

// The menu pages hold copies of the panel's controls; each pair stays in step
function mirrorRange(mainEl, mainLabel, copyEl, copyLabel) {
  const pull = () => { copyEl.value = mainEl.value; copyLabel.textContent = mainLabel.textContent; };
  pull();
  mainEl.addEventListener('input', pull);
  copyEl.addEventListener('input', () => { mainEl.value = copyEl.value; mainEl.dispatchEvent(new Event('input')); pull(); copyEl.blur(); });
}
function mirrorCheck(mainEl, copyEl) {
  copyEl.checked = mainEl.checked;
  mainEl.addEventListener('change', () => { copyEl.checked = mainEl.checked; });
  copyEl.addEventListener('change', () => { mainEl.checked = copyEl.checked; mainEl.dispatchEvent(new Event('change')); copyEl.blur(); });
}
mirrorRange(powerSlider, powerVal, document.getElementById('bs-power'), document.getElementById('bs-power-val'));
mirrorRange(gearSlider, gearVal, document.getElementById('bs-gear'), document.getElementById('bs-gear-val'));
mirrorRange(aiSlider, aiVal, document.getElementById('st-ai'), document.getElementById('st-ai-val'));
mirrorRange(enemySlider, enemyVal, document.getElementById('st-enemy'), document.getElementById('st-enemy-val'));
mirrorCheck(recklessToggle, document.getElementById('st-reckless'));
mirrorCheck(fpsToggle, document.getElementById('st-fps'));


/* ============================================================================
   4. SCENE, CAMERA, RENDERER, LIGHTS
   ========================================================================== */

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x8ecae6, 0.00014);   // colour is set by the sky preset (see section 4b)

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 2.0, 90000);

const renderer = new THREE.WebGLRenderer({ antialias: !GFX_PHONE });       // (the Phone preset skips antialiasing: on a small, sharp screen it costs a lot and shows little)
// Sharpness (Graphics page): how many real screen pixels each CSS pixel is drawn with. 1 = as before; a phone's screen packs 2 to 3, so
// the Phone preset starts a little above 1 and leaves the rest to the slider (more = crisper, but every step costs frame rate).
const RENDER_SCALE_MAX = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
let renderScale = Math.min(RENDER_SCALE_MAX, parseFloat(loadSetting('renderScale', GFX_PHONE ? '1.25' : '1')) || 1);
renderer.setPixelRatio(renderScale);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = GFX_PHONE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.classList.add('game-canvas');

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const hemiLight = new THREE.HemisphereLight(0xffffff, 0x3a5a40, 0.75);
scene.add(hemiLight);

// Sun: its position/target follow the player every step (see updateShadowLight)
const dirLight = new THREE.DirectionalLight(0xfff4e0, 0.95);
dirLight.position.set(60, 120, 40);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = GFX_PHONE ? 1024 : 2048;
dirLight.shadow.mapSize.height = GFX_PHONE ? 1024 : 2048;
dirLight.shadow.camera.near = 1;
dirLight.shadow.camera.far = 4200;                  // deep enough that even the giant trees' crowns, hundreds of units up, are inside the close shadow map
dirLight.shadow.normalBias = 0.04;
dirLight.shadow.camera.left = -SHADOW_EXTENT;
dirLight.shadow.camera.right = SHADOW_EXTENT;
dirLight.shadow.camera.top = SHADOW_EXTENT;
dirLight.shadow.camera.bottom = -SHADOW_EXTENT;
scene.add(dirLight);

// Far shadows: a second, wider shadow map takes over beyond the sharp close-range one (a two-ring cascade). The sun itself is
// still dirLight (the second light has no brightness of its own); the lighting code is patched below so that dirLight's
// shadow is read from the close map inside its box and from the far map outside it, blended over the edge.
const farLight = new THREE.DirectionalLight(0xffffff, 0);
farLight.castShadow = true;
farLight.shadow.mapSize.set(GFX_PHONE ? 1024 : 2048, GFX_PHONE ? 1024 : 2048);
farLight.shadow.autoUpdate = false;                  // redrawn only when the player has moved a fair way (see updateShadowLight)
scene.add(farLight); scene.add(farLight.target);
const shadowFar = { dist: 900, cx: 0, cy: 0, cz: 0, valid: false, last: 0 };
THREE.ShaderChunk.common += '\nfloat gHillShade = 1.0;   // the sun reaching this spot past the hills (set by the ground shader, 1 everywhere else)\n';
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= all\( bvec2\( directLight\.visible, receiveShadow \) \) \? getShadow\( directionalShadowMap\[ i \], directionalLightShadow\.shadowMapSize, directionalLightShadow\.shadowBias, directionalLightShadow\.shadowRadius, vDirectionalShadowCoord\[ i \] \) : 1\.0;/,
  `#if NUM_DIR_LIGHT_SHADOWS > 1
		#if UNROLLED_LOOP_INDEX == 0
		{
			float sNear = all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
			float sFar = all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.0;
			vec3 nc = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
			vec2 ne = min( nc.xy, 1.0 - nc.xy );
			float nearMask = smoothstep( 0.0, 0.12, min( ne.x, ne.y ) );
			directLight.color *= mix( sFar, sNear, nearMask );
		}
		#endif
		#else
		directLight.color *= all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		directLight.color *= gHillShade;`);
scene.add(dirLight.target);


/* ============================================================================
   4b. SKY & DAY CYCLE: sun, moon, stars and clouds (all in one shader)
   ----------------------------------------------------------------------------
   * The sky is a dome that follows the camera and is drawn last, at the far plane,
     so the GPU skips every pixel the terrain already covers.
   * Clouds live on a flat layer CLOUD_HEIGHT above the world and stay put in the
     world (they drift with the wind). The terrain shader samples the SAME clouds
     along the sun's rays, so every cloud you see casts a matching shadow.
   * Time of day (0..1, 0.5 = noon) gives the sun's height. Every colour and light
     setting is blended from SKY_KEYS, which are keyed by that sun height, so
     sunrise, afternoon, sunset, dusk and night all fall out of one table.
   ========================================================================== */

const rgb = (r, g, b) => new THREE.Color(r / 255, g / 255, b / 255);

const DAY = { sunAmplitude: 50, sunBias: 10, azimuthAtSunset: 4 };   // sun height = bias + amplitude * sin(...)
const CLOUD_HEIGHT = 600;                                            // world units above sea level
const MOON = { color: rgb(170, 190, 255), intensity: 0.3, size: 0.038 };

// Sky settings at certain sun heights (degrees above the horizon); everything between is blended.
const SKY_KEYS = [
  { e: -26, zenith: rgb(3, 6, 18), mid: rgb(6, 10, 28), horizon: rgb(14, 22, 46),
    glowColor: rgb(60, 80, 140), glow: 0, glowSpread: 10, sunColor: rgb(255, 255, 255), sunSize: 0.05,
    cloudLit: rgb(46, 56, 92), cloudShadow: rgb(12, 16, 36), silver: rgb(80, 95, 140), silverAmount: 0.2,
    cover: 0.5, softness: 0.18, contrast: 3, stars: 1,
    sunLight: rgb(255, 255, 255), sunIntensity: 0, hemiSky: rgb(59, 74, 120), hemiGround: rgb(20, 28, 40), hemiIntensity: 0.55, shadowAmt: 0 },
  { e: -12, zenith: rgb(6, 12, 36), mid: rgb(22, 26, 64), horizon: rgb(60, 50, 92),
    glowColor: rgb(110, 80, 130), glow: 0.5, glowSpread: 8, sunColor: rgb(255, 255, 255), sunSize: 0.05,
    cloudLit: rgb(70, 66, 112), cloudShadow: rgb(20, 22, 50), silver: rgb(140, 110, 140), silverAmount: 0.4,
    cover: 0.5, softness: 0.18, contrast: 3.4, stars: 0.85,
    sunLight: rgb(255, 255, 255), sunIntensity: 0, hemiSky: rgb(74, 80, 128), hemiGround: rgb(26, 32, 48), hemiIntensity: 0.5, shadowAmt: 0 },
  { e: -4, zenith: rgb(18, 28, 76), mid: rgb(110, 66, 116), horizon: rgb(226, 116, 92),
    glowColor: rgb(255, 120, 80), glow: 1.0, glowSpread: 8, sunColor: rgb(255, 150, 90), sunSize: 0.06,
    cloudLit: rgb(225, 120, 110), cloudShadow: rgb(70, 56, 110), silver: rgb(255, 160, 110), silverAmount: 1.1,
    cover: 0.48, softness: 0.2, contrast: 4, stars: 0.3,
    sunLight: rgb(255, 122, 64), sunIntensity: 0.25, hemiSky: rgb(176, 128, 154), hemiGround: rgb(48, 40, 58), hemiIntensity: 0.45, shadowAmt: 0.2 },
  { e: 2, zenith: rgb(28, 40, 98), mid: rgb(170, 90, 120), horizon: rgb(255, 138, 72),
    glowColor: rgb(255, 160, 80), glow: 1.15, glowSpread: 9, sunColor: rgb(255, 190, 120), sunSize: 0.06,
    cloudLit: rgb(255, 150, 96), cloudShadow: rgb(84, 66, 118), silver: rgb(255, 205, 125), silverAmount: 1.2,
    cover: 0.48, softness: 0.2, contrast: 4.2, stars: 0,
    sunLight: rgb(255, 138, 72), sunIntensity: 0.6, hemiSky: rgb(255, 160, 120), hemiGround: rgb(64, 48, 58), hemiIntensity: 0.5, shadowAmt: 0.35 },
  { e: 9, zenith: rgb(36, 46, 108), mid: rgb(190, 98, 122), horizon: rgb(255, 150, 78),
    glowColor: rgb(255, 160, 80), glow: 1.15, glowSpread: 9, sunColor: rgb(255, 214, 150), sunSize: 0.06,
    cloudLit: rgb(255, 160, 96), cloudShadow: rgb(88, 68, 122), silver: rgb(255, 205, 125), silverAmount: 1.2,
    cover: 0.48, softness: 0.2, contrast: 4.2, stars: 0,
    sunLight: rgb(255, 154, 80), sunIntensity: 0.9, hemiSky: rgb(255, 180, 138), hemiGround: rgb(64, 48, 58), hemiIntensity: 0.5, shadowAmt: 0.45 },
  { e: 20, zenith: rgb(52, 92, 170), mid: rgb(149, 149, 165), horizon: rgb(246, 206, 160),
    glowColor: rgb(255, 214, 150), glow: 1.0, glowSpread: 11, sunColor: rgb(255, 244, 215), sunSize: 0.05,
    cloudLit: rgb(255, 226, 190), cloudShadow: rgb(112, 112, 160), silver: rgb(255, 236, 200), silverAmount: 1.0,
    cover: 0.45, softness: 0.18, contrast: 4.6, stars: 0,
    sunLight: rgb(255, 217, 160), sunIntensity: 0.95, hemiSky: rgb(255, 230, 200), hemiGround: rgb(58, 74, 60), hemiIntensity: 0.65, shadowAmt: 0.5 },
  { e: 38, zenith: rgb(28, 92, 190), mid: rgb(112, 158, 218), horizon: rgb(196, 223, 245),
    glowColor: rgb(255, 244, 214), glow: 0.9, glowSpread: 22, sunColor: rgb(255, 252, 235), sunSize: 0.045,
    cloudLit: rgb(255, 255, 255), cloudShadow: rgb(150, 170, 200), silver: rgb(255, 255, 250), silverAmount: 0.6,
    cover: 0.5, softness: 0.16, contrast: 3.2, stars: 0,
    sunLight: rgb(255, 244, 224), sunIntensity: 0.95, hemiSky: rgb(255, 255, 255), hemiGround: rgb(58, 90, 64), hemiIntensity: 0.75, shadowAmt: 0.5 }
];

// Quick-jump times for the Options menu (hours on a 24 h clock)
const TIME_PRESETS = { midday: 12, afternoon: 17.25, sunset: 18.15, dusk: 19.4, night: 0 };

// GLSL shared by the sky and the terrain, so both see exactly the same clouds
const CLOUD_GLSL = `
  uniform float uTime, uCover, uSoftness, uCloudScale, uWind, uCloudH;
  float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float cNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), u.x),
               mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float cFbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * cNoise(p); p = p * 2.03 + 17.3; a *= 0.5; }
    return s;
  }
  // world position on the cloud layer -> cloud noise coordinates
  vec2 cloudCoord(vec2 planeXZ) { return planeXZ / uCloudH * uCloudScale + vec2(uTime * uWind, 0.0); }
  float cloudCover(vec2 c) { return smoothstep(uCover, uCover + uSoftness, cFbm(c)); }
`;

const skyUniforms = {
  uTime: { value: 0 },
  uCam: { value: new THREE.Vector2() }, uCamY: { value: 0 }, uCloudH: { value: CLOUD_HEIGHT },
  uAlt: { value: 0 }, uAbove: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uMoonAmt: { value: 0 }, uMoonSize: { value: MOON.size }, uStars: { value: 0 }, uStarRot: { value: 0 },
  uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
  uGlowColor: { value: new THREE.Color() }, uGlow: { value: 1 }, uGlowSpread: { value: 20 },
  uSunColor: { value: new THREE.Color() }, uSunSize: { value: 0.05 },
  uCloudLit: { value: new THREE.Color() }, uCloudShadow: { value: new THREE.Color() }, uSilver: { value: new THREE.Color() },
  uSilverAmount: { value: 1 }, uCover: { value: 0.5 }, uSoftness: { value: 0.16 }, uContrast: { value: 3 },
  uCloudScale: { value: 1.5 }, uWind: { value: 0.004 },
  // terrain only (cloud shadows)
  uShadowDir: { value: new THREE.Vector2() }, uShadowAmt: { value: 0 }
};

const skyMaterial = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  depthWrite: false,
  side: THREE.BackSide,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = position;
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p;
      gl_Position.z = p.w * 0.99999;          // always at the far plane
    }`,
  fragmentShader: `
    precision highp float;
    varying vec3 vDir;
    ${CLOUD_GLSL}
    uniform vec2 uCam;
    uniform float uCamY, uAlt, uGlow, uGlowSpread, uSunSize, uSilverAmount, uContrast, uMoonAmt, uMoonSize, uStars, uStarRot;
    uniform vec3 uSunDir, uMoonDir, uZenith, uMid, uHorizon, uGlowColor, uSunColor, uCloudLit, uCloudShadow, uSilver;

    float starHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

    void main() {
      vec3 d = normalize(vDir);
      float e = clamp(d.y, 0.0, 1.0);
      float t = pow(e, 0.55);
      vec3 col = t < 0.5 ? mix(uHorizon, uMid, t * 2.0) : mix(uMid, uZenith, t * 2.0 - 1.0);

      float cs = max(dot(d, uSunDir), 0.0);
      col = mix(col, uGlowColor, clamp(uGlow * exp(-(1.0 - cs) * uGlowSpread), 0.0, 1.0));
      col = mix(col, vec3(0.015, 0.03, 0.10), uAlt * 0.55 * pow(e, 0.7));      // thin air up high: a deeper sky

      // ---- Stars (turn slowly with the night) and a faint band of milky way
      if (uStars > 0.01 && d.y > 0.0) {
        vec3 ax = normalize(vec3(0.3, 0.8, 0.5));
        float ca = cos(uStarRot), sa = sin(uStarRot);
        vec3 dr = d * ca + cross(ax, d) * sa + ax * dot(ax, d) * (1.0 - ca);
        vec3 q = dr * 80.0;
        vec3 cell = floor(q);
        float h = starHash(cell);
        if (h > 0.8) {
          vec3 c = vec3(starHash(cell + 1.7), starHash(cell + 5.3), starHash(cell + 9.1));
          float dist = length(fract(q) - c);
          float mag = (h - 0.8) * 5.0;
          float tw = 0.85 + 0.15 * sin(uTime * 3.0 + h * 90.0);
          col += vec3(0.85, 0.9, 1.0) * smoothstep(0.17, 0.0, dist) * (0.3 + 0.7 * mag * mag) * tw * uStars * smoothstep(0.0, 0.22, d.y);
        }
        vec3 mw = normalize(vec3(0.5, 0.15, 0.85));
        float band = exp(-pow(dot(dr, mw) * 4.5, 2.0));
        col += vec3(0.30, 0.34, 0.50) * band * (0.35 + 0.65 * cNoise(dr.xz * 7.0 + dr.y * 5.0)) * 0.22 * uStars;
      }

      // ---- Moon glow (the disc is drawn after the clouds)
      float mcs = max(dot(d, uMoonDir), 0.0);
      col += vec3(0.28, 0.34, 0.55) * exp(-(1.0 - mcs) * 70.0) * 0.5 * uMoonAmt;

      // ---- Clouds
      float cover = 0.0;
      if (d.y > 0.0 && uCamY < uCloudH) {          // above the layer the clouds are the sheet below you instead
        vec2 plane = uCam + d.xz / (d.y + 0.037) * (uCloudH - uCamY);
        vec2 p = cloudCoord(plane);
        float dens = cFbm(p);
        cover = smoothstep(uCover, uCover + uSoftness, dens);
        if (cover > 0.0) {
          vec2 toSun = normalize(uSunDir.xz + 1e-4);
          float dens2 = cFbm(p + toSun * 0.35);                    // thicker toward the sun = shadowed
          float shade = clamp(0.5 + (dens2 - dens) * uContrast, 0.0, 1.0);
          vec3 lit = mix(uCloudShadow, uCloudLit, shade);
          lit = mix(lit, uSilver, smoothstep(0.55, 1.0, 1.0 - dens) * exp(-(1.0 - cs) * uGlowSpread * 0.6) * uSilverAmount);
          float fade = smoothstep(0.015, 0.12, d.y);               // dissolve into the haze at the horizon
          col = mix(col, lit, cover * fade);
          cover *= fade;
        }
      }

      // ---- Sun and moon discs (clouds partly hide them)
      float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
      col = mix(col, uSunColor, (1.0 - smoothstep(uSunSize * 0.7, uSunSize, ang)) * (1.0 - cover * 0.75));
      if (uMoonAmt > 0.01) {
        float mAng = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
        float disc = 1.0 - smoothstep(uMoonSize * 0.85, uMoonSize, mAng);
        if (disc > 0.0) {
          vec3 t1 = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
          vec3 t2 = cross(uMoonDir, t1);
          vec2 ml = vec2(dot(d, t1), dot(d, t2)) / uMoonSize;
          float maria = cNoise(ml * 3.0 + 4.0) * 0.6 + cNoise(ml * 7.0) * 0.3;
          vec3 moonCol = vec3(0.93, 0.94, 1.0) * (0.74 + 0.26 * (1.0 - maria)) * (1.0 - 0.22 * dot(ml, ml));
          col = mix(col, moonCol, disc * uMoonAmt * (1.0 - cover * 0.85));
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }`
});

const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), skyMaterial);
skyDome.frustumCulled = false;
skyDome.renderOrder = 999;          // after the terrain, so the depth test hides it wherever ground is drawn
scene.add(skyDome);

// The cloud layer as real geometry, seen only from ABOVE (from below you see the sky dome's clouds).
// Mountains poke through it, and the terrain underneath is hidden where the cloud is thick.
const cloudSheet = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      precision highp float;
      varying vec3 vWorld;
      ${CLOUD_GLSL}
      uniform vec3 uSunDir, uCloudLit, uCloudShadow, uHorizon;
      uniform float uContrast, uAbove;
      void main() {
        float dist = distance(vWorld.xz, cameraPosition.xz);
        vec2 p = cloudCoord(vWorld.xz);
        float dens = cFbm(p);
        float cover = smoothstep(uCover, uCover + uSoftness, dens);
        if (cover <= 0.0) discard;
        vec2 toSun = normalize(uSunDir.xz + 1e-4);
        float dens2 = cFbm(p + toSun * 0.35);
        float shade = clamp(0.75 + (dens2 - dens) * uContrast, 0.0, 1.0);      // seen from above, the tops catch the light
        vec3 col = mix(uCloudShadow, uCloudLit, shade);
        col = mix(col, uHorizon, smoothstep(2500.0, 12000.0, dist) * 0.65);    // haze with distance
        float fade = (1.0 - smoothstep(6000.0, 13500.0, dist)) * smoothstep(0.0, 1.0, uAbove);
        gl_FragColor = vec4(col, cover * fade * 0.96);
      }`
  })
);
cloudSheet.scale.set(120000, 1, 120000);
cloudSheet.frustumCulled = false;
cloudSheet.renderOrder = 10;
cloudSheet.visible = false;
scene.add(cloudSheet);
let FOG_DENSITY = 0.00014;

// Once per drawn frame: keeps the dome and cloud sheet with the camera, and whites out the view while you are inside the cloud layer
function updateSkyForCamera() {
  const cam = camera.position;
  const H = skyUniforms.uCloudH.value;
  skyDome.position.copy(cam);
  skyUniforms.uCam.value.set(cam.x, cam.z);
  skyUniforms.uCamY.value = cam.y;
  skyUniforms.uAlt.value = smoothStepJS(1500, 9000, cam.y);
  skyUniforms.uAbove.value = (cam.y - H) / 60;
  cloudSheet.visible = cam.y > H - 5 && sky.clear < 0.98;
  cloudSheet.position.set(cam.x, H, cam.z);
  const inside = smoothStepJS(140, 0, Math.abs(cam.y - H)) * (1 - sky.clear);
  scene.fog.density = FOG_DENSITY + 0.0035 * inside;
  scene.fog.color.copy(skyNow.horizon).lerp(skyNow.cloudLit, inside * 0.85);
}

// Hill shadows: the ground never had shadows of its own hills. A coarse height grid around the camera (rebuilt a few rows a frame as you ride) is
// marched along the sun's direction in the ground shader, so a mountain shades the valley behind it however far away it is, with no shadow map.
const hillUniforms = { uHtTex: { value: null }, uHt: { value: new THREE.Vector4(0, 0, 24, 256) }, uHtMax: { value: 0 }, uSunL: { value: new THREE.Vector3(0, 1, 0) }, uHillAmt: { value: 0 } };
const HILL = { N: 256, cell: 24, cx: 0, cz: 0, ready: false, build: null, level: null, rowsPerFrame: 2, amt: 0.78 };
function hillStartBuild(now) {
  const N = HILL.N, c = HILL.cell, cam = camera.position;
  HILL.build = { ox: Math.round(cam.x / c) * c - N * c / 2, oz: Math.round(cam.z / c) * c - N * c / 2, row: 0, data: new Float32Array(N * N), max: -1e9 };
  HILL.level = currentLevel;
  if (now) hillBuildRows(N);
}
function hillBuildRows(count) {
  const b = HILL.build, N = HILL.N, c = HILL.cell, h = currentLevel.height;
  for (let n = 0; n < count && b.row < N; n++, b.row++)
    for (let i = 0; i < N; i++) { const y = h(b.ox + i * c, b.oz + b.row * c); b.data[b.row * N + i] = y; if (y > b.max) b.max = y; }
  if (b.row < N) return;
  if (!hillUniforms.uHtTex.value) { const t = new THREE.DataTexture(b.data, N, N, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; hillUniforms.uHtTex.value = t; }
  else { hillUniforms.uHtTex.value.image.data = b.data; hillUniforms.uHtTex.value.needsUpdate = true; }
  hillUniforms.uHt.value.set(b.ox, b.oz, c, N); hillUniforms.uHtMax.value = b.max;
  HILL.cx = b.ox + N * c / 2; HILL.cz = b.oz + N * c / 2; HILL.ready = true; HILL.build = null;
}
function updateHillShadow() {
  if (!renderer.capabilities.isWebGL2 || GFX_PHONE) { hillUniforms.uHillAmt.value = 0; return; }      // (the Phone preset skips the hill shadows)
  hillUniforms.uSunL.value.copy(sky.lightDir);
  hillUniforms.uHillAmt.value = sky.lightDir.y > 0.02 ? HILL.amt : 0;
  const cam = camera.position, far = Math.hypot(cam.x - HILL.cx, cam.z - HILL.cz);
  if (!HILL.build && (!HILL.ready || HILL.level !== currentLevel || far > 700)) hillStartBuild(!HILL.ready || HILL.level !== currentLevel || far > 2200);
  if (HILL.build) hillBuildRows(HILL.rowsPerFrame);
}

// Reflections for polished metal: a small cube map of the sky (and a ground-coloured floor), redrawn every couple of seconds so chrome picks up
// the sunset and the clouds. Only the metal materials use it (the ground and everything else are lit as before).
const envScene = new THREE.Scene();
const envSky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), skyMaterial); envSky.frustumCulled = false; envSky.renderOrder = 999; envScene.add(envSky);
const envFloorMat = new THREE.MeshBasicMaterial({ color: 0x6f7f52, side: THREE.DoubleSide });
const envFloor = new THREE.Mesh(new THREE.CircleGeometry(900, 24), envFloorMat); envFloor.rotation.x = -Math.PI / 2; envFloor.position.y = -40; envScene.add(envFloor);
const envRT = new THREE.WebGLCubeRenderTarget(128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const envCam = new THREE.CubeCamera(1, 3000, envRT);
let envAge = 1e9;
function updateEnvMap(force) {
  if (!force && ++envAge < 150) return;
  envAge = 0;
  envFloorMat.color.copy(skyNow.horizon).multiplyScalar(0.55).lerp(new THREE.Color(0x58703f), 0.5);
  const keepCam = skyUniforms.uCamY.value;
  envCam.position.set(0, 0, 0);
  envCam.update(renderer, envScene);
}
function chromeMaterial(color = 0xdfe3ea, rough = 0.12) { return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough, envMap: envRT.texture, envMapIntensity: 1.25 }); }

const sky = {
  dayT: 0.5,                 // time of day, 0..1 (0.5 = noon)
  cycle: true,               // does the day keep moving?
  dayMinutes: 8,             // real minutes for one whole day
  cloudShadows: true,
  weather: 'auto',           // 'auto' (clear around midday), 'clear' (always), 'clouds' (never clear)
  clear: 0,                  // 0 = normal clouds and haze, 1 = fully clear air; eased toward its target
  clock: 0,                  // seconds, drives the cloud drift and star twinkle
  dirty: true,               // sky needs re-applying
  lightDir: new THREE.Vector3(0.4, 0.8, 0.3),
  elevation: 50
};

// Scratch copy of SKY_KEYS (same fields, blended values)
const skyNow = {};
for (const k in SKY_KEYS[0]) if (k !== 'e') skyNow[k] = SKY_KEYS[0][k] instanceof THREE.Color ? new THREE.Color() : 0;

function blendSkyKeys(e) {
  let i = 0;
  while (i < SKY_KEYS.length - 2 && e > SKY_KEYS[i + 1].e) i++;
  const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
  let f = Math.min(1, Math.max(0, (e - a.e) / (b.e - a.e)));
  f = f * f * (3 - 2 * f);
  for (const k in skyNow) {
    if (a[k] instanceof THREE.Color) skyNow[k].copy(a[k]).lerp(b[k], f);
    else skyNow[k] = a[k] + (b[k] - a[k]) * f;
  }
}

function skyDirection(elevationDeg, azimuthDeg) {
  const el = elevationDeg * Math.PI / 180, az = azimuthDeg * Math.PI / 180;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

const smoothStepJS = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function sunElevationAt(t) { return DAY.sunBias + DAY.sunAmplitude * Math.sin(2 * Math.PI * (t - 0.25)); }

function clockText(t) {
  const mins = Math.floor(((t % 1) + 1) % 1 * 1440);
  const h = Math.floor(mins / 60), m = mins % 60;
  return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM');
}

// Pushes the current time of day into the sky, fog and lights
function applySky() {
  const t = sky.dayT;
  const e = sunElevationAt(t);
  const az = DAY.azimuthAtSunset + 180 * ((t - 0.25) * 2 - 1);        // sweeps across the sky; ahead of you at sunset
  sky.elevation = e;
  blendSkyKeys(e);
  const k = skyNow;

  const sunDir = skyDirection(e, az);
  skyUniforms.uSunDir.value.copy(sunDir);
  skyUniforms.uMoonDir.value.copy(sunDir).negate();
  skyUniforms.uMoonAmt.value = smoothStepJS(0, -6, e);
  skyUniforms.uStars.value = k.stars;
  skyUniforms.uStarRot.value = t * Math.PI * 2;
  skyUniforms.uZenith.value.copy(k.zenith); skyUniforms.uMid.value.copy(k.mid); skyUniforms.uHorizon.value.copy(k.horizon);
  skyUniforms.uGlowColor.value.copy(k.glowColor); skyUniforms.uGlow.value = k.glow; skyUniforms.uGlowSpread.value = k.glowSpread;
  skyUniforms.uSunColor.value.copy(k.sunColor); skyUniforms.uSunSize.value = k.sunSize;
  skyUniforms.uCloudLit.value.copy(k.cloudLit); skyUniforms.uCloudShadow.value.copy(k.cloudShadow); skyUniforms.uSilver.value.copy(k.silver);
  skyUniforms.uSilverAmount.value = k.silverAmount; skyUniforms.uCover.value = k.cover + (1.12 - k.cover) * sky.clear; skyUniforms.uSoftness.value = k.softness;
  skyUniforms.uContrast.value = k.contrast;
  renderer.setClearColor(k.horizon);
  scene.fog.color.copy(k.horizon);                      // distant ground fades into the horizon haze

  // The real light: the sun by day, the moon at night. Both are ~0 at the hand-over, so nothing visibly jumps.
  if (e > -3.5) {
    sky.lightDir.copy(skyDirection(Math.min(60, Math.max(15, e)), az));   // kept a bit high so shadows stay usable
    dirLight.color.copy(k.sunLight);
    dirLight.intensity = k.sunIntensity * smoothStepJS(-3.5, -1, e);
  } else {
    sky.lightDir.copy(skyDirection(Math.min(60, Math.max(25, -e)), az + 180));
    dirLight.color.copy(MOON.color);
    dirLight.intensity = MOON.intensity * smoothStepJS(-3.5, -8, e);
  }
  hemiLight.color.copy(k.hemiSky); hemiLight.groundColor.copy(k.hemiGround); hemiLight.intensity = k.hemiIntensity;
  if (CAMP.hemi) CAMP.hemi(hemiLight);                     // light bounced off snow or red rock, not off grass

  // Cloud shadows: where the ray from a ground point toward the sun meets the cloud layer (per unit of height)
  const sd = skyDirection(Math.max(e, 15), az);
  skyUniforms.uShadowDir.value.set(sd.x / sd.y, sd.z / sd.y);
  skyUniforms.uShadowAmt.value = sky.cloudShadows ? k.shadowAmt * (1 - sky.clear) : 0;
  sky.dirty = false;
}

function setDayTime(t) {
  sky.dayT = ((t % 1) + 1) % 1;
  sky.dirty = true;
}

// Called once per drawn frame (not while paused)
function advanceSky(seconds) {
  sky.clock += seconds;
  if (CAMP.sky && CAMP.sky(seconds)) { /* a story mission sets its own light */ }
  else if (sky.cycle) {
    const frozen = game.mission && game.mission.m.clan && sky.dayT >= 15 / 24 && sky.dayT < 18 / 24;   // mission 1: the sun stops just before it sets, so the Commander can still be chased in the air
    sky.dayT = (sky.dayT + seconds / (sky.dayMinutes * 60)) % 1;
    if (frozen && sky.dayT > 17.75 / 24) sky.dayT = 17.75 / 24;
    sky.dirty = true;
  }
  // Clear weather: no cloud layer, no cloud haze, so the whole mountain is visible from the top. Costs nothing (it only fades uniforms).
  const target = sky.weather === 'clear' ? 1 : sky.weather === 'clouds' ? 0
    : smoothStepJS(0.3, 0.42, sky.dayT) * (1 - smoothStepJS(0.58, 0.7, sky.dayT));
  if (Math.abs(target - sky.clear) > 0.0005) {
    sky.clear += (target - sky.clear) * Math.min(1, seconds / 2.5);
    if (Math.abs(target - sky.clear) <= 0.0005) sky.clear = target;
    sky.dirty = true;
  }
  if (sky.dirty) applySky();
}


/* ============================================================================
   5. TERRAIN
   ========================================================================== */

// ---- 5a. Noise ------------------------------------------------------------

// Smooth value noise for organic, non-repeating terrain
// The same few hundred corners are asked for thousands of times a second (every rider, every step), so the answers are kept in a small table
const HASH = { n: 16383, x: new Float64Array(16384).fill(NaN), z: new Float64Array(16384), v: new Float64Array(16384) };
function hash2D(ix, iz) {
  const k = (Math.imul(ix * 10, 73856093) ^ Math.imul(iz * 10, 19349663)) >>> 9 & HASH.n;
  if (HASH.x[k] === ix && HASH.z[k] === iz) return HASH.v[k];
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  HASH.x[k] = ix; HASH.z[k] = iz;
  return (HASH.v[k] = n - Math.floor(n));
}

function smoothNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  // Quintic smoothstep (6t^5 - 15t^4 + 10t^3) ensures zero sharp creases for suspension
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

// ---- 5b. Height, normal, surface ------------------------------------------

function wavyHillsHeight(x, z) {
  // Smooth flat spawn zone near (0, 0)
  const distFromStart = Math.hypot(x, z);
  const spawnBlend = Math.min(1, Math.max(0, (distFromStart - 18) / 45));
  if (spawnBlend <= 0) return 0;

  // 1. DOMAIN WARPING (bends straight wave lines into organic ridges & bowls)
  const warpX = (smoothNoise(x * 0.0022 + 3.1, z * 0.0022 + 7.4) - 0.5) * 140;
  const warpZ = (smoothNoise(x * 0.0022 + 19.2, z * 0.0022 + 11.8) - 0.5) * 140;
  const wx = x + warpX;
  const wz = z + warpZ;

  // 2. BASELINE FLOW HILLS (smooth, rideable size)
  const h1 = Math.sin(wx * 0.020) * Math.cos(wz * 0.020) * 14;
  const h2 = Math.sin(wx * 0.010 + wz * 0.013) * 18;
  const h3 = Math.cos(wx * 0.042 - wz * 0.036) * 3.2;
  let baseHills = h1 + h2 + h3;

  // 3. MACRO REGION VARIATION (scales hill amplitude from 0.5x flats to 1.8x big hills)
  const regionNoise = smoothNoise(x * 0.0014 + 41.0, z * 0.0014 + 23.0);
  const hillScale = 0.55 + regionNoise * 1.35;
  baseHills *= hillScale;

  // 4. RARE GIANT MOUNTAINS (~1 in 100 hills rises up to ~10x height)
  const peakField = smoothNoise(x * 0.00085 + 83.5, z * 0.00085 + 57.2);
  let megaMountain = 0;
  if (peakField > 0.72) {
    // Smooth cubic ramp so giant peaks blend naturally out of the surrounding hills
    const t = (peakField - 0.72) / 0.28;
    const ridgeDetail = 0.75 + 0.25 * smoothNoise(wx * 0.006, wz * 0.006);
    megaMountain = (t * t * (3 - 2 * t)) * 310 * ridgeDetail;
  }

  return (baseHills + megaMountain) * spawnBlend;
}

// ---- Big Hills: gentle plains at the start (z near 0) that grow into giant mountains far along +z.
// The hills are layered noise at six very different sizes (60 m up to 3 km across); the farther you ride,
// the more the big layers are mixed in. The mountains are placed by hand (below) plus scattered ones.
const BIG_HILLS = {
  layers: [                      // wavelength, how steep (height = steepness x wavelength), fade-in range of "difficulty"
    { wave: 60,   steep: 0.060, from: -1,   to: 0,    base: 0.30 },
    { wave: 130,  steep: 0.065, from: -1,   to: 0,    base: 0.25 },
    { wave: 290,  steep: 0.045, from: 0.08, to: 0.45, base: 0 },
    { wave: 640,  steep: 0.045, from: 0.20, to: 0.60, base: 0 },
    { wave: 1400, steep: 0.045, from: 0.38, to: 0.78, base: 0 },
    { wave: 3100, steep: 0.045, from: 0.55, to: 0.95, base: 0 },
    { wave: 8000, steep: 0.045, from: 0.70, to: 1.00, base: 0 },
  ],
  gentleUntilZ: 1500,            // flat-ish before this
  fullDifficultyZ: 26000,        // ...and everything at full size from here on
  // Hand-placed mountains: x, z, height, radius (all in world units; a bike covers ~118 units a second flat out).
  // Radius ~ 6.5x height keeps the flanks rideable.
  peaks: [
    { x: -6000,  z: 7000,  h: 600,   r: 4200 },
    { x: 8000,   z: 11000, h: 1100,  r: 7500 },
    { x: -12000, z: 17000, h: 1900,  r: 12500 },
    { x: 15000,  z: 23000, h: 3000,  r: 19500 },
    { x: -1000,  z: 62000, h: 10000, r: 60000 },     // the giant: ~60,000 units from foot to summit (6-9 minutes flat out)
  ],
  terraceHeight: 85,             // height of each bench-and-cliff step on the mountains
  butteCell: 3000, butteHeight: 220,   // spacing and height of the big rock fins on the flanks
  scatterCell: 16000,            // extra random peaks everywhere past z = 2500, bigger the farther you go
};

const mix1 = (a, b, t) => a + (b - a) * t;
const SCATTER = new Map(), BUTTES = new Map();
function scatterPeaks(ci, cj) {
  const cfg = BIG_HILLS, cell = cfg.scatterCell, out = [];
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let i = ci - 1; i <= ci + 1; i++) {
      if (hash2D(i * 3.7 + 11, j * 5.3 + 2) > 0.55) continue;
      const px = (i + 0.15 + 0.7 * hash2D(i + 31, j + 7)) * cell;
      const pz = (j + 0.15 + 0.7 * hash2D(i + 5, j + 91)) * cell;
      if (pz < 4000) continue;
      const Dc = Math.min(1, Math.max(0, (pz - cfg.gentleUntilZ) / (cfg.fullDifficultyZ - cfg.gentleUntilZ)));
      const hh = (0.35 + 0.65 * hash2D(i + 77, j + 13)) * (200 + 1700 * Dc * Dc);
      out.push([px, pz, hh, hh * 7, i * 1.3 + j * 0.7]);
    }
  }
  return out;
}
function buttes(ci, cj) {
  const cfg = BIG_HILLS, cell = cfg.butteCell, out = [];
  for (let j = cj - 1; j <= cj + 1; j++) {
    for (let k = ci - 1; k <= ci + 1; k++) {
      if (hash2D(k * 2.9 + 5, j * 4.1 + 13) > 0.42) continue;
      const rad = cell * (0.22 + 0.2 * hash2D(k + 19, j + 53));
      out.push({ x: (k + 0.2 + 0.6 * hash2D(k + 3, j + 71)) * cell, z: (j + 0.2 + 0.6 * hash2D(k + 47, j + 9)) * cell, rad, wide: rad * (1 + 0.8 * hash2D(k + 2, j + 8)), k, j, h: cfg.butteHeight * (0.5 + hash2D(k + 61, j + 29)) });
    }
  }
  return out;
}
function bigHillsHeight(x, z) {
  const distFromStart = Math.hypot(x, z);
  const spawnBlend = Math.min(1, Math.max(0, (distFromStart - 18) / 45));
  if (spawnBlend <= 0) return 0;

  const cfg = BIG_HILLS;
  const D = Math.min(1, Math.max(0, (z - cfg.gentleUntilZ) / (cfg.fullDifficultyZ - cfg.gentleUntilZ)));

  // Domain warping: the farther in, the more the ground bends and twists
  const warp = 30 + 110 * D;
  const wx = x + (smoothNoise(x * 0.0006 + 3.1, z * 0.0006 + 7.4) - 0.5) * 2 * warp;
  const wz = z + (smoothNoise(x * 0.0006 + 19.2, z * 0.0006 + 11.8) - 0.5) * 2 * warp;

  // Rolling hills: six sizes mixed by how far along you are
  let hills = 0;
  for (let i = 0; i < cfg.layers.length; i++) {
    const L = cfg.layers[i];
    const w = L.to > 0 ? Math.max(L.base, smoothstep01((D - L.from) / (L.to - L.from))) : L.base;
    if (w <= 0) continue;
    const n = smoothNoise(wx / L.wave + i * 17.3, wz / L.wave + i * 9.1);
    hills += (2 * n - 1) * L.steep * L.wave * w;
  }

  // Mountains: smooth bell shapes with craggy variation, summed
  let mountains = 0;
  const addPeak = (px, pz, h, r, seed) => {
    const dx = wx - px, dz = wz - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    const u2 = d2 / (r * r);
    const bell = (1 - u2) * (1 - u2);
    const crag = 0.88 + 0.24 * smoothNoise(wx / (r * 0.7) + seed, wz / (r * 0.7) + seed * 1.7);
    const bumps = (smoothNoise(wx / (r * 0.15) + seed, wz / (r * 0.15) - seed) - 0.5) * 0.03;
    mountains += h * bell * (crag + bumps);
  };
  for (const p of cfg.peaks) addPeak(p.x, p.z, p.h, p.r, p.x * 0.001 + p.z * 0.0003);

  if (z > 2500) {           // scattered mid-size peaks that keep the world interesting in every direction
    const cell = cfg.scatterCell;
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    let near = SCATTER.get(ci * 4096 + cj);          // the peaks of these nine cells, worked out once
    if (!near) SCATTER.set(ci * 4096 + cj, near = scatterPeaks(ci, cj));
    for (const p of near) addPeak(p[0], p[1], p[2], p[3], p[4]);
  }
  // Big structure on the mountains (nothing small: no dips every few feet, so you can ride fast):
  //  - terraces: broad smooth benches with tall cliff faces between them; the cliff fades out in places along
  //    its length, and those gaps are ramps you have to find and wind your way up (switchbacks)
  //  - buttresses: huge rock fins and buttes sticking out of the flanks that you route around
  let base = hills + mountains;
  const mw = smoothstep01((mountains - 150) / 500);
  if (mw > 0) {
    const sh = cfg.terraceHeight;
    const t = base / sh + 2.2 * (smoothNoise(wx / 2300 + 61.3, wz / 2300 + 17.9) - 0.5);       // wavy contour lines
    const i = Math.floor(t), f = t - i;
    const terrace = i + smoothstep01((f - 0.70) / 0.22);
    const cliff = smoothstep01((smoothNoise(wx / 900 + 7.7, wz / 900 + 31.1) - 0.40) / 0.22);   // where the cliff stands (else a ramp)
    base += (mix1(t, terrace, cliff) - t) * sh * mw;

    // buttresses
    const cell = cfg.butteCell;
    const ci = Math.floor(wx / cell), cj = Math.floor(wz / cell);
    let near = BUTTES.get(ci * 4096 + cj);
    if (!near) BUTTES.set(ci * 4096 + cj, near = buttes(ci, cj));
    for (const b of near) {
      const ex = (wx - b.x) / b.wide, ez = (wz - b.z) / b.rad, d = Math.sqrt(ex * ex + ez * ez);   // stretched into a fin
      if (d * 0.65 >= 1) continue;
      const u = d * (0.65 + 0.7 * smoothNoise(wx / (b.rad * 0.6) + b.k * 7.1, wz / (b.rad * 0.6) + b.j * 3.3));   // ragged outline
      if (u >= 1) continue;
      base += b.h * smoothstep01((1 - u) / 0.25) * mw;
    }
  }
  return base * spawnBlend;
}

// ---- The warehouse (Big Hills only): a flat concrete pad with a building on it. Axis-aligned, door in the -Z (spawn-facing) wall.
// One world unit is about 0.7 m going by the bike's size (wheelbase 2.6 = 1.8 m), so 1 yard = 1.3 units. Enemy riders burst out of it when you come within 50 yards.
const WAREHOUSE = {
  x: 80, z: 372, hx: 16, hz: 24,                 // centre and half sizes of the floor (about 290 yards from the spawn)
  wallH: 9, wall: 0.7, doorHalf: 6.5, doorH: 6.4,
  padFlat: 14, padBlend: 45,                     // the ground is flat this far out from the walls, then eases back into the hills
  floorY: 0, active: false, boxes: [],
  ridge: 3.4,                                    // how much higher the roof's spine is than its eaves (two slopes running the long way)
  triggerDist: 132,                              // 100 yards: the squad rides out while you are still far away
  triggered: false, spawned: 0, spawnTimer: 0, enemyCount: 4,
  phase: 'idle', phaseTimer: 0,                  // the squad: idle -> attack (a few seconds) -> flee (to the second warehouse)
};
WAREHOUSE.floorY = bigHillsHeight(WAREHOUSE.x, WAREHOUSE.z);
// The second warehouse, far up the mountain: where the clan flees to (about 8,100 units from the first, around two minutes of riding)
// The road to it runs ACROSS the mountain, not up it: the old winding line (which climbed straight up +Z) is turned CLAN_ROAD_TURN degrees about the first
// warehouse's door, so it crosses the slope with only a slight climb. The last stretch swings round to arrive at the second warehouse's door from the south.
const CLAN_ROAD_TURN = 75 * Math.PI / 180;
const CLAN_ROAD = (() => {
  const base = [[80, 338], [130, 700], [-70, 1100], [-210, 1700], [110, 2300], [330, 2900], [150, 3500], [-190, 4100], [-320, 4800], [-80, 5400], [210, 6000], [270, 6700], [80, 7300], [-130, 7800]];
  const P0 = base[0], c = Math.cos(CLAN_ROAD_TURN), sn = Math.sin(CLAN_ROAD_TURN);
  const rot = p => { const dx = p[0] - P0[0], dz = p[1] - P0[1]; return [P0[0] + dx * c + dz * sn, P0[1] - dx * sn + dz * c]; };
  const ctrl = [[80, 338], [200, 330]];                                  // out of the door and along the front of the building
  for (let i = 1; i < base.length; i++) ctrl.push(rot(base[i]));
  const go = (p, deg, len) => { const a = deg * Math.PI / 180; return [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len]; };
  const t1 = go(ctrl[ctrl.length - 1], 20, 320), t2 = go(t1, 50, 240), t3 = go(t2, 75, 180), t4 = [t3[0], t3[1] + 180];   // the turn up to the door
  ctrl.push(t1, t2, t3, t4);
  return { ctrl, w2x: t4[0], w2z: t4[1] + 34 };
})();
const WAREHOUSE2 = Object.assign({}, WAREHOUSE, { x: CLAN_ROAD.w2x, z: CLAN_ROAD.w2z, boxes: [], depot: true, arriveDist: 285 });   // arriveDist: 200 m in world units
WAREHOUSE2.floorY = bigHillsHeight(WAREHOUSE2.x, WAREHOUSE2.z);
const WAREHOUSES = [WAREHOUSE, WAREHOUSE2];
function nearestWarehouse(x, z) { return warehouseBodyDist(x, z, WAREHOUSE) <= warehouseBodyDist(x, z, WAREHOUSE2) ? WAREHOUSE : WAREHOUSE2; }

// ---- The road: a dirt road from the first warehouse to the second, with corners, a couple of jumps and a river gap on the way ----
const ROAD = { n: 0, x: [], z: [], s: [], h: [], len: 0, halfW: 7, shoulder: 30, reach: 75, cell: 96, grid: new Map(), box: { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }, jumps: [], ctrl: [] };
(function buildRoad() {
  const ctrl = CLAN_ROAD.ctrl;
  ROAD.ctrl = ctrl;
  const P = i => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  const px = [], pz = [];
  for (let i = 0; i < ctrl.length - 1; i++) {                          // Catmull-Rom through the control points, a sample about every 20 units
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2), steps = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 20));
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      px.push(0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3));
      pz.push(0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3));
    }
  }
  px.push(ctrl[ctrl.length - 1][0]); pz.push(ctrl[ctrl.length - 1][1]);
  const n = px.length; ROAD.n = n; ROAD.x = px; ROAD.z = pz;
  let acc = 0; ROAD.s = [0];
  for (let i = 1; i < n; i++) { acc += Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]); ROAD.s.push(acc); }
  ROAD.len = acc;
  // the road's own height profile: the hills smoothed out, never steeper than a gentle climb, joined to both warehouse floors
  // inside a warehouse's flat pad (and the slope out of it) the ground is the pad's, so the profile joins that
  const padH = (x, z) => { const hh = bigHillsHeight(x, z); for (const W of WAREHOUSES) { const d = warehouseBodyDist(x, z, W); if (d < W.padFlat + W.padBlend) { if (d <= W.padFlat) return W.floorY; const t = (d - W.padFlat) / W.padBlend; return W.floorY + (hh - W.floorY) * (t * t * (3 - 2 * t)); } } return hh; };
  const inPad = i => WAREHOUSES.some(W => warehouseBodyDist(px[i], pz[i], W) < W.padFlat + W.padBlend);
  const pin = h2 => { for (let i = 0; i < n; i++) if (inPad(i)) h2[i] = padH(px[i], pz[i]); return h2; };
  let h = px.map((x, i) => bigHillsHeight(x, pz[i]));
  for (let pass = 0; pass < 3; pass++) h = pin(h.map((v, i) => { let t = 0, c = 0; for (let k = -8; k <= 8; k++) { const j = i + k; if (j >= 0 && j < n) { t += h[j]; c++; } } return t / c; }));
  pin(h);
  for (let i = 0; i < n; i++) {                           // just outside a pad the road is the natural ground again, so nothing steps there
    const dd = Math.min(...WAREHOUSES.map(W => warehouseBodyDist(px[i], pz[i], W) - (W.padFlat + W.padBlend)));
    if (dd > 0 && dd < 260) { const nat = bigHillsHeight(px[i], pz[i]), k = smoothstep01(dd / 260); h[i] = nat + (h[i] - nat) * k; }
  }
  const maxG = 0.15;
  for (let it = 0; it < 6; it++) {
    for (let i = 1; i < n; i++) { const ds = ROAD.s[i] - ROAD.s[i - 1]; h[i] = Math.max(h[i - 1] - maxG * ds, Math.min(h[i - 1] + maxG * ds, h[i])); }
    for (let i = n - 2; i >= 0; i--) { const ds = ROAD.s[i + 1] - ROAD.s[i]; h[i] = Math.max(h[i + 1] - maxG * ds, Math.min(h[i + 1] + maxG * ds, h[i])); }
    pin(h);
  }
  ROAD.h = h;
  // a spatial index of the segments so a height lookup only looks at the few that are near
  const B = ROAD.box, m = ROAD.reach + 2;
  for (let i = 0; i < n - 1; i++) {
    const x0 = Math.min(px[i], px[i + 1]) - m, x1 = Math.max(px[i], px[i + 1]) + m, z0 = Math.min(pz[i], pz[i + 1]) - m, z1 = Math.max(pz[i], pz[i + 1]) + m;
    B.x0 = Math.min(B.x0, x0); B.x1 = Math.max(B.x1, x1); B.z0 = Math.min(B.z0, z0); B.z1 = Math.max(B.z1, z1);
    for (let cx = Math.floor(x0 / ROAD.cell); cx <= Math.floor(x1 / ROAD.cell); cx++) for (let cz = Math.floor(z0 / ROAD.cell); cz <= Math.floor(z1 / ROAD.cell); cz++) {
      const key = (cx + 2048) * 8192 + (cz + 2048);
      let l = ROAD.grid.get(key); if (!l) ROAD.grid.set(key, l = []); l.push(i);
    }
  }
  const L = ROAD.len;
  ROAD.jumps = [
    { type: 'table', s: L * 0.27, ramp: 26, flat: 16, h: 3.4 },
    { type: 'gap', s: L * 0.52, ramp: 9, flat: 12, h: 5.0 },
    { type: 'step', s: L * 0.73, ramp: 7, flat: 60, h: 3.0 },
    { type: 'table', s: L * 0.89, ramp: 26, flat: 16, h: 3.4 },
  ];
})();
const ROAD_COLOR = new THREE.Color(0xa8805a);
const ROADQ = { d: 0, s: 0, h: 0, lat: 0, i: 0, t: 0 };
// The nearest point on the road to (x, z): fills ROADQ and returns true when the road is within reach
function roadQuery(x, z) {
  const B = ROAD.box;
  if (x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1) return false;
  const l = ROAD.grid.get((Math.floor(x / ROAD.cell) + 2048) * 8192 + Math.floor(z / ROAD.cell) + 2048);
  if (!l) return false;
  let bd = 1e18, bi = -1, bt = 0;
  for (let k = 0; k < l.length; k++) {
    const i = l[k], ax = ROAD.x[i], az = ROAD.z[i], dx = ROAD.x[i + 1] - ax, dz = ROAD.z[i + 1] - az;
    let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez;
    if (d2 < bd) { bd = d2; bi = i; bt = t; }
  }
  if (bi < 0 || bd > ROAD.reach * ROAD.reach) return false;
  const dx = ROAD.x[bi + 1] - ROAD.x[bi], dz = ROAD.z[bi + 1] - ROAD.z[bi], sl = Math.hypot(dx, dz);
  ROADQ.i = bi; ROADQ.t = bt; ROADQ.d = Math.sqrt(bd);
  ROADQ.s = ROAD.s[bi] + bt * sl; ROADQ.h = ROAD.h[bi] + (ROAD.h[bi + 1] - ROAD.h[bi]) * bt;
  const cross = dx * (z - ROAD.z[bi]) - dz * (x - ROAD.x[bi]);          // which side of the road (+ = left of the direction of travel)
  ROADQ.lat = cross < 0 ? ROADQ.d : -ROADQ.d;
  return true;
}
// How much the jumps raise or cut the ground at distance s along the road and `lat` to the side
function roadFeatureDelta(s, lat) {
  let out = 0;
  const al = Math.abs(lat);
  for (const j of ROAD.jumps) {
    const u = Math.abs(s - j.s);
    const half = j.type === 'step' ? j.flat / 2 : j.flat / 2;
    if (u > half + j.ramp + 1) continue;
    const rr = 1 - Math.min(1, Math.max(0, (u - half) / j.ramp));
    const prof = j.type === 'table' ? rr * rr : 1 - smoothstep01((u - half) / j.ramp);   // a table's ramps leave the ground tangentially and curve up to the lip                        // 1 on the flat part, easing to 0 down the ramps
    if (j.type === 'gap') out -= j.h * prof * (1 - smoothstep01((al - 45) / 70)) * smoothstep01((al - (ROAD.halfW + 2.5)) / 4);   // the river cuts across the land but not under the road: a bridge carries it over       // a trench right across the road, tapering off up the hillsides
    else out += j.h * prof * (1 - smoothstep01((al - (ROAD.halfW + 2)) / 14));          // a table or a ledge, only as wide as the road
  }
  return out;
}
function roadAdjustedHeight(x, z, natural) {
  if (!roadQuery(x, z)) return natural;
  const q = ROADQ, inner = ROAD.halfW + 2, al = Math.abs(q.lat);
  const w = al <= inner ? 1 : 1 - smoothstep01((al - inner) / (ROAD.shoulder - 2));
  return natural + (q.h - natural) * w + roadFeatureDelta(q.s, q.lat);
}
function warehouseBodyDist(x, z, W = WAREHOUSE) {      // distance to the building itself
  const dx = Math.max(Math.abs(x - W.x) - W.hx, 0), dz = Math.max(Math.abs(z - W.z) - W.hz, 0);
  return Math.hypot(dx, dz);
}
function warehouseEdgeDist(x, z, W = WAREHOUSE) { return warehouseBodyDist(x, z, W); }
// The roof's top surface at x: eaves at the sides, a spine down the middle
function warehouseRoofY(x, W = WAREHOUSE) {
  const half = W.hx + 0.8;
  return W.floorY + W.wallH + 0.6 + W.ridge * Math.max(0, 1 - Math.abs(x - W.x) / half);
}
// Height of the roof at (x,z) for something at height refY: it only counts when you are on or above it
// (so you can still ride inside the building under the roof)
function warehouseSurface(x, z, refY) {
  for (const W of WAREHOUSES) {
    if (x >= W.x - W.hx - 0.8 && x <= W.x + W.hx + 0.8 && z >= W.z - W.hz - 1.2 && z <= W.z + W.hz + 0.8) {
      const y = warehouseRoofY(x, W);
      return refY >= y - 1.5 ? y : -1e9;
    }
  }
  return -1e9;
}
// ---- The Giant Tree (Big Hills only): 4x the biggest tree, 1,750 units behind the spawn. A wooden spiral ramp winds up around its trunk, up through
// a hollow of needles (the path carved through the inner greenery), with a flat landing and a straight exit road at three heights, each one out
// through a gap in the branch clusters to a launch lip at the rim: ride off it and glide down.
const GT = (() => {
  const sc = 760, R = 500, Wr = 30, cx = 0, cz = -1750, phi0 = Math.PI / 2, grade = 0.27;
  const g = { sc, R, Wr, cx, cz, phi0, y0: bigHillsHeight(cx, cz), rate: grade * (R + Wr / 2), pw: 70 / (R + Wr / 2), padFlat: 780, padBlend: 360, stripHalf: 14 };
  g.tiers = [[1.6, 3.0], [3.0, 2.7], [4.4, 2.35], [5.9, 1.95], [7.5, 1.5]].map(([b, r]) => ({ b: b * sc, H: 3.4 * sc, Rb: r * sc, Rin: R + Wr + 16 }));
  const foliageR = y => { let m = R + Wr; for (const t of g.tiers) if (y >= t.b && y <= t.b + t.H) m = Math.max(m, t.Rb + (t.Rin - t.Rb) * (y - t.b) / t.H); return m; };
  g.knots = [[0, 0]]; g.exits = [];
  let th = 0, y = 0;
  for (const e of [2.4, 3.3, 4.2]) {                       // the spiral climbs, then goes flat for a landing where the exit road leaves
    const yb = e * sc; th += (yb - y) / g.rate; const th0 = th; th += g.pw; y = yb;
    g.knots.push([th0, yb], [th, yb]);
    g.exits.push({ yb, th0, th1: th, phi: phi0 - (th0 + th) / 2, rEnd: foliageR(yb) + 90 });
  }
  g.thEnd = th; g.kmax = Math.floor(th / (2 * Math.PI)); g.reach = Math.max(...g.exits.map(e => e.rEnd)) + 40; g.reach2 = g.reach * g.reach;
  g.h = t => { const K = g.knots; if (t <= 0) return 0; for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * (t - K[i - 1][0]) / Math.max(1e-9, K[i][0] - K[i - 1][0]); return K[K.length - 1][1]; };
  g.layerTh = 0;
  // the track is banked 15 degrees toward the tree (outer edge higher), easing out to flat at the foot and at each landing where an exit road leaves
  g.tilt = Math.tan(15 * Math.PI / 180); g.rMid = R + Wr / 2;
  g.bankOf = (th, rho) => {
    let d = th < 0 ? 0 : th;                              // radians away from the nearest flat part
    for (const e of g.exits) { const dd = th < e.th0 ? e.th0 - th : th > e.th1 ? th - e.th1 : 0; if (dd < d) d = dd; }
    const f = Math.min(1, d / 0.3), k = f * f * (3 - 2 * f);
    return g.tilt * (Math.min(R + Wr, Math.max(R, rho)) - g.rMid) * k;
  };
  return g;
})();
// height of the highest turn of the ramp that is at or below refY (+1.5) at polar angle phi, or -1e9
function giantRampY(phi, refY, rho) {
  const TWO = Math.PI * 2, p = ((GT.phi0 - phi) % TWO + TWO) % TWO;
  for (let k = GT.kmax; k >= 0; k--) {
    const th = p + TWO * k; if (th > GT.thEnd) continue;
    const y = GT.y0 + GT.h(th) + GT.bankOf(th, rho);
    if (y <= refY + 1.5) { GT.layerTh = th; return y; }
  }
  return -1e9;
}
function giantSurface(x, z, refY) {
  const dx = x - GT.cx, dz = z - GT.cz, d2 = dx * dx + dz * dz;
  if (d2 > GT.reach2) return -1e9;
  const rho = Math.sqrt(d2); let best = -1e9;
  if (rho >= GT.R && rho <= GT.R + GT.Wr) best = giantRampY(Math.atan2(dz, dx), refY, rho);
  for (const e of GT.exits) {
    const ca = Math.cos(e.phi), sa = Math.sin(e.phi), along = dx * ca + dz * sa, lat = -dx * sa + dz * ca;
    if (along < GT.R || along > e.rEnd || Math.abs(lat) > GT.stripHalf) continue;
    let y = GT.y0 + e.yb; const u = along - (e.rEnd - 45); if (u > 0) y += 5 * (u / 45) * (u / 45);
    if (refY >= y - 1.5 && y > best) best = y;
  }
  return best;
}
function bigHillsWithWarehouse(x, z) {
  const h = bigHillsHeight(x, z);
  if (z > 30000) return h;                       // no tree, warehouse or dirt road out here
  { const d = Math.hypot(x - GT.cx, z - GT.cz); if (d < GT.padFlat + GT.padBlend) { const t = smoothstep01((d - GT.padFlat) / GT.padBlend); return GT.y0 + (h - GT.y0) * t; } }
  for (const W of WAREHOUSES) {
    const d = warehouseEdgeDist(x, z, W);
    if (d >= W.padFlat + W.padBlend) continue;
    if (d <= W.padFlat) return W.floorY;
    const t = (d - W.padFlat) / W.padBlend;
    return W.floorY + (h - W.floorY) * (t * t * (3 - 2 * t));
  }
  return roadAdjustedHeight(x, z, h);
}
function buildWarehouseBoxes(W) {
  const f = W.floorY, t = W.wall, H = W.wallH;
  const L = W.x - W.hx, R = W.x + W.hx, B = W.z - W.hz, F = W.z + W.hz;
  const add = (x0, x1, z0, z1, y0, y1) => W.boxes.push({ x0, x1, z0, z1, y0: f + y0, y1: f + y1 });
  add(L, R, F - t, F, 0, H);                      // back wall
  add(L, L + t, B, F, 0, H);                      // side walls
  add(R - t, R, B, F, 0, H);
  add(L, W.x - W.doorHalf, B, B + t, 0, H);       // front wall, either side of the door
  add(W.x + W.doorHalf, R, B, B + t, 0, H);
  add(W.x - W.doorHalf, W.x + W.doorHalf, B, B + t, W.doorH, H);   // above the door
  for (const cz of [W.z - 12, W.z + 2, W.z + 15]) for (const sx of [-1, 1]) {   // columns
    const cx = W.x + sx * 8.5; add(cx - 0.6, cx + 0.6, cz - 0.6, cz + 0.6, 0, H);
  }
  add(W.x - 14, W.x - 10.5, W.z + 17.5, W.z + 21.5, 0, 1.6);      // a few crates against the back wall
  add(W.x + 10.5, W.x + 14, W.z + 16, W.z + 21.5, 0, 2.4);
  add(W.x - 3, W.x + 0.6, W.z + 19.5, W.z + 21.5, 0, 1.2);
}
WAREHOUSES.forEach(buildWarehouseBoxes);

// ---- Levels: each has its own height function and colors; everything else (physics, AI, sky) is shared
const LEVELS = [
  {
    id: 'wavy', name: 'Wavy Hills', height: wavyHillsHeight,
    blurb: 'Rolling hills and the odd mountain',
    palette: { grassFrom: -20, grassRange: 55, trailMaxH: 110, rockStart: 85, rockRange: 75, snowStart: 185, snowRange: 85 },
    spawn: { x: 0, z: 0, yaw: 0 },
    preview: { cx: 0, cz: 400, w: 3200, h: 2400, relief: 5 },
    cloudHeight: 600,
  },
  {
    id: 'big', name: 'Big Hills', height: bigHillsWithWarehouse,
    blurb: 'Gentle plains that grow into giant mountains',
    fogDensity: 0.00004,
    palette: { grassFrom: -60, grassRange: 300, trailMaxH: 130, rockStart: 560, rockRange: 420, snowStart: 1150, snowRange: 550 },
    spawn: { x: 0, z: 0, yaw: 0 },
    preview: { cx: 0, cz: 33000, w: 92000, h: 69000, relief: 2.2 },
    cloudHeight: 2600,          // the cloud layer sits high, so the long climb takes you up through it
  },
  { id: 'locked-1', name: 'Coming soon', locked: true },
  { id: 'locked-2', name: 'Coming soon', locked: true },
];
let currentLevel = LEVELS[1];

// The rider currently being stepped (its height): lets the roof and ramp count as ground for it, only when it is above them
let groundRefY = -1e9;
function getTerrainHeight(x, z) {
  const h = currentLevel.height(x, z);
  if (groundRefY > -1e8 && WAREHOUSE.active) { const w = warehouseSurface(x, z, groundRefY); if (w > h) return w; const t = giantSurface(x, z, groundRefY); if (t > h) return t; }
  if (groundRefY > -1e8 && CAMP.surfaceY) { const c = CAMP.surfaceY(x, z, groundRefY); if (c > h) return c; }      // decks, bridges and roofs you can ride on
  return h;
}

function getTerrainNormal(x, z) {
  const eps = 0.5;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

// How close (0 = dead center) a point is to the winding dirt trail.
// Shared by the grip lookup and the terrain coloring so they always agree.
function getTrailValue(x, z) {
  return Math.abs(Math.sin(x * 0.015 + Math.cos(z * 0.015) * 2));
}

function getSurfaceGrip(x, z) {
  if (CAMP.grip) { const g = CAMP.grip(x, z); if (g) return g; }                 // ice, oil, wet rock... (campaign maps)
  if (getTrailValue(x, z) < TRAIL_THRESHOLD) {
    return { staticMu: 0.95, kineticMu: 0.62, slick: false }; // Packed dirt trail (higher bite)
  }
  return { staticMu: 0.72, kineticMu: 0.42, slick: false };   // Grass. `slick: true` (ice, mud, wet...) is the only way tyres may slide sideways
}

// ---- Bad ground: now and then a patch of loose, stony dirt with weeds growing out of it. It has little grip, and it is a bit rough.
// The world is cut into big squares and each one may hold one patch, always in the same place. Only on open grass: never on roads, buildings,
// steep slopes, rock or snow, and never right where you start.
const BAD_GROUND = { cell: 230, chance: 0.8, radius: [13, 27], edge: 5, clear: 85, mu: 0.4, bump: 0.085, color: new THREE.Color(0x77714f), dark: new THREE.Color(0x45422f) };
const badPatches = new Map();
function badPatchIn(ci, cj) {
  const key = ci * 65536 + cj;
  let p = badPatches.get(key);
  if (p === undefined) { if (badPatches.size > 20000) badPatches.clear(); badPatches.set(key, p = findBadPatch(ci, cj)); }
  return p;
}
function findBadPatch(ci, cj) {
  const B = BAD_GROUND, lv = currentLevel;
  if (lv.noGrass || debrisHash(ci, cj, 71) > B.chance) return null;
  const r = B.radius[0] + (B.radius[1] - B.radius[0]) * debrisHash(ci, cj, 72), room = r * 1.3 + 4;
  const x = ci * B.cell + room + (B.cell - 2 * room) * debrisHash(ci, cj, 73), z = cj * B.cell + room + (B.cell - 2 * room) * debrisHash(ci, cj, 74);
  if (Math.hypot(x - lv.spawn.x, z - lv.spawn.z) < B.clear + r) return null;
  const y = lv.height(x, z);
  if (y > lv.palette.rockStart - 10) return null;
  for (let k = 0; k <= 8; k++) {                                 // the middle and eight points around the edge
    const a = k * Math.PI / 4, px = k ? x + Math.cos(a) * room : x, pz = k ? z + Math.sin(a) * room : z;
    if (k && Math.abs(lv.height(px, pz) - y) > room * 0.55) return null;
    if (CAMP.bare && CAMP.bare(px, pz)) return null;
    if (CAMP.grip && CAMP.grip(px, pz)) return null;
    if (lv.id !== 'big') continue;
    if (Math.min(warehouseEdgeDist(px, pz, WAREHOUSE), warehouseEdgeDist(px, pz, WAREHOUSE2)) < WAREHOUSE.padFlat + 20) return null;
    if (roadQuery(px, pz) && ROADQ.d < ROAD.halfW + 6) return null;
    if (Math.hypot(px - GT.cx, pz - GT.cz) < GT.padFlat) return null;
  }
  return { x, z, r, seed: Math.floor(debrisHash(ci, cj, 75) * 1e6) };
}
function badGround(x, z) {                                       // 0 = ordinary ground ... 1 = well inside a patch
  const B = BAD_GROUND, p = badPatchIn(Math.floor(x / B.cell), Math.floor(z / B.cell));
  if (!p) return 0;
  const d = Math.hypot(x - p.x, z - p.z);
  if (d > p.r * 1.3) return 0;
  return smoothstep01((p.r * (0.7 + 0.6 * smoothNoise(x * 0.09 + p.seed, z * 0.09)) - d) / B.edge);      // a ragged edge
}
function badBump(x, z) { return (Math.sin(x * 1.9 + Math.sin(z * 0.7)) * Math.sin(z * 1.6 + Math.sin(x * 0.9)) - 0.2) * BAD_GROUND.bump; }

// ---- 5c. Terrain coloring -------------------------------------------------

const tempColor = new THREE.Color();


// Breaks up the all-white peaks with soft cool blue-gray mottling so the shape of the mountain reads.
const _snowBlue = new THREE.Color(0x8196ac);
function shadeSnow(x, z) {
  const n1 = smoothNoise(x * 0.004, z * 0.004), n2 = smoothNoise(x * 0.015 + 40, z * 0.015 - 17), n3 = smoothNoise(x * 0.06 - 9, z * 0.06 + 23);
  tempColor.lerp(_snowBlue, Math.min(1, 0.25 + n1 * 0.45 + n2 * 0.35 + n3 * 0.15));
}

// Returns a shared temp color for the given world position and terrain height.
// trailScale (0..1) fades a map's own thin markings on coarse grids, where they are narrower than a cell.
// dirt (0..1) mixes in the colour of the dirt trail. Whether a spot IS on the trail is decided per pixel by the ground
// shader (see applyGroundDetail): decided per vertex, a trail on a hillside had zigzag edges as wide as a grid cell.
function getTerrainColor(height, x, z, trailScale = 1, palette = currentLevel.palette, dirt = 0) {
  const c = TERRAIN_COLORS, p = palette;
  tempColor.copy(c.grassLow).lerp(c.grassHigh, Math.min(1, Math.max(0, (height - p.grassFrom) / p.grassRange)));
  if (dirt > 0 && height < p.trailMaxH) tempColor.lerp(c.dirt, 0.75 * dirt);
  if (trailScale > 0.5) {                                   // bad ground: dry dirt, blotchy (not on the far, coarse grids)
    const bad = badGround(x, z);
    if (bad > 0) { tempColor.lerp(BAD_GROUND.color, 0.9 * bad); tempColor.lerp(BAD_GROUND.dark, 0.8 * bad * smoothNoise(x * 0.21 + 7, z * 0.21 - 3)); }
  }
  if (height > p.rockStart) tempColor.lerp(c.rock, Math.min(1, (height - p.rockStart) / p.rockRange));
  if (height > p.snowStart) {
    tempColor.lerp(c.snow, Math.min(0.92, (height - p.snowStart) / p.snowRange));
    shadeSnow(x, z);
  }
  if (WAREHOUSE.active) {
    const d = Math.min(warehouseEdgeDist(x, z, WAREHOUSE), warehouseEdgeDist(x, z, WAREHOUSE2));
    if (d < WAREHOUSE.padFlat) {
      const k = 0.85 + 0.15 * hash2D(Math.floor(x * 0.5), Math.floor(z * 0.5));
      tempColor.r = 0.44 * k; tempColor.g = 0.45 * k; tempColor.b = 0.46 * k; tempColor.lerp(c.dirt, d > 6 ? Math.min(0.7, (d - 6) / 8 * 0.7) : 0);
    }
    if (roadQuery(x, z)) {                                   // the dirt road: packed light earth, a little patchy
      const k = 1 - smoothstep01((Math.abs(ROADQ.lat) - ROAD.halfW + 1) / 4);
      if (k > 0) { tempColor.lerp(ROAD_COLOR, 0.9 * k); { const m = 0.92 + 0.16 * hash2D(Math.floor(x * 0.4), Math.floor(z * 0.4)); tempColor.r *= m; tempColor.g *= m; tempColor.b *= m; } }
    }
  }
  if (p.paint) p.paint(height, x, z, trailScale);          // a map's own touches (tarmac, quarry benches, snow ruts)
  return tempColor;
}

// ---- 5d. Nested level-of-detail grids -------------------------------------
//
// The ground is drawn as 7 nested square grids ("clipmap" rings of detail):
//   * Level 0 is the finest (4-unit cells) and surrounds the player.
//   * Each next level has cells twice as big and covers twice the distance.
//   * Every vertex height comes from getTerrainHeight() at its real world position, the very same
//     function the physics uses, so what you see is where the wheels actually touch.
//   * Every grid follows the player, snapping to multiples of the NEXT level's cell size, so a
//     grid's edge always lands exactly on a vertex line of the coarser grid beneath it.
//   * Moving only computes the newly exposed rows/columns; everything else is shifted over.
//   * SEAMS: the outer band of each grid ("morph band") glides toward the coarser grid's surface,
//     so at the very edge the two meshes meet exactly: no cracks, no steps.
//   * OVERLAP: a coarse grid is sunk far below the finer grid sitting on top of it. The sink fades
//     to zero at the finer grid's edge, so the coarse mesh never pokes through or flickers.

function smoothstep01(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

function createTerrainLevel(index, cell) {
  const cfg = TERRAIN_LOD;
  const N = cfg.segments;          // cells per side
  const V = N + 1;                 // vertices per side
  const half = N / 2;
  const count = V * V;
  const hasCoarser = index < cfg.levels - 1;
  const trailScale = Math.min(1, cfg.trailFadeCell / cell), dirtScale = Math.min(1, cfg.dirtFadeCell / cell);
  const dirtNear = TRAIL_THRESHOLD + 0.05 * cell;   // a vertex with a trail value above this has no trail in any triangle it touches
  const halfSize = half * cell;                 // world half-width of this grid
  const bandSize = halfSize * cfg.morphBand;    // width of the morph band / hidden-drop band

  // --- Geometry: x and z never change (the mesh itself moves); y, normals, colors are rewritten
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const dirts = new Float32Array(count * 3);       // what the dirt trail adds to the color here (the shader adds it on the trail only)
  for (let iz = 0; iz < V; iz++) {
    for (let ix = 0; ix < V; ix++) {
      const i = (iz * V + ix) * 3;
      positions[i] = (ix - half) * cell;
      positions[i + 2] = (iz - half) * cell;
      normals[i + 1] = 1;
    }
  }

  // Two triangles per cell, split along the (ix,iz)->(ix+1,iz+1) diagonal in EVERY level so the
  // fine and coarse triangles line up exactly. Counter-clockwise seen from above.
  const indices = new Uint16Array(N * N * 6);
  let k = 0;
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const a = iz * V + ix;
      const b = a + 1;
      const d = a + V;
      const c = d + 1;
      indices[k++] = a; indices[k++] = d; indices[k++] = c;
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
    }
  }

  const geo = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  const normalAttr = new THREE.BufferAttribute(normals, 3);
  const colorAttr = new THREE.BufferAttribute(colors, 3);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  normalAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  const dirtAttr = new THREE.BufferAttribute(dirts, 3);
  dirtAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', positionAttr);
  geo.setAttribute('normal', normalAttr);
  geo.setAttribute('color', colorAttr);
  geo.setAttribute('dirt', dirtAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  // One material per level so the debug view (L key) can tint each ring
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.05 });
  applyGroundDetail(material);   // texture + patches (see 5e)
  // Coarser rings are nudged slightly farther away in the depth buffer, so where two rings
  // coincide (right at a seam) the finer one always wins instead of flickering.
  material.polygonOffset = true;
  material.polygonOffsetFactor = index;
  material.polygonOffsetUnits = index;
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;          // the close shadow map covers the area around the player, the far one the rest
  mesh.frustumCulled = false;         // heights change every move, so the bounding sphere can't be trusted
  mesh.renderOrder = index;           // finest first: coarser grids hidden underneath fail the depth test cheaply
  scene.add(mesh);

  // --- Morph tables (fixed per level): how far each vertex glides toward the coarser grid
  const morphWeight = new Float32Array(count);
  const morphKind = new Uint8Array(count); // 0 none, 1 avg left/right, 2 avg down/up, 3 avg diagonal
  if (hasCoarser) {
    for (let iz = 0; iz < V; iz++) {
      for (let ix = 0; ix < V; ix++) {
        const ring = Math.max(Math.abs(ix - half), Math.abs(iz - half)) * cell;
        const w = smoothstep01((ring - (halfSize - bandSize)) / bandSize); // 0 inside, 1 at the edge
        const i = iz * V + ix;
        const oddX = ix & 1;
        const oddZ = iz & 1;
        // Even/even vertices sit exactly on the coarser grid already. The others lie halfway
        // between coarse vertices and are pulled onto the coarse surface.
        const kind = oddX ? (oddZ ? 3 : 1) : (oddZ ? 2 : 0);
        morphWeight[i] = w;
        morphKind[i] = w > 0 ? kind : 0;
      }
    }
  }

  // --- Cached true heights/colors for the grid's current position (world-aligned, so they can be shifted)
  const raw = new Float32Array(count);
  const tmpRaw = new Float32Array(count);
  const tmpColor = new Float32Array(count * 3);
  const tmpDirt = new Float32Array(count * 3);
  let initialized = false;
  let baseIx = 0;   // world cell index of vertex (0, 0)
  let baseIz = 0;

  const level = {
    index, cell, halfSize, bandSize, material, mesh, positions, normals, colors,
    snapX: 0, snapZ: 0,   // world position of the grid's center

    // Forget everything (a new level has different heights): the next moveTo rebuilds the whole grid
    invalidate() { initialized = false; },

    // Would moveTo() actually shift this grid? (cheap check, no work done)
    wantsMove(centerX, centerZ) {
      if (!initialized) return true;
      const cx = Math.round(centerX / (cell * 2)) * 2;
      const cz = Math.round(centerZ / (cell * 2)) * 2;
      return cx - half !== baseIx || cz - half !== baseIz;
    },

    // How far (world units) the player is from this grid's center (Infinity if never built)
    offCenter(centerX, centerZ) {
      if (!initialized) return Infinity;
      return Math.max(Math.abs(centerX - level.snapX), Math.abs(centerZ - level.snapZ));
    },

    // Re-centers on the player. Returns true if the grid moved.
    moveTo(centerX, centerZ) {
      // Snap to multiples of TWO cells (= the next coarser level's cell size)
      const cx = Math.round(centerX / (cell * 2)) * 2;
      const cz = Math.round(centerZ / (cell * 2)) * 2;
      const newBaseIx = cx - half;
      const newBaseIz = cz - half;
      if (initialized && newBaseIx === baseIx && newBaseIz === baseIz) return false;

      // How far the grid shifted, in cells (a first build or a huge jump recomputes everything)
      let dix = newBaseIx - baseIx;
      let diz = newBaseIz - baseIz;
      if (!initialized || Math.abs(dix) >= V || Math.abs(diz) >= V) { dix = V; diz = V; }

      for (let iz = 0; iz < V; iz++) {
        const sz = iz + diz;
        for (let ix = 0; ix < V; ix++) {
          const sx = ix + dix;
          const dst = iz * V + ix;
          if (sz >= 0 && sz < V && sx >= 0 && sx < V) {
            // Already known: just move it over
            const src = sz * V + sx;
            tmpRaw[dst] = raw[src];
            tmpColor[dst * 3] = colors[src * 3];
            tmpColor[dst * 3 + 1] = colors[src * 3 + 1];
            tmpColor[dst * 3 + 2] = colors[src * 3 + 2];
            tmpDirt[dst * 3] = dirts[src * 3];
            tmpDirt[dst * 3 + 1] = dirts[src * 3 + 1];
            tmpDirt[dst * 3 + 2] = dirts[src * 3 + 2];
          } else {
            // Newly exposed edge: sample the real terrain
            const wx = (newBaseIx + ix) * cell;
            const wz = (newBaseIz + iz) * cell;
            const h = getTerrainHeight(wx, wz);
            const col = getTerrainColor(h, wx, wz, trailScale);
            tmpRaw[dst] = h;
            tmpColor[dst * 3] = col.r;
            tmpColor[dst * 3 + 1] = col.g;
            tmpColor[dst * 3 + 2] = col.b;
            const near = getTrailValue(wx, wz) < dirtNear;
            if (near) getTerrainColor(h, wx, wz, trailScale, undefined, dirtScale);   // again with dirt (col is the same scratch color)
            tmpDirt[dst * 3] = near ? col.r - tmpColor[dst * 3] : 0;
            tmpDirt[dst * 3 + 1] = near ? col.g - tmpColor[dst * 3 + 1] : 0;
            tmpDirt[dst * 3 + 2] = near ? col.b - tmpColor[dst * 3 + 2] : 0;
          }
        }
      }
      raw.set(tmpRaw);
      colors.set(tmpColor);
      dirts.set(tmpDirt);

      baseIx = newBaseIx;
      baseIz = newBaseIz;
      initialized = true;
      level.snapX = cx * cell;
      level.snapZ = cz * cell;
      mesh.position.set(level.snapX, 0, level.snapZ);

      // Lighting normals from the true heights (central differences)
      for (let iz = 0; iz < V; iz++) {
        const izD = Math.max(0, iz - 1);
        const izU = Math.min(V - 1, iz + 1);
        for (let ix = 0; ix < V; ix++) {
          const ixL = Math.max(0, ix - 1);
          const ixR = Math.min(V - 1, ix + 1);
          const gx = (raw[iz * V + ixR] - raw[iz * V + ixL]) / ((ixR - ixL) * cell);
          const gz = (raw[izU * V + ix] - raw[izD * V + ix]) / ((izU - izD) * cell);
          const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
          const i = (iz * V + ix) * 3;
          normals[i] = -gx * inv;
          normals[i + 1] = inv;
          normals[i + 2] = -gz * inv;
        }
      }
      normalAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      dirtAttr.needsUpdate = true;
      return true;
    },

    // Writes the displayed heights: true height + edge morph + sinking under the finer grid.
    // `finer` is the next finer level (or null for level 0).
    // `partial`: only the finer grid moved, so just redo the vertices near its footprint.
    refreshDisplay(finer, partial) {
      let ix0 = 0, ix1 = V - 1, iz0 = 0, iz1 = V - 1;     // loop range
      let fx0 = 1, fx1 = 0, fz0 = 1, fz1 = 0;              // vertices that sink (empty by default)

      if (finer) {
        // The finer grid's footprint (including its blend band), in this grid's vertex indices
        const loX = v => Math.floor((v - level.snapX) / cell + half) - 1;
        const hiX = v => Math.ceil((v - level.snapX) / cell + half) + 1;
        const loZ = v => Math.floor((v - level.snapZ) / cell + half) - 1;
        const hiZ = v => Math.ceil((v - level.snapZ) / cell + half) + 1;
        fx0 = Math.max(0, loX(finer.snapX - finer.halfSize));
        fx1 = Math.min(V - 1, hiX(finer.snapX + finer.halfSize));
        fz0 = Math.max(0, loZ(finer.snapZ - finer.halfSize));
        fz1 = Math.min(V - 1, hiZ(finer.snapZ + finer.halfSize));
        if (partial) {
          // The old footprint was only a few of this grid's cells away; pad generously to cover both
          ix0 = Math.max(0, fx0 - 8); ix1 = Math.min(V - 1, fx1 + 8);
          iz0 = Math.max(0, fz0 - 8); iz1 = Math.min(V - 1, fz1 + 8);
        }
      }

      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const i = iz * V + ix;
          let y = raw[i];

          const kind = morphKind[i];
          if (kind) {
            let target;
            if (kind === 1) target = 0.5 * (raw[i - 1] + raw[i + 1]);
            else if (kind === 2) target = 0.5 * (raw[i - V] + raw[i + V]);
            else target = 0.5 * (raw[i - V - 1] + raw[i + V + 1]);
            y += (target - y) * morphWeight[i];
          }

          if (ix >= fx0 && ix <= fx1 && iz >= fz0 && iz <= fz1) {
            const wx = level.snapX + (ix - half) * cell;
            const wz = level.snapZ + (iz - half) * cell;
            const d = Math.max(Math.abs(wx - finer.snapX), Math.abs(wz - finer.snapZ));
            const tt = (d - (finer.halfSize - finer.bandSize)) / finer.bandSize;
            if (tt < 1) y -= cfg.hiddenDrop * (1 - smoothstep01(tt)); // full sink inside, none at the finer edge
          }

          positions[i * 3 + 1] = y;
        }
      }
      positionAttr.needsUpdate = true;
    },
  };

  return level;
}


// ---- 5e. Ground detail: texture + scattered debris --------------------------
//
// Two cheap tricks make the ground feel like it is moving under you without touching its style:
//   1. TEXTURE: a small tiling noise texture is read by the terrain shader (one lookup per pixel)
//      to add patches of golden hay, lush green and bare dirt, plus fine crumbs and blades near the
//      bike. It blurs away with distance on its own (mipmaps), so there is no shimmering.
//   2. DEBRIS: instanced grass tufts and pebbles/rocks in two rings around the player. They are
//      recycled as you ride (nothing is created or destroyed), shrink to nothing at the edge of
//      each ring so they never pop, and each ring is only two draw calls.
// The "Ground detail" checkbox turns both off.

const GROUND_DETAIL = {
  textureSize: 256,        // noise texture (tiles forever, mipmapped)
  layers: [
    // cell = world units between debris spots, radius = cells out from the player in each direction
    { name: 'near', cell: 3.4, radius: 16, tuftChance: 0.60, rockChance: 0.60, tuftSize: [0.35, 0.85], rockSize: [0.05, 0.30] },
    { name: 'far',  cell: 9.0, radius: 15, tuftChance: 0.50, rockChance: 0.32, tuftSize: [0.7, 1.5],   rockSize: [0.30, 1.00] },
  ],
};

const groundDetail = {
  enabled: true,
  strength: { value: 1 },
  texture: { value: null },
  grit: { value: 0 },     // 1 = bumpy ground grit on (the "Ground Grit" checkbox)
  data: null,             // the raw noise (also read in JS so debris colors match the ground patches)
};

// Tiling value noise in four channels (broad patches, medium grain, fine speckle, more broad patches)
function buildGroundDetailTexture() {
  const S = GROUND_DETAIL.textureSize;
  const data = new Uint8Array(S * S * 4);
  let seed = 90210;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  const makeLattice = f => { const a = new Float32Array(f * f); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const sampleLattice = (a, f, u, v) => {
    const fx = u * f, fy = v * f;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const x0 = ix % f, x1 = (ix + 1) % f, y0 = iy % f, y1 = (iy + 1) % f;
    const p00 = a[y0 * f + x0], p10 = a[y0 * f + x1], p01 = a[y1 * f + x0], p11 = a[y1 * f + x1];
    return p00 + (p10 - p00) * tx + (p01 - p00) * ty + (p00 - p10 - p01 + p11) * tx * ty;
  };

  // [lattice sizes, weights] for each channel R, G, B, A
  const channels = [
    { f: [5, 11], w: [0.6, 0.4] },
    { f: [16, 32], w: [0.55, 0.45] },
    { f: [64, 128], w: [0.55, 0.45] },
    { f: [7, 13], w: [0.6, 0.4] },
  ];
  channels.forEach((ch, c) => {
    const lat = ch.f.map(makeLattice);
    const vals = new Float32Array(S * S);
    let lo = 1e9, hi = -1e9;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let v = 0;
        for (let k = 0; k < lat.length; k++) v += ch.w[k] * sampleLattice(lat[k], ch.f[k], x / S, y / S);
        vals[y * S + x] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    for (let i = 0; i < vals.length; i++) data[i * 4 + c] = Math.round(255 * (vals[i] - lo) / (hi - lo));   // stretched to use the whole 0..1 range
  });
  return data;
}

groundDetail.data = buildGroundDetailTexture();
{
  const S = GROUND_DETAIL.textureSize;
  const tex = new THREE.DataTexture(groundDetail.data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);
  tex.needsUpdate = true;
  groundDetail.texture.value = tex;
}

// Reads the same noise in JS (nearest texel) so debris can follow the ground's patches.
// repeat = world units per texture tile, channel 0..3 = R,G,B,A, returns 0..1
function sampleGroundNoise(x, z, repeat, channel, offsetU = 0, offsetV = 0) {
  const S = GROUND_DETAIL.textureSize;
  let u = (x / repeat + offsetU) % 1; if (u < 0) u += 1;
  let v = (z / repeat + offsetV) % 1; if (v < 0) v += 1;
  return groundDetail.data[((Math.floor(v * S) * S) + Math.floor(u * S)) * 4 + channel] / 255;
}

// How strongly a spot is inside a golden-hay patch (0..1) - the same field the terrain shader paints
function getHayPatch(x, z) {
  const n = 0.55 * sampleGroundNoise(x, z, 380, 0) + 0.45 * sampleGroundNoise(x, z, 141, 0, 0.37, 0.61);
  return smoothstep01((n - 0.57) / 0.15);
}

/* ----------------------------------------------------------------------------
   5f. SURFACE PHOTOS (planks, tin, rust, chipped paint, concrete, stone, bark, mud ...)
   textures/surfaces.jpg holds 18 photos, 4 across, 512 pixels each. textures/surfaces_normal.jpg holds their bumps in grey: the slope to the right in the
   left half, the slope up in the right half. Both become texture arrays, so one material can wear any of them, and a whole town is still one shader.
   The photos only bring the wear: they are divided by their average color (SURF_MEAN), so everything keeps the color it is given.
   Until they have loaded, or where they can't be (opened straight from disk, WebGL 1), uSurfOn is 0 and every surface looks the way it was drawn before.
   -------------------------------------------------------------------------- */
const SURF = { plank: 0, tin: 1, rust: 2, paint: 3, concrete: 4, stone: 5, rock: 6, bark: 7, brick: 8, shingle: 9, asphalt: 10, denim: 11, mud: 12, grass: 13, gravel: 14, leaves: 15, canvas: 16, snow: 17 };
const SURF_MEAN = [[0.349, 0.274, 0.208], [0.433, 0.427, 0.419], [0.368, 0.213, 0.117], [0.569, 0.475, 0.295], [0.457, 0.437, 0.399], [0.43, 0.37, 0.276], [0.484, 0.388, 0.297], [0.364, 0.294, 0.227], [0.458, 0.263, 0.158],
  [0.318, 0.313, 0.3], [0.289, 0.287, 0.27], [0.383, 0.377, 0.375], [0.26, 0.23, 0.185], [0.378, 0.351, 0.245], [0.281, 0.261, 0.236], [0.223, 0.175, 0.103], [0.515, 0.441, 0.327], [0.456, 0.456, 0.462]];
const SURF_OK = renderer.capabilities.isWebGL2;
const surfWant = { on: loadSetting('photos', GFX_PHONE ? '0' : '1') === '1', load: null, ready: false };         // the "Photo textures" checkbox (off by default with the Phone preset)
const surf = { uSurfOn: { value: 0 }, uSurfC: { value: null }, uSurfN: { value: null } };
if (SURF_OK) {
  const N = 512, COUNT = SURF_MEAN.length, ACROSS = 4;
  const array = (data, size, rg) => {
    const t = new THREE.DataTexture2DArray(data, size, size, COUNT); t.format = rg ? THREE.RGFormat : THREE.RGBAFormat; if (rg) t.internalFormat = 'RG8'; t.type = THREE.UnsignedByteType; t.unpackAlignment = 1;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = Math.min(GFX_PHONE ? 2 : 4, renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t;
  };
  surf.uSurfC.value = array(new Uint8Array(4 * COUNT).fill(128), 1, false); surf.uSurfN.value = array(new Uint8Array(2 * COUNT).fill(128), 1, true);
  const picture = file => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'textures/' + file + '?v=' + GAME_VERSION; });
  const cut = (g, img, x, y) => { g.drawImage(img, x, y, N, N, 0, 0, N, N); return g.getImageData(0, 0, N, N).data; };
  surfWant.load = () => { surfWant.load = null; Promise.all([picture('surfaces.jpg'), picture('surfaces_normal.jpg')]).then(async ([col, nor]) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), C = new Uint8Array(N * N * 4 * COUNT), B = new Uint8Array(N * N * 2 * COUNT);
    for (let i = 0; i < COUNT; i++) {
      const x = (i % ACROSS) * N, y = Math.floor(i / ACROSS) * N, at = i * N * N; C.set(cut(g, col, x, y), at * 4);
      for (let k = 0; k < 2; k++) { const d = cut(g, nor, x + k * ACROSS * N, y); for (let j = 0, o = at * 2 + k; j < N * N; j++, o += 2) B[o] = d[j * 4]; }
      await new Promise(r => setTimeout(r, 0));                                     // one photo at a time, so the title screen keeps moving
    }
    surf.uSurfC.value.dispose(); surf.uSurfN.value.dispose(); surf.uSurfC.value = array(C, N, false); surf.uSurfN.value = array(B, N, true); surfWant.ready = true; surf.uSurfOn.value = surfWant.on ? 1 : 0;
  }).catch(() => {}); };
}
const surfWait = async () => { for (let i = 0; i < 80 && surfWant.on && !surfWant.ready; i++) await new Promise(r => setTimeout(r, 100)); };      // (for the benchmark: until the photos are there)
function setPhotoTextures(on) { surfWant.on = on; if (on && surfWant.load) surfWant.load(); surf.uSurfOn.value = on && surfWant.ready ? 1 : 0; }
setPhotoTextures(surfWant.on);
// `d*` are the changes of uv over one pixel, taken before any jump in it (another board, another side of a box), so no seams show
const SURF_GLSL = `
precision highp sampler2DArray;
uniform sampler2DArray uSurfC; uniform sampler2DArray uSurfN; uniform float uSurfOn;
const vec3 SURF_MEAN[${SURF_MEAN.length}] = vec3[${SURF_MEAN.length}](${SURF_MEAN.map(m => 'vec3(' + m.map(v => v.toFixed(3)).join(', ') + ')').join(', ')});
vec3 surfPhoto(int L, vec2 uv, vec2 dx, vec2 dy) { return textureGrad(uSurfC, vec3(uv, float(L)), dx, dy).rgb; }
vec3 surfWear(int L, vec2 uv, vec2 dx, vec2 dy) { return min(surfPhoto(L, uv, dx, dy) / SURF_MEAN[L], vec3(2.0)); }             // 1 = the plain color
vec2 surfSlope(int L, vec2 uv, vec2 dx, vec2 dy) { return textureGrad(uSurfN, vec3(uv, float(L)), dx, dy).rg * 2.0 - 1.0; }
// Tilts the normal by the slopes of a bump map. e: the place seen from the camera
vec3 surfTilt(vec3 e, vec3 n, vec2 slope, vec2 dx, vec2 dy, float face) {
  vec3 q0 = dFdx(e), q1 = dFdy(e), a = cross(q1, n), b = cross(n, q0), T = a * dx.x + b * dy.x, B = a * dx.y + b * dy.y; float d = max(dot(T, T), dot(B, B));
  if (d < 1e-20) return n;
  float graze = smoothstep(0.03, 0.3, abs(dot(n, normalize(e))));                     // seen almost edge on, bumps would only sparkle
  vec3 r = (T * slope.x + B * slope.y) * (face * inversesqrt(d) * graze) + n; return normalize(r);
}`;

// Real ground close to you: grass, stony dirt, bare rock on the steep parts, or snow, by the color of the ground. Each photo is laid down twice, small and (turned) large,
// so its pattern doesn't show from the saddle, and it fades out before it would shimmer.
const GROUND_PHOTO = `
        float photoNear = 1.0 - smoothstep(260.0, 900.0, dCam);
        vec3 PX = dFdx(-vViewPosition) * mat3(viewMatrix), PY = dFdy(-vViewPosition) * mat3(viewMatrix);       // one pixel in the world (taken from the camera: far from the middle of the map the place itself is too coarse, and the bumps would come out as dots)
        vec3 gn = normalize(cross(PX, PY)); float steep = 1.0 - abs(gn.y), snowy = max(1.0 - notSnow, smoothstep(-0.015, 0.02, base.b - base.r) * smoothstep(0.46, 0.60, lum) * (1.0 - grassy)); float G = grassy * (1.0 - 0.75 * max(bare, 0.4 * hay)) * (1.0 - snowy);
        float R = smoothstep(0.16, 0.34, steep) * (1.0 - G) * (1.0 - snowy) * (1.0 - smoothstep(1500.0, 3200.0, dCam)); const mat2 turn = mat2(0.80, 0.60, -0.60, 0.80); vec2 wq = turn * wp;
        if (uSurfOn > 0.5 && G > 0.02) {                                                     // dry, trampled and darker patches in the grass, also far away (the small ones not: from afar they would stand in rows)
          float m1 = mix(0.5, texture2D(uDetailTex, wq / 330.0).a, 0.6) + mix(0.5, texture2D(uDetailTex, wp / 97.0).r, 1.0 - smoothstep(350.0, 1200.0, dCam)) * 0.4 - 0.2, m2 = texture2D(uDetailTex, wq / 1270.0 + 0.37).r;
          float dry = smoothstep(0.42, 0.66, m1 * 0.6 + m2 * 0.4), dark = 1.0 - smoothstep(0.32, 0.50, m1);
          diffuseColor.rgb *= mix(vec3(1.0), mix(mix(vec3(0.90, 0.86, 0.80), vec3(1.22, 0.98, 0.74), dry), vec3(0.72, 0.78, 0.74), dark * 0.7), G);
        }
        if (uSurfOn > 0.5 && (photoNear > 0.0 || R > 0.0)) {
          vec2 X = PX.xz, Y = PY.xz, XQ = turn * X, YQ = turn * Y; vec3 T = vec3(0.0), far = vec3(1.0); vec2 b = vec2(0.0);
          // How much of the ground is grass, dirt and snow. Where two mix, the weaker one gives way: every photo that isn't looked up saves time.
          float g = smoothstep(0.2, 0.8, G) * (1.0 - R), sn = smoothstep(0.2, 0.8, snowy), D = max(0.0, 1.0 - g - R - sn);
          // (each photo is only looked up while its detail is still bigger than a pixel)
          #define GROUND_LAY(L, W, S, F, A, K) if (W > 0.02) { float n = 1.0 - smoothstep(0.045 * S, 0.12 * S, fwp + 0.6 * steep); far = surfWear(L, wq / F, XQ / F, YQ / F); vec3 t = mix(vec3(1.0), far, A); if (n > 0.0) { t *= mix(vec3(1.0), surfWear(L, wp / S, X / S, Y / S), n); b += W * surfSlope(L, wp / S, X / S, Y / S); } T += W * mix(vec3(1.0), t, K); }
          if (photoNear > 0.0 && R < 0.98) {
            GROUND_LAY(14, D, 6.5, 37.0, 0.6, 0.72) GROUND_LAY(17, sn, 7.0, 40.0, 0.6, 0.4) GROUND_LAY(13, g, 5.5, 23.0, 0.15, 0.8)
            if (g > 0.02) diffuseColor.rgb = mix(diffuseColor.rgb, far * SURF_MEAN[13] * vec3(1.68, 1.80, 1.25) * (0.35 + lum), 0.46 * g * photoNear);           // (some of the photo's own straw and earth between the green)
          }
          T = mix(vec3(1.0 - R), T, photoNear);
          if (R > 0.02) {                                                                  // cliffs: laid on from the side, so the rock isn't stretched down the wall
            vec3 P = vDetailPos; bool side = steep > 0.35, alongZ = abs(gn.x) > abs(gn.z); vec2 r = !side ? P.xz : alongZ ? P.zy : P.xy, rx = !side ? PX.xz : alongZ ? PX.zy : PX.xy, ry = !side ? PY.xz : alongZ ? PY.zy : PY.xy;
            // The photo starts somewhere else in every patch of the wall, so it never lines up into a grid
            vec4 w = texture2D(uDetailTex, turn * r / 210.0); float k = w.g * 14.0, i = floor(k), f = smoothstep(0.3, 0.7, k - i); vec2 o1 = sin(vec2(3.0, 7.0) * i), o2 = sin(vec2(3.0, 7.0) * (i + 1.0)); r /= 11.0; rx /= 11.0; ry /= 11.0;
            vec3 t = f < 1.0 ? surfWear(6, r + o1, rx, ry) : vec3(0.0); if (f > 0.0) t = mix(t, surfWear(6, r + o2, rx, ry), f);
            T += R * t * (0.8 + 0.4 * w.r); if (fwp < 0.5) b += R * surfSlope(6, r + (f < 0.5 ? o1 : o2), rx, ry); if (R > 0.5) { X = rx; Y = ry; }
          }
          diffuseColor.rgb *= T;
          gPhoto = photoNear; gSlope = b * mix(1.9, 1.2, g) * (1.0 - smoothstep(0.12, 0.45, fwp)); gDx = X; gDy = Y;
        }`;
// Adds the detail to a terrain material's shader (same code for every ring, so one shader program)
// Little height field for the ground grit: pebbles, clods and grass-tuft bumps from the existing noise texture
const GRIT_GLSL = `
// How much of a repeating noise layer of the given world scale survives at this pixel size (texels per pixel):
// layers fade to neutral before they get finer than the screen can show, so they never turn into moire
float octFade(float fw, float scale) { return 1.0 - smoothstep(1.3, 3.4, fw / scale * 256.0); }
float gritHeight(vec2 wp, float fw) {
  float a = mix(0.5, texture2D(uDetailTex, wp / 8.0 + vec2(0.31, 0.77)).g, octFade(fw, 8.0));
  float b = mix(0.5, texture2D(uDetailTex, wp / 3.0 + vec2(0.62, 0.18)).b, octFade(fw, 3.0));
  float c = mix(0.5, texture2D(uDetailTex, wp / 1.2 + vec2(0.11, 0.53)).g, octFade(fw, 1.2));
  return 0.45 * a + 0.35 * b + 0.20 * c;
}
`;
const HILL_GLSL = `
uniform sampler2D uHtTex;
uniform vec4 uHt;
uniform float uHtMax;
uniform vec3 uSunL;
uniform float uHillAmt;
float htAt(vec2 wp) {
  vec2 g = (wp - uHt.xy) / uHt.z;
  ivec2 i = ivec2(floor(g)); vec2 f = fract(g); ivec2 m = ivec2(int(uHt.w) - 1);
  float a = texelFetch(uHtTex, clamp(i, ivec2(0), m), 0).r;
  float b = texelFetch(uHtTex, clamp(i + ivec2(1, 0), ivec2(0), m), 0).r;
  float c = texelFetch(uHtTex, clamp(i + ivec2(0, 1), ivec2(0), m), 0).r;
  float d = texelFetch(uHtTex, clamp(i + ivec2(1, 1), ivec2(0), m), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float hillShadow(vec3 p) {
  if (uHillAmt < 0.001) return 1.0;
  p.y = max(p.y, htAt(p.xz));       // where two detail rings meet, a sliver of the coarse one dips under the ground: shade it like the surface, or it shows as a dark line across the land
  float res = 1.0, t = 10.0, hw = uHt.w * uHt.z * 0.5;
  vec2 mid = uHt.xy + hw;
  for (int k = 0; k < 24; k++) {
    vec3 q = p + uSunL * t;
    if (q.y > uHtMax) break;
    vec2 e = abs(q.xz - mid) / hw;
    if (max(e.x, e.y) >= 1.0) break;
    float edge = 1.0 - smoothstep(0.82, 1.0, max(e.x, e.y));
    float clear = (q.y - htAt(q.xz) + 1.2) / (0.07 * t + 3.0);
    res = min(res, mix(1.0, clamp(clear, 0.0, 1.0), edge));
    t *= 1.28;
  }
  return mix(1.0, res, uHillAmt);
}
`;
function applyGroundDetail(material) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uDetailTex = groundDetail.texture;
    shader.uniforms.uDetailStrength = groundDetail.strength;
    shader.uniforms.uGrit = groundDetail.grit;
    for (const name of ['uTime', 'uCover', 'uSoftness', 'uCloudScale', 'uWind', 'uCloudH', 'uShadowDir', 'uShadowAmt']) shader.uniforms[name] = skyUniforms[name];
    for (const name in hillUniforms) shader.uniforms[name] = hillUniforms[name];
    if (SURF_OK) Object.assign(shader.uniforms, surf);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 dirt;\nvarying vec3 vDirt;\nvarying vec3 vDetailPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDirt = dirt;\nvDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDirt;\nvarying vec3 vDetailPos;\nuniform sampler2D uDetailTex;\nuniform float uDetailStrength;\nuniform float uGrit;\nuniform vec2 uShadowDir;\nuniform float uShadowAmt;\nvec3 gSmoothN;\n' + (SURF_OK ? SURF_GLSL + 'vec2 gSlope = vec2(0.0), gDx = vec2(0.0), gDy = vec2(0.0);' : '') + HILL_GLSL + GRIT_GLSL + CLOUD_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float fwp = length(fwidth(vDetailPos.xz)); float gPhoto = 0.0;
      gHillShade = hillShadow(vDetailPos);
      {
        // The winding dirt trail: the same curve as getTrailValue(), so the paint is where the grip is. The noise roughens its edge.
        vec2 tp = vDetailPos.xz;
        float tv = abs(sin(tp.x * 0.015 + cos(tp.y * 0.015) * 2.0)), tw = max(0.022, fwidth(tv));
        float rough = (texture2D(uDetailTex, tp / 26.0).g - 0.5) * 0.045;
        diffuseColor.rgb += vDirt * (1.0 - smoothstep(-tw, tw, tv - ${TRAIL_THRESHOLD.toFixed(3)} + rough)) * min(1.0, 2.0 * ${TRAIL_THRESHOLD.toFixed(3)} / tw);
      }
      {
        vec2 wp = vDetailPos.xz;
        float dCam = distance(wp, cameraPosition.xz);
        vec3 base = diffuseColor.rgb;
        float lum = dot(base, vec3(0.299, 0.587, 0.114));
        float grassy = smoothstep(0.015, 0.10, base.g - max(base.r, base.b));     // only green ground gets grass-type detail
        float notSnow = 1.0 - smoothstep(0.62, 0.85, lum) * (1.0 - grassy);          // (sunny green grass is as bright as snow, but it isn't snow)
        float farFade = 1.0 - smoothstep(600.0, 3000.0, dCam);

        // Big patches (hundreds of units across)
        vec2 wr = mat2(0.28, 0.96, -0.96, 0.28) * wp;                       // (turned, so the repeats never line up with a road or a valley)
        vec4 lo  = texture2D(uDetailTex, wr / 380.0);
        vec4 lo2 = mix(vec4(0.5), texture2D(uDetailTex, wr / 141.0 + vec2(0.37, 0.61)), 1.0 - smoothstep(500.0, 1800.0, dCam));       // (from afar its repeats would stand in rows)
        float hay  = smoothstep(0.57, 0.72, 0.55 * lo.r + 0.45 * lo2.r) * grassy;
        float lush = smoothstep(0.58, 0.76, 0.55 * lo.a + 0.45 * lo2.a) * grassy * (1.0 - hay);
        float bare = smoothstep(0.62, 0.80, 0.5 * lo2.r + 0.5 * (1.0 - lo.a)) * grassy * (1.0 - hay);
        vec3 hayCol  = vec3(0.72, 0.60, 0.27);
        vec3 lushCol = vec3(0.14, 0.40, 0.13);
        vec3 dirtCol = vec3(0.47, 0.33, 0.20);
        vec3 col = base;
        col = mix(col, hayCol,  0.50 * hay);
        col = mix(col, lushCol, 0.28 * lush);
        col = mix(col, dirtCol, 0.50 * bare);

        // Grain, blades, crumbs and flecks (fade away by themselves with distance via the mipmaps)
        vec4 mid = texture2D(uDetailTex, wp / 13.0);
        vec4 blade = texture2D(uDetailTex, vec2(wp.x / 5.0, wp.y / 11.0) + vec2(0.21, 0.47));
        vec4 hi  = texture2D(uDetailTex, wp / 17.0 + vec2(0.13, 0.71));
        vec4 hi2 = texture2D(uDetailTex, vec2(wp.y, -wp.x) / 5.3 + vec2(0.55, 0.21));
        col *= 1.0 + (mid.g - 0.5) * 0.30 * octFade(fwp, 13.0);
        col *= 1.0 + (blade.g - 0.5) * 0.22 * grassy * octFade(fwp, 5.0);
        float crumb = smoothstep(0.68, 0.80, hi.b) * octFade(fwp, 17.0);
        float fleck = smoothstep(0.78, 0.88, hi2.b) * octFade(fwp, 5.3);
        col = mix(col, col * 0.45, crumb * 0.55);
        col = mix(col, hayCol, fleck * (0.10 + 0.20 * grassy));

        diffuseColor.rgb = mix(base, col, uDetailStrength * farFade * notSnow);
        ${SURF_OK ? GROUND_PHOTO : ''}
      }
      if (uGrit > 0.5 && gPhoto < 1.0) diffuseColor.rgb *= 1.0 + (1.0 - gPhoto) * (gritHeight(vDetailPos.xz, fwp) - 0.5) * 0.3 * (1.0 - smoothstep(60.0, 260.0, distance(vDetailPos.xz, cameraPosition.xz)));   // darker in the pits
      // Cloud shadows: follow the ray from this spot toward the sun up to the cloud layer and see if a cloud is there
      if (uShadowAmt > 0.001 && vDetailPos.y < uCloudH - 5.0) {
        float shadowFade = 1.0 - smoothstep(1200.0, 4500.0, distance(vDetailPos.xz, cameraPosition.xz));
        if (shadowFade > 0.0) {
          vec2 hit = vDetailPos.xz + uShadowDir * (uCloudH - vDetailPos.y);
          float cov = cloudCover(cloudCoord(hit));
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.56, 0.64, 0.82), cov * uShadowAmt * shadowFade);
        }
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      gSmoothN = normal;
      ${SURF_OK ? 'if (uGrit > 0.5 && gPhoto > 0.0) normal = surfTilt(-vViewPosition, normal, gSlope, gDx, gDy, 1.0);' : ''}
      if (uGrit > 0.5 && gPhoto < 1.0) {
        float gFwp = length(fwidth(vDetailPos.xz));
        float gFade = 1.0 - smoothstep(60.0, 260.0, distance(vDetailPos.xz, cameraPosition.xz));
        if (gFade > 0.0) {
          // bump mapping from screen-space slopes of a little height field (small stones, clods, grass tufts)
          float gh = gritHeight(vDetailPos.xz, gFwp) * 0.4 * gFade * (1.0 - gPhoto);
          vec3 sp = -vViewPosition;
          vec3 sx = dFdx(sp), sy = dFdy(sp);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(gh) * r1 + dFdy(gh) * r2);
          vec3 gn = abs(det) * normal - grad;
          if (dot(gn, gn) > 1e-14 && dot(gn, normal) > 0.0) normal = normalize(gn);   // never let a degenerate edge pixel turn black
        }
      }
      gSmoothN = normalize(mix(gSmoothN, normal, 0.3));`)
      // A headlight skims the ground: at that angle full bumps are either pure white or pure black. It sees them at a third of their depth.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
        .replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', 'geometry.normal = gSmoothN;\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )')
        .replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', 'geometry.normal = normal;\n#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'));
  };
}

// Puts a photo, its bumps, rust and mud on an ordinary material. The photo is laid on from the side each face looks to, in world units, so no mesh needs a layout of its own.
//   photo, size       one of SURF, and how many units it covers       wear    how much of its light and dark comes through (0..1)
//   bump              how deep its bumps are                          bare    how much of the photo's own color replaces the material's (0..1)
//   rust, mud, flake  how much rust and dried mud sits on it, and how much the material's color has flaked off to bare metal or wood (0..1)
//   faces             true for shapes with smoothed corners: the side comes from the flat face itself
//   world             true for things that never move: neighbours then don't show the same piece of the photo. Without it the photo rides along with the part
//   seed              a number: two riders with different ones are not dirty in the same spots
//   low               { value }: a height in the world; below it, mud gets thicker (the bottom of a bike)
function gritty(mat, o) {
  if (!SURF_OK) return mat;
  const before = mat.onBeforeCompile, beforeKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  const uA = { value: new THREE.Vector4(o.photo, o.size || 3, o.wear === undefined ? 0.9 : o.wear, o.bump === undefined ? 1 : o.bump) }, uB = { value: new THREE.Vector4(o.rust || 0, o.mud || 0, o.flake || 0, o.bare || 0) };
  mat.onBeforeCompile = (sh, r) => {
    if (before) before.call(mat, sh, r);
    Object.assign(sh.uniforms, surf, { uGritA: uA, uGritB: uB, uGritLow: o.low || { value: -1e6 }, uGritSeed: { value: o.seed || 0 } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGritP; varying vec3 vGritN; varying float vGritY; uniform float uGritSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 gritP = vec4(position, 1.0); vec3 gritN = normal;
        #ifdef USE_INSTANCING
          gritP = instanceMatrix * gritP; gritN = mat3(instanceMatrix) * gritN;
        #endif
        vGritY = (modelMatrix * gritP).y;
        ${o.world ? 'vGritP = (modelMatrix * gritP).xyz; vGritN = mat3(modelMatrix) * gritN;' : 'vec3 gritS = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vGritP = gritP.xyz * gritS + uGritSeed; vGritN = gritN;'}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vGritP; varying vec3 vGritN; varying float vGritY; uniform vec4 uGritA; uniform vec4 uGritB; uniform float uGritLow;
        ${SURF_GLSL}
        float gh(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float gn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0); return mix(mix(mix(gh(i), gh(i + e.yxx), f.x), mix(gh(i + e.xyx), gh(i + e.yyx), f.x), f.y), mix(mix(gh(i + e.xxy), gh(i + e.yxy), f.x), mix(gh(i + e.xyy), gh(i + e.yyy), f.x), f.y), f.z); }
        vec2 gSlope = vec2(0.0), gDx = vec2(0.0), gDy = vec2(0.0); float gWorn = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (uSurfOn > 0.5) {
          vec3 P = vGritP, X = dFdx(P), Y = dFdy(P), A = abs(${mat.flatShading || o.faces ? 'cross(X, Y)' : 'vGritN'}); int L = int(uGritA.x + 0.5); float S = uGritA.y;
          vec2 q, dx, dy; if (A.y > A.x && A.y > A.z) { q = P.xz; dx = X.xz; dy = Y.xz; } else if (A.x > A.z) { q = P.zy; dx = X.zy; dy = Y.zy; } else { q = P.xy; dx = X.xy; dy = Y.xy; }
          ${o.turn ? 'q = q.yx; dx = dx.yx; dy = dy.yx;' : ''}
          float px = max(length(X), length(Y)), n1 = gn(P * ${o.world ? '0.7' : '2.3'}) * 0.65 + gn(P * ${o.world ? '2.1' : '7.0'} + 9.0) * 0.35;
          vec3 T = surfWear(L, q / S, dx / S, dy / S), c = diffuseColor.rgb; float lum = dot(T, vec3(0.333));
          c = mix(c * mix(vec3(1.0), T, uGritA.z), SURF_MEAN[L] * T * (0.75 + 0.5 * dot(c, vec3(0.333))), uGritB.w);
          c *= mix(1.0, 0.5 + 0.8 * n1, min(1.0, uGritB.y * 1.4));                        // grubby all over, more here than there
          float M = ${o.world ? '3.0' : '1.1'};
          float fl = uGritB.z * smoothstep(0.52, 0.60, n1 * 0.8 + (1.0 - min(lum, 1.5)) * 0.4); c = mix(c, vec3(0.30, 0.29, 0.28) * (0.6 + 0.5 * lum), fl);                       // color gone, primer and steel showing
          float ru = smoothstep(0.80 - 0.42 * uGritB.x, 0.94 - 0.36 * uGritB.x, n1 + (1.0 - min(lum, 1.5)) * 0.25) * step(0.001, uGritB.x); if (ru > 0.0) c = mix(c, surfPhoto(2, q / M + 0.6, dx / M, dy / M) * vec3(1.2, 1.05, 1.0), ru * 0.9);
          float low = 1.0 - smoothstep(uGritLow, uGritLow + 1.3, vGritY), n3 = gn(P * ${o.world ? '1.1' : '4.5'} + 31.0) * 0.6 + gn(P * ${o.world ? '6.0' : '19.0'}) * 0.4;
          float mu = smoothstep(0.63, 0.82, n3 * 0.72 + uGritB.y * (0.38 + 0.45 * low)) * step(0.001, uGritB.y); if (mu > 0.0) c = mix(c, surfPhoto(12, q.yx / M + 0.3, dx.yx / M, dy.yx / M) * vec3(1.4, 1.2, 0.95), mu * 0.88);
          diffuseColor.rgb = c; gWorn = max(max(ru, mu), 0.35 * uGritB.y);
          float nearK = 1.0 - smoothstep(0.03 * S, 0.09 * S, px); if (nearK > 0.0) { gSlope = surfSlope(L, q / S, dx / S, dy / S) * uGritA.w * nearK * (1.0 - 0.6 * mu); gDx = dx / S; gDy = dy / S; }
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, gWorn);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gWorn;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (gDx != vec2(0.0) || gDy != vec2(0.0)) normal = surfTilt(-vViewPosition, normal, gSlope, gDx, gDy, faceDirection);');
  };
  const key = beforeKey + '|gritty' + [!!o.world, !!o.turn, !!(mat.flatShading || o.faces)];
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ---- Debris: grass tufts and rocks, recycled around the player

// Tiny deterministic hash -> 0..1 (so the same world spot always gets the same debris)
function debrisHash(a, b, c) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// A bundle of thin curved blades (vertex colors darken the base and lighten the tips)
function buildTuftGeometry() {
  const pos = [];
  const col = [];
  const blades = 7;
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * Math.PI * 2 + debrisHash(k, 3, 9) * 0.8;
    const h = 0.65 + debrisHash(k, 5, 1) * 0.5;
    const lean = 0.10 + debrisHash(k, 7, 2) * 0.22;
    const w = 0.055 + debrisHash(k, 11, 3) * 0.035;
    const ca = Math.cos(a), sa = Math.sin(a);
    const bx = ca * 0.05, bz = sa * 0.05;                       // blade base
    const tx = -sa, tz = ca;                                    // sideways direction of the blade
    const midx = bx + ca * lean * 0.45, midz = bz + sa * lean * 0.45, midh = h * 0.55;
    // two triangles per blade (a base quad up to a mid point, then a point at the tip)
    const L = [bx - tx * w, 0, bz - tz * w], R = [bx + tx * w, 0, bz + tz * w];
    const ML = [midx - tx * w * 0.6, midh, midz - tz * w * 0.6], MR = [midx + tx * w * 0.6, midh, midz + tz * w * 0.6];
    const T = [bx + ca * lean, h, bz + sa * lean];
    const tris = [L, R, ML, R, MR, ML, ML, MR, T];
    // each triangle is added twice, once facing each way, so a blade is visible from both sides
    for (const pass of [0, 1]) {
      for (let t = 0; t < tris.length; t += 3) {
        const order = pass === 0 ? [0, 1, 2] : [0, 2, 1];
        for (const o of order) {
          const p = tris[t + o];
          pos.push(p[0], p[1], p[2]);
          const shade = p[1] === 0 ? 0.72 : p[1] === h ? 1.22 : 0.95;
          col.push(shade, shade, shade);
        }
      }
    }
  }
  // Every normal points up, so grass is lit like the ground under it (and not black on the shaded side)
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  return geo;
}

// Makes an instanced material shrink its objects to nothing between fadeStart and fadeEnd (world units from the camera)
function addDebrisFade(material, fade) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uFade = { value: fade };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uFade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 instCenter = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        transformed *= 1.0 - smoothstep(uFade.x, uFade.y, distance(instCenter.xz, cameraPosition.xz));`);
  };
}

const ROCK_COLORS = [0x7a7468, 0x6c6a64, 0x8a7d6b, 0x5b5249, 0x9a8f7e, 0x6b5f52].map(c => new THREE.Color(c));
const GRASS_COLORS = [0x5fa044, 0x6db04a, 0x79ba50, 0x55964a, 0x88c458].map(c => new THREE.Color(c));
const HAY_COLORS = [0xd8bc5c, 0xc9a84c, 0xe2c868, 0xb99a44, 0xd0b258].map(c => new THREE.Color(c));

function createDebrisLayer(cfg) {
  const R = cfg.radius;
  const N = 2 * R + 1;
  const count = N * N;
  const fadeEnd = (R - 1.5) * cfg.cell;
  const fade = new THREE.Vector2(fadeEnd * 0.7, fadeEnd);

  const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.97, flatShading: true });
  addDebrisFade(tuftMat, fade);
  addDebrisFade(rockMat, fade); gritty(rockMat, { photo: SURF.rock, size: 2.6, bump: 1.3, world: true });
  const tufts = new THREE.InstancedMesh(getTuftGeometry(), tuftMat, count);
  const rocks = new THREE.InstancedMesh(getRockGeometry(), rockMat, count);
  [tufts, rocks].forEach(m => {
    m.frustumCulled = false;       // instances move around, so the mesh's own bounds mean nothing
    m.castShadow = false;
    m.receiveShadow = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  });

  const cellI = new Int32Array(count).fill(-999999);
  const cellJ = new Int32Array(count).fill(-999999);
  const dummy = new THREE.Object3D();
  let centerI = -999999;
  let centerJ = -999999;

  const hide = (mesh, slot) => {
    dummy.position.set(0, -1000, 0);
    dummy.scale.set(0, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(slot, dummy.matrix);
  };

  // Decides what (if anything) sits in world cell (wi, wj) and puts it in `slot`
  function assign(slot, wi, wj) {
    const px = (wi + 0.1 + debrisHash(wi, wj, 1) * 0.8) * cfg.cell;
    const pz = (wj + 0.1 + debrisHash(wi, wj, 2) * 0.8) * cfg.cell;
    if (WAREHOUSE.active && Math.min(warehouseEdgeDist(px, pz, WAREHOUSE), warehouseEdgeDist(px, pz, WAREHOUSE2)) < WAREHOUSE.padFlat - 1) { hide(tufts, slot); hide(rocks, slot); return; }
    if (WAREHOUSE.active && roadQuery(px, pz) && ROADQ.d < ROAD.halfW + 4) { hide(tufts, slot); hide(rocks, slot); return; }
    if (CAMP.bare && CAMP.bare(px, pz)) { hide(tufts, slot); hide(rocks, slot); return; }
    const h = getDrawnTerrainHeight(px, pz);
    const onTrail = getTrailValue(px, pz) < TRAIL_THRESHOLD * 1.75;
    const grassy = currentLevel.noGrass ? 0 : h > 185 ? 0 : h > 85 ? Math.max(0, 1 - (h - 85) / 80) : 1;     // grass thins out on rock and snow
    const hay = getHayPatch(px, pz);

    // --- grass tuft (golden inside hay patches)
    if (debrisHash(wi, wj, 3) < cfg.tuftChance * grassy * (onTrail ? 0.12 : 1)) {
      const size = cfg.tuftSize[0] + debrisHash(wi, wj, 4) * (cfg.tuftSize[1] - cfg.tuftSize[0]);
      dummy.position.set(px, h - 0.03, pz);
      dummy.rotation.set((debrisHash(wi, wj, 5) - 0.5) * 0.25, debrisHash(wi, wj, 6) * 6.283, (debrisHash(wi, wj, 7) - 0.5) * 0.25);
      dummy.scale.set(size * (0.8 + debrisHash(wi, wj, 8) * 0.5), size * (0.8 + debrisHash(wi, wj, 9) * 0.6), size);
      dummy.updateMatrix();
      tufts.setMatrixAt(slot, dummy.matrix);
      const golden = debrisHash(wi, wj, 10) < 0.08 + 0.85 * hay;
      const palette = golden ? HAY_COLORS : GRASS_COLORS;
      tufts.setColorAt(slot, palette[Math.floor(debrisHash(wi, wj, 11) * palette.length) % palette.length]);
    } else {
      hide(tufts, slot);
    }

    // --- rock / pebble / clod
    if (debrisHash(wi, wj, 12) < cfg.rockChance * (onTrail ? 1.6 : 1) * (h > 85 ? 1.8 : 1)) {
      const t = debrisHash(wi, wj, 13);
      const size = cfg.rockSize[0] + t * t * t * (cfg.rockSize[1] - cfg.rockSize[0]);     // mostly small, the odd big one
      dummy.position.set(px + 0.6, h + size * 0.12, pz + 0.4);
      dummy.rotation.set(debrisHash(wi, wj, 14) * 6.283, debrisHash(wi, wj, 15) * 6.283, debrisHash(wi, wj, 16) * 6.283);
      dummy.scale.set(size * (0.8 + debrisHash(wi, wj, 17) * 0.6), size * (0.5 + debrisHash(wi, wj, 18) * 0.5), size * (0.8 + debrisHash(wi, wj, 19) * 0.6));
      dummy.updateMatrix();
      rocks.setMatrixAt(slot, dummy.matrix);
      rocks.setColorAt(slot, ROCK_COLORS[Math.floor(debrisHash(wi, wj, 20) * ROCK_COLORS.length) % ROCK_COLORS.length]);
    } else {
      hide(rocks, slot);
    }
  }

  return {
    cfg, tufts, rocks,
    setVisible(v) { tufts.visible = v; rocks.visible = v; },

    // Moves the window of debris to follow the player. Only cells that just came into range are rebuilt.
    reset() { centerI = -999999; centerJ = -999999; },   // forget the window so it is refilled (new level)

    update(px, pz) {
      const ci = Math.floor(px / cfg.cell);
      const cj = Math.floor(pz / cfg.cell);
      if (ci === centerI && cj === centerJ) return;
      centerI = ci;
      centerJ = cj;
      const loI = ci - R;
      const loJ = cj - R;
      for (let b = 0; b < N; b++) {
        const wj = loJ + (((b - loJ) % N) + N) % N;     // the one world row in the window that lives in slot-row b
        for (let a = 0; a < N; a++) {
          const wi = loI + (((a - loI) % N) + N) % N;
          const slot = b * N + a;
          if (cellI[slot] === wi && cellJ[slot] === wj) continue;
          cellI[slot] = wi;
          cellJ[slot] = wj;
          assign(slot, wi, wj);
        }
      }
      tufts.instanceMatrix.needsUpdate = true;
      rocks.instanceMatrix.needsUpdate = true;
      if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
      if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    },
  };
}

// Shared geometry (built once)
let _tuftGeo = null;
let _rockGeo = null;
function getTuftGeometry() { return _tuftGeo || (_tuftGeo = buildTuftGeometry()); }
function getRockGeometry() { return _rockGeo || (_rockGeo = new THREE.IcosahedronGeometry(1, 0)); }

const debrisLayers = GROUND_DETAIL.layers.map(createDebrisLayer);

// ---- The weeds, sticks and stones of the bad ground ("5f")
// One weed: a few bent stalks with ragged leaves and a dry seed head on top. White-ish here; every plant gets its own colour.
function buildWeedGeometry() {
  const pos = [], col = [], V = (...a) => new THREE.Vector3(...a), up = V(0, 1, 0);
  const tri = (a, b, c, s) => { for (const o of [[a, b, c], [a, c, b]]) for (const p of o) { pos.push(p.x, p.y, p.z); col.push(s[0], s[1], s[2]); } };      // both sides
  const strip = (a, b, w0, w1, side, s) => { const A = a.clone().addScaledVector(side, w0), B = a.clone().addScaledVector(side, -w0), C = b.clone().addScaledVector(side, w1), D = b.clone().addScaledVector(side, -w1); tri(A, B, C, s); tri(B, D, C, s); };
  for (let k = 0; k < 5; k++) {
    const h = q => debrisHash(k, q, 501), a = k * 1.257 + h(1), dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), H = 0.62 + h(2) * 0.5, lean = 0.12 + h(3) * 0.3;
    const at = t => V(0, 0, 0).addScaledVector(dir, 0.04 + lean * t * t).addScaledVector(up, H * t);
    for (let i = 0; i < 3; i++) for (const sd of [side, dir]) strip(at(i / 3), at((i + 1) / 3), 0.016 - i * 0.004, 0.012 - i * 0.004, sd, [0.62 + i * 0.1, 0.56 + i * 0.1, 0.44 + i * 0.08]);
    for (let i = 0; i < 5; i++) {                                // leaves, smaller toward the top, drooping
      const t = 0.12 + i * 0.16, b = a + 1.9 * i + h(10 + i), L = (0.34 - 0.2 * t) * (0.7 + 0.6 * h(20 + i)), out = V(Math.cos(b), 0, Math.sin(b)), w = V(-Math.sin(b), 0.25, Math.cos(b)), p0 = at(t);
      const p1 = p0.clone().addScaledVector(out, L * 0.5).addScaledVector(up, L * 0.3), p2 = p0.clone().addScaledVector(out, L).addScaledVector(up, L * (0.1 - 0.4 * h(30 + i))), g = 0.78 + 0.3 * h(40 + i);
      strip(p0, p1, 0.01, 0.034, w, [g * 0.9, g, g * 0.78]); tri(p1.clone().addScaledVector(w, 0.034), p1.clone().addScaledVector(w, -0.034), p2, [g, g, g * 0.86]);
    }
    const c = at(1.0), r = 0.045 + 0.03 * h(5);                  // the seed head: a small spiky star
    for (let i = 0; i < 7; i++) { const b = i * 0.898, e = (i % 3 - 0.6) * 0.8, q = c.clone().add(V(Math.cos(b) * Math.cos(e), Math.sin(e) + 0.35, Math.sin(b) * Math.cos(e)).multiplyScalar(r * 1.5)); const s = V(-Math.sin(b), 0, Math.cos(b)); tri(c.clone().addScaledVector(s, r * 0.5), c.clone().addScaledVector(s, -r * 0.5), q, [1.0, 0.92, 0.8]); }
  }
  const geo = new THREE.BufferGeometry(), n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;         // lit like the ground, as the grass is
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(n, 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  return geo;
}
const WEED_COLORS = [0x5c5a34, 0x74654a, 0x4c5530, 0x7d6d50, 0x5f4c37, 0x47522e].map(c => new THREE.Color(c));
const weedLayer = (() => {
  const reach = GFX_PHONE ? 110 : 190, MAX = GFX_PHONE ? 500 : 1400, fade = new THREE.Vector2(reach * 0.75, reach), dummy = new THREE.Object3D();
  const make = (geo, opt, n) => { const mat = new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.96 }, opt)); addDebrisFade(mat, fade); const m = new THREE.InstancedMesh(geo, mat, n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.count = 0; m.frustumCulled = false; m.receiveShadow = false; scene.add(m); return m; };
  const weeds = make(buildWeedGeometry(), { vertexColors: true }, MAX), stones = make(getRockGeometry(), { flatShading: true }, MAX), sticks = make(new THREE.CylinderGeometry(0.018, 0.035, 1, 5), {}, MAX >> 2);
  let ci = 1e9, cj = 1e9;
  const put = (m, x, y, z, rx, ry, rz, sx, sy, sz, c) => { if (m.count >= m.instanceMatrix.count) return; dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); m.setMatrixAt(m.count, dummy.matrix); m.setColorAt(m.count, c); m.count++; };
  const plant = p => {
    const n = Math.round(p.r * p.r * (GFX_PHONE ? 0.2 : 0.5)), R = new Float32Array(11), h = q => R[q], pick = (L, v) => L[Math.floor(v * L.length) % L.length];
    let seed = p.seed;                                           // (the same plants in the same places every time)
    for (let i = 0; i < n; i++) {
      for (let q = 1; q < 11; q++) { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); R[q] = ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
      const a = h(1) * 6.283, d = Math.sqrt(h(2)) * p.r * 1.15, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (badGround(x, z) < 0.35) continue;
      const y = getDrawnTerrainHeight(x, z), kind = h(3);
      if (kind < 0.52) { const s = 0.75 + h(4) * h(5) * 1.3; put(weeds, x, y - 0.03, z, (h(6) - 0.5) * 0.4, h(7) * 6.283, (h(8) - 0.5) * 0.4, s, s * (0.8 + 0.5 * h(9)), s, pick(WEED_COLORS, h(10))); }
      else if (kind < 0.94) { const t = h(4), s = 0.07 + 0.3 * t * t * t; put(stones, x, y + s * 0.15, z, h(5) * 6.283, h(6) * 6.283, 0, s * 1.3, s * (0.6 + 0.4 * h(7)), s, pick(ROCK_COLORS, h(8))); }
      else { const L = 0.6 + 1.1 * h(4); put(sticks, x, y + 0.06, z, Math.PI / 2 - 0.12 * h(5), h(6) * 6.283, 0, 1, L, 1, pick(HAY_COLORS, h(7)).clone().multiplyScalar(0.55)); }
    }
  };
  return {
    meshes: [weeds, stones, sticks],
    reset() { ci = 1e9; },
    update(px, pz) {                                             // refilled whenever you have moved some way: there are only ever a few patches in reach
      const i = Math.floor(px / 24), j = Math.floor(pz / 24); if (i === ci && j === cj) return; ci = i; cj = j;
      const B = BAD_GROUND.cell, near = [];
      for (let a = Math.floor((px - reach - 40) / B); a <= Math.floor((px + reach + 40) / B); a++) for (let b = Math.floor((pz - reach - 40) / B); b <= Math.floor((pz + reach + 40) / B); b++) {
        const p = badPatchIn(a, b); if (p) { const d = Math.hypot(p.x - px, p.z - pz) - p.r * 1.2 - 34; if (d < reach) near.push([d, p]); }
      }
      near.sort((a, b) => a[0] - b[0]);
      for (const m of this.meshes) m.count = 0;
      for (const [, p] of near) plant(p);
      for (const m of this.meshes) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    },
  };
})();

function setGroundGrit(on) { groundDetail.grit.value = on ? 1 : 0; }
function setGroundDetail(on) {
  groundDetail.enabled = on;
  groundDetail.strength.value = on ? 1 : 0;
  debrisLayers.forEach(layer => layer.setVisible(on));
}

// Called every frame from the main loop
function updateGroundDetail(px, pz) {
  weedLayer.update(px, pz);                                       // (always there, whatever the Ground detail setting: they are how you spot the bad ground)
  if (!groundDetail.enabled) return;
  for (const layer of debrisLayers) layer.update(px, pz);
}

const terrainLevels = [];
for (let i = 0; i < TERRAIN_LOD.levels; i++) {
  terrainLevels.push(createTerrainLevel(i, TERRAIN_LOD.baseCell * Math.pow(2, i)));
}
const terrainMoved = new Array(terrainLevels.length).fill(false);

// Re-centers every grid on (centerX, centerZ), recomputing only what changed.
// The finest grid always follows immediately. Coarser grids are far away and cover a lot of margin,
// so they may lag a few steps: at most ONE of them shifts per step, which avoids a big hitch on the
// step where every grid would otherwise shift together. If one falls dangerously far behind
// (for example after pressing R from far away), it shifts right away.
function updateTerrain(centerX, centerZ) {
  let coarseBudget = 1;
  for (let i = 0; i < terrainLevels.length; i++) {
    const level = terrainLevels[i];
    let move = false;
    if (level.wantsMove(centerX, centerZ)) {
      if (i === 0 || coarseBudget > 0 || level.offCenter(centerX, centerZ) > level.halfSize * 0.1) {
        move = true;
        if (i > 0) coarseBudget--;
      }
    }
    terrainMoved[i] = move ? level.moveTo(centerX, centerZ) : false;
  }

  // A grid's display depends on its own position AND the position of the finer grid above it
  for (let i = 0; i < terrainLevels.length; i++) {
    if (terrainMoved[i]) {
      terrainLevels[i].refreshDisplay(i > 0 ? terrainLevels[i - 1] : null, false);
    } else if (i > 0 && terrainMoved[i - 1]) {
      terrainLevels[i].refreshDisplay(terrainLevels[i - 1], true);
    }
  }
}

// Debug view (L key): tints each detail ring a different color so the layout is visible
const TERRAIN_DEBUG_TINTS = [0xff6666, 0xffaa44, 0xffee55, 0x66ee66, 0x55ddff, 0x8888ff, 0xff77ff];
let terrainDebugTint = false;

function setTerrainDebugTint(on) {
  terrainDebugTint = on;
  terrainLevels.forEach((level, i) => {
    level.material.color.setHex(on ? TERRAIN_DEBUG_TINTS[i % TERRAIN_DEBUG_TINTS.length] : 0xffffff);
  });
}


/* ============================================================================
   6. BIKE MODEL (one per rider)
   ========================================================================== */

// Adds a mesh to `parent` in one line.
//   rotation: { x, y, z } in radians (any omitted axis = 0)
// Headlights (see updateBikeLights). The player and the 2 nearest AI bikes light the ground for real;
// every bike gets a glowing lens, tail light and a soft beam.
const HEADLIGHT = {
  intensity: 5.5,       // brightness of the real light on the ground
  distance: 85,         // how far it reaches
  angle: 0.55,          // cone half-angle (radians)
  penumbra: 0.75,       // softness of the cone edge
  beamLength: 26, beamRadius: 3.4, beamAlpha: 0.35,   // the visible light cone
  aiRange: 170,         // AI bikes farther away than this don't light the ground
  autoOnElevation: 8,   // AI riders switch their lights on when the sun is lower than this (degrees)
};

// Tracer colours: different calibers burn different colours
const CALIBERS = {
  gold:   { name: 'Golden tracer', color: [1.00, 0.66, 0.14], damage: 2 },
  orange: { name: 'Orange tracer', color: [1.00, 0.36, 0.05], damage: 2 },
  hostile: { name: 'Red tracer', color: [1.00, 0.12, 0.08], damage: 2, speed: 1 },   // the ambush riders: same punch as yours
  hostile9: { name: 'Red tracer (9mm)', color: [1.00, 0.12, 0.08], damage: 1, speed: 0.85, tracer: 1.9 },
  w762:  { id: 'w762', name: '7.62x39 Full-Auto', color: [1.00, 0.66, 0.14], damage: 2, speed: 1 },
  mm9:   { id: 'mm9',  name: '9mm Full-Auto', color: [1.00, 1.00, 1.00], damage: 1, speed: 0.85, tracer: 1.9 },   // white tracer, 85% of the rifle round's speed
};
CALIBERS.pistol = { id: 'pistol', name: '9mm Semi-Auto', color: [1.00, 1.00, 1.00], damage: 1, speed: 0.85, tracer: 1.9, semi: true, mag: 20, reserves: 5 };   // one shot per press; 20 rounds a magazine and 5 spare magazines
CALIBERS.rocket = { id: 'rocket', name: 'Fire and Forget', color: [1.00, 0.66, 0.14], damage: 0, speed: 1, rocket: true };   // a hard point loaded with rockets instead of a machine gun (weapons/rockets.js). Fires three straight, dumb-fire rockets
const CALIBER_LIST = [CALIBERS.w762, CALIBERS.mm9, CALIBERS.pistol];

const GUN = {
  fireRate: 20,            // rounds per second
  muzzleSpeed: 650,        // world units / second (bike top speed is roughly 100): shots take seconds to cross the hills
  gravity: 7,              // bullets sag a little over long shots (units / s^2)
  maxAge: 6,               // seconds a bullet flies before it burns out
  spread: 0.0005,          // radians of random-looking (but deterministic) scatter
  maxHealth: 100,          // health points (a golden round does 2, so 50 hits destroy a bike)
  hitRadius: 1.2,          // sphere around the bike + rider that counts as a hit
  maxBullets: 2048,
  mounts: [[0.50, 1.08, 1.55], [-0.50, 1.08, 1.55], [0, 0.9, -2.2]],   // where bullets leave, in the bike's own frame: gun 1 (left of the bars) and gun 2 (right)
  rearHand: [-0.3, 1.38, -1.1],   // where a pistol fired backward leaves the rider's hand
  barVisibleSec: 6,        // enemy health bar stays up this long after you hit it
  barRange: 700,           // enemy bars you switched on are drawn within this distance
};

// Hang glider: arcade flight with a very shallow sink (glide ratio ~11:1), like the old OpenBlocks glider
const GLIDER = {
  minSpeed: 40, trimSpeed: 70, maxSpeed: 120,   // world units / second (nose up = slower, nose down = dive)
  glideRatio: 11,           // forward distance per unit of height lost at trim speed
  drawScale: 2.8,           // size of the wing relative to the base model
  maxBank: 0.65,            // radians of bank at full steer
  turnRate: 0.75,           // yaw rate (rad/s) per radian of bank
  launchHop: 10,
  gravity: 61,              // world units / s^2 (the same gravity the bike feels)
  alphaLift: 3.0,           // how much extra lift each radian of wing angle gives
  flareAlpha: 0.26, diveAlpha: -0.26,   // wing angle (rad) held with S (tilt back) / W (tilt forward)
  pathDamping: 0.45,        // keeps the up-and-down 'phugoid' swing settling instead of looping
  launchLift: 26,           // extra upward air speed right after a ground launch (fades out)
  launchHopOld: 6,             // upward kick (units/s) when you pop it out from the ground
  windX: 0.8, windZ: 0.6,   // the breeze blows toward this direction; slopes facing into it push the glider up
  windSpeed: 18,
  crashImpact: 48,          // hitting the ground faster than this (into the surface) wrecks you
  // Second stage: hold the jet key and the wing tips fold back into a dart. It flies faster but lifts less and turns wider
  sweepTrim: 0.5, sweepRatio: 7.5, sweepTurn: 0.6, sweepTop: 70,   // extra trim speed (share), glide ratio, turn rate left, extra top speed
};
// Your own wing turns harder than theirs. Up to about half stick it flies as it always did; the last part of the stick digs in, and pulling back in a turn
// (stick back, or S) carves it tight: all that lift goes into the turn instead of the climb, and it costs speed. (The other riders keep the plain wing.)
const PLAYER_WING = {
  dig: 0.75,                // extra turn rate at full bank (share); grows with the cube of the bank, so small corrections stay calm
  carve: 1.15,              // extra turn rate at full bank with the wing pulled all the way back (share)
  carveClimb: 0.8,          // share of the pull that no longer lifts you while you carve
  carveDrag: 1.6,           // how much more a full carve drags
  keyBank: 0.075,           // how quickly the keys bank the wing (per step; it was 0.04, a stick has 0.12)
  lean: 0.45,               // how much farther the wing leans over in a hard turn, to look at
};
// Fuse's jet boosters: a pair of model-plane turbines strapped to the seat rails. They burn hot, so they need to breathe now and then.
const JET = {
  thrust: 21,               // world units / s^2 along the flight path, both engines lit
  spool: 0.035,             // how quickly they light and die (per step)
  heatUp: 1 / 7, heatDown: 1 / 3.5,        // seconds of full burn to overheat, and to cool from red hot
  flameout: 2.6,            // seconds they refuse to light after overheating
  groundShare: 0.8, groundTop: 165,        // on the ground: share of the thrust, and the speed where the push is all gone
};
function stepJets(rider, want) {
  const g = rider.glider;
  if (!rider.jet) rider.jet = { heat: 0, fire: 0, out: 0, power: 1 };
  const j = rider.jet, ok = !!rider.jets && !rider.state.crashed && !rider.bail;
  if (j.out > 0) { j.out -= FIXED_STEP; want = 0; }
  if (!ok) want = 0;
  j.fire += (clamp(want, 0, 1) - j.fire) * gainPerStep(want > j.fire ? JET.spool : JET.spool * 2);
  if (j.fire < 0.003) j.fire = 0;
  j.heat = clamp(j.heat + (want > 0.05 ? want * JET.heatUp * (j.cool || 1) : -JET.heatDown) * FIXED_STEP, 0, 1);
  if (j.heat >= 1 && want > 0) { j.out = JET.flameout; if (CAMP.onFlameout) CAMP.onFlameout(rider); }
  g.sweep = (g.sweep || 0) + ((g.on && (rider === player ? rider.sweepKey : want > 0.05) ? 1 : 0) - (g.sweep || 0)) * gainPerStep(0.045);
  if (g.sweep < 0.002) g.sweep = 0;
}

let viewMode = 0;   // 0 chase, 1 first person (crosshair only), 2 first person with bike (see the first-person section)
const ARM_FP_EXTEND = 1.6;   // how much farther back (world units) the first-person upper arm runs past the shoulder
const RIDER_SCALE = 1.25;   // the rider is drawn 25% bigger than he was (the bike did not change)
const ARM = { upper: 0.42 * RIDER_SCALE, fore: 0.42 * RIDER_SCALE, shoulder: [0.33 * RIDER_SCALE, 0.81 * RIDER_SCALE, 0.08 * RIDER_SCALE], grip: 0.45 };   // shoulder is in the rider's own frame
const _armS = new THREE.Vector3(), _armG = new THREE.Vector3(), _armD = new THREE.Vector3(), _armE = new THREE.Vector3(), _armP = new THREE.Vector3(), _armUp = new THREE.Vector3(0, 1, 0);
function addPart(parent, geometry, material, position, rotation = {}, castShadow = false) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation.x || 0, rotation.y || 0, rotation.z || 0);
  mesh.castShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

// Builds one bike + rider in the given paint job. Not added to the scene yet.
// Rear tyre tread style: 'tapered' knobs, 'low' rounded lumps, 'bump' (shader-only), 'smooth'
let tireStyle = 'tapered';
const tireStyleListeners = [];
function setTireStyle(st) { tireStyle = st; for (const f of tireStyleListeners) f(st); }
const TREAD_GLSL = `
float treadHeight(vec2 uv) {
  float ang = (uv.y > 0.5 ? uv.y - 1.0 : uv.y) * 6.2832;           // angle across the tread, 0 = crown
  float rows = 0.0;
  float aw = fwidth(uv.x) * 28.0 + 0.02;
  for (int k = 0; k < 3; k++) {
    float phi = k == 0 ? 0.0 : (k == 1 ? 0.85 : -0.85);
    float st = k == 0 ? 0.0 : 0.5;
    float f = fract(uv.x * 28.0 + st);
    float lug = smoothstep(0.12, 0.12 + aw, f) * (1.0 - smoothstep(0.62 - aw, 0.62, f));
    float band = 1.0 - smoothstep(0.17, 0.2 + fwidth(ang) * 2.0, abs(ang - phi));
    rows = max(rows, lug * band);
  }
  return rows;
}
`;
// Jacket logos: low-res pixel art for the back of the player's jacket (chosen in Bike Setup).
// Each is a grid of characters; `pal` maps a character to a colour and '.' is see-through. `mirror` = only the left half is stored.
const WILDCAT_ROWS = [      // k black, o orange, d dark stripe, y yellow, w white, r red, p pink
    "..kk........",
    ".kook.......",
    ".kooookkkkkk",
    ".koooooodood",
    "kooodooooodo",
    "kooooooooooo",
    "koyyykooooyk",
    "koykkykoookk",
    "kooyyyokoooo",
    "kooooooookoo",
    "kdooooooopok",
    ".koowwooooop",
    ".kowrrwwwppp",
    ".kowrrrrrrrk",
    ".kwwrrrrrrrr",
    ".kowrrwrrwrr",
    "..kowrrrwrrr",
    "..kkowwwwrrr",
    "...kkooooook",
    "....kkkkkkkk",
  ];
const JACKET_LOGOS_NEW = [
  { id: 'shield', name: 'Heraldic lion shield', pal: {'a': '#f0be32', 'b': '#182864', 'c': '#aa7314', 'd': '#f5c83c', 'e': '#141414', 'f': '#c81e1e'},
    rows: [
      '................................',
      '................................',
      '................................',
      '....aaaaaaaaaaaaaaaaaaaaaaaa....',
      '....aaaaaaaaaaaaaaaaaaaaaaaa....',
      '....aabbbbbbbbbbbbbbbbbbbbaa....',
      '....aabbbbbcccbbbbbbbbbbbbaa....',
      '....aabbbcccccccbbbbbbdddbaa....',
      '....aabbdddddcccbbbbbbdddbaa....',
      '....aabbdedddccccbbbbbdddbaa....',
      '....aabbdddddccccbbbbbbdbbaa....',
      '....aabbddddddcccbdbbbbbdbaa....',
      '....aabbfdddddddddddbbbbdbaa....',
      '....aabdddddddddddddbbbbdbaa....',
      '....aabbdddddddddddddbbbdbaa....',
      '....aabbbdddddddddddddbdbbaa....',
      '....aabbbbddddddddddddbdbbaa....',
      '.....abbbddddddddddddddbbbaa....',
      '.....aabdddddddddddddbbbbaa.....',
      '......abbbdbdddddddddbbbbaa.....',
      '......aabbbbdddddddddbbbaa......',
      '.......abbbbdddddddddbbbaa......',
      '.......aabbddddddddddbbaaa......',
      '........abbddddbbddddbbaa.......',
      '........aabddddbbdddddaaa.......',
      '.........aadddbbbbddddaa........',
      '..........ddddbbbbdddd..........',
      '..........ddddbbbadddd..........',
      '.............aabaaaa............',
      '...............aaa..............',
      '................a...............',
      '................................'
    ] },
  { id: 'crown', name: 'Crowned lion', pal: {'a': '#121216', 'b': '#f0be32', 'c': '#ff4646', 'd': '#fad76e', 'e': '#966414', 'f': '#141414', 'g': '#ffff78', 'h': '#3c1e14', 'i': '#fafafa'},
    rows: [
      '................................',
      '............aaaaaaaa............',
      '..........aabbbbbbbbaa..........',
      '........aabbaaaaaaaabbaa........',
      '.......abbaaaacaaacaaabba.......',
      '......abacaaaaccaccaaaacba......',
      '.....abaaccaacccacccaaccaba.....',
      '....abaaacccacccccccacccaaba....',
      '...abaaaacccccccccccccccaaaba...',
      '...abaaaabbbbbbbbbbbbbbcaaaba...',
      '..abaaaaabbbbbbbbbbbbbbcaaaaba..',
      '..abaaaaaaaaaaaaaaaaaaaaaaaaba..',
      '.abaaaaaaaaaaaabbaaaaaaaaaaaaba.',
      '.abaaaaaaabbbbbbbbbbbbaaaaaaaba.',
      '.abaaaaaabbbbbbddbbbbbbaaaaaaba.',
      '.abaaaaabbbbddddddddbbbbaaaaaba.',
      '.abaaaabebbddddddddddbbebaaaaba.',
      '.abaaabbbbbdfddddddfdbbbbbaaaba.',
      '.abaaabbbbddffffffffddbbbbaaaba.',
      '.abaaabbbbdffgfddfgffdbbbbaaaba.',
      '..abaabebbddddfddfddddbbebaaba..',
      '..abaabbbbbdddhhhhhddbbbbbaaba..',
      '...ababbbbbddddhhhdddbbbbbaba...',
      '...abaabbbbdddddhddddbbbbaaba...',
      '....abaabebddiiddiiddbebaaba....',
      '.....ababbbbbiiddiibbbbbaba.....',
      '......ababbbbbbddbbbbbbaba......',
      '.......abbaaabbbbbbaaabba.......',
      '........aabbaaabbaaabbaa........',
      '..........aabbbbbbbbaa..........',
      '............aaaaaaaa............',
      '................................'
    ] },
  { id: 'tiger', name: 'Roaring tiger', pal: {'a': '#eb781e', 'b': '#140f0c', 'c': '#ffe63c', 'd': '#faf5eb', 'e': '#e66478', 'f': '#a0141e'},
    rows: [
      '................................',
      '.....a....................a.....',
      '....aba..................aba....',
      '....abba................abba....',
      '...abbbbaaaaaaaaaaaaaaaabbbba...',
      '...abaaaaaaaaabbbbaaaaaaaaaba...',
      '....aaaaaaaaaabaabaaaaaaaaaa....',
      '....aaaaaaaaaabaabaaaaaaaaaa....',
      '....bbbaaaaaaabaabaaaaaaabbb....',
      '....aaaaaaaaaabbbbaaaaaaaaaa....',
      '....aaaaaaaaaaaaaaaaaaaaaaaa....',
      '....bbbaacaaaaaaaaaaaacaabbb....',
      '...aaaaaaccbbbcaacbbbccaaaaaa...',
      '...aaaaacccbccaaaaccbcccaaaaa...',
      '...abbbaaaddcddddddcddaaabbba...',
      '...aaaaaaaddddddddddddaaaaaaa...',
      '...aaaaaaddddddddddddddaaaaaa...',
      '....aaaaaddddeeeeeeedddaaaaa....',
      '....aaaaddddddeeeeedddddaaaa....',
      '....aaaadddddddeeeddddddaaaa....',
      '....aaaaadfdddddeddddfdaaaaa....',
      '.....aaaadfddffffffddfdaaaa.....',
      '.....aaaadfddffffffddfdaaaa.....',
      '......aaaadffffffffffdaaaa......',
      '.......aaadffffffffffdaaa.......',
      '........aaaffffffffffaaa........',
      '.........aaaaaaffaaaaaa.........',
      '..........aaaaaaaaaaaa..........',
      '................................',
      '................................',
      '................................',
      '................................'
    ] },
  { id: 'panther', name: 'Black panther', pal: {'a': '#eb6e1e', 'b': '#0e0e14', 'c': '#3c3c5a', 'd': '#50e65a', 'e': '#000000', 'f': '#ff7896', 'g': '#fafafa', 'h': '#aa141e'},
    rows: [
      '................................',
      '............aaaaaaaa............',
      '..........aaaaaaaaaaaa..........',
      '........aaaaaaaaaaaaaaaa........',
      '.......abaaaaaaaaaaaaaaaa.......',
      '......aabbaaaaaaaaaaabaaaa......',
      '.....aabcbbaaaaaaaaabbaaaaa.....',
      '....aaabccbbaaaaaaabbbbaaaaa....',
      '...aaabbcccbbbbbbbbbbbbaaaaaa...',
      '...aaabbcbbbbbbbbbbbbbbbaaaaa...',
      '..aaaabbbbbbbbbbbbbbbbbbaaaaaa..',
      '..aaaabbbbbdbbbbbbbbbbbbbaaaaa..',
      '.aaaabbbbbbddedddbbbbbbbbbaaaaa.',
      '.aaaabbbbbdddddbbbbbbbbbbbbaaaa.',
      '.aaaabbbbbbbbbbbbbbbbbbbbbbaaaa.',
      '.aaaafbbbbbbbbbbbbbbbbbbbbbaaaa.',
      '.aaaaabbbbbbbbbbbbbbbbbbbbbbaaa.',
      '.aaaaabbbbbbbbbbbbbbbbbbbbbbaaa.',
      '.aaaaabbbgggbbbbbbbbbbbbbbbaaaa.',
      '.aaaaaaabhghgggbbbbbbbabbbaaaaa.',
      '..aaaaaahhghhgbbbbbbbbaabaaaaa..',
      '..aaaaaahhhhhgbbbbbbbaaaaaaaaa..',
      '...aaaaaabbbhbbbbbbbbaaaaaaaa...',
      '...aaaaaaabbbbbbbbbbaaaaaaaaa...',
      '....aaaaaaaaabbbbbaaaaaaaaaa....',
      '.....aaaaaaaaaaabaaaaaaaaaa.....',
      '......aaaaaaaaaaaaaaaaaaaa......',
      '.......aaaaaaaaaaaaaaaaaa.......',
      '........aaaaaaaaaaaaaaaa........',
      '..........aaaaaaaaaaaa..........',
      '............aaaaaaaa............',
      '................................'
    ] },
  { id: 'claws', name: 'Triple claw', pal: {'a': '#e1232d', 'b': '#ff9696'},
    rows: [
      '................................',
      '...aaaaaa..aaaaaa..aaaaaa.......',
      '...aaaaaa..aaaaaa..aaaaaa.......',
      '...aabaaa..aabaaa..aabaaa.......',
      '....abaaa...abaaa...abaaa.......',
      '....abaaaa..abaaaa..abaaaa......',
      '....aabaaa..aabaaa..aabaaa......',
      '....aabaaa..aabaaa..aabaaa......',
      '.....abaaa...abaaa...abaaa......',
      '.....abaaa...abaaa...abaaa......',
      '.....abaaa...abaaa...abaaa......',
      '.....aabaa...aabaa...aabaa......',
      '......abaaa...abaaa...abaaa.....',
      '......abaaa...abaaa...abaaa.....',
      '......abaaa...abaaa...abaaa.....',
      '......abaaa...abaaa...abaaa.....',
      '.......baaa....baaa....baaa.....',
      '.......abaa....abaa....abaa.....',
      '.......abaa....abaa....abaa.....',
      '.......abaa....abaa....abaa.....',
      '........baaa....baaa....baaa....',
      '........baaa....baaa....baaa....',
      '........abaa....abaa....abaa....',
      '........abaa....abaa....abaa....',
      '.........baa.....baa.....baa....',
      '.........aaa.....aaa.....aaa....',
      '.........aaa.....aaa.....aaa....',
      '.........aaaa....aaaa....aaaa...',
      '..........aaa.....aaa.....aaa...',
      '..........aaa.....aaa.....aaa...',
      '..........aaa.....aaa.....aaa...',
      '................................'
    ] },
  { id: 'leopard', name: 'Snow leopard', pal: {'a': '#cdd7e6', 'b': '#465064', 'c': '#78d2ff', 'd': '#0f0f19', 'e': '#b46e82', 'f': '#a0141e', 'g': '#fafaff'},
    rows: [
      '................................',
      '.....a....................a.....',
      '....aba..................aba....',
      '....abba................abba....',
      '...abbbbaaaaaaaaaaaaaaaabbbba...',
      '...abaaaaaabbaaaaaabbaaaaaaba...',
      '....aaaaaaabbaaaaaabbaaaaaaa....',
      '....aaaaabbaaaaaaaaaabbaaaaa....',
      '....aabbabbabbaaaabbabbabbaa....',
      '....aabbaaaabbaaaabbaaaabbaa....',
      '....aaaabbaaaaaaaaaaaabbaaaa....',
      '....aaaabbaaaaaaaaaaaabbaaaa....',
      '...aabbaacaaaaaaaaaaaacaabbaa...',
      '...aabbaaccdddcaacdddccaabbaa...',
      '...aaaabcccdccaaaaccdcccbaaaa...',
      '...aaaabbaaacaaaaaacaaabbaaaa...',
      '...abbaaaaaaaaaaaaaaaaaaaabba...',
      '....bbaaaaaaaeeeeeeeaaaaaabb....',
      '....aaaaaaaaaaeeeeeaaaaaaaaa....',
      '....aaaaaaaaaaaeeeaaaaaaaaaa....',
      '....aaaaaafaaaaaeaaaafaaaaaa....',
      '.....aaaaafggffffffggfaaaaa.....',
      '.....aaaaafggffffffggfaaaaa.....',
      '......aaaaaffffffffffaaaaa......',
      '.......aaaaffffffffffaaaa.......',
      '........aaaffffffffffaaa........',
      '.........aaaaaaffaaaaaa.........',
      '..........aaaaaaaaaaaa..........',
      '................................',
      '................................',
      '................................',
      '................................'
    ] },
];

const JACKET_LOGOS = [
  { id: 'wildcat', name: 'Snarling wildcat', mirror: true, rows: WILDCAT_ROWS, pal: { k: '#16110e', o: '#e08a2c', d: '#8a4b14', y: '#ffe14a', w: '#fbf6ea', r: '#a3161c', p: '#ff8aa8' } },
  ...JACKET_LOGOS_NEW,
];
const logoTextures = {};
function getLogoTexture(id) {
  if (logoTextures[id]) return logoTextures[id];
  const logo = JACKET_LOGOS.find(l => l.id === id) || JACKET_LOGOS[0];
  const H = logo.rows.length, W = logo.mirror ? logo.rows[0].length * 2 : logo.rows[0].length;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  logo.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = logo.pal[row[x]]; if (!c) continue;
      ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1);
      if (logo.mirror) ctx.fillRect(W - 1 - x, y, 1, 1);
    }
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  return (logoTextures[id] = tex);
}
const JACKET_COLORS = [
  { id: 'red', name: 'Red', hex: 0xe63946 }, { id: 'black', name: 'Black', hex: 0x1c1c22 }, { id: 'white', name: 'White', hex: 0xf2f2f2 },
  { id: 'navy', name: 'Navy', hex: 0x1d3a7a }, { id: 'ice', name: 'Ice blue', hex: 0x86ccff }, { id: 'orange', name: 'Orange', hex: 0xff7a1a },
  { id: 'yellow', name: 'Yellow', hex: 0xf2c94c }, { id: 'green', name: 'Green', hex: 0x2e9e55 }, { id: 'purple', name: 'Purple', hex: 0x7b3fc4 },
  { id: 'grey', name: 'Grey', hex: 0x7a828c },
];
function setJacketColor(rider, id) {
  const c = JACKET_COLORS.find(c => c.id === id) || JACKET_COLORS[0];
  rider.model.jerseyMat.color.setHex(c.hex);     // the torso and both sleeves share this material
}
function setJacketLogo(rider, id) {
  const patch = rider.model.patch;
  if (!patch) return;
  patch.visible = id !== 'none';
  if (id !== 'none') { patch.material.map = getLogoTexture(id); patch.material.needsUpdate = true; }
}

function buildBike(palette) {
  const group = new THREE.Group();     // positioned/rotated by physics
  const chassis = new THREE.Group();   // frame, rider, fork
  group.add(chassis);

  // Nobody washes these: mud from the wheels up, chipped paint, dull metal, stained cloth
  const low = { value: 0 }, seed = Math.random() * 60, dirty = (photo, size, o) => Object.assign({ photo: SURF[photo], size, low, seed }, o);
  const matBody = gritty(new THREE.MeshStandardMaterial({ color: palette.bike, roughness: 0.35 }), dirty('paint', 0.9, { wear: 0.3, bump: 0.35, flake: 0.5, rust: 0.25, mud: 0.58 }));
  const matDark = gritty(new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }), dirty('denim', 0.35, { wear: 0.5, bump: 0.4, mud: 0.66 }));
  const matMetal = gritty(new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 0.75, roughness: 0.42, envMap: envRT.texture, envMapIntensity: 0.6 }), dirty('paint', 0.8, { wear: 0.35, bump: 0.3, rust: 0.45, mud: 0.36 }));
  const matKnob = gritty(new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 }), dirty('gravel', 0.6, { wear: 0.6, bump: 0.6, mud: 0.62 }));
  const matJersey = gritty(new THREE.MeshStandardMaterial({ color: palette.jersey, roughness: 0.7 }), dirty('denim', 0.42, { wear: 0.9, bump: 1.2, mud: 0.62 }));
  const matPants = gritty(new THREE.MeshStandardMaterial({ color: palette.pants, roughness: 0.8 }), dirty('denim', 0.36, { wear: 0.9, bump: 1.2, mud: 0.72 }));
  const matHelmet = gritty(new THREE.MeshStandardMaterial({ color: palette.helmet, roughness: 0.25 }), dirty('paint', 0.7, { wear: 0.25, bump: 0.25, flake: 0.45, mud: 0.5 }));
  const matVisor = gritty(new THREE.MeshStandardMaterial({ color: 0x4ecdc4 }), dirty('paint', 0.6, { wear: 0.15, bump: 0, mud: 0.55 }));

  // --- Frame, tank, seat, fenders, handlebars
  addPart(chassis, new THREE.BoxGeometry(0.45, 0.55, 1.12), matDark, [0, 0.35, 0.06], {}, true);                       // frame
  addPart(chassis, new THREE.BoxGeometry(0.55, 0.42, 0.85), matBody, [0, 0.67, 0.25], { x: -0.2 }, true);           // gas tank
  addPart(chassis, new THREE.BoxGeometry(0.42, 0.2, 1.15), matDark, [0, 0.65, -0.47], {}, true);                    // seat
  addPart(chassis, new THREE.BoxGeometry(0.32, 0.08, 0.75), matBody, [0, 0.65, 1.3], { x: -0.15 });               // front fender
  addPart(chassis, new THREE.BoxGeometry(0.34, 0.08, 0.75), matBody, [0, 0.72, -1.2], { x: -0.22 });              // rear fender
  const handlebar = new THREE.Group();                 // turns with the steering
  handlebar.position.set(0, 1.08, 0.82);
  chassis.add(handlebar);
  addPart(handlebar, new THREE.CylinderGeometry(0.04, 0.04, 1.1, 8), matMetal, [0, 0, 0], { z: Math.PI / 2 }); // handlebar

  // --- Rider (its own group, pivoting at the seat, so he can balance differently from the bike)
  const rider = new THREE.Group();
  rider.position.set(0, 0.65, -0.1);
  rider.scale.setScalar(RIDER_SCALE);
  chassis.add(rider);
  const RP = [0, 0.65, -0.1];   // the rider's pivot; part positions below are written in bike space
  const addRiderPart = (geo, mat, pos, rot, shadow) => addPart(rider, geo, mat, [pos[0] - RP[0], pos[1] - RP[1], pos[2] - RP[2]], rot, shadow);

  let patchMesh = null;
  const torso = addRiderPart(new THREE.BoxGeometry(0.52, 0.75, 0.32), matJersey, [0, 1.15, -0.15], { x: 0.35 }, true);       // torso
  [-1, 1].forEach(sd => { const sh = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), matJersey); sh.position.set(sd * 0.3, 0.3, 0); sh.scale.set(1, 0.9, 1); sh.castShadow = true; torso.add(sh); });   // shoulders
  if (palette.backPatch) {                                    // a low-res snarling wildcat on his back
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshStandardMaterial({ map: getLogoTexture(palette.backPatch === true ? 'wildcat' : palette.backPatch), transparent: true, roughness: 0.8 }));
    patch.position.set(0, 0.02, -0.162); patch.rotation.y = Math.PI;      // faces backward
    torso.add(patch);
    patchMesh = patch;
  }
  addRiderPart(new THREE.SphereGeometry(0.24, 16, 16), matHelmet, [0, 1.65, 0.02], {}, true);                  // helmet
  addRiderPart(new THREE.BoxGeometry(0.32, 0.12, 0.2), matVisor, [0, 1.66, 0.18], {});                          // visor

  [-0.28, 0.28].forEach(side => {
    addRiderPart(new THREE.CylinderGeometry(0.09, 0.07, 0.7, 8), matPants, [side * 0.9, 0.55, -0.15], { x: -0.35 }); // leg
  });

  // Arms: shoulder -> elbow -> glove on the grip. Placed every frame (updateRiderArms) so the hands follow the handlebars
  const matGlove = gritty(new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6 }), dirty('denim', 0.3, { wear: 0.6, mud: 0.5 }));
  const arms = [1, -1].map(side => {
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * RIDER_SCALE, 0.065 * RIDER_SCALE, 1, 8), matJersey);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * RIDER_SCALE, 0.052 * RIDER_SCALE, 1, 8), matJersey);
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.07 * RIDER_SCALE, 8, 6), matJersey);
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.095 * RIDER_SCALE, 10, 8), matGlove);
    upper.castShadow = fore.castShadow = true;
    chassis.add(upper); chassis.add(fore); chassis.add(elbow); chassis.add(glove);
    return { side, upper, fore, elbow, glove };
  });

  // --- Wheels: a hub group (positioned by suspension/steering) holding a spin group (rotated by wheel speed)
  function createWheel(knobbed, width = 1) {
    const hub = new THREE.Group();
    const spin = new THREE.Group();

    let tireMat = matDark;
    const tireBump = { value: 0 };
    if (knobbed) {   // rear tyre gets its own material so the shader tread (bump style) can live on it
      tireMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.75 });
      tireMat.onBeforeCompile = sh => {
        sh.uniforms.uTreadBump = tireBump;
        sh.vertexShader = 'varying vec2 vTreadUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTreadUv = uv;');
        sh.fragmentShader = 'varying vec2 vTreadUv;\nuniform float uTreadBump;\n' + TREAD_GLSL + sh.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\n if (uTreadBump > 0.5) diffuseColor.rgb *= 0.55 + 0.45 * treadHeight(vTreadUv);')
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          if (uTreadBump > 0.5) {
            float th = treadHeight(vTreadUv);
            vec3 tdx = dFdx(-vViewPosition), tdy = dFdy(-vViewPosition);
            vec3 tr1 = cross(tdy, normal), tr2 = cross(normal, tdx);
            float tdet = dot(tdx, tr1);
            vec3 tgrad = sign(tdet) * (dFdx(th) * tr1 + dFdy(th) * tr2);
            vec3 tn = abs(tdet) * normal - 0.9 * tgrad; if (dot(tn, tn) > 1e-14 && dot(tn, normal) > 0.0) normal = normalize(tn);
          }`);
      };
      gritty(tireMat, dirty('gravel', 0.6, { wear: 0.6, bump: 0.5, mud: 0.6 }));
    }
    const tireMesh = addPart(spin, new THREE.TorusGeometry(0.42, 0.14, 12, 24), tireMat, [0, 0, 0], { y: Math.PI / 2 }, true);        // tire
    tireMesh.scale.z = width;   // the torus is turned on its side, so its local z is the wheel's width
    const rimW = 0.12 * width;
    addPart(spin, new THREE.CylinderGeometry(0.3, 0.3, rimW, 24, 1, true), matMetal, [0, 0, 0], { z: Math.PI / 2 }).material.side = THREE.DoubleSide;   // rim barrel
    addPart(spin, new THREE.CylinderGeometry(0.075, 0.075, rimW * 1.3, 12), matMetal, [0, 0, 0], { z: Math.PI / 2 });   // hub
    for (let i = 0; i < 5; i++) {                                                                                   // five spokes
      const th = i / 5 * Math.PI * 2;
      addPart(spin, new THREE.BoxGeometry(0.045 * (0.6 + 0.4 * width), 0.25, 0.07), matMetal, [0, 0.185 * Math.cos(th), 0.185 * Math.sin(th)], { x: th });
    }
    let tread = null;
    function setTread(style) {   // 'tapered' | 'low' | 'bump' | 'smooth'
      if (!knobbed) return;
      if (tread) { spin.remove(tread); tread.dispose(); tread = null; }
      if (style === 'tapered' || style === 'low') {
        const geo = style === 'tapered'
          ? new THREE.CylinderGeometry(0.022, 0.05, 0.038, 4, 1).rotateY(Math.PI / 4)    // square frustum: narrow top, wide base
          : new THREE.SphereGeometry(0.06, 8, 5).scale(1, 0.4, 1);                         // low rounded lump
        const around = 28, perRow = [[0, 0], [0.85, 0.5], [-0.85, 0.5]];
        tread = new THREE.InstancedMesh(geo, matKnob, around * perRow.length);
        const dummy = new THREE.Object3D();
        let n = 0;
        for (const [phi, stagger] of perRow) {
          for (let i = 0; i < around; i++) {
            const theta = (i + stagger) / around * Math.PI * 2;
            const r = 0.42 + 0.14 * Math.cos(phi) + (style === 'tapered' ? 0.012 : 0.004), x = 0.14 * Math.sin(phi) * width;
            dummy.position.set(x, r * Math.cos(theta), r * Math.sin(theta));
            dummy.rotation.set(theta, 0, -phi, 'XYZ');
            dummy.scale.set(1, 1, style === "tapered" ? 1.4 : 1.7);
            dummy.updateMatrix();
            tread.setMatrixAt(n++, dummy.matrix);
          }
        }
        tread.castShadow = false;
        spin.add(tread);
      }
      tireBump.value = style === 'bump' ? 1 : 0;
    }
    if (knobbed) tireStyleListeners.push(setTread), setTread(tireStyle);

    hub.add(spin);
    group.add(hub); // parented to the bike group (not chassis) so it doesn't wobble with the body
    return { hub, spin };
  }

  const frontWheel = createWheel(true, 0.7);
  const rearWheel = createWheel(true);

  // Rear swingarm: two aluminium arms from a pivot low on the frame to the rear axle (re-aimed every frame as the wheel moves, see updateSwingarm)
  const matAlu = gritty(new THREE.MeshStandardMaterial({ color: 0x8b9098, metalness: 0.5, roughness: 0.68, envMap: envRT.texture, envMapIntensity: 0.55 }), dirty('paint', 0.8, { wear: 0.35, bump: 0.3, rust: 0.3, mud: 0.5 }));   // brushed, not polished: bright sky must not turn it pure white
  const swingArms = [-1, 1].map(side => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 1), matAlu);
    m.castShadow = true; group.add(m);
    return { mesh: m, side };
  });
  // Exhaust: a header pipe curving back from the engine, then a muffler (silencer) on the right side with a dark outlet
  const addTube = (parent, a, b, r0, r1, mat) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 12), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    m.castShadow = true; parent.add(m);
    return m;
  };
  const matPipe = gritty(new THREE.MeshStandardMaterial({ color: 0x8d8f96, metalness: 0.75, roughness: 0.4, envMap: envRT.texture, envMapIntensity: 0.9 }), dirty('rust', 0.5, { wear: 0.6, bump: 0.4, rust: 0.75, mud: 0.3 }));
  const matCan = gritty(new THREE.MeshStandardMaterial({ color: 0xc4c7cf, metalness: 0.7, roughness: 0.3, envMap: envRT.texture, envMapIntensity: 0.9 }), dirty('paint', 0.8, { wear: 0.35, bump: 0.3, rust: 0.5, mud: 0.36 }));
  addTube(chassis, [0.21, 0.2, 0.42], [0.22, 0.36, -0.22], 0.032, 0.032, matPipe);        // header pipe
  addTube(chassis, [0.22, 0.36, -0.22], [0.25, 0.45, -0.45], 0.032, 0.05, matPipe);         // flares into the muffler
  addTube(chassis, [0.25, 0.45, -0.45], [0.265, 0.6, -1.31], 0.052, 0.074, matCan);         // muffler body
  addTube(chassis, [0.265, 0.6, -1.31], [0.267, 0.615, -1.37], 0.06, 0.06, matDark);       // dark outlet cap
  // The big four-strokes: a tall engine with a finned barrel, a cam cover and radiators; the 450 adds a second silencer (see applyBikeLook)
  const bigEngine = [new THREE.Group(), new THREE.Group()];
  bigEngine.forEach(g => { g.visible = false; chassis.add(g); });
  addPart(bigEngine[0], new THREE.CylinderGeometry(0.2, 0.2, 0.5, 14), matAlu, [0, 0.17, 0.22], { z: Math.PI / 2 }, true);        // crankcase
  for (let i = 0; i < 4; i++) addPart(bigEngine[0], new THREE.BoxGeometry(0.5, 0.035, 0.36), matAlu, [0, 0.36 + i * 0.065, 0.24 + i * 0.012], { x: 0.18 });   // cooling fins
  addPart(bigEngine[0], new THREE.BoxGeometry(0.47, 0.1, 0.3), matDark, [0, 0.62, 0.3], { x: 0.18 });                             // cam cover
  [-1, 1].forEach(s => addPart(bigEngine[0], new THREE.BoxGeometry(0.1, 0.36, 0.2), matAlu, [s * 0.3, 0.55, 0.56], { x: -0.2 }, true));   // radiators
  [-1, 1].forEach(s => addPart(bigEngine[0], new THREE.BoxGeometry(0.05, 0.34, 0.5), matBody, [s * 0.35, 0.66, 0.42], { x: -0.25, y: s * 0.12 }, true));   // shrouds
  addTube(bigEngine[0], [0.25, 0.46, -0.5], [0.268, 0.6, -1.33], 0.085, 0.1, matCan);                                             // a fatter silencer
  addTube(bigEngine[1], [-0.22, 0.36, -0.22], [-0.25, 0.46, -0.5], 0.032, 0.05, matPipe);                                         // and one on the left for the 450
  addTube(bigEngine[1], [-0.25, 0.46, -0.5], [-0.268, 0.6, -1.33], 0.085, 0.1, matCan);
  addTube(bigEngine[1], [-0.268, 0.6, -1.33], [-0.27, 0.615, -1.38], 0.07, 0.07, matDark);
  const exhaustTip = new THREE.Object3D(); exhaustTip.position.set(0.267, 0.62, -1.39); chassis.add(exhaustTip);

  // Front fork (position/rotation driven by steering + compression)
  const frontFork = new THREE.Group();                                      // two fork legs, one each side of the wheel, joined by a crown at the top
  [-1, 1].forEach(sd => { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.33, 8), matMetal); leg.position.set(sd * 0.17, 0.115, 0); leg.castShadow = true; frontFork.add(leg); });
  { const crown = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.09, 0.14), matMetal); crown.position.set(0, 0.76, 0); crown.castShadow = true; frontFork.add(crown); }
  chassis.add(frontFork);

  // --- Machine gun: a plain gray box bolted beside the right grip, with a small muzzle flash
  const matGun = gritty(new THREE.MeshStandardMaterial({ color: 0x6b6f75, roughness: 0.55, metalness: 0.4, envMap: envRT.texture, envMapIntensity: 0.9 }), dirty('paint', 0.7, { wear: 0.4, bump: 0.3, rust: 0.5 }));
  const gunParts = [], flashes = [], flashMats = [];
  GUN.mounts.forEach((m, gi) => {                         // gun 1 on the left of the bars, gun 2 on the right, gun 3 faces backward off the tail
    const dir = gi === 2 ? -1 : 1;
    const parts = [
      addPart(chassis, new THREE.BoxGeometry(0.09, 0.09, 0.62), matGun, [m[0], m[1], m[2] - 0.31 * dir], {}, true),   // barrel
      addPart(chassis, new THREE.BoxGeometry(0.13, 0.13, 0.22), matGun, [m[0], m[1], m[2] - 0.62 * dir], {}, true),   // receiver
    ];
    const fm = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), fm);
    fl.position.set(m[0], m[1], m[2] + 0.12 * dir);
    fl.visible = false;
    chassis.add(fl);
    gunParts.push(parts); flashes.push(fl); flashMats.push(fm);
  });
  gunParts[1].forEach(p => { p.visible = false; });       // gun 2 and the rear gun are optional (Bike Setup)
  gunParts[2].forEach(p => { p.visible = false; });

  // --- Hang glider: red delta wing on struts above the rider, hidden until deployed
  const glider = new THREE.Group();
  glider.position.set(0, 1.1, 0.75);      // origin = where the rider grips the control bar; the wing is drawn at 2.8x (see updateGliderVisuals)
  glider.visible = false;
  const W = (x, y, z) => [x, y, z - 0.55];   // wing points, relative to the grip
  // Each half of the wing is cut from cloth panels between battens. The tips fold back into a dart for the second stage (see setWingSweep)
  const wingCols = (palette.wing || [0xd62839, 0xf4f1e8, 0xd62839]).map(c => new THREE.Color(c)), WING_N = 7;
  const wingMat = gritty(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide, flatShading: true }), dirty('canvas', 1.6, { wear: 0.55, bump: 0.6, mud: 0.24 }));
  const wingGeo = new THREE.BufferGeometry(), wingPos = new Float32Array(WING_N * 2 * 6 * 3), wingCol = new Float32Array(WING_N * 2 * 6 * 3);
  for (let h = 0, o = 0; h < 2; h++) for (let i = 0; i < WING_N; i++) {
    const c = wingCols[i === 2 || i === 3 ? 1 : i > 4 ? 2 % wingCols.length : 0];
    for (let k = 0; k < 6; k++, o += 3) { const m = i % 2 ? 0.93 : 1; wingCol[o] = c.r * m; wingCol[o + 1] = c.g * m; wingCol[o + 2] = c.b * m; }
  }
  wingGeo.setAttribute('position', new THREE.BufferAttribute(wingPos, 3)); wingGeo.setAttribute('color', new THREE.BufferAttribute(wingCol, 3));
  const wingMesh = new THREE.Mesh(wingGeo, wingMat); wingMesh.castShadow = true; wingMesh.frustumCulled = false; glider.add(wingMesh);
  const spars = [-1, 1].map(sd => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.01, 1, 6), matMetal); m.userData.sd = sd; glider.add(m); return m; });
  const keel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 2.6, 6), matMetal); keel.rotation.x = Math.PI / 2 - 0.09; keel.position.set(0, 0.56, -0.25); glider.add(keel);
  let wingAt = -1;
  const setWingSweep = k => {
    if (Math.abs(k - wingAt) < 0.004) return; wingAt = k;
    const nose = W(0, 0.7, 1.6), tail = W(0, 0.45, -0.95 - 0.25 * k), tip = W(2.8 - 1.35 * k, 0.15 + 0.12 * k, -1.4 - 1.0 * k);
    const L = t => [tip[0] * t, nose[1] + (tip[1] - nose[1]) * t + 0.06 * Math.sin(t * Math.PI), nose[2] + (tip[2] - nose[2]) * t];
    const T = (t, sag) => [tip[0] * t, tail[1] + (tip[1] - tail[1]) * t + 0.05 * Math.sin(t * Math.PI), tail[2] + (tip[2] - tail[2]) * t + sag * 0.32 * Math.sin(t * Math.PI) * (1 - k * 0.6)];
    let o = 0; const put = (p, sd) => { wingPos[o++] = p[0] * sd; wingPos[o++] = p[1]; wingPos[o++] = p[2]; };
    for (const sd of [-1, 1]) for (let i = 0; i < WING_N; i++) {
      const t0 = i / WING_N, t1 = (i + 1) / WING_N, a0 = L(t0), a1 = L(t1), b0 = T(t0, 1), b1 = T(t1, 1);
      if (sd > 0) { put(a0, sd); put(b0, sd); put(a1, sd); put(a1, sd); put(b0, sd); put(b1, sd); } else { put(a0, sd); put(a1, sd); put(b0, sd); put(a1, sd); put(b1, sd); put(b0, sd); }
    }
    wingGeo.attributes.position.needsUpdate = true; wingGeo.computeVertexNormals();
    const d = new THREE.Vector3(tip[0], tip[1] - nose[1], tip[2] - nose[2]), len = d.length();
    spars.forEach(m => { const sd = m.userData.sd; m.position.set(sd * tip[0] / 2, (nose[1] + tip[1]) / 2, (nose[2] + tip[2]) / 2); m.scale.set(1, len, 1); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(d.x * sd, d.y, d.z).normalize()); });
  };
  setWingSweep(0);
  const strut = (a, b) => {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, len, 6), matMetal);   // thin tube
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  };
  // Control frame: two thin legs, spread wide at the wing and coming down to the two ends of the handlebars (the grips)
  glider.add(strut([-0.16, 0, -0.04], W(-0.34, 0.45, 0.3)));
  glider.add(strut([0.16, 0, -0.04], W(0.34, 0.45, 0.3)));
  chassis.add(glider);

  // --- Headlight (mounted on the bars, so it points where you steer) and tail light
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x888888, emissive: 0x000000, roughness: 0.2 });
  const lamp = new THREE.Group();
  lamp.position.set(0, -0.03, 0.22);
  handlebar.add(lamp);
  addPart(lamp, new THREE.CylinderGeometry(0.17, 0.17, 0.14, 20), matDark, [0, 0, 0], { x: Math.PI / 2 });      // housing
  addPart(lamp, new THREE.CylinderGeometry(0.135, 0.135, 0.03, 20), lensMat, [0, 0, 0.08], { x: Math.PI / 2 }); // round lens

  const tailMat = new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0x000000, roughness: 0.3 });
  addPart(chassis, new THREE.BoxGeometry(0.17, 0.08, 0.05), tailMat, [0, 0.72, -1.33], { x: -0.22 });

  // A soft additive cone so the beam shows in the dusk air; brightness is set per frame (see updateBikeLights)
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 0 }, uLength: { value: HEADLIGHT.beamLength }, uColor: { value: new THREE.Color(1.0, 0.93, 0.78) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `
      uniform float uLength;
      varying vec3 vP; varying vec3 vV; varying float vAlong;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vP = position; vV = -mv.xyz;
        vAlong = clamp(position.z / uLength, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uIntensity; uniform mat3 normalMatrix;
      varying vec3 vP; varying vec3 vV; varying float vAlong;
      void main() {
        vec3 n = normalMatrix * vec3(normalize(vP.xy + vec2(1e-5)), -${(HEADLIGHT.beamRadius / HEADLIGHT.beamLength).toFixed(4)});      // the normal of a round cone, worked out here: the flat sides of the model would show as stripes
        float f = abs(dot(normalize(n), normalize(vV)));          // bright in the middle, soft at the edges
        float a = f * f * f * (1.0 - vAlong) * (1.0 - vAlong) * smoothstep(0.0, 0.05, vAlong) * uIntensity;   // nothing at the rim, so no hard outline
        gl_FragColor = vec4(uColor, a);
      }`
  });
  const beamGeo = new THREE.ConeGeometry(HEADLIGHT.beamRadius, HEADLIGHT.beamLength, 40, 1, true);
  beamGeo.translate(0, -HEADLIGHT.beamLength / 2, 0);   // apex at the lamp ...
  beamGeo.rotateX(-Math.PI / 2);                        // ... opening forward (+z)
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.rotation.x = 0.12;                               // aimed slightly down at the ground
  beam.renderOrder = 5;
  lamp.add(beam);

  return { group, chassis, bigEngine, mudLow: low, setWingSweep, frontWheel, rearWheel, frontFork, handlebar, rider, arms, patch: patchMesh, jerseyMat: matJersey, pantsMat: matPants, helmetMat: matHelmet, visorMat: matVisor, bodyMat: matBody, swingArms, exhaustTip, gunParts, flashes, flashMats, glider,
           lights: { lamp, lens: lensMat, tail: tailMat, beam: beamMat } };
}

// Frees a bike model's GPU resources (used when AI riders are removed)
// Aims each swingarm from its pivot on the frame to the rear axle (the axle moves up and down with the suspension)
const _swA = new THREE.Vector3(), _swB = new THREE.Vector3(), _swD = new THREE.Vector3(), _swZ = new THREE.Vector3(0, 0, 1);
function updateSwingarm(model) {
  const hub = model.rearWheel.hub.position;
  for (const arm of model.swingArms) {
    _swA.set(arm.side * 0.2, 0.15, -0.5);
    _swB.set(arm.side * 0.21 + hub.x, hub.y, hub.z);
    _swD.copy(_swB).sub(_swA);
    const len = _swD.length();
    arm.mesh.position.copy(_swA).add(_swB).multiplyScalar(0.5);
    arm.mesh.quaternion.setFromUnitVectors(_swZ, _swD.multiplyScalar(1 / len));
    arm.mesh.scale.z = len;
  }
}

function disposeBikeModel(model) {
  scene.remove(model.group);
  model.group.traverse(obj => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
}


/* ============================================================================
   7. ENGINE TORQUE & POWER CURVES
   ========================================================================== */

// Engine torque, as a fraction of peak torque, at every rpm. Strong low down, flat and
// healthy through the midrange (peak around 5,000) and tapering toward the redline.
const TORQUE_CURVE = [
  [1500, 0.76], [2500, 0.88], [3500, 0.97], [4500, 1.00], [5500, 1.00],
  [6500, 0.99], [7500, 0.94], [8000, 0.89], [8500, 0.81], [9000, 0.70],
];

// Returns 0..1 torque for a given RPM (smooth curve through TORQUE_CURVE; 0 when the limiter cuts)
function getEngineTorqueFactor(rpm) {
  if (rpm >= REDLINE_RPM) return 0.0;
  const pts = TORQUE_CURVE;
  if (rpm <= pts[0][0]) return pts[0][1];
  let i = 0;
  while (rpm > pts[i + 1][0]) i++;
  const [x0, y0] = pts[i];
  const [x1, y1] = pts[i + 1];
  // cubic Hermite with tangents from the neighbouring points, so there are no kinks
  const slope = (j, k) => (pts[k][1] - pts[j][1]) / (pts[k][0] - pts[j][0]);
  const m0 = i > 0 ? slope(i - 1, i + 1) : slope(i, i + 1);
  const m1 = i + 2 < pts.length ? slope(i, i + 2) : slope(i, i + 1);
  const h = x1 - x0;
  const t = (rpm - x0) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}

// Push at the rear wheel in a gear: torque x gearing x the power slider. A shorter gear (lower top speed) multiplies it, like a real gearbox
function getWheelDrive(bike, setup, gear, rpm) {
  const grunt = 1 + (bike.grunt || 0) * (1 - smoothstep01((rpm - 4500) / (REDLINE_RPM - 4500)));
  return DRIVE_FORCE * getEngineTorqueFactor(rpm) * grunt * setup.power * bike.powerScale * setup.gearRatio * (bike.gearMph[bike.gears] / bike.gearMph[gear]) / BIKE_MASS;
}
function getGearRpm(bike, setup, gear, mph) {
  return IDLE_RPM + mph / (bike.gearMph[gear] / setup.gearRatio) * (REDLINE_RPM - IDLE_RPM);
}

// Power is torque x rpm. It peaks later than torque does (around 8,000 rpm with this curve).
let enginePeakPower = 0;
for (let r = IDLE_RPM; r < REDLINE_RPM; r += 25) {
  enginePeakPower = Math.max(enginePeakPower, getEngineTorqueFactor(r) * r);
}
function getEnginePowerOutput(rpm) {
  return getEngineTorqueFactor(rpm) * rpm / enginePeakPower;   // 0..1
}

// How loud / aggressive the engine SOUNDS (not a physics curve): 0.50 at idle -> 1.00 at 7,000
// -> 0.87 at 9,000 -> 0.6 at the limiter (a stutter, never silence).
function getEngineLoudnessFactor(rpm) {
  if (rpm >= REDLINE_RPM) return 0.6; // Rev limiter cut
  if (rpm <= IDLE_RPM) return 0.50;

  if (rpm <= PEAK_RPM) {
    const t = (rpm - IDLE_RPM) / (PEAK_RPM - IDLE_RPM);
    const smooth = t * t * (3 - 2 * t);
    return 0.50 + 0.50 * smooth;
  } else {
    const t = (rpm - PEAK_RPM) / (REDLINE_RPM - PEAK_RPM);
    return 1.00 - 0.13 * (t * t);
  }
}


/* ============================================================================
   8. AUDIO (player engine + crash sounds, Web Audio)
   ----------------------------------------------------------------------------
   The engine itself is two simple oscillators -> overdrive -> tone filter.
   That raw sound then goes through "post processing": resonant exhaust pipes,
   a muffler EQ and a short reverb, so it sounds like it comes out of a real
   exhaust instead of a bare synth. Tweak AUDIO_CONFIG (section 1) to taste.
   ========================================================================== */

const audio = { ctx: null, engine: null, ai: null, muted: false };

// Volume mix: master x sound effects x (for the gun) gun fire. Every sound goes through getAudioOut(ctx).
const volume = { master: 100, sfx: 100, gun: 100, hit: 100, music: 25 };           // slider values, 0..100 (loaded from storage further down)
const audioOuts = new WeakMap();
const volGain = v => (v / 100) * (v / 100);                    // squared: slider feels even to the ear
function getAudioOut(ctx) {
  let o = audioOuts.get(ctx);
  if (!o) {
    o = { master: ctx.createGain(), sfx: ctx.createGain(), gun: ctx.createGain(), hit: ctx.createGain(), music: ctx.createGain() };
    o.music.connect(o.master);      // music skips the sound-effects bus, so muting effects (pause) leaves it playing
    o.gun.connect(o.sfx); o.hit.connect(o.sfx); o.sfx.connect(o.master); o.master.connect(ctx.destination);
    audioOuts.set(ctx, o);
    applyVolumes();
  }
  return o;
}
function applyVolumes() {
  for (const ctx of [audio.ctx, gunBusCtx]) {
    const o = ctx && audioOuts.get(ctx);
    if (!o) continue;
    o.master.gain.value = volGain(volume.master);
    o.sfx.gain.value = game.paused ? 0 : volGain(volume.sfx);          // any pause silences the effects, the music stays
    o.gun.gain.value = game.paused ? 0 : volGain(volume.gun);
    o.hit.gain.value = volGain(volume.hit);
    o.music.gain.value = audio.muted ? 0 : volGain(volume.music) * (game.paused && !game.soft && !game.quit ? 0.5 : 1);   // half volume behind the pause menu (the title screen plays at full volume)
  }
}

// Builds the whole engine sound graph on `ctx` (a live or offline AudioContext).
// Returns { update(rpm, gas, silent, now), crash(now) }.
function createEngineAudio(ctx) {
  const cfg = AUDIO_CONFIG;

  const makeFilter = (type, freq, q, gain) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (gain !== undefined) f.gain.value = gain;
    return f;
  };

  // ---- Output: compressor (safety) -> master (muting happens here) -> speakers
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(getAudioOut(ctx).sfx);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 12;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.16;
  comp.connect(master);

  // ---- Reverb tail (a send): decaying noise that gets darker as it fades
  const reverb = ctx.createConvolver();
  reverb.buffer = makeReverbImpulse(ctx, cfg.reverbSeconds);
  const reverbSend = ctx.createGain();
  reverbSend.gain.value = cfg.reverbMix;
  reverbSend.connect(reverb);
  reverb.connect(comp);

  // ---- Exhaust: pipeIn -> (dry + resonant pipes) -> muffler EQ -> out
  const pipeIn = ctx.createGain();
  const pipeOut = ctx.createGain();
  pipeIn.connect(pipeOut);   // the dry signal
  for (const pipe of cfg.pipes) {
    const delay = ctx.createDelay(0.1);          // sound travelling down the pipe and back
    delay.delayTime.value = 2 * pipe.length / 343;
    const damp = makeFilter('lowpass', pipe.damping, 0.5);   // each trip loses some treble
    const feedback = ctx.createGain();
    feedback.gain.value = pipe.feedback;
    const wet = ctx.createGain();
    wet.gain.value = pipe.mix;

    pipeIn.connect(delay);
    delay.connect(damp);
    damp.connect(feedback);
    feedback.connect(delay);                      // the echo loop = the pipe's resonance
    delay.connect(wet);
    wet.connect(pipeOut);
  }

  const body = makeFilter('peaking', 190, 1.1, 3);     // chesty low-mid body
  const air = makeFilter('lowpass', 4800, 0.6);        // no harsh hiss
  const out = ctx.createGain();
  pipeOut.connect(body);
  body.connect(air);
  air.connect(out);
  out.connect(comp);
  out.connect(reverbSend);

  // ---- The original engine: sawtooth + sub triangle -> overdrive -> tone -> volume
  const mainOsc = ctx.createOscillator();
  mainOsc.type = 'sawtooth';
  const subOsc = ctx.createOscillator();
  subOsc.type = 'triangle';

  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i * 2) / 256 - 1) * 2.2);
  shaper.curve = curve;

  const tone = makeFilter('lowpass', 250, 3.2);
  const volume = ctx.createGain();
  volume.gain.value = 0;

  mainOsc.connect(shaper);
  const subGain = ctx.createGain();   // 1 = the 2-stroke's second pulse, 0 = a single-pulse 4-stroke
  subOsc.connect(subGain);
  subGain.connect(shaper);
  shaper.connect(tone);
  tone.connect(volume);
  volume.connect(pipeIn);
  mainOsc.start();
  subOsc.start();

  // An ear on the finished sound, for the check that the engine really is running (see checkEngineSound)
  const ear = ctx.createAnalyser(), heard = new Float32Array(1024);
  ear.fftSize = 1024;
  master.connect(ear);
  let wantLevel = 0;

  return {
    comp,   // the shared output stage (other riders' engines plug in here too)
    // How loud the engine is right now next to how loud it was told to be: about 1 to 3 when all is well, 0 = silent, NaN = broken
    loudness() {
      ear.getFloatTimeDomainData(heard);
      let sum = 0; for (const v of heard) sum += v * v;
      return Math.sqrt(sum / heard.length) / wantLevel;
    },
    // Where every stage stands, for a report when it has gone silent
    describe: () => 'volume ' + volume.gain.value.toFixed(3) + ' of ' + wantLevel.toFixed(3) + ', out ' + master.gain.value.toFixed(2) + ', effects ' + getAudioOut(ctx).sfx.gain.value.toFixed(2) + ', tone ' + Math.round(tone.frequency.value) + ' Hz, pitch ' + Math.round(mainOsc.frequency.value) + ' Hz, squeeze ' + comp.reduction.toFixed(1) + ' dB',
    dispose() { for (const o of [mainOsc, subOsc]) { o.stop(); o.disconnect(); } for (const n of [volume, pipeIn, pipeOut, out, reverbSend, reverb, comp, master]) n.disconnect(); },
    // Call every frame. `silent` = muted or crashed. `now` defaults to the context's clock.
    update(rpm, gas, silent, now = ctx.currentTime, snd = BIKES.b125.sound) {
      subGain.gain.setTargetAtTime(snd.sub, now, 0.05);
      body.frequency.setTargetAtTime(190 * snd.pitch, now, 0.05);
      if (silent) {
        master.gain.setTargetAtTime(0, now, 0.05);
        return;
      }
      master.gain.setTargetAtTime(1, now, 0.05);

      // PITCH: firing frequency proportional to RPM
      const baseFreq = (22 + (rpm / REDLINE_RPM) * 188) * snd.pitch;
      mainOsc.frequency.setTargetAtTime(baseFreq, now, 0.02);
      subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.02);

      // LOUDNESS: tracks the power being produced, quieter off the throttle
      const powerFactor = getEngineLoudnessFactor(rpm);
      const throttleLoad = gas ? 1.0 : 0.32;
      const powerLoudness = Math.pow(Math.max(0.15, powerFactor), 1.35);
      const level = Math.min(0.45, 0.24 * powerLoudness * throttleLoad * Math.sqrt(tuning.power));
      wantLevel = level * cfg.engineLevel * snd.level;
      volume.gain.setTargetAtTime(wantLevel, now, 0.03);

      // TONE: the muffler filter opens up with rpm and throttle
      tone.frequency.setTargetAtTime((180 + (rpm / REDLINE_RPM) * 650 + (gas ? 480 * powerFactor : 0)) * snd.bright, now, 0.03);
    },

    // The crash thud
    crash(now = ctx.currentTime) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.35);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + 0.36);
    },
  };
}

// ---- Other riders' engines: a few positional voices with a real Doppler shift --------------
// Web Audio no longer does Doppler by itself, so it is done here: each voice's pitch is scaled by
//   (c + listener speed toward the bike) / (c + bike speed away from the listener)
// with c = the speed of sound in world units per second. The PannerNode adds distance falloff and left/right placement.
const AI_AUDIO = {
  voices: 8,            // set by the Sound menu slider (0-32)
  _unused: 0,            // only the nearest bikes get a voice (keeps the audio cheap)
  hearRange: 380,       // beyond this a bike is silent
  level: 0.6,           // loudness compared with your own engine
  refDistance: 14,      // distance at which a bike is as loud as it gets
  rolloff: 1.15,        // how fast it fades with distance
  dopplerScale: 1.0,    // 1 = realistic, 0 = off, 2 = exaggerated
};
const SPEED_OF_SOUND = 343 / (MPH_PER_UNIT * 0.44704);   // world units per second (1 unit/s = MPH_PER_UNIT mph)

function dopplerRatio(listenerVel, sourceVel, dx, dy, dz, scale = AI_AUDIO.dopplerScale) {
  const dist = Math.hypot(dx, dy, dz) || 1;
  const ux = dx / dist, uy = dy / dist, uz = dz / dist;                     // listener -> source
  const sourceAway = sourceVel.x * ux + sourceVel.y * uy + sourceVel.z * uz;       // + = bike moving away
  const listenerToward = listenerVel.x * ux + listenerVel.y * uy + listenerVel.z * uz; // + = you moving toward it
  const ratio = (SPEED_OF_SOUND + listenerToward * scale) / (SPEED_OF_SOUND + sourceAway * scale);
  return Math.min(1.5, Math.max(0.67, ratio));
}

// outputNode = where the finished mix goes (the player's compressor)
function createAiEngineBus(ctx, outputNode) {
  const cfg = AUDIO_CONFIG, ac = AI_AUDIO;
  const makeFilter = (type, freq, q, gain) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (gain !== undefined) f.gain.value = gain;
    return f;
  };

  // Shared exhaust colour for every voice: one pipe resonance + body EQ + treble roll-off
  const bus = ctx.createGain();
  const body = makeFilter('peaking', 190, 1.1, 3);
  const air = makeFilter('lowpass', 4800, 0.6);
  const delay = ctx.createDelay(0.1);
  delay.delayTime.value = 2 * 1.3 / 343;
  const damp = makeFilter('lowpass', 2000, 0.5);
  const feedback = ctx.createGain(); feedback.gain.value = 0.45;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  bus.connect(body);
  bus.connect(delay); delay.connect(damp); damp.connect(feedback); feedback.connect(delay);
  delay.connect(wet); wet.connect(body);
  body.connect(air); air.connect(outputNode);

  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i * 2) / 256 - 1) * 2.2);

  const voices = [];
  const makeVoice = () => {
    const main = ctx.createOscillator(); main.type = 'sawtooth';
    const sub = ctx.createOscillator(); sub.type = 'triangle';
    const shaper = ctx.createWaveShaper(); shaper.curve = curve;
    const tone = makeFilter('lowpass', 250, 3.2);
    const vol = ctx.createGain(); vol.gain.value = 0;
    const absorb = makeFilter('lowpass', Math.min(16000, ctx.sampleRate * 0.45), 0.4);      // air soaks up treble over distance
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = ac.refDistance;
    panner.maxDistance = 10000;
    panner.rolloffFactor = ac.rolloff;
    const subGain = ctx.createGain();
    main.connect(shaper); sub.connect(subGain); subGain.connect(shaper);
    shaper.connect(tone); tone.connect(vol); vol.connect(absorb); absorb.connect(panner); panner.connect(bus);
    main.start(); sub.start();
    voices.push({ rider: null, main, sub, subGain, tone, vol, absorb, panner });
  };
  for (let i = 0; i < ac.voices; i++) makeVoice();

  const setPos = (node, x, y, z, now) => {
    if (node.positionX) {
      node.positionX.setValueAtTime(x, now); node.positionY.setValueAtTime(y, now); node.positionZ.setValueAtTime(z, now);
    } else node.setPosition(x, y, z);
  };
  const maxCutoff = ctx.sampleRate * 0.45;

  return {
    voices,
    dispose() { for (const v of voices) for (const o of [v.main, v.sub]) { o.stop(); o.disconnect(); } air.disconnect(); },
    // listener = { pos, vel, forward } (world units); riders = [{ state: { pos, vel, rpm, crashed }, gas }]
    update(listener, riders, silent, now = ctx.currentTime) {
      bus.gain.setTargetAtTime(silent ? 0 : 1, now, 0.05);

      const L = ctx.listener;
      setPos(L, listener.pos.x, listener.pos.y, listener.pos.z, now);
      if (L.forwardX) {
        L.forwardX.setValueAtTime(listener.forward.x, now); L.forwardY.setValueAtTime(listener.forward.y, now); L.forwardZ.setValueAtTime(listener.forward.z, now);
        L.upX.setValueAtTime(0, now); L.upY.setValueAtTime(1, now); L.upZ.setValueAtTime(0, now);
      } else L.setOrientation(listener.forward.x, listener.forward.y, listener.forward.z, 0, 1, 0);

      // The nearest bikes in earshot get the voices (a bike keeps its voice while it stays among them)
      const near = [];
      for (const r of riders) {
        if (r.state.crashed) continue;
        const dx = r.state.pos.x - listener.pos.x, dy = r.state.pos.y - listener.pos.y, dz = r.state.pos.z - listener.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < ac.hearRange * ac.hearRange) near.push({ r, d2 });
      }
      near.sort((a, b) => a.d2 - b.d2);
      const limit = Math.min(32, Math.max(0, ac.voices));
      while (voices.length < limit) makeVoice();                          // voices are only built when the slider asks for them
      const wanted = near.slice(0, limit).map(n => n.r);
      for (const v of voices) {
        if (v.rider && !wanted.includes(v.rider)) v.rider = null;
      }
      for (const r of wanted) {
        if (voices.some(v => v.rider === r)) continue;
        const v = voices.find(v => !v.rider);
        if (!v) break;
        v.rider = r;
        v.vol.gain.cancelScheduledValues(now);
        v.vol.gain.setValueAtTime(0, now);            // start silent so a new bike fades in instead of clicking
      }

      for (const v of voices) {
        if (!v.rider) { v.vol.gain.setTargetAtTime(0, now, 0.05); continue; }
        const s = v.rider.state;
        const dx = s.pos.x - listener.pos.x, dy = s.pos.y - listener.pos.y, dz = s.pos.z - listener.pos.z;
        const dist = Math.hypot(dx, dy, dz);
        setPos(v.panner, s.pos.x, s.pos.y, s.pos.z, now);

        const rpm = s.rpm, gas = !!v.rider.gas;
        const snd = v.rider.bike.sound;
        v.subGain.gain.setTargetAtTime(snd.sub, now, 0.05);
        const pitch = (22 + (rpm / REDLINE_RPM) * 188) * snd.pitch * dopplerRatio(listener.vel, s.vel, dx, dy, dz);
        v.main.frequency.setTargetAtTime(pitch, now, 0.02);
        v.sub.frequency.setTargetAtTime(pitch * 0.5, now, 0.02);

        const powerFactor = getEngineLoudnessFactor(rpm);
        const powerLoudness = Math.pow(Math.max(0.15, powerFactor), 1.35);
        const level = Math.min(0.45, 0.24 * powerLoudness * (gas ? 1.0 : 0.32) * Math.sqrt(tuning.power));
        v.vol.gain.setTargetAtTime(level * cfg.engineLevel * ac.level * snd.level, now, 0.03);
        v.tone.frequency.setTargetAtTime((180 + (rpm / REDLINE_RPM) * 650 + (gas ? 480 * powerFactor : 0)) * snd.bright, now, 0.03);
        v.absorb.frequency.setTargetAtTime(Math.min(maxCutoff, Math.max(1400, 16000 / (1 + dist / 40))), now, 0.05);
      }
    },
  };
}

// Short stereo reverb tail (decaying noise that gets darker as it fades)
function makeReverbImpulse(ctx, seconds) {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(seconds * sr));
  const buf = ctx.createBuffer(2, len, sr);
  let seed = 777;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      lp += (0.65 * Math.exp(-t / 0.18) + 0.06) * ((rnd() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t / 0.13) * (1 - Math.exp(-t / 0.004));
    }
  }
  return buf;
}

/* ============================================================================
   MUSIC: a small synth-and-breakbeat tune made live with Web Audio (no audio files needed).
   113 BPM, A minor with jazzy 9th chords, ~3 minutes (88 bars) and then it loops. The breakbeat never stops.
   It plays on its own "music" bus, which the pause and the sound-effect sliders do not touch.
   ========================================================================== */
const MUSIC = { bpm: 113, bars: 88, ahead: 2 };            // `ahead` = how many bars are scheduled in advance
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
// One chord per bar, eight bars per cycle: Am9 | D9 | Gmaj9 | Cmaj9 | Fmaj7 | Bm7b5 | E7#9 | Am9
const MUSIC_CHORDS = [
  { root: 45, keys: [60, 64, 67, 71], pool: [69, 72, 74, 76, 79, 81] },
  { root: 38, keys: [60, 64, 66, 69], pool: [69, 72, 74, 76, 78, 81] },
  { root: 43, keys: [59, 62, 66, 69], pool: [67, 71, 74, 76, 78, 81] },
  { root: 48, keys: [64, 67, 71, 74], pool: [67, 71, 72, 74, 76, 79] },
  { root: 41, keys: [57, 60, 64, 67], pool: [69, 72, 74, 76, 79, 81] },
  { root: 47, keys: [62, 65, 69, 72], pool: [69, 72, 74, 77, 81, 84] },
  { root: 40, keys: [56, 62, 66, 71], pool: [68, 71, 74, 76, 78, 81] },   // E9 voicing; no G / G# clash
  { root: 45, keys: [60, 64, 67, 71], pool: [69, 72, 74, 76, 79, 81] },
];
// What plays in each 8-bar block (kick, snare, hats, bass, keys, pad, lead: 0 = off, 1 = on, 2 = busier)
const MUSIC_BLOCKS = [      // dv = drum level (the beat is always there, just softer in the quiet parts)
  { pad: 1, hat: 1, kick: 1, snare: 1, keys: 1, dv: 0.6 },                              // 0 intro
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, dv: 0.8 },                     // 1 bass comes in
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1 },                              // 2 full beat
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 1 },                     // 3 + melody
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 2 },                     // 4 busier melody
  { pad: 1, hat: 2, kick: 1, snare: 1, keys: 1, riser: 1, dv: 0.7 },                    // 5 breakdown (beat carries on, bass drops out)
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 1 },                     // 6 back in
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 2 },                     // 7 big
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 1 },                     // 8
  { pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1, lead: 2 },                     // 9 big finish
  { pad: 1, hat: 1, kick: 1, snare: 1, bass: 1, keys: 1, dv: 0.7 },                     // 10 wind-down
];

function createMusic(ctx, out, opts = {}) {
  const bpm = opts.bpm || MUSIC.bpm, nBars = opts.bars || MUSIC.bars, blocks = opts.blocks || MUSIC_BLOCKS;
  const stepDur = 60 / bpm / 4, barDur = stepDur * 16;
  const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  // output: bus -> gentle compressor -> out; a reverb send and a dotted-eighth echo for the lead
  const bus = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.2;
  const trim = ctx.createGain(); trim.gain.value = 0.45;      // headroom: the full mix peaks a little over full scale before this
  bus.connect(comp); comp.connect(trim); trim.connect(out);
  const reverb = ctx.createConvolver(); reverb.buffer = makeReverbImpulse(ctx, 1.6);
  const revSend = ctx.createGain(); revSend.gain.value = 0.22; revSend.connect(reverb); reverb.connect(comp);
  const echo = ctx.createDelay(1.5); echo.delayTime.value = stepDur * 3;
  const echoFb = ctx.createGain(); echoFb.gain.value = 0.26;      // short echo tail, so a note's repeats don't ring into the next chord
  const echoTone = ctx.createBiquadFilter(); echoTone.type = 'lowpass'; echoTone.frequency.value = 2600;
  const echoOut = ctx.createGain(); echoOut.gain.value = 0.5;
  echo.connect(echoTone); echoTone.connect(echoFb); echoFb.connect(echo); echoTone.connect(echoOut); echoOut.connect(bus);

  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.0), ctx.sampleRate);
  { const d = noise.getChannelData(0); let seed = 4242; for (let i = 0; i < d.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; d[i] = seed / 2147483648 - 1; } }

  // helpers ------------------------------------------------------------------
  const env = (g, t, a, peak, hold, rel) => {       // attack to peak, hold, exponential release
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  };
  const tone = (type, freq, t, dur, peak, dest, a = 0.005, detune = 0) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
    const g = ctx.createGain(); env(g, t, a, peak, Math.max(0, dur - a), dur * 0.6 + 0.05);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur * 1.7 + a + 0.1);
    return { o, g };
  };
  const noiseHit = (t, dur, peak, type, freq, q, dest) => {
    const s = ctx.createBufferSource(); s.buffer = noise; s.loopStart = 0; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, 0.001, peak, 0, dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, hash(t) * 0.5); s.stop(t + dur + 0.05);
  };

  // instruments ----------------------------------------------------------------
  const kick = (t, v = 1) => {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    const g = ctx.createGain(); env(g, t, 0.002, 0.125 * v, 0.03, 0.2);     // the bass drum sits very low in the mix
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.3);
    noiseHit(t, 0.02, 0.018 * v, 'highpass', 2500, 0.7, bus);        // beater click
  };
  const snare = (t, v = 1) => {
    tone('triangle', 185, t, 0.07, 0.55 * v, bus, 0.001);
    noiseHit(t, 0.16, 0.72 * v, 'bandpass', 2100, 0.8, bus);
    noiseHit(t, 0.2, 0.18 * v, 'highpass', 5000, 0.5, revSend);
  };
  const hat = (t, v = 1, open = false) => noiseHit(t, open ? 0.16 : 0.035, 0.28 * v, 'highpass', 7500, 0.8, bus);
  const bass = (t, midi, dur, v = 1) => {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midiHz(midi);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + 0.18);
    const g = ctx.createGain(); env(g, t, 0.006, 0.21 * v, dur * 0.6, 0.12);
    const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = midiHz(midi);
    const sg = ctx.createGain(); env(sg, t, 0.006, 0.19 * v, dur * 0.6, 0.12);
    o.connect(f); f.connect(g); g.connect(bus); sub.connect(sg); sg.connect(bus);
    o.start(t); sub.start(t); o.stop(t + dur + 0.3); sub.stop(t + dur + 0.3);
  };
  const epiano = (t, midi, dur, v = 1) => {
    v *= 0.04;                                      // the off-beat chord stabs sit well back in the mix       // a soft electric piano: a sine, a quick bell partial, a little tremolo-free warmth
    const f = midiHz(midi);
    tone('sine', f, t, dur, 0.11 * v, bus, 0.004);
    tone('sine', f * 4, t, 0.12, 0.05 * v, bus, 0.002);
    tone('triangle', f * 2, t, dur * 0.6, 0.04 * v, bus, 0.004, 4);
    tone('sine', f, t, dur, 0.04 * v, revSend, 0.004);
  };
  const padChord = (t, notes, dur, v = 1) => {   // slow warm synth pad: detuned saws through a soft low-pass
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1300, t + dur * 0.5); f.frequency.linearRampToValueAtTime(600, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07 * v, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.15);
    f.connect(g); g.connect(bus); g.connect(revSend);
    for (const m of notes) for (const d of [-9, 9]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midiHz(m); o.detune.value = d;
      o.connect(f); o.start(t); o.stop(t + dur + 0.3);
    }
  };
  const lead = (t, midi, dur, v = 1) => {         // a bright, slightly square synth lead that goes into the echo
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(1500, t + dur);
    const g = ctx.createGain(); env(g, t, 0.01, 0.0315 * v, dur * 0.7, 0.12);
    f.connect(g); g.connect(bus); g.connect(echo); g.connect(revSend);
    const vib = ctx.createOscillator(); vib.frequency.value = 5.5; const vg = ctx.createGain(); vg.gain.value = 6; vib.connect(vg);
    for (const [type, d] of [['square', -5], ['sawtooth', 6]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = midiHz(midi); o.detune.value = d; vg.connect(o.detune);
      o.connect(f); o.start(t); o.stop(t + dur + 0.3);
    }
    vib.start(t); vib.stop(t + dur + 0.3);
  };
  const riser = (t, dur) => {                      // filtered noise sweeping up through the breakdown
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.14, t + dur); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    s.connect(f); f.connect(g); g.connect(bus); g.connect(revSend); s.start(t); s.stop(t + dur + 0.1);
  };

  // one bar of the arrangement ---------------------------------------------------
  function scheduleBar(barIndex, t0) {
    const bar = barIndex % nBars;
    const block = blocks[Math.floor(bar / 8) % blocks.length], dv = block.dv || 1, chord = MUSIC_CHORDS[bar % 8];
    const inBlock = bar % 8, fill = inBlock % 4 === 3;
    const at = s => t0 + s * stepDur + (s % 2 ? stepDur * 0.1 : 0);                 // a touch of swing on the off-16ths

    // breakbeat: kicks and snares shuffle around the backbeat, ghost snares fill the gaps
    if (block.kick) {
      const kicks = [[0, 3, 10], [0, 7, 10, 14], [0, 3, 6, 10], [0, 6, 10, 13]][inBlock % 4];
      for (const s of kicks) if (!(fill && s >= 12)) kick(at(s), (s === 0 ? 1 : 0.8) * dv);
    }
    if (block.snare) {
      snare(at(4), dv); snare(at(12), (fill ? 0.5 : 1) * dv);
      for (const [s, v] of [[7, 0.26], [9, 0.22], [15, 0.24], [2, 0.14], [11, 0.3], [5, 0.14]]) if (hash(bar * 17 + s) < 0.7) snare(at(s), v * dv);
      if (fill) for (let s = 12; s < 16; s++) snare(at(s), (0.3 + (s - 12) * 0.18) * dv);
    }
    if (block.hat) {
      for (let s = 0; s < 16; s += 2) hat(at(s), (s % 4 === 0 ? 0.9 : 0.6) * dv, s === 14 && block.hat === 2 && !fill);
      if (block.hat === 2) for (const s of [3, 7, 11, 15]) if (hash(bar * 5 + s) < 0.55) hat(at(s), 0.3 * dv);
    }
    // bass: root-led groove with octave and fifth jumps
    if (block.bass) {
      const r = chord.root, fifth = r + 7, oct = r + 12;
      const line = [[0, r, 3], [3, r, 2], [6, oct, 2], [8, r, 2], [10, fifth, 2], [12, r, 3], [14, oct - 2, 2]];
      for (const [s, m, len] of line) if (s === 0 || s === 10 || hash(bar * 3 + s) < 0.8) bass(at(s), m, len * stepDur, s === 0 ? 1 : 0.8);
    }
    // keys: syncopated chord stabs, slightly rolled
    if (block.keys) {
      const hits = block.kick ? [[0, 3], [3, 2], [6, 2], [10, 3], [14, 2]] : [[0, 14]];   // stabs on the off-beats
      for (const [s, len] of hits) chord.keys.forEach((m, i) => epiano(at(s) + i * 0.012, m, len * stepDur, s === 0 ? 1 : 0.8));
    }
    if (block.pad) padChord(t0, [chord.root + 12, ...chord.keys.slice(0, 3).map(m => m - 12 + 12)], barDur, 1);
    if (block.riser && inBlock === 4) riser(t0, barDur * 4);
    // lead: a funk vamp, one short syncopated riff repeated every bar on the chord's own notes (the same riff over each chord, so it stays in tune)
    if (block.lead) {
      const busy = block.lead === 2, p = chord.pool;
      const riff = busy
        ? [[0, 1, 2], [3, 1, 2], [6, 2, 3], [8, 1, 2], [10, 1, 2], [12, 3, 1], [14, 2, 1]]    // [step, pool index, length in steps]
        : [[0, 2, 2], [3, 2, 2], [6, 3, 2], [10, 2, 2], [12, 1, 1]];
      for (const [st, pi, len] of riff) lead(at(st), p[pi], len * stepDur * 0.8, busy ? 1 : 0.9);
    }
  }

  // live playback: a timer keeps the next couple of bars scheduled ahead of the audio clock
  let nextBar = 0, nextTime = 0, timer = null;
  const tick = () => {
    if (ctx.state === 'closed') { clearInterval(timer); return; }
    while (nextTime < ctx.currentTime + barDur * MUSIC.ahead) { scheduleBar(nextBar++, nextTime); nextTime += barDur; }
  };
  return {
    bus, barDur, scheduleBar,
    start() { if (timer) return; nextTime = ctx.currentTime + 0.3; tick(); timer = setInterval(tick, 500); },
    stop() { clearInterval(timer); timer = null; },
    restart() { nextBar = 0; nextTime = ctx.currentTime + 0.25; },       // start the tune again from the top
  };
}

// A simple, steady breakbeat loop for the title, level select and mission select (the long tune plays while you ride)
const MENU_MUSIC = { bpm: 118, bars: 8, blocks: [{ pad: 1, hat: 2, kick: 1, snare: 1, bass: 1, keys: 1 }] };
// Crossfades between the menu loop and the in-game tune; the in-game tune starts again from the top each time you go for a ride
function updateMusicMode() {
  if (!audio.ctx || !audio.music) return;
  const menu = !!game.quit, now = audio.ctx.currentTime;
  if (!fileMusic.failed) { audio.musicMenu = menu; return; }      // the recorded tracks are playing instead
  if (audio.musicMenu === menu) return;
  if (!menu) audio.music.restart();
  audio.music.bus.gain.setTargetAtTime(menu ? 0 : 1, now, 0.35);
  audio.menuMusic.bus.gain.setTargetAtTime(menu ? 1 : 0, now, 0.35);
  audio.musicMenu = menu;
}

// ---- Music tracks: six recorded 3-minute breakbeat tunes in the "music" folder next to this file. They play through plain audio
// elements (so they also work when the game is opened straight from disk) and crossfade whenever the situation changes. If the
// files cannot be loaded the built-in synthesized music above carries on instead.
document.getElementById('mus-prev') && [['mus-prev', () => musicSkip(-1)], ['mus-play', () => musicPause(false)], ['mus-pause', () => musicPause(true)], ['mus-next', () => musicSkip(1)]].forEach(([id, fn]) => document.getElementById(id).addEventListener('click', e => { e.target.blur(); fn(); }));
const MUSIC_TRACKS = [
  { file: 'music/1_Ridgeline_Chase_172bpm_fast_jungle.mp3', title: 'Ridgeline Chase', bpm: 172 },
  { file: 'music/2_Dust_and_Neon_92bpm_funky.mp3', title: 'Dust and Neon', bpm: 92 },
  { file: 'music/3_Summit_Fog_70bpm_slow_atmospheric.mp3', title: 'Summit Fog', bpm: 70 },
  { file: 'music/4_Commanders_Theme_140bpm_dark_breakbeat.mp3', title: "Commander's Theme", bpm: 140 },
  { file: 'music/5_Sundown_Funk_118bpm_funky_break.mp3', title: 'Sundown Funk', bpm: 118 },
  { file: 'music/6_Glide_160bpm_fast_airy.mp3', title: 'Glide', bpm: 160 },
  { synth: true, title: 'Built-in tune', bpm: MUSIC.bpm, len: MUSIC.bars * 16 * (60 / MUSIC.bpm / 4) },      // the original synthesized tune, for its normal length (about 3 minutes)
];
const RIDE_LIST = [6, 2, 1, 0, 4, 5, 3];        // title, menus, free ride and ordinary missions play all seven, one after another (the built-in tune first)
const fileMusic = { hush: false, hushLevel: 1, busWas: -1, cur: null, old: [], idx: -1, failed: false, ride: 0, started: false, nowEl: null, paused: false, override: null, lastScripted: -1 };
function scriptedTrack() {                      // the tune the story wants right now (mission 1 only), or null for the general playlist
  const ms = game.mission;
  if (CAMP.track) { const t = CAMP.track(); if (t !== undefined) return t; }
  if (game.quit || !(ms && ms.m.clan)) return null;
  if (ms.done) return 1;                                                         // won
  const W = WAREHOUSE, boss = aiRiders.find(r => r.ai && r.ai.boss && !r.dead);
  if (boss && boss.ai.mode === 'glide') return 5;                                // he is gliding away: the airy fast one
  if (W.bossSpawned) return 3;                                                   // the Commander fight
  if (W.triggered) return 0;                                                     // the squad is out and running
  return 2;                                                                      // the quiet ride up to the warehouse
}
function wantedTrack() {
  const s = scriptedTrack();
  if (s === null) {
    if (fileMusic.lastScripted !== -1 && fileMusic.cur) {                          // the mission is over: whatever is playing carries on into the menus, then the playlist continues from it
      const k = RIDE_LIST.indexOf(fileMusic.cur.i); if (k >= 0) fileMusic.ride = k;
      fileMusic.cur.loop = false; if (fileMusic.cur.el) fileMusic.cur.el.loop = false;
    }
    fileMusic.override = null; fileMusic.lastScripted = -1; return { i: RIDE_LIST[((fileMusic.ride % RIDE_LIST.length) + RIDE_LIST.length) % RIDE_LIST.length], loop: false }; }
  if (s !== fileMusic.lastScripted) { fileMusic.lastScripted = s; fileMusic.override = null; }       // the story moved on: it takes the music back from the buttons
  if (fileMusic.override !== null) return { i: fileMusic.override, loop: false };
  return { i: s, loop: true };
}
// Transport buttons in the Sound menu: back, play, pause, next
function musicSkip(dir) {
  if (fileMusic.failed || !fileMusic.cur) return;
  if (dir < 0 && (fileMusic.cur.synth ? fileMusic.cur.elapsed : fileMusic.cur.el.currentTime) > 3) { if (fileMusic.cur.synth) { fileMusic.cur.elapsed = 0; if (audio.music) audio.music.restart(); } else fileMusic.cur.el.currentTime = 0; return; }       // back: restart this tune first, the one before if it has only just begun
  const n = MUSIC_TRACKS.length;
  if (scriptedTrack() === null) fileMusic.ride += dir;
  else fileMusic.override = ((fileMusic.override === null ? fileMusic.cur.i : fileMusic.override) + dir + n) % n;
  fileMusic.idx = -1; fileMusic.paused = false;
}
function musicPause(p) {
  fileMusic.paused = p;
  if (fileMusic.cur && !fileMusic.cur.synth) { if (p) fileMusic.cur.el.pause(); else { const pr = fileMusic.cur.el.play(); if (pr && pr.catch) pr.catch(() => {}); } }      // (the built-in tune is simply muted while paused)
}
function fileMusicVolume() {
  if (audio.muted) return 0;
  const duck = game.paused && !game.soft && !game.quit ? 0.5 : 1;                // half volume behind the pause menu
  return Math.min(1, volGain(volume.master) * Math.min(1, volGain(volume.music) * 2.4) * duck);
}
// KICK TAMER (dynamic EQ): a peaking cut around the kick drum's punch (about 60-140 Hz) that only dips while a kick hits.
// A side branch listens to that band, follows its loudness, and pushes the cut's gain down by up to KICK_MAX_CUT dB on each hit;
// the steady bass line underneath stays as mixed. Built from stock Web Audio nodes (no worklet).
const KICK_FREQ = 90, KICK_Q = 0.9, KICK_MAX_CUT = 18;   // centre (Hz), width, deepest cut at Kick 0% (dB)
const KICK_THRESH = -22, KICK_RANGE = 10;               // band level (dB) where the cut starts, and how many dB more until it is full
let kickCurves = null;
function kickCurvesFor() {
  if (kickCurves) return kickCurves;
  const n = 16385, sq = new Float32Array(n), map = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * 2 - 1;
    sq[i] = x * x;                                                        // band signal -> power
    const db = x > 0 ? 10 * Math.log10(x) : -200;                         // smoothed power -> 0..1 cut
    map[i] = Math.min(1, Math.max(0, (db - KICK_THRESH) / KICK_RANGE));
  }
  return (kickCurves = { sq, map });
}
function createKickTamer(ctx) {
  const c = kickCurvesFor();
  const input = ctx.createGain();
  const eq = ctx.createBiquadFilter(); eq.type = 'peaking'; eq.frequency.value = KICK_FREQ; eq.Q.value = KICK_Q; eq.gain.value = 0;
  const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = KICK_FREQ; band.Q.value = 1.0;
  const square = ctx.createWaveShaper(); square.curve = c.sq;
  const smooth = ctx.createBiquadFilter(); smooth.type = 'lowpass'; smooth.frequency.value = 20; smooth.Q.value = 0.5;
  const shape = ctx.createWaveShaper(); shape.curve = c.map;
  const depth = ctx.createGain(); depth.gain.value = 0;                 // -dB of cut at a full hit; 0 = off
  input.connect(eq);
  input.connect(band); band.connect(square); square.connect(smooth); smooth.connect(shape); shape.connect(depth); depth.connect(eq.gain);
  return { input, output: eq, depth };
}
// Kick slider 0..100 (100 = as mixed) -> dB of cut at a full hit. Phones keep the mix as it is (100); desktop speakers start at 50.
const kickDepthDb = v => -KICK_MAX_CUT * (1 - v / 100);
const KICK_DEFAULT = TOUCH_DEVICE ? 100 : 50;
volume.kick = KICK_DEFAULT;                                           // (loaded from storage with the Sound menu sliders)
const KICK_POSSIBLE = location.protocol !== 'file:';                  // a page opened from disk can't feed Web Audio, so the tracks play untouched
function setTrackKick(el) { if (el && el.kick) el.kick.gain.value = el.isMusic ? kickDepthDb(volume.kick) : 0; }
function applyKick() {
  for (const t of [fileMusic.cur, ...fileMusic.old]) if (t && !t.synth) { if (volume.kick < 100) routeMedia(t.el); setTrackKick(t.el); }      // (on a phone the playing track may not be routed yet)
}

// ---- iPhone and iPad sound: Safari only plays an <audio> element that was first started from a tap, and it ignores el.volume
// (always full). So on the first tap a few elements are started silently ("unlocked") and then reused for every track and the title
// voice; and where the volume can't be set, each one plays through a Web Audio gain instead. Elsewhere this changes nothing.
const SILENT_WAV = 'data:audio/wav;base64,UklGRmQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YUAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';
const mediaPool = { free: [], unlocked: false };
const MEDIA_VOLUME_FIXED = (() => { try { const a = document.createElement('audio'); a.volume = 0.5; return a.volume !== 0.5; } catch (e) { return false; } })();
function unlockMedia() {                                  // must run inside a tap
  if (mediaPool.unlocked) return;
  mediaPool.unlocked = true;
  for (let k = 0; k < 4; k++) {
    const el = new Audio(SILENT_WAV);
    const p = el.play(); if (p && p.then) p.then(() => el.pause(), () => {});
    mediaPool.free.push(el);
  }
}
function newMediaEl(src) {
  const el = mediaPool.free.pop() || new Audio();
  el.onerror = el.onended = el.ontimeupdate = null; el.loop = false; delete el.dataset.dead;
  el.src = src;
  el.isMusic = false; setTrackKick(el);                                  // (playTrack marks its tracks as music; anything else plays with no kick cut)
  const routed = MEDIA_VOLUME_FIXED || !TOUCH_DEVICE || volume.kick < 100;   // iPhone (for the volume) and desktop or a moved Kick slider (for the kick tamer)
  if (routed) routeMedia(el);
  return el;
}
// Sends an element through the kick tamer and a volume gain (once; it stays routed when reused).
function routeMedia(el) {
  if (!audio.ctx || !KICK_POSSIBLE || el.gainNode) return;               // (a page opened from disk can't feed Web Audio: it would go silent)
  try {
    const node = audio.ctx.createMediaElementSource(el), kt = createKickTamer(audio.ctx), g = audio.ctx.createGain();
    g.gain.value = el.volume; el.volume = 1;                             // (from now on the gain node sets the volume)
    node.connect(kt.input); kt.output.connect(g); g.connect(audio.ctx.destination);
    el.gainNode = g; el.kick = kt.depth;
  } catch (e) {}
}
function setMediaVol(el, v) { if (el.gainNode) el.gainNode.gain.value = v; else el.volume = v; }
function freeMediaEl(el) {
  el.onerror = el.onended = el.ontimeupdate = null; el.dataset.dead = '1';
  try { el.pause(); } catch (e) {}
  el.removeAttribute('src'); el.load();
  if (mediaPool.unlocked && mediaPool.free.length < 6 && !mediaPool.free.includes(el)) mediaPool.free.push(el);
}
function playTrack(i, loop) {
  const t = MUSIC_TRACKS[i];
  if (t.synth) {                                                                    // the built-in tune: start it from the top
    if (fileMusic.cur) fileMusic.old.push(fileMusic.cur);
    fileMusic.cur = { synth: true, i, fade: 0, loop, elapsed: 0 }; fileMusic.idx = i;
    if (audio.music) audio.music.restart();
    return;
  }
  const el = newMediaEl(t.file);
  el.preload = 'auto'; el.loop = loop; el.isMusic = true; setTrackKick(el);
  el.onerror = () => { if (el.dataset.dead) return; fileMusic.failed = true; audio.musicMenu = null; };      // (a track we threw away ourselves is not a failure)
  el.onended = () => { if (el === (fileMusic.cur && fileMusic.cur.el) && !loop) { if (fileMusic.override !== null) fileMusic.override = (fileMusic.override + 1) % MUSIC_TRACKS.length; else fileMusic.ride++; fileMusic.idx = -1; } };
  const rec = { el, i, fade: 0, loop };
  if (fileMusic.cur) fileMusic.old.push(fileMusic.cur);
  fileMusic.cur = rec; fileMusic.idx = i;
  const p = el.play(); if (p && p.catch) p.catch(() => { if (fileMusic.cur === rec) { fileMusic.cur = null; fileMusic.idx = -1; } freeMediaEl(el); });      // not allowed yet (no key press so far): try again next frame
}
function updateFileMusic(dt) {
  if (fileMusic.failed || !audio.ctx) { setNowPlaying(null); return; }
  const w = wantedTrack(), vol = fileMusicVolume();
  if (!fileMusic.paused && (fileMusic.cur === null || w.i !== fileMusic.idx || fileMusic.cur.loop !== w.loop)) playTrack(w.i, w.loop);
  const step = dt / 2.5;
  fileMusic.hushLevel = clamp(fileMusic.hushLevel + (fileMusic.hush ? -dt / 0.8 : dt / 1.5), 0, 1);      // starting a mission: the music dips out with the screen, then the mission's own tune fades in
  const cs = fileMusic.cur;
  if (cs && cs.synth) {
    if (!fileMusic.paused && !game.paused) cs.elapsed += dt;                              // (time stands still behind the pause menu, like the other tunes)
    if (cs.elapsed >= MUSIC_TRACKS[cs.i].len && !cs.loop) { if (fileMusic.override !== null) fileMusic.override = (fileMusic.override + 1) % MUSIC_TRACKS.length; else fileMusic.ride++; fileMusic.idx = -1; }
  }
  if (audio.ctx && audio.music) {                                                         // the built-in tune rides its own bus: fade it in while it is the current tune, out otherwise
    const wantBus = cs && cs.synth && !fileMusic.paused && !fileMusic.hush ? 1 : 0;
    if (fileMusic.busWas !== wantBus) { fileMusic.busWas = wantBus; audio.music.bus.gain.setTargetAtTime(wantBus, audio.ctx.currentTime, 0.6); audio.menuMusic.bus.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.1); }
  }
  if (fileMusic.cur && !fileMusic.cur.synth) { fileMusic.cur.fade = Math.min(1, fileMusic.cur.fade + step); setMediaVol(fileMusic.cur.el, clamp(vol * fileMusic.cur.fade * fileMusic.hushLevel, 0, 1)); }
  for (let k = fileMusic.old.length - 1; k >= 0; k--) {
    const o = fileMusic.old[k]; if (o.synth) { fileMusic.old.splice(k, 1); continue; }
    o.fade -= step; setMediaVol(o.el, clamp(vol * Math.max(0, o.fade) * fileMusic.hushLevel, 0, 1));
    if (o.fade <= 0) { freeMediaEl(o.el); fileMusic.old.splice(k, 1); }
  }
  setNowPlaying(fileMusic.cur ? MUSIC_TRACKS[fileMusic.cur.i] : null);
}
function setNowPlaying(t) {
  if (!fileMusic.nowEl) fileMusic.nowEl = document.getElementById('now-playing');
  const el = fileMusic.nowEl; if (!el) return;
  const txt = t ? (fileMusic.paused ? 'Paused: ' : 'Now playing: ') + t.title + ' (' + t.bpm + ' BPM)' : (audio.ctx ? 'Now playing: built-in music' : 'Now playing: (starts after your first key press)');
  if (el.textContent !== txt) el.textContent = txt;
}

// Must be called from a user gesture (we call it on every keydown; it's idempotent)
function initAudio() {
  if (audio.ctx) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return;
  }
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  audio.ctx = new AudioContext();
  audio.engine = createEngineAudio(audio.ctx);
  audio.ai = createAiEngineBus(audio.ctx, audio.engine.comp);
  audio.music = createMusic(audio.ctx, getAudioOut(audio.ctx).music);
  audio.menuMusic = createMusic(audio.ctx, getAudioOut(audio.ctx).music, MENU_MUSIC);
  audio.music.start(); audio.menuMusic.start();
  audio.music.bus.gain.value = 0; audio.menuMusic.bus.gain.value = 0;
  audio.musicMenu = null;
  updateMusicMode();
  if (game.quit && !audio.introDone) { audio.introDone = true; setTimeout(playTitleIntro, 150); }        // the very first sound of the game
  const hint = document.getElementById('title-hint'); if (hint) hint.style.visibility = 'hidden';
}

function updateEngineSound(rpm, gas, crashed) {
  if (!audio.engine) return;
  audio.engine.update(rpm, gas, audio.muted || crashed, undefined, player.bike.sound);
  checkEngineSound(audio.muted || crashed || game.paused);
}

// The engine must never go quiet while it is running. Ten times a second this listens to what really comes out; after a third of a second of
// silence (or broken numbers, which would keep it silent for good) it builds the engine sound anew and notes what it found in Diagnostics.
const engineEar = { next: 0, okAt: 0, clock: 0, rebuilt: 0 };
function checkEngineSound(quiet) {
  const e = engineEar, now = performance.now(), ctx = audio.ctx;
  if (now < e.next) return;
  if (now - e.next > 400) e.okAt = now;                      // back from a hidden tab or a long hitch: start listening afresh
  e.next = now + 100;
  const running = ctx.state === 'running' && ctx.currentTime > e.clock;      // (a stopped sound clock is the browser's doing, and new nodes wouldn't help)
  e.clock = ctx.currentTime;
  if (quiet || !running || audio.engine.loudness() > 0.15) { e.okAt = now; return; }
  if (now - e.okAt < 350 || now - e.rebuilt < 3000) return;
  if (window.DIAG) DIAG.problem('sound', 'Your engine went silent while running, so its sound was restarted', audio.engine.describe());
  e.rebuilt = e.okAt = now;
  audio.ai.dispose(); audio.engine.dispose();
  audio.engine = createEngineAudio(ctx);
  audio.ai = createAiEngineBus(ctx, audio.engine.comp);
  applyVolumes();
}

// Other riders' engines (called once per drawn frame)
const _soundListener = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), forward: new THREE.Vector3() };
function updateAiSound() {
  if (!audio.ai) return;
  _soundListener.pos.copy(camera.position);
  camera.getWorldDirection(_soundListener.forward);
  _soundListener.vel.copy(player.state.vel);
  audio.ai.update(_soundListener, aiRiders, audio.muted || game.paused);
}

function playCrashSound() {
  if (!audio.engine || audio.muted) return;
  audio.engine.crash();
}


/* ============================================================================
   9. RIDERS & THE PLAYER
   ========================================================================== */

// Wheel size follows the bike (the 80cc has smaller wheels); the hub scale shrinks tyre and rim together
function applyBikeLook(rider) {
  const k = rider.bike.wheelRadius / BIKES.b125.wheelRadius;
  rider.model.frontWheel.hub.scale.setScalar(k);
  rider.model.rearWheel.hub.scale.setScalar(k);
  rider.model.bigEngine.forEach((g, i) => { g.visible = rider.bike.fourStroke > i; });
  { const c = rider.model.lights.beam.uniforms.uColor.value, b = rider.bike.light.beam; c.r = b[0]; c.g = b[1]; c.b = b[2]; }
  rider.lightsShown = undefined;     // re-colour the lens next time the lights are updated
}

// Fresh physics state for a bike placed at (x, z) facing `yaw`
function createBikeState(x, z, yaw = 0, bike = BIKES.b125) {
  const startY = getTerrainHeight(x, z) + bike.restLength + bike.wheelRadius - restSag(bike);   // sitting on its tyres, sagged under its own weight

  return {
    // Motion
    pos: new THREE.Vector3(x, startY, z),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: yaw,
    pitch: 0,
    roll: 0,
    angVel: new THREE.Vector3(0, 0, 0),

    // Geometry & suspension
    wheelBase: 2.6,
    bike,
    wheelRadius: bike.wheelRadius,
    restLength: bike.restLength,
    frontComp: 0,
    rearComp: 0,

    // Controls / visuals
    wheelSpin: 0,       // rear wheel angle
    wheelSpinVel: 0,    // rear wheel spin per step (keeps going in the air)
    frontSpin: 0,
    frontSpinVel: 0,
    steerAngle: 0,      // handlebar angle (rad, + = left)
    yawRate: 0,         // how fast the bike is turning this step (rad)
    leanTarget: 0,      // how far the cornering wants the bike to lean (rad)
    steerInput: 0,      // smoothed key input, only used to draw the handlebars
    terrainRoll: 0,     // how far the ground slopes sideways under the bike (rad)
    terrainPitch: 0,    // how far the ground slopes along the bike (rad)
    groundBlend: 0,     // 0 in the air .. 1 on the ground (smooths the rider's balance)
    grounded: false,
    leanBack: 0,        // the rider's weight shift: +1 = right back over the rear wheel, -1 = forward over the bars
    cgA: CG_AHEAD, cgH: CG_HEIGHT,   // centre of gravity (bike + rider) ahead of / above the rear contact patch
    frontGround: true, rearGround: true,   // which tyres touched the ground in the last step
    leanModel: false,   // true for the player: the weight shift (not a direct nudge) raises the front wheel
    wheelSlip: 0,       // 0..1 how much the rear tyre is spinning beyond the ground speed (more power than grip)

    slide: 0,           // 0..1 how far the rear tyre has lost its sideways grip (the player only, see updateSlide)
    slipAngle: 0,       // while it slides: how far the bike points away from where it is going (rad, + = left)
    rearLoad: 1, rearMu: SLIDE.mu, rearPull: 0, rearPush: 0,   // what the last step found at the rear tyre: weight on it, grip under it, engine push against what it can hold, and what it really pushed
    wheelie: 0,         // the front-up angle the rider is leaning back for right now (rad, the player only, see LEAN_WHEELIE)
    frontUp: 0,         // 0..1 the front wheel is really off the ground because of that (smoothed)

    // Run status
    crashed: false,
    engineOn: true,        // the player can switch the engine off (key: engine)
    startTimer: 0,         // steps left of the engine spinning up after a start
    distance: 0,

    // Drivetrain
    gear: 1,
    rpm: IDLE_RPM,
    shiftCooldown: 0,
  };
}

// Creates a rider (bike model added to the scene, no state until placeRider)
//   setup   : { power, gearRatio } engine tuning for this bike
//   onCrash : called with the rider when its head hits the ground
let nextRiderId = 1;
function createRider({ palette, setup, onCrash, bike = BIKES.b125 }) {
  const model = buildBike(palette);
  scene.add(model.group);
  return { model, state: null, setup, onCrash, bike, ai: null, lights: false, id: nextRiderId++, caliber: CALIBERS.gold, gunCal: [CALIBERS.w762, CALIBERS.w762, CALIBERS.w762], health: GUN.maxHealth, dead: false, gunOn: [true, false, false], gunLink: true, volley: 0, gunCharge: [1, 1, 1], flash: [0, 0, 0], barUntil: 0, cruise: false, gliderDeploy: 0, glider: { on: false, speed: 0, vy: 0, bank: 0, assist: 0, gamma: 0, alpha: 0 }, trails: { rear: createWheelTrack(), front: createWheelTrack() } };
}

// Puts a rider on the ground at (x, z) with a fresh state and snaps its model there
function placeRider(rider, x, z, yaw = 0) {
  if (rider.bail) endBail(rider, true);
  rider.state = createBikeState(x, z, yaw, rider.bike);
  applyBikeLook(rider);
  rider.health = GUN.maxHealth; rider.dead = false; rider.gunCharge = [1, 1, 1]; rider.cruise = false; rider.glider.on = false; rider.glider.sweep = 0; if (rider.jet) { rider.jet.heat = rider.jet.fire = rider.jet.out = 0; } rider.gliderDeploy = 0; rider.ammo = []; rider.melee = { t: 0, total: 0, side: 0, hit: false }; rider.semiPrev = [false, false, false]; rider.semiRise = [false, false, false];   // a fresh bike is a healthy bike
  resetRiderTracks(rider); // a teleported bike must not draw a line from where it was
  const s = rider.state;
  syncBikeMeshes(rider, new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'), 0);
}

// ---- The player -----------------------------------------------------------

let camPos;   // smoothed chase-camera position
let camBase = null;   // where the bike was at the last camera update (the camera moves along with the bike, so speed never stretches the follow distance)
let camLook;  // smoothed chase-camera look target
let camOccScale = 1;  // how much of the chase distance is clear of walls (1 = all of it); drops at once when something blocks the view, eases back out
const CAM_OCC = { margin: 1.6, floor: 4.2, recover: 0.07 };    // how far to stop short of a wall, the closest it will ever sit to the bike (so the bike always stays fully in frame), and how fast it eases back out
// How much of the way from the bike to the ideal camera spot is clear of walls and big rocks (1 = all clear). Casts a flat ray through the obstacle grid.
function cameraClearFrac(bx, bz, cx, cz, yLo, yHi) {
  const dx = cx - bx, dz = cz - bz, L = Math.hypot(dx, dz);
  if (L < 0.6) return 1;
  const hx = dx / L, hz = dz / L, grid = obsGrid(), g = OBS_GRID.cell, seen = new Set();
  let free = L;
  for (let gx = Math.floor(Math.min(bx, cx) / g); gx <= Math.floor(Math.max(bx, cx) / g); gx++) for (let gz = Math.floor(Math.min(bz, cz) / g); gz <= Math.floor(Math.max(bz, cz) / g); gz++) {
    const a = grid.get(gx + ',' + gz); if (!a) continue;
    for (const o of a) { if (seen.has(o) || o.y1 <= yLo || o.y0 >= yHi) continue; seen.add(o); const d = rayHitDist(o, bx, bz, hx, hz, CAM_OCC.margin, L); if (d < free) free = d; }
  }
  return free >= L ? 1 : clamp(Math.max(free, CAM_OCC.floor) / L, 0, 1);
}

// Debug console (bottom left, debug mode only): every mission event with the mission clock and where the player is on the road
const dbgLines = [];
function dbgLog(msg) {
  botEvent('mission', msg);
  const ms = game.mission; if (!ms) return;
  const t = ms.steps * FIXED_STEP, mm = Math.floor(t / 60), ss = t - mm * 60;
  const keep = { d: ROADQ.d, s: ROADQ.s, h: ROADQ.h, lat: ROADQ.lat, i: ROADQ.i, t: ROADQ.t };      // (a log line must not disturb a road query in progress)
  const p = player.state.pos;
  const where = roadQuery(p.x, p.z) ? 'road ' + ROADQ.s.toFixed(0) + ' (' + Math.round(ROADQ.s / ROAD.len * 100) + '%)' : 'off road';
  Object.assign(ROADQ, keep);
  dbgLines.push('<b>' + mm + ':' + (ss < 10 ? '0' : '') + ss.toFixed(1) + '</b> ' + msg.replace(/</g, '&lt;') + '  [' + where + ' @ ' + p.x.toFixed(0) + ',' + p.z.toFixed(0) + ']');
  if (dbgLines.length > 60) dbgLines.shift();
  if (game.debug) renderDbg();
}
function renderDbg() { const el = document.getElementById('dbg-log'); if (el) el.innerHTML = dbgLines.slice(-14).join('\n'); }
let missionRestartTimer = 0;
function onPlayerCrash() {
  botEvent('player-crash', (player.dead ? 'destroyed' : 'crashed') + ' at ' + player.state.pos.x.toFixed(0) + ',' + player.state.pos.y.toFixed(0) + ',' + player.state.pos.z.toFixed(0) + ' speed ' + Math.hypot(player.state.vel.x, player.state.vel.z).toFixed(1));
  const inMission = !!game.mission && !game.debug && !game.mission.done;
  crashBanner.querySelector('h2').textContent = inMission ? 'MISSION FAILED' : player.dead ? 'DESTROYED!' : 'WIPEOUT!';
  crashBanner.querySelector('p').innerHTML = inMission ? '' : 'Press <b>R</b> to get back on the bike';
  crashBanner.style.display = 'block';
  playCrashSound();
  if (inMission && CAMP.onPlayerDown && CAMP.onPlayerDown()) return;
  if (inMission) {                                            // there is no respawn in a mission: a beat to see it happen, then the game pauses on a menu
    const ms = game.mission;
    dbgLog('Player ' + (player.dead ? 'destroyed' : 'crashed') + ' - MISSION FAILED');
    clearTimeout(missionRestartTimer);
    missionRestartTimer = setTimeout(() => { if (game.mission === ms && !ms.done && !game.quit && !game.debug) { crashBanner.style.display = 'none'; game.missionFailed = true; setPaused(true); } }, 1200);
  }
}

// The player's engine setup IS the slider-controlled `tuning` object
const player = createRider({ palette: PLAYER_PALETTE, setup: tuning, onCrash: onPlayerCrash });

// The summit of the big mountain on Big Hills (found once): the highest ground around the giant peak, facing down the steepest way
var spawnOverride = null;                       // set while a mission starts somewhere other than the level's own spawn
let summitSpawn = null;
function findSummit() {
  if (summitSpawn) return summitSpawn;
  let bx = -1000, bz = 62000, bh = -1e9;
  for (let x = -4000; x <= 2000; x += 100) for (let z = 58000; z <= 66000; z += 100) { const h = bigHillsWithWarehouse(x, z); if (h > bh) { bh = h; bx = x; bz = z; } }
  for (let x = bx - 100; x <= bx + 100; x += 10) for (let z = bz - 100; z <= bz + 100; z += 10) { const h = bigHillsWithWarehouse(x, z); if (h > bh) { bh = h; bx = x; bz = z; } }
  let yaw = 0, low = 1e9;
  for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12, h = bigHillsWithWarehouse(bx + Math.sin(a) * 400, bz + Math.cos(a) * 400); if (h < low) { low = h; yaw = a; } }
  return (summitSpawn = { x: bx, z: bz, yaw });
}
function resetPlayer() {
  crashBanner.style.display = 'none';
  const spawn = spawnOverride || currentLevel.spawn;
  placeRider(player, spawn.x, spawn.z, spawn.yaw);

  const startY = player.state.pos.y;
  camBase = null;
  camPos = new THREE.Vector3(spawn.x, startY + 4, spawn.z - 8);
  camLook = new THREE.Vector3(spawn.x, startY + 1, spawn.z + 4);
}

resetPlayer();

// ---- Headlights: the real lights are a small pool (the player + the 2 nearest AI bikes); the number of
// lights never changes, so switching them on and off never makes the renderer rebuild its shaders.
const headSpots = [0, 1, 2].map(() => {
  const spot = new THREE.SpotLight(0xfff0d8, 0, HEADLIGHT.distance, HEADLIGHT.angle, HEADLIGHT.penumbra, 1.3);
  scene.add(spot);
  scene.add(spot.target);
  return spot;
});
const _lampPos = new THREE.Vector3(), _lampAim = new THREE.Vector3(), _lampQuat = new THREE.Quaternion();

function aimHeadSpot(spot, rider, intensity) {
  const lamp = rider.model.lights.lamp;
  lamp.updateWorldMatrix(true, false);
  lamp.getWorldPosition(_lampPos);
  lamp.getWorldQuaternion(_lampQuat);
  _lampAim.set(0, -0.12, 1).applyQuaternion(_lampQuat).multiplyScalar(20).add(_lampPos);
  spot.color.setHex(rider.bike.light.spot);
  spot.position.copy(_lampPos);
  spot.target.position.copy(_lampAim);
  spot.intensity = intensity;
}

// Once per drawn frame: lens/tail glow, beam brightness, and which bikes get a real light
function updateBikeLights() {
  const dark = smoothStepJS(10, -4, sky.elevation);          // 0 in daylight ... 1 at dusk and night
  const aimed = [];

  const show = (rider, on) => {
    const L = rider.model.lights;
    if (rider.lightsShown !== on) {
      rider.lightsShown = on;
      L.lens.emissive.setHex(on ? rider.bike.light.lens : 0x000000);
      L.lens.color.setHex(on ? 0xffffff : 0x888888);
      L.tail.emissive.setHex(on ? 0xff1818 : 0x000000);
    }
    L.beam.uniforms.uIntensity.value = on ? HEADLIGHT.beamAlpha * dark : 0;
  };

  const isDark = sky.elevation < HEADLIGHT.autoOnElevation;
  if (isDark !== player.wasDark) { player.wasDark = isDark; player.lights = isDark; }   // on at dusk, off at dawn; L still overrides in between
  show(player, player.lights);
  if (player.lights) aimed.push({ rider: player, d2: 0 });

  const p = player.state.pos;
  for (const rider of aiRiders) {
    rider.lights = sky.elevation < HEADLIGHT.autoOnElevation;          // AI riders switch on by themselves when it gets dark
    show(rider, rider.lights);
    if (!rider.lights || rider.state.crashed) continue;
    const dx = rider.state.pos.x - p.x, dz = rider.state.pos.z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < HEADLIGHT.aiRange * HEADLIGHT.aiRange) aimed.push({ rider, d2 });
  }

  aimed.sort((a, b) => a.d2 - b.d2);
  const brightness = HEADLIGHT.intensity * (0.2 + 0.8 * dark);        // daylight washes a headlight out
  headSpots.forEach((spot, i) => {
    if (aimed[i]) aimHeadSpot(spot, aimed[i].rider, brightness);
    else spot.intensity = 0;
  });
}


/* ============================================================================
   10. INPUT (keyboard -> player controls)
   ========================================================================== */

const keys = {};

// ---- Pause menu (Esc). While paused, no physics steps run and the sound is suspended.
// game.quit = the title screen is up (reached with Quit); levelSelect / options / keysMenu are the screens in front of it or the pause menu
const game = { missionSelect: false, soft: false, paused: false, quit: false, page: null, hub: false, levelSelect: false, capture: null, capturePad: false, enemyBars: true, mission: null, missionDone: false, missionFailed: false, workshop: false, pendingMission: null, debug: false };   // page: which menu page is open (bike | sound | controls | graphics | settings)

const pauseWord = document.getElementById('pause-word');
// P / Pause key: freeze the game, show the word "Pause" and mute the sound effects (the music bus, when there is one, keeps playing)
function setSoftPause(on) {
  game.soft = on; game.paused = on;
  pauseWord.style.display = on ? 'flex' : 'none';
  if (on) for (const k in keys) keys[k] = false;
  applyVolumes();
}
function setPaused(paused) {
  if (game.soft) { game.soft = false; pauseWord.style.display = 'none'; applyVolumes(); }
  game.paused = paused;
  if (!paused) { game.page = null; game.hub = false; game.levelSelect = false; game.missionSelect = false; game.capture = null; }
  const onTitle = paused && game.quit;
  if (!paused) { game.missionDone = false; game.missionFailed = false; game.workshop = false; }
  setupEl.style.display = paused && game.quit && game.workshop ? 'block' : 'none';
  document.getElementById('pause-bike-btn').style.display = game.mission && !game.debug ? 'none' : '';
  document.body.classList.toggle('hide-tuning', !!game.mission && !game.debug);   // no tuning sliders during missions (unless debug mode)   // missions use the loadout you picked in the workshop
  successEl.style.display = paused && game.missionDone && !game.quit ? 'flex' : 'none';
  failEl.style.display = paused && game.missionFailed && !game.quit ? 'flex' : 'none';
  pauseMenu.style.display = paused && !game.quit && !game.page && !game.levelSelect && !game.missionSelect && !game.missionDone && !game.missionFailed ? 'flex' : 'none';
  hubEl.style.display = onTitle && game.hub && !game.page ? 'flex' : 'none';
  titleScreen.style.display = onTitle && !game.hub && !game.page && !game.levelSelect && !game.missionSelect && !game.workshop ? 'flex' : 'none';
  missionEl.style.display = paused && game.missionSelect && !game.page ? 'flex' : 'none';
  document.body.classList.toggle('in-workshop', onTitle && game.workshop);
  document.body.classList.toggle('in-title', onTitle);          // the title (and the screens in front of it) hide the in-game HUD
  levelSelectEl.style.display = paused && game.levelSelect && !game.page ? 'flex' : 'none';   // from the pause menu or the title screen
  for (const name in pageEls) pageEls[name].style.display = paused && game.page === name ? 'flex' : 'none';
  if (paused) {
    for (const k in keys) keys[k] = false;        // let go of everything so no key is stuck when you come back
  } else {
    game.quit = false;
  }
  applyVolumes();
  updateMusicMode();
}

// A browser page cannot close its own tab, so "Quit" goes to the title screen instead
function quitToMenu() {
  game.workshop = false;
  if (CAMP.leave) CAMP.leave(true);
  if (game.mission && !game.mission.done) restoreFreeRideGuns();
  game.quit = true; game.mission = null; game.missionDone = false; game.missionFailed = false;
  setPaused(true);
}

// ---- Key bindings: every action has one key, and you can change them in Options > Key bindings
const ACTIONS = [
  { id: 'gas', label: 'Gas', def: 'KeyW' },
  { id: 'brake', label: 'Brake / Reverse', def: 'KeyS' },
  { id: 'left', label: 'Steer left', def: 'KeyA' },
  { id: 'right', label: 'Steer right', def: 'KeyD' },
  { id: 'wheelie', label: 'Wheelie / nose up', def: 'ArrowUp' },
  { id: 'nose', label: 'Nose down', def: 'ArrowDown' },
  { id: 'rearBrake', label: 'Rear brake (skids)', def: 'KeyB' },
  { id: 'shiftUp', label: 'Shift up', def: 'KeyX' },
  { id: 'shiftDown', label: 'Shift down', def: 'KeyZ' },
  { id: 'engine', label: 'Engine start / stop', def: 'KeyI' },
  { id: 'meleeL', label: 'Punch left', def: 'KeyQ' },
  { id: 'meleeR', label: 'Punch right', def: 'KeyE' },
  { id: 'melee', label: 'Punch toward the nearest enemy', def: '' },
  { id: 'lights', label: 'Headlight & tail light', def: 'KeyL' },
  { id: 'mute', label: 'Mute sound', def: 'KeyM' },
  { id: 'reset', label: 'Reset bike', def: 'KeyR' },
  { id: 'fire', label: 'Fire machine gun', def: 'Enter' },
  { id: 'gun1', label: 'Fire gun 1 (left)', def: 'Digit1' },
  { id: 'gun2', label: 'Fire gun 2 (right)', def: 'Digit2' },
  { id: 'gun3', label: 'Fire gun 3 (rear)', def: 'Digit3' },
  { id: 'gunLink', label: 'Link / unlink guns', def: 'KeyK' },
  { id: 'glider', label: 'Hang glider', def: 'Space' },
  { id: 'jet', label: 'Sweep wings back / jet boosters (hold)', def: 'ShiftLeft' },
  { id: 'target', label: 'Lock on / next target (hold: aim at the tires)', def: 'KeyF' },
  { id: 'cruise', label: 'Cruise control (full throttle)', def: 'Backslash' },
  { id: 'healthbars', label: 'Enemy health bars', def: 'KeyH' },
  { id: 'view', label: 'First person view (switches between the two first person views)', def: 'KeyC' },
  { id: 'camDist', label: 'Chase camera (close / medium / far); re-centers a dragged camera', def: 'KeyV' },
  { id: 'mirror', label: 'Rear-view mirror (full / glass only / off)', def: 'KeyN' },
  { id: 'behind', label: 'Look behind / fire rear gun', def: 'Tab' },
  { id: 'rings', label: 'Terrain rings (debug)', def: 'KeyG' },
];
const bindings = {};
let lookToggleMode = loadSetting('lookToggle', '1') === '1';     // true: press once to look behind, press again to look forward; false: hold
let lookToggled = false;
const codeToAction = {};

function rebuildBindingLookup() {
  for (const k in codeToAction) delete codeToAction[k];
  for (const a of ACTIONS) if (bindings[a.id]) codeToAction[bindings[a.id]] = a.id;
}

function keyLabel(code) {
  if (!code) return 'unbound';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const names = { ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Space: 'Space',
    ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt',
    Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`' };
  return names[code] || code.replace(/^Numpad/, 'Num ');
}

function setDefaultBindings() { for (const a of ACTIONS) bindings[a.id] = a.def; rebuildBindingLookup(); }

function saveBindings() { saveSetting('bindings', JSON.stringify(bindings)); }

function loadBindings() {
  let saved = {};
  try { saved = JSON.parse(loadSetting('bindings', '{}')) || {}; } catch (e) { saved = {}; }
  for (const a of ACTIONS) bindings[a.id] = typeof saved[a.id] === 'string' ? saved[a.id] : a.def;
  for (const a of ACTIONS) {                                    // an action added in a later version never steals a key you already use
    if (typeof saved[a.id] === 'string') continue;
    if (ACTIONS.some(o => o !== a && bindings[o.id] === bindings[a.id])) bindings[a.id] = '';
  }
  const used = ACTIONS.map(a => bindings[a.id]).filter(c => c);
  if (new Set(used).size !== used.length) setDefaultBindings();   // two actions on one key = corrupt, start over
  rebuildBindingLookup();
}

// Gives `code` to an action; if another action already had it, the two swap keys
function assignKey(actionId, code) {
  const other = codeToAction[code];
  if (other && other !== actionId) bindings[other] = bindings[actionId];
  bindings[actionId] = code;
  rebuildBindingLookup();
  saveBindings();
  renderHelp();
}

// ---- Game controller (an Xbox 360 style pad; other pads are translated to its button order, see Controller layouts below)
// Triggers are analog (half a pull = half the throttle or brake); the left stick steers (side to side; under the glider up / down tilts the wing);
// the right stick moves the camera. Every button can be rebound in Options > Controls; the sticks and Start are fixed.
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L-Stick', 'R-Stick', 'D-Up', 'D-Down', 'D-Left', 'D-Right', 'Guide'];
// (Leaning back and forward in the air is on the left stick, so Y and B are free for the camera and the target lock. LB fires the rear gun, looking behind or not. The hard pull for a wheelie on the ground is D-Right.)
const PAD_DEFAULT = { rearBrake: 0, target: 1, fire: 2, camDist: 3, gun3: 4, melee: 5, brake: 6, gas: 7, healthbars: 8, glider: 10, behind: 11, lights: 12, mirror: 13, view: 14, wheelie: 15 };
const PAD_STICK_STEER = { left: 'L-Stick ←', right: 'L-Stick →' };     // fixed on the left stick
const PAD_RESERVED = 9;                                                            // Start always pauses
const padBindings = {}, padToAction = {};
function rebuildPadLookup() { for (const k in padToAction) delete padToAction[k]; for (const a of ACTIONS) if (padBindings[a.id] >= 0) padToAction[padBindings[a.id]] = a.id; }
function setDefaultPadBindings() { for (const a of ACTIONS) padBindings[a.id] = (a.id in PAD_DEFAULT) ? PAD_DEFAULT[a.id] : -1; rebuildPadLookup(); }
function savePadBindings() { saveSetting('padBindings', JSON.stringify(padBindings)); }
function loadPadBindings() {
  let saved = {};
  try { saved = JSON.parse(loadSetting('padBindings', '{}')) || {}; } catch (e) { saved = {}; }
  // Saved before Y and B were given new jobs, with those buttons still as they came: they get the new jobs too (once; what you set afterwards stays)
  if (loadSetting('padBindingsV', '1') === '1') {
    if (saved.wheelie === 3 && saved.nose === 1 && saved.camDist === 15 && !(saved.target >= 0)) {
      Object.assign(saved, { camDist: 3, target: 1, wheelie: 15, nose: -1 });
      saveSetting('padBindings', JSON.stringify(saved));
    }
    saveSetting('padBindingsV', '2');
  }
  // The mirror took D-pad down from the engine switch, which is easy to press by accident (the engine keeps its key)
  if (loadSetting('padBindingsV', '1') === '2') {
    if (saved.engine === 13 && !(saved.mirror >= 0)) { Object.assign(saved, { engine: -1, mirror: 13 }); saveSetting('padBindings', JSON.stringify(saved)); }
    saveSetting('padBindingsV', '3');
  }
  // LB used to punch left and RB right: LB is the rear gun now, and RB punches to whichever side somebody is on
  if (loadSetting('padBindingsV', '1') === '3') {
    if (saved.meleeL === 4 && saved.meleeR === 5 && !(saved.gun3 >= 0) && !(saved.melee >= 0)) { Object.assign(saved, { meleeL: -1, meleeR: -1, gun3: 4, melee: 5 }); saveSetting('padBindings', JSON.stringify(saved)); }
    saveSetting('padBindingsV', '4');
  }
  const taken = new Set();
  for (const a of ACTIONS) {
    let v = typeof saved[a.id] === 'number' ? saved[a.id] : ((a.id in PAD_DEFAULT) ? PAD_DEFAULT[a.id] : -1);
    if (a.id === 'left' || a.id === 'right' || v === PAD_RESERVED || v < -1 || v > 16) v = -1;
    if (v >= 0 && taken.has(v)) v = -1;
    if (v >= 0) taken.add(v);
    padBindings[a.id] = v;
  }
  rebuildPadLookup();
}
setDefaultPadBindings();
function assignPad(actionId, idx) {
  const other = padToAction[idx];
  if (other && other !== actionId) padBindings[other] = padBindings[actionId];
  padBindings[actionId] = idx;
  rebuildPadLookup(); savePadBindings(); renderHelp();
}
const pad = { on: false, slot: -1, id: '', btn: new Array(17).fill(0), prev: new Array(17).fill(0), lx: 0, ly: 0, rx: 0, ry: 0 };
let inputIsPad = false;                                    // the last thing you touched: the pad (labels and narration then name pad buttons)
function padVal(actionId) { const i = padBindings[actionId]; return i >= 0 ? pad.btn[i] : 0; }
const heldAct = id => !!keys[bindings[id]] || padVal(id) > 0.5;
function actionLabel(id) {
  if (inputIsPad) {
    if (id === 'left' || id === 'right') return PAD_STICK_STEER[id];
    if (padBindings[id] >= 0) return PAD_NAMES[padBindings[id]];
  }
  return keyLabel(bindings[id]);
}
function stickVec(x, y, dead) {                             // radial dead zone, then the rest of the throw scaled back up to 0..1
  const m = Math.hypot(x, y);
  if (m <= dead) return [0, 0];
  const k = Math.min(1, (m - dead) / (1 - dead)) / m;
  return [x * k, y * k];
}
// ---- Controller layouts: which button is which on each controller
// Browsers put an Xbox pad in one fixed order (the "standard" mapping). Many other pads arrive with their own numbering, a Moga that isn't in
// Xbox mode among them: its X button comes in as our Y, its RB as our gas. A layout says where to find each of our 17 buttons and 4 stick axes:
//   { b: n }           button n
//   { a: n, lo, hi }   axis n used as a button, resting at lo and fully pulled at hi (alt: a plain button to use if that axis never moves)
//   { hat: n, d }      a D-pad squeezed into axis n; d = 0 up, 1 right, 2 down, 3 left
//   { a: n, s }        (sticks) axis n, times s
//   { b: n, mid: 1 }   (sticks) button n standing in for an axis: half pressed is the middle
// Order of preference: what you taught the game with SET UP CONTROLLER, then the browser's own mapping, then the Moga layouts, then as it comes.
// (One exception: Firefox on Linux calls every pad standard, and gets a Moga wrong. Those are caught first.)
let padLayouts = {};                                       // taught layouts, by controller name
try { padLayouts = JSON.parse(loadSetting('padLayouts', '{}')) || {}; } catch (e) { padLayouts = {}; }
const PAD_PLAIN = { kind: 'plain', btn: PAD_NAMES.map((_, i) => ({ b: i })), ax: [0, 1, 2, 3].map(a => ({ a, s: 1 })) };
function mogaLayout(gp) {
  const id = gp.id.toLowerCase(), n = gp.buttons.length, ua = navigator.userAgent;
  const ids = id.match(/vendor: ([0-9a-f]{4}) product: ([0-9a-f]{4})/) || id.match(/^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/) || [];      // Chrome's and Firefox's ways to write it
  const model = (ids[1] || '').padStart(4, '0') + ':' + (ids[2] || '').padStart(4, '0');
  if (!/moga/.test(id) && !['20d6:0dad', '20d6:6271', '20d6:89e5', '24c6:891a', '24c6:891b', '24c6:892a', '24c6:892b'].includes(model)) return null;
  if (/Android/.test(ua)) return null;                      // Android names the buttons itself
  if (gp.mapping === 'standard') {
    // Firefox on Linux names buttons after the kernel's codes. On a Moga that swaps X and Y, and the right stick's two axes are taken for the
    // triggers, so it moves buttons 6 and 7; the real triggers are left over as the last two axes. (An axis count of 8 gives it away.)
    if (!/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/.test(id) || gp.axes.length < 8) return null;
    const btn = PAD_NAMES.map((_, i) => ({ b: i }));
    btn[2] = { b: 3 }; btn[3] = { b: 2 }; btn[6] = { a: 7, lo: -1, hi: 1 }; btn[7] = { a: 6, lo: -1, hi: 1 };
    if (model.startsWith('20d6')) btn[8] = { b: 17 };        // these send Select as a "back" key, listed after the usual 17
    return { kind: 'moga', btn, ax: [{ a: 0, s: 1 }, { a: 1, s: 1 }, { b: 6, mid: 1, s: 1 }, { b: 7, mid: 1, s: 1 }] };
  }
  const linux = /Linux|X11|CrOS/.test(ua), mac = /Mac/.test(ua);
  // A B X Y LB RB, Back Start L-Stick R-Stick Guide: with gaps in the numbering, or packed together
  const at = n >= 15 ? [0, 1, 3, 4, 6, 7, 10, 11, 13, 14, 12] : linux ? [0, 1, 2, 3, 4, 5, 9, 6, 7, 8] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const [lt, rt] = linux ? [5, 4] : mac ? [3, 4] : [4, 3];
  const btn = new Array(17).fill(null);
  [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 16].forEach((ours, i) => { if (at[i] !== undefined) btn[ours] = { b: at[i] }; });
  btn[6] = { a: lt, lo: -1, hi: 1 }; btn[7] = { a: rt, lo: -1, hi: 1 };
  if (n >= 15) { btn[6].alt = 8; btn[7].alt = 9; }
  if (linux) { btn[12] = { a: 7, lo: 0, hi: -1 }; btn[13] = { a: 7, lo: 0, hi: 1 }; btn[14] = { a: 6, lo: 0, hi: -1 }; btn[15] = { a: 6, lo: 0, hi: 1 }; }
  else [0, 2, 3, 1].forEach((d, i) => { btn[12 + i] = { hat: 9, d }; });
  return { kind: 'moga', btn, ax: [0, 1, 2, linux ? 3 : 5].map(a => ({ a, s: 1 })) };
}
function padLayoutFor(gp) {
  const own = padLayouts[gp.id];
  if (own && Array.isArray(own.btn) && Array.isArray(own.ax)) return own;
  return mogaLayout(gp) || PAD_PLAIN;
}
const rawBtn = (gp, i) => { const b = gp.buttons[i]; return b ? b.value || (b.pressed ? 1 : 0) : 0; };      // (value first: a trigger counts as "pressed" from a light touch, which used to give full throttle)
function hatPoints(v, d) {                                  // a D-pad axis runs clockwise from -1 (up) in 8 steps to 1 (up-left); past 1 = let go
  if (v === 0 || v < -1.05 || v > 1.05) return 0;           // exactly 0 is an axis the browser has no reading for yet
  const away = Math.abs(Math.round((v + 1) * 3.5) - d * 2);
  return Math.min(away, 8 - away) <= 1 ? 1 : 0;
}
function padSource(p, gp, src) {
  if (!src) return 0;
  if (src.b !== undefined) return rawBtn(gp, src.b);
  const n = src.hat !== undefined ? src.hat : src.a, v = gp.axes[n] || 0;
  if (src.hat !== undefined) return hatPoints(v, src.d);
  if (!p.moved[n]) return src.alt !== undefined ? rawBtn(gp, src.alt) : 0;      // an axis reads 0 until its first report, which on a trigger would be half throttle
  return clamp((v - src.lo) / (src.hi - src.lo), 0, 1);
}
// A stick axis that the browser shows as trigger button n (Firefox on Linux). Some Mogas also click a real button when a trigger is pulled, and the
// browser writes that click (exactly 1, then 0 when let go) over the same button n: the camera would swing with every pull of the gas or brake.
// So a sudden jump to 1 or 0 only counts as the stick when that trigger is at rest; otherwise the stick stays where it last was.
function midStick(p, gp, n) {
  const now = performance.now(), v = rawBtn(gp, n);
  const m = p.mid[n] || (p.mid[n] = { raw: 0, val: 0.5, t: now, settled: true, pulled: -1e9 });
  if (padSource(p, gp, p.layout.btn[n]) > 0.02) m.pulled = now;
  if (v !== m.raw) { m.raw = v; m.t = now; m.settled = (v > 0 && v < 1) || Math.abs(v - m.val) < 0.2; if (m.settled) m.val = v; }
  if (!m.settled) {
    if (m.pulled > m.t - 150) m.settled = true;             // the trigger's click
    else if (now - m.t > 100) { m.val = v; m.settled = true; }
  }
  return m.val * 2 - 1;
}
const padStates = {};                                      // every connected controller, by its slot: where its buttons and sticks are now, in our order
function readPad(gp) {
  let p = padStates[gp.index];
  if (!p || p.id !== gp.id) p = padStates[gp.index] = { id: gp.id, moved: [], mid: {}, btn: new Array(17).fill(0), axes: [0, 0, 0, 0], ref: null, touched: false, layout: PAD_PLAIN };
  gp.axes.forEach((v, i) => { if (v !== 0) p.moved[i] = true; });
  p.layout = padLayoutFor(gp);
  p.touched = false;                                       // true in the frame a button goes down or a stick is pushed (judged by movement: some pads rest an axis at -1)
  for (let i = 0; i < 17; i++) {
    let v = padSource(p, gp, p.layout.btn[i]);
    if ((i === 6 || i === 7) && v < 0.05) v = 0;
    if (v >= 0.5 && p.btn[i] < 0.5) p.touched = true;
    p.btn[i] = v;
  }
  for (let i = 0; i < 4; i++) {
    const src = p.layout.ax[i];
    p.axes[i] = !src ? 0 : (src.mid ? midStick(p, gp, src.b) : gp.axes[src.a] || 0) * src.s;
  }
  if (!p.ref) p.ref = [...p.axes];
  else if (p.axes.some((v, i) => Math.abs(v - p.ref[i]) > 0.5)) { p.touched = true; p.ref = [...p.axes]; }
}
function pollPad() {
  let list = [];
  try { list = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(g => g && g.connected); } catch (e) {}
  for (const k in padStates) if (!list.some(g => g.index === +k)) delete padStates[k];
  if (!list.length) {
    if (pad.on) { pad.on = false; pad.slot = -1; pad.btn.fill(0); pad.prev.fill(0); pad.lx = pad.ly = pad.rx = pad.ry = 0; if (game.page === 'controls') renderKeyRows(); }
    return;
  }
  for (const g of list) readPad(g);
  if (padSetupOn()) { pad.btn.fill(0); pad.lx = pad.ly = pad.rx = pad.ry = 0; padSetupTick(list); return; }
  // With two controllers plugged in, the one you touched last is the one that rides
  let gp = list.find(g => g.index === pad.slot);
  if (!gp || !padStates[gp.index].touched) gp = list.find(g => padStates[g.index].touched) || gp || list.find(g => g.mapping === 'standard') || list[0];
  const now = padStates[gp.index];
  if (!pad.on || pad.slot !== gp.index || pad.id !== gp.id) { pad.on = true; pad.slot = gp.index; pad.id = gp.id; if (game.page === 'controls') renderKeyRows(); }
  for (let i = 0; i < 17; i++) { pad.prev[i] = pad.btn[i]; pad.btn[i] = now.btn[i]; }
  [pad.lx, pad.ly] = stickVec(now.axes[0], now.axes[1], 0.14);
  [pad.rx, pad.ry] = stickVec(now.axes[2], now.axes[3], 0.16);
  if (game.page === 'controls') showPadStatus();
  for (let i = 0; i < 17; i++) if (pad.btn[i] >= 0.5 && pad.prev[i] < 0.5) padPressed(i);
}
// SET UP CONTROLLER (Controls page): asks for each button in turn and remembers what the controller sends, so any pad can be made to match
const PAD_SETUP = 'pad-setup';                             // held in game.capture meanwhile, so keys and menus stay quiet and Esc cancels
const PAD_STEPS = [
  ['Press A (the bottom button)', 0], ['Press B (the right button)', 1], ['Press X (the left button)', 2], ['Press Y (the top button)', 3],
  ['Press LB (the left bumper)', 4], ['Press RB (the right bumper)', 5], ['Pull LT (the left trigger) all the way', 6], ['Pull RT (the right trigger) all the way', 7],
  ['Press Back (or Select)', 8], ['Press Start', 9], ['Click the left stick in', 10], ['Click the right stick in', 11],
  ['Press the D-pad up', 12], ['Press the D-pad down', 13], ['Press the D-pad left', 14], ['Press the D-pad right', 15],
  ['Push the left stick right', 'ax0'], ['Pull the left stick down', 'ax1'], ['Push the right stick right', 'ax2'], ['Pull the right stick down', 'ax3'],
];
const padSetupBtn = document.getElementById('pad-setup-btn'), padSetupEl = document.getElementById('pad-setup');
const padSetupOn = () => game.capture === PAD_SETUP;
let padSetup = null;
function startPadSetup() {
  padSetup = { step: 0, slot: -1, id: '', layout: { kind: 'own', btn: new Array(17).fill(null), ax: new Array(4).fill(null) }, rest: {}, peak: null, note: '' };
  game.capture = PAD_SETUP; game.capturePad = true;
  renderKeyRows();
}
function endPadSetup() { padSetup = null; if (padSetupOn()) { game.capture = null; game.capturePad = false; } renderKeyRows(); }
function nextPadStep() {
  const s = padSetup;
  s.step++; s.peak = null; s.note = ''; s.rest = {};
  if (s.step < PAD_STEPS.length) { renderPadSetup(); return; }
  if (s.id) { padLayouts[s.id] = s.layout; saveSetting('padLayouts', JSON.stringify(padLayouts)); }
  endPadSetup();
}
const padInputKey = src => src.b !== undefined ? 'b' + src.b : src.hat !== undefined ? 'h' + src.hat + src.d : 'a' + src.a + (src.s ? '' : src.hi > src.lo ? '+' : '-');
function padSetupTick(list) {
  const s = padSetup, now = performance.now();
  for (const gp of list) {
    if (s.slot >= 0 && gp.index !== s.slot) continue;
    const btn = gp.buttons.map((_, i) => rawBtn(gp, i)), axes = [...gp.axes], moved = padStates[gp.index].moved;
    const r = s.rest[gp.index] || (s.rest[gp.index] = { t: now, last: [...btn, ...axes], base: null });
    if ([...btn, ...axes].some((v, i) => Math.abs(v - r.last[i]) > 0.04)) { r.t = now; r.last = [...btn, ...axes]; }
    const still = now - r.t > 150;
    if (!r.base) {                                          // first wait until everything is let go and holds still: that is this step's rest position
      if (still && !btn.some(v => v >= 0.7)) { r.base = { btn, axes, fresh: axes.map((_, i) => !moved[i]) }; r.top = [...btn]; r.min = [...axes]; r.max = [...axes]; }      // (a stick posing as a button rests half pressed)
      continue;
    }
    // Follow the press to its furthest point; it counts once it is let go
    btn.forEach((v, i) => { r.top[i] = Math.max(r.top[i], v); });
    axes.forEach((v, i) => { r.min[i] = Math.min(r.min[i], v); r.max[i] = Math.max(r.max[i], v); });
    const slot = PAD_STEPS[s.step][1], src = padSetupPick(slot, r, btn, axes, still);
    if (!src) continue;
    s.slot = gp.index; s.id = gp.id;
    const key = padInputKey(src);
    const taken = PAD_STEPS.slice(0, s.step).find(([, o]) => { const u = typeof o === 'number' ? s.layout.btn[o] : s.layout.ax[+o.slice(2)]; return u && padInputKey(u) === key; });
    if (taken) { s.note = 'That one is already used for: ' + taken[0]; s.rest = {}; renderPadSetup(); return; }
    if (typeof slot === 'number') s.layout.btn[slot] = src; else s.layout.ax[+slot.slice(2)] = src;
    nextPadStep();
    return;
  }
}
// Which input was moved in this step, and has it been let go again? (null = not yet)
// Sticks are an axis if they can be, triggers too (half a pull = half the throttle), and everything else is a button if it can be
function padSetupPick(slot, r, btn, axes, still) {
  const stick = typeof slot !== 'number', trigger = slot === 6 || slot === 7, base = r.base;
  let b = -1, press = stick ? 0.35 : 0.6;
  r.top.forEach((v, i) => { if (v - base.btn[i] > press) { b = i; press = v - base.btn[i]; } });
  let a = -1, far = 0.55;
  base.axes.forEach((v, i) => { const d = Math.max(r.max[i] - v, v - r.min[i]); if (Math.abs(v) <= 1.05 && d > far) { a = i; far = d; } });
  if (slot >= 12 && slot <= 15 && b < 0) {                  // a D-pad on one axis rests beyond 1, and any direction brings it back inside
    const hat = base.axes.findIndex((v, i) => v > 1.05 && r.min[i] <= 1.05);
    if (hat >= 0) return axes[hat] > 1.05 ? { hat, d: Math.round((r.min[hat] + 1) * 3.5 / 2) % 4 } : null;
  }
  if (a >= 0 && (stick || trigger || b < 0)) {
    const v = axes[a];
    if (!stick && base.fresh[a]) {                          // an axis the browser had no reading for (0) until now: rest is where it comes back to
      if (v <= -0.9 && r.max[a] > 0) return { a, lo: -1, hi: +r.max[a].toFixed(3) };
      if (!still || Math.abs(v) > 0.1) return null;
    }
    const end = r.max[a] - base.axes[a] > base.axes[a] - r.min[a] ? r.max[a] : r.min[a];
    if (Math.abs(v - base.axes[a]) > 0.5 * Math.abs(end - base.axes[a])) return null;
    return stick ? { a, s: Math.sign(end - base.axes[a]) } : { a, lo: +base.axes[a].toFixed(3), hi: +end.toFixed(3) };
  }
  if (b < 0 || btn[b] >= (stick ? 0.75 : 0.3)) return null;
  return stick ? { b, mid: 1, s: 1 } : { b };
}
function renderPadSetup() {
  const on = padSetupOn() && !!padSetup;
  padSetupEl.style.display = on ? 'block' : 'none';
  padSetupBtn.style.display = keyRowsEl.style.display = keysResetBtn.style.display = on ? 'none' : '';
  if (!on) { padSetup = null; return; }
  document.getElementById('pad-setup-count').textContent = 'Button ' + (padSetup.step + 1) + ' of ' + PAD_STEPS.length;
  document.getElementById('pad-setup-ask').textContent = PAD_STEPS[padSetup.step][0];
  document.getElementById('pad-setup-note').textContent = padSetup.note;
}
padSetupBtn.addEventListener('click', () => { padSetupBtn.blur(); startPadSetup(); });
document.getElementById('pad-setup-skip').addEventListener('click', e => { e.target.blur(); if (padSetup) nextPadStep(); });
document.getElementById('pad-setup-cancel').addEventListener('click', e => { e.target.blur(); endPadSetup(); });
// The line above the list: which controller, how its buttons are being read, and what you are holding right now
let padStatusText = '';
function showPadStatus() {
  const st = document.getElementById('pad-status');
  if (!st) return;
  let text = 'Controller: none found yet (press a button on it)';
  if (padSetupOn()) text = 'On the controller you want to set up:';
  else if (pad.on && padStates[pad.slot]) {
    const layout = padStates[pad.slot].layout, held = PAD_NAMES.filter((_, i) => pad.btn[i] >= 0.5);
    const gp = [...navigator.getGamepads()].find(g => g && g.index === pad.slot);
    text = 'Controller: ' + pad.id + '. ' + (layout.kind === 'own' ? 'Buttons read the way you set them up.' : layout.kind === 'moga' ? 'Recognized as a Moga.'
      : gp && gp.mapping === 'standard' ? 'Recognized by your browser. If its buttons are still mixed up, use SET UP CONTROLLER.' : "Your browser doesn't know this one, so its buttons may be mixed up: use SET UP CONTROLLER.") + (held.length ? ' You are pressing: ' + held.join(', ') : '');
  }
  if (text !== padStatusText) st.textContent = padStatusText = text;
}
function setInputPad(on) { if (inputIsPad !== on) { inputIsPad = on; renderHelp(); } }
const fakeKey = code => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
function padPressed(i) {
  setInputPad(true);
  initAudio();
  if (game.capture && game.capturePad) {                    // rebinding a controller button
    const id = game.capture;
    game.capture = null; game.capturePad = false;
    if (i !== PAD_RESERVED) assignPad(id, i);
    renderKeyRows();
    return;
  }
  if (game.capture) return;
  if (i === PAD_RESERVED) { if (titleShowing()) fakeKey('Enter'); else fakeKey('Escape'); return; }
  if (game.paused) { padMenuPress(i); return; }
  const action = padToAction[i];
  if (action) doAction(action);
}
// Menus: D-pad or left stick move, A chooses, B goes back
let padFocusEl = null;
const PAD_ITEMS = 'button, input[type=range], input[type=checkbox], select, .level-tile:not(.locked)';
function padMenuItems() {
  let root = game.workshop ? setupEl : null;
  if (!root) { const vis = [...document.querySelectorAll('.overlay')].filter(o => o.style.display === 'flex'); root = vis[vis.length - 1]; }
  if (!root) return [];
  return [...root.querySelectorAll(PAD_ITEMS)].filter(el => !el.disabled && el.getClientRects().length > 0);
}
function setPadFocus(el) {
  if (padFocusEl) padFocusEl.classList.remove('pad-focus');
  padFocusEl = el;
  if (el) { el.classList.add('pad-focus'); try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
}
function padMenuPress(i) {
  if (i === 1) { fakeKey('Escape'); return; }
  const dirKey = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter' }[i];
  if (!dirKey) return;
  if (titleShowing() || (game.levelSelect && !game.page)) { fakeKey(dirKey); return; }     // those screens already take the arrow keys
  const items = padMenuItems();
  if (!items.length) return;
  let at = items.indexOf(padFocusEl);
  if (at < 0) { setPadFocus(items[0]); return; }
  const el = items[at];
  if (i === 0) { if (el.type !== 'range') el.click(); return; }
  if ((i === 14 || i === 15) && el.type === 'range') {
    const step = Math.max(parseFloat(el.step) || 1, (parseFloat(el.max) - parseFloat(el.min)) / 40);
    el.value = clamp(parseFloat(el.value) + (i === 15 ? step : -step), parseFloat(el.min), parseFloat(el.max));
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if ((i === 14 || i === 15) && el.tagName === 'SELECT') {
    el.selectedIndex = clamp(el.selectedIndex + (i === 15 ? 1 : -1), 0, el.options.length - 1);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  const d = (i === 12 || i === 14) ? -1 : 1;
  setPadFocus(items[clamp(at + d, 0, items.length - 1)]);
}
let padStickDir = '', padStickT = 0;
function padMenuTick(dt) {                                  // the left stick also moves through menus, repeating while held
  let dir = '';
  if (pad.on && game.paused && !game.capture) dir = pad.ly < -0.6 ? 12 : pad.ly > 0.6 ? 13 : pad.lx < -0.6 ? 14 : pad.lx > 0.6 ? 15 : '';
  if (dir === '') { padStickDir = ''; return; }
  setInputPad(true);
  if (dir !== padStickDir) { padStickDir = dir; padStickT = 0.4; padMenuPress(dir); return; }
  padStickT -= dt;
  if (padStickT <= 0) { padStickT = 0.12; padMenuPress(dir); }
}
document.addEventListener('pointermove', () => { if (padFocusEl) setPadFocus(null); });

function renderKeyRows() {
  keyRowsEl.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'key-row key-head';
  head.innerHTML = '<span></span><b>Keyboard</b><b>Controller</b>';
  keyRowsEl.appendChild(head);
  for (const a of ACTIONS) {
    const row = document.createElement('div');
    row.className = 'key-row';
    const label = document.createElement('span');
    label.textContent = a.label;
    const capturing = game.capture === a.id;
    const btn = document.createElement('button');
    btn.className = 'key-btn' + (capturing && !game.capturePad ? ' capturing' : '');
    btn.textContent = capturing && !game.capturePad ? 'press a key...' : keyLabel(bindings[a.id]);
    btn.addEventListener('click', () => { btn.blur(); game.capture = a.id; game.capturePad = false; renderKeyRows(); });
    row.appendChild(label);
    if (a.id === 'behind') {
      const tl = document.createElement('label'); tl.style.cssText = 'margin-left:auto;margin-right:10px;font-size:12px;white-space:nowrap;display:flex;align-items:center;gap:4px;cursor:pointer';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = lookToggleMode;
      cb.addEventListener('change', () => { lookToggleMode = cb.checked; lookToggled = false; saveSetting('lookToggle', cb.checked ? '1' : '0'); cb.blur(); renderHelp(); });
      tl.appendChild(cb); tl.appendChild(document.createTextNode('Toggle (off = hold)')); row.appendChild(tl);
    }
    row.appendChild(btn);
    const pb = document.createElement('button');
    pb.className = 'key-btn pad-btn' + (capturing && game.capturePad ? ' capturing' : '');
    if (a.id === 'left' || a.id === 'right') { pb.textContent = PAD_STICK_STEER[a.id]; pb.classList.add('fixed'); pb.disabled = true; }
    else {
      pb.textContent = capturing && game.capturePad ? 'press a button...' : (padBindings[a.id] >= 0 ? PAD_NAMES[padBindings[a.id]] : '—');
      pb.addEventListener('click', () => { pb.blur(); game.capture = a.id; game.capturePad = true; renderKeyRows(); });
      pb.addEventListener('contextmenu', e => { e.preventDefault(); padBindings[a.id] = -1; rebuildPadLookup(); savePadBindings(); renderKeyRows(); renderHelp(); });
    }
    row.appendChild(pb);
    keyRowsEl.appendChild(row);
  }
  showPadStatus();
  renderPadSetup();
}


// ---- Menu pages: the pause menu (and the title screen's Options) open one page at a time
function openPage(name) {
  if (name === 'bike' && game.mission && !game.debug) return;
  game.page = name;
  game.capture = null;
  if (name === 'controls') renderKeyRows();
  if (name === 'settings') syncTimeControls();
  setPaused(true);
}
function closePage() { game.page = null; game.capture = null; setPaused(true); }
function showHub(show) { game.hub = show; setPaused(true); }
document.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => { btn.blur(); openPage(btn.dataset.page); }));
document.querySelectorAll('.page-back').forEach(btn => btn.addEventListener('click', () => { btn.blur(); closePage(); }));
document.getElementById('hub-back-btn').addEventListener('click', () => { showHub(false); });
keysResetBtn.addEventListener('click', () => { keysResetBtn.blur(); setDefaultBindings(); saveBindings(); setDefaultPadBindings(); savePadBindings(); padLayouts = {}; saveSetting('padLayouts', '{}'); game.capture = null; game.capturePad = false; renderKeyRows(); renderHelp(); });

// The controls list in the top-left panel always shows the current keys
function renderHelp() {
  const k = id => '<b>' + actionLabel(id) + '</b>';
  helpEl.innerHTML = [
    k('gas') + ': Gas &nbsp;|&nbsp; ' + k('brake') + ': Brake / Reverse',
    (inputIsPad ? '<b>L-Stick</b>: Steer &amp; lean, as sharply as you move it (under the glider it also tilts the wing: forward dives, back flares, back in a turn turns tight)' : k('left') + ' / ' + k('right') + ': Steer &amp; Lean'),
    k('rearBrake') + ': Rear brake (locks the rear wheel: skid)',
    k('wheelie') + ' / ' + k('nose') + ': Wheelie / Air Pitch',
    k('shiftDown') + ' / ' + k('shiftUp') + ': Shift down / up',
    k('fire') + ': Fire machine gun(s)',
    inputIsPad && padBindings.melee >= 0 ? k('melee') + ': Punch toward the nearest enemy' : k('meleeL') + ' / ' + k('meleeR') + ': Punch left / right',
    k('gun1') + ' / ' + k('gun2') + ' / ' + k('gun3') + ': Fire only gun 1 / gun 2 / the rear gun',
    k('target') + ': Lock on / next target (hold: aim at the tires)',
    k('gunLink') + ': Link / unlink the guns',
    k('glider') + ': Hang glider out / in (' + (inputIsPad ? '<b>L-Stick</b> tilts forward / back and banks' : k('gas') + ' / ' + k('brake') + ' tilt forward / back') + '; pull back in a turn to turn tight)',
    k('cruise') + ': Cruise control (hold throttle)',
    k('view') + ': First person view (again: with / without the bike)',
    k('camDist') + ': Chase camera close / medium / far (re-centers a dragged camera; ' + (inputIsPad ? 'move the <b>R-Stick</b> to orbit)' : 'drag with the left mouse button to orbit)'),
    k('mirror') + ': Rear-view mirror: full / glass only / off (its crosshair is the rear gun)',
    k('behind') + ': ' + (lookToggleMode ? 'Press to look behind, press again to look forward' : 'Hold to look behind') + ' (' + k('fire') + ' or ' + k('gun3') + ' fires the rear gun)',
    k('healthbars') + ': Enemy health bars',
    k('engine') + ': Engine on / off',
    k('lights') + ': Headlight &amp; tail light',
    k('mute') + ': Mute / Unmute Audio',
    k('rings') + ': Show terrain detail rings',
    k('reset') + ': Reset Bike',
    '<b>Esc</b> / <b>P</b> / <b>Pause</b>: Pause / options',
    '<b>Shift+V</b>: Hide / show interface',
  ].map(t => '<p>' + t + '</p>').join('');
}

// ---- Side panels slide away while you ride; the little arrow tabs bring them back
const ui = { auto: true };
function setPanel(side, open) {
  const panel = side === 'left' ? leftPanel : rightPanel;
  const tab = side === 'left' ? leftTab : rightTab;
  panel.classList.toggle('collapsed', !open);
  tab.textContent = (side === 'left') === open ? '\u25C0' : '\u25B6';
  tab.title = open ? 'Slide this menu away' : 'Show this menu';
}
leftTab.addEventListener('click', () => { leftTab.blur(); ui.auto = false; const open = leftPanel.classList.contains('collapsed'); setPanel('left', open); saveSetting('panelLeft', open ? 'open' : 'closed'); });
rightTab.addEventListener('click', () => { rightTab.blur(); ui.auto = false; const open = rightPanel.classList.contains('collapsed'); setPanel('right', open); saveSetting('panelRight', open ? 'open' : 'closed'); });

// Shift+V: hide every interface element and show just the game
function toggleInterface() { document.body.classList.toggle('ui-hidden'); }

function toggleEngine() {
  const s = player.state;
  if (s.crashed) return;
  s.engineOn = !s.engineOn;
  if (s.engineOn) s.startTimer = stepsFor(40);
  botEvent('engine', s.engineOn ? 'switched on' : 'switched off');
}

// ---- Options (opened from the pause menu); choices are remembered between visits
function loadSetting(key, fallback) { try { const v = localStorage.getItem('dirtbike.' + key); return v === null ? fallback : v; } catch (e) { return fallback; } }
function saveSetting(key, value) { try { localStorage.setItem('dirtbike.' + key, value); } catch (e) { /* storage can be blocked; the choice just won't persist */ } }


function syncTimeControls() {
  timeSlider.value = Math.floor(sky.dayT * 1440) % 1440;
  timeVal.textContent = clockText(sky.dayT);
}

timeSlider.addEventListener('input', () => {
  setDayTime(timeSlider.value / 1440);
  timeVal.textContent = clockText(sky.dayT);
  saveSetting('time', sky.dayT.toFixed(4));
});
document.querySelectorAll('[data-time]').forEach(btn => btn.addEventListener('click', () => {
  btn.blur();
  setDayTime(TIME_PRESETS[btn.dataset.time] / 24);
  applySky();
  syncTimeControls();
  saveSetting('time', sky.dayT.toFixed(4));
}));
dayCycleToggle.addEventListener('change', e => { sky.cycle = e.target.checked; saveSetting('cycle', sky.cycle ? '1' : '0'); });
dayLengthSlider.addEventListener('input', e => {
  sky.dayMinutes = parseInt(e.target.value, 10);
  dayLengthVal.textContent = sky.dayMinutes + ' min';
  saveSetting('dayMinutes', sky.dayMinutes);
});
cloudShadowToggle.addEventListener('change', e => { sky.cloudShadows = e.target.checked; sky.dirty = true; saveSetting('cloudShadows', sky.cloudShadows ? '1' : '0'); });
// Camera sliders: how far the camera trails at speed, and the field of view for third and first person (all remembered)
function bindCameraSlider(id, key, fmt, onChange) {
  const el = document.getElementById(id), out = document.getElementById(id + '-val');
  const saved = parseFloat(loadSetting('cam2.' + key, ''));
  if (!isNaN(saved)) { el.value = saved; }
  const apply = () => { onChange(parseFloat(el.value)); out.innerHTML = fmt(parseFloat(el.value)); };
  el.addEventListener('input', () => { apply(); saveSetting('cam2.' + key, el.value); el.blur(); });
  apply();
}
function applyFov() { camera.fov = viewMode ? camSettings.fovFP : camSettings.fovChase; camera.updateProjectionMatrix(); }
bindCameraSlider('cam-zoom', 'zoom', v => Math.round(v) + '%', v => { camSettings.zoom = v / 100; });   // 100% = the full original trailing distance
// The third-person field of view is remembered per game mode (mission 1, other missions, free ride): only a value you set on the slider
// while playing that mode overrides that mode's default when it begins.
let fovMode = 'free';
(() => {
  const el = document.getElementById('fov-chase'), out = document.getElementById('fov-chase-val');
  const show = v => { out.innerHTML = Math.round(v) + '&deg;'; };
  el.addEventListener('input', () => { const v = parseFloat(el.value); camSettings.fovChase = v; show(v); applyFov(); saveSetting('cam2.fovChase.' + fovMode, el.value); el.blur(); });
  show(parseFloat(el.value));
})();
{ const el = document.getElementById('shadow-dist'), out = document.getElementById('shadow-dist-val');
  if (el) { const sv = parseFloat(loadSetting('shadowDist', '')); if (!isNaN(sv)) el.value = sv;
    const apply = () => { setShadowDistance(parseFloat(el.value)); out.textContent = Math.round(el.value) + ' units'; };
    el.addEventListener('input', () => { apply(); saveSetting('shadowDist', el.value); el.blur(); }); apply(); } }
bindCameraSlider('fov-fp', 'fovFP', v => Math.round(v) + '&deg;', v => { camSettings.fovFP = v; applyFov(); });
// Performance: Quality rebuilds the ground and the shadow maps, so it reloads the page; Sharpness applies at once (see renderScale)
{ const sel = document.getElementById('gfx-quality');
  if (sel) { sel.value = GFX_QUALITY; sel.addEventListener('change', () => { saveSetting('quality', sel.value); sel.blur(); location.reload(); }); } }
{ const el = document.getElementById('render-scale'), out = document.getElementById('render-scale-val');
  if (el) {
    el.max = RENDER_SCALE_MAX; el.value = renderScale;
    const show = () => { out.textContent = renderScale.toFixed(2) + 'x'; };
    el.addEventListener('input', () => {
      renderScale = parseFloat(el.value); renderer.setPixelRatio(renderScale); renderer.setSize(window.innerWidth, window.innerHeight);
      saveSetting('renderScale', String(renderScale)); show(); el.blur();
    });
    show();
  } }

const weatherSelect = document.getElementById('weather-mode');
weatherSelect.addEventListener('change', e => { sky.weather = e.target.value; weatherSelect.blur(); saveSetting('weather', sky.weather); });
const gritToggle = document.getElementById('grit-toggle');
const photoToggle = document.getElementById('photo-toggle'); photoToggle.checked = surfWant.on;
photoToggle.addEventListener('change', e => { setPhotoTextures(e.target.checked); saveSetting('photos', e.target.checked ? '1' : '0'); e.target.blur(); });
const tireSelect = document.getElementById('tire-style');
tireSelect.addEventListener('change', e => { setTireStyle(e.target.value); saveSetting('tire', e.target.value); e.target.blur(); });
{ const t = loadSetting('tire'); if (t && ['tapered', 'low', 'bump', 'smooth'].includes(t)) { tireSelect.value = t; setTireStyle(t); } }
gritToggle.addEventListener('change', e => { setGroundGrit(e.target.checked); saveSetting('grit', e.target.checked ? '1' : '0'); e.target.blur(); });
detailToggle.addEventListener('change', e => { setGroundDetail(e.target.checked); saveSetting('texture1', e.target.checked ? '1' : '0'); });

{
  const tex = loadSetting('texture1', '0') === '1';           // "Texture 1" is off unless you turned it on
  detailToggle.checked = tex;
  setGroundDetail(tex);
  const grit = loadSetting('grit', GFX_PHONE ? '0' : '1') === '1';      // (off by default with the Phone preset)
  gritToggle.checked = grit;
  setGroundGrit(grit);
  sky.cycle = loadSetting('cycle', '1') === '1';
  dayCycleToggle.checked = sky.cycle;
  sky.dayMinutes = Math.min(15, Math.max(2, parseInt(loadSetting('dayMinutes', '8'), 10) || 8));
  dayLengthSlider.value = sky.dayMinutes;
  dayLengthVal.textContent = sky.dayMinutes + ' min';
  sky.cloudShadows = loadSetting('cloudShadows', '1') === '1';
  cloudShadowToggle.checked = sky.cloudShadows;
  sky.weather = ['auto', 'clear', 'clouds'].includes(loadSetting('weather', 'auto')) ? loadSetting('weather', 'auto') : 'auto';
  weatherSelect.value = sky.weather;
  loadBindings();
  loadPadBindings();
  renderHelp();
  const pl = loadSetting('panelLeft', 'auto'), pr = loadSetting('panelRight', 'auto');
  ui.auto = pl === 'auto' && pr === 'auto';                       // first time: panels start open and slide away when you start riding
  setPanel('left', pl !== 'closed');
  setPanel('right', pr !== 'closed');
  setDayTime(parseFloat(loadSetting('time', '0.5')) || 0.5);   // every ride starts at midday unless you picked a time
  applySky();
  syncTimeControls();
}

resumeBtn.addEventListener('click', () => { resumeBtn.blur(); setPaused(false); });
pauseLevelsBtn.addEventListener('click', () => { pauseLevelsBtn.blur(); showLevelSelect(true); });

// ---- Guns: which are fitted (Bike Setup checkboxes) and whether they fire together
const gun3Check = document.getElementById('bs-gun3');
const gun1Check = document.getElementById('bs-gun1'), gun2Check = document.getElementById('bs-gun2'), gunLinkCheck = document.getElementById('bs-gunlink');
player.gunOn = [loadSetting('gun1', '1') === '1', loadSetting('gun2', '0') === '1', loadSetting('gun3', '0') === '1'];
player.gunLink = loadSetting('gunLink', '1') === '1';
gun1Check.checked = player.gunOn[0]; gun2Check.checked = player.gunOn[1]; gun3Check.checked = player.gunOn[2]; gunLinkCheck.checked = player.gunLink;
// Guns picked up during a mission (the Commander's machine guns) last only until that mission ends without a win: a restart goes back to the mission loadout, and quitting goes back to your own setup
function setGuns(on, cals, link) {
  player.gunOn = on.slice(); [gun1Check, gun2Check, gun3Check].forEach((c, i) => { c.checked = on[i]; });
  for (let gi = 0; gi < 3; gi++) { const id = CALIBERS[cals[gi]] && CALIBERS[cals[gi]].id ? cals[gi] : 'w762'; player.gunCal[gi] = CALIBERS[id]; document.getElementById('bs-cal' + (gi + 1)).value = id; }
  player.gunLink = link; gunLinkCheck.checked = link; player.ammo = [];
}
function missionGunSet() {                                         // which hard points are on, and what each carries (a gun calibre, or 'rocket')
  const L = MISSION_LOADOUT, mg = !!profile.mg, rkOk = !!(CAMP.up && CAMP.up('rockets') > 0);
  const avail = [true, mg, mg], rock = i => rkOk && avail[i] && !!L['rk' + (i + 1)];     // a hard point you have unlocked, set to rockets
  const on = [L.gun1, mg && L.gun2 !== false, mg && L.gun3 !== false].map((v, i) => v || rock(i));
  return { on, cals: [rock(0) ? 'rocket' : (mg ? 'mm9' : 'pistol'), rock(1) ? 'rocket' : 'mm9', rock(2) ? 'rocket' : 'mm9'] };
}
function resetMissionGuns() { const g = missionGunSet(); setGuns(g.on, g.cals, loadSetting('gunLink', '1') === '1'); }
function restoreFreeRideGuns() { setGuns([loadSetting('gun1', '1') === '1', loadSetting('gun2', '0') === '1', loadSetting('gun3', '0') === '1'], [loadSetting('cal0', 'w762'), loadSetting('cal1', 'w762'), loadSetting('cal2', 'w762')], loadSetting('gunLink', '1') === '1'); }
function setGunLink(on) { player.gunLink = on; gunLinkCheck.checked = on; saveSetting('gunLink', on ? '1' : '0'); }
gun1Check.addEventListener('change', e => { player.gunOn[0] = e.target.checked; saveSetting('gun1', e.target.checked ? '1' : '0'); e.target.blur(); });
gun2Check.addEventListener('change', e => { player.gunOn[1] = e.target.checked; saveSetting('gun2', e.target.checked ? '1' : '0'); e.target.blur(); });
gun3Check.addEventListener('change', e => { player.gunOn[2] = e.target.checked; saveSetting('gun3', e.target.checked ? '1' : '0'); e.target.blur(); });
gunLinkCheck.addEventListener('change', e => { setGunLink(e.target.checked); e.target.blur(); });
// Jacket colour
{
  const sel = document.getElementById('bs-jacket');
  sel.innerHTML = JACKET_COLORS.map(c => '<option value="' + c.id + '">' + c.name + '</option>').join('');
  const saved = loadSetting('jacket2', 'navy');
  sel.value = JACKET_COLORS.some(c => c.id === saved) ? saved : 'navy';
  setJacketColor(player, sel.value);
  sel.addEventListener('change', e => { setJacketColor(player, e.target.value); saveSetting('jacket2', e.target.value); e.target.blur(); });
}
// Jacket logo: the picture on the back of the player's jacket
{
  const sel = document.getElementById('bs-logo');
  sel.innerHTML = JACKET_LOGOS.map(l => '<option value="' + l.id + '">' + l.name + '</option>').join('') + '<option value="none">None</option>';
  const saved = loadSetting('logo2', 'shield');
  sel.value = (saved === 'none' || JACKET_LOGOS.some(l => l.id === saved)) ? saved : 'shield';
  setJacketLogo(player, sel.value);
  sel.addEventListener('change', e => { setJacketLogo(player, e.target.value); saveSetting('logo2', e.target.value); e.target.blur(); });
}
// Calibers: one dropdown per gun
for (let gi = 0; gi < 3; gi++) {
  const sel = document.getElementById('bs-cal' + (gi + 1));
  const saved = loadSetting('cal' + gi, 'w762');
  sel.value = CALIBERS[saved] && CALIBERS[saved].id ? saved : 'w762';
  player.gunCal[gi] = CALIBERS[sel.value];
  sel.addEventListener('change', e => { player.gunCal[gi] = CALIBERS[e.target.value]; saveSetting('cal' + gi, e.target.value); if (e.target.value === 'rocket' && !player.gunOn[gi]) { player.gunOn[gi] = true; [gun1Check, gun2Check, gun3Check][gi].checked = true; saveSetting('gun' + (gi + 1), '1'); } e.target.blur(); });
}
// Bikes: checkboxes that behave like a choice (the one you pick is the only one ticked); the bike swap restarts you at the spawn
const bikeChecks = {};
for (const b of BIKE_LIST) bikeChecks[b.id] = document.getElementById('bs-bike-' + b.id);
// Each bike's own standard final-drive ratio: the 80cc runs 1.00x, the others 0.71x. Choosing a bike puts the gear slider back to it.
const BIKE_GEAR_RAW = { b80: 25, b125: 7, b250: 7, b450: 7 };   // slider positions that give 1.00x (80cc) and 0.71x (the others)
function setBikeDefaultGear(id) { gearSlider.value = BIKE_GEAR_RAW[id] || 0; gearSlider.dispatchEvent(new Event('input')); }
function chooseBike(id, restart) {
  for (const k in bikeChecks) bikeChecks[k].checked = k === id;
  saveSetting('bike', id);
  if (player.bike.id === id) return;
  player.bike = BIKES[id];
  setBikeDefaultGear(id);
  if (restart) resetPlayer();
}
for (const k in bikeChecks) bikeChecks[k].addEventListener('change', e => { chooseBike(k, true); e.target.blur(); });
{ const b = loadSetting('bike', 'b125'); if (BIKES[b]) { for (const k in bikeChecks) bikeChecks[k].checked = k === b; player.bike = BIKES[b]; setBikeDefaultGear(b); if (b !== 'b125') resetPlayer(); } }

// ---- Sound menu: master, sound effects, and gun fire sliders (gun fire is also scaled by sound effects)
{
  const sl = document.getElementById('vol-voices'), lab = document.getElementById('vol-voices-val');
  const saved = parseInt(loadSetting('voices', '8'), 10);
  AI_AUDIO.voices = isNaN(saved) ? 8 : clamp(saved, 0, 32);
  sl.value = AI_AUDIO.voices; lab.textContent = AI_AUDIO.voices;
  sl.addEventListener('input', e => { AI_AUDIO.voices = parseInt(e.target.value, 10); lab.textContent = AI_AUDIO.voices; saveSetting('voices', AI_AUDIO.voices); e.target.blur(); });
}
for (const key of ['master', 'sfx', 'gun', 'hit', 'music']) {
  const slider = document.getElementById('vol-' + key), label = document.getElementById('vol-' + key + '-val');
  const saved = parseInt(loadSetting('vol.' + key, key === 'music' ? '25' : '100'), 10);
  volume[key] = isNaN(saved) ? 100 : clamp(saved, 0, 100);
  slider.value = volume[key]; label.textContent = volume[key] + '%';
  slider.addEventListener('input', e => {
    volume[key] = parseInt(e.target.value, 10);
    label.textContent = volume[key] + '%';
    saveSetting('vol.' + key, volume[key]);
    applyVolumes();
    e.target.blur();
  });
}
// Kick drum: how hard the kick hits in the music tracks (100% = as mixed). See createKickTamer.
{
  const sl = document.getElementById('vol-kick'), lab = document.getElementById('vol-kick-val');
  const saved = parseInt(loadSetting('vol.kick', String(KICK_DEFAULT)), 10);
  volume.kick = isNaN(saved) ? KICK_DEFAULT : clamp(saved, 0, 100);
  sl.value = volume.kick; lab.textContent = volume.kick + '%';
  if (!KICK_POSSIBLE) { sl.disabled = true; lab.textContent = 'web only'; sl.parentElement.title = 'Needs the game served over http(s); opened from disk the tracks play as mixed.'; }
  sl.addEventListener('input', e => { volume.kick = parseInt(e.target.value, 10); lab.textContent = volume.kick + '%'; saveSetting('vol.kick', volume.kick); applyKick(); e.target.blur(); });
}
quitBtn.addEventListener('click', () => { quitBtn.blur(); quitToMenu(); });

// ---- Levels: title screen, level select, and switching the world --------------------------------

// Swaps the world: new height function, rebuilt ground, bike and AI riders put back on the ground
function loadLevel(level) {
  currentLevel = level;
  if (CAMP.onLevel) CAMP.onLevel(level);
  refreshWarehouse();
  skyUniforms.uCloudH.value = level.cloudHeight || CLOUD_HEIGHT;
  FOG_DENSITY = level.fogDensity || 0.00014;
  for (const ring of terrainLevels) ring.invalidate();          // every ring recomputes from the new heights
  badPatches.clear(); weedLayer.reset();
  for (const layer of debrisLayers) layer.reset();
  clearBullets();
  resetPlayer();
  updateTerrain(player.state.pos.x, player.state.pos.z);
  resetWarehouse();
  for (const rider of aiRiders) if (isFreeRider(rider)) respawnAiRider(rider);
}


// ---- Warehouse: model, collision and the enemy ambush ------------------------------------------------
const warehouseGroup = new THREE.Group();
scene.add(warehouseGroup);
function buildWarehouseModel(W) {
  const f = W.floorY, H = W.wallH, t = W.wall;
  const L = W.x - W.hx, R = W.x + W.hx, B = W.z - W.hz, F = W.z + W.hz;
  const stripes = (cssA, cssB) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 8;
    const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? cssA : cssB; g.fillRect(i * 8, 0, 8, 8); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4; return tex;
  };
  const wallTex = stripes('#8d949b', '#a6adb4');
  const box = (x0, x1, z0, z1, y0, y1, mat, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
    m.position.set((x0 + x1) / 2, f + (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = cast; m.receiveShadow = true; warehouseGroup.add(m); return m;
  };
  // corrugated metal: the ribs run up the wall, so the texture repeats along the wall's length
  const sheet = (len) => { const tx = wallTex.clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(len / 1.2)) / 8, 1); return gritty(new THREE.MeshStandardMaterial({ map: tx, roughness: 0.62, metalness: 0.45 }), { photo: SURF.tin, size: 3.6, bump: 1.4, rust: 0.62, mud: 0.25, world: true }); };
  const wallMats = { x: sheet(W.hx * 2), z: sheet(W.hz * 2), door: sheet(W.hx - W.doorHalf) };
  box(L, R, F - t, F, 0, H, wallMats.x);                                  // back
  box(L, L + t, B, F, 0, H, wallMats.z);                                  // sides
  box(R - t, R, B, F, 0, H, wallMats.z);
  box(L, W.x - W.doorHalf, B, B + t, 0, H, wallMats.door);                // front, either side of the door
  box(W.x + W.doorHalf, R, B, B + t, 0, H, wallMats.door);
  box(W.x - W.doorHalf, W.x + W.doorHalf, B, B + t, W.doorH, H, wallMats.door);
  const roofMat = gritty(new THREE.MeshStandardMaterial({ color: 0x4b5258, roughness: 0.8, metalness: 0.3 }), { photo: SURF.tin, size: 4.2, bump: 1.4, rust: 0.7, turn: true, world: true });
  // roof: two slopes meeting at a spine that runs the long way (z), with an overhang; the gable ends are filled in
  const half = W.hx + 0.8, len = F + 0.8 - (B - 1.2), slopeLen = Math.hypot(half, W.ridge), ang = Math.atan2(W.ridge, half);
  for (const side of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(slopeLen + 0.1, 0.6, len), roofMat);
    slab.position.set(W.x + side * half / 2, f + H + 0.3 + W.ridge / 2, (B - 1.2 + F + 0.8) / 2);
    slab.rotation.z = -side * ang;
    slab.castShadow = true; slab.receiveShadow = true; warehouseGroup.add(slab);
  }
  const gableShape = new THREE.Shape(); gableShape.moveTo(-W.hx, 0); gableShape.lineTo(W.hx, 0); gableShape.lineTo(0, W.ridge + 0.4); gableShape.lineTo(-W.hx, 0);
  for (const gz of [B, F - t]) {
    const gm = new THREE.Mesh(new THREE.ExtrudeGeometry(gableShape, { depth: t, bevelEnabled: false }), wallMats.x);
    gm.position.set(W.x, f + H, gz); gm.castShadow = true; gm.receiveShadow = true; warehouseGroup.add(gm);
  }
  const trim = gritty(new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6 }), { photo: SURF.paint, size: 2.4, wear: 0.4, flake: 0.7, rust: 0.4, world: true });
  box(W.x - W.doorHalf - 0.35, W.x - W.doorHalf, B - 0.1, B + t + 0.1, 0, W.doorH + 0.3, trim, false);   // yellow door frame
  box(W.x + W.doorHalf, W.x + W.doorHalf + 0.35, B - 0.1, B + t + 0.1, 0, W.doorH + 0.3, trim, false);
  box(W.x - W.doorHalf - 0.35, W.x + W.doorHalf + 0.35, B - 0.1, B + t + 0.1, W.doorH, W.doorH + 0.5, trim, false);
  const stripe = gritty(new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.7 }), { photo: SURF.paint, size: 2.4, wear: 0.4, flake: 0.8, rust: 0.35, world: true });
  box(L, R, B - 0.05, B + t + 0.05, H - 1.4, H - 0.9, stripe, false);     // a red band along the top of the front
  // inside: columns, crates and light panels (the sun is blocked by the roof, so the panels glow on their own)
  const colMat = gritty(new THREE.MeshStandardMaterial({ color: 0x8d8d88, roughness: 0.8 }), { photo: SURF.concrete, size: 4, mud: 0.45, world: true });
  for (const b of W.boxes.slice(6, 12)) box(b.x0, b.x1, b.z0, b.z1, 0, H, colMat);
  const crateMat = gritty(new THREE.MeshStandardMaterial({ color: 0x9a7850, roughness: 0.9 }), { photo: SURF.plank, size: 4.4, bump: 1.4, mud: 0.4, world: true });
  for (const b of W.boxes.slice(12)) box(b.x0, b.x1, b.z0, b.z1, 0, b.y1 - f, crateMat);
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff3d6 });
  for (const lx of [-8, 0, 8]) for (const lz of [-16, -4, 8, 18]) box(W.x + lx - 1.4, W.x + lx + 1.4, W.z + lz - 0.4, W.z + lz + 0.4, H - 0.35, H - 0.2, lamp, false);
}
WAREHOUSES.forEach(buildWarehouseModel);
const WORLD_UP_V = new THREE.Vector3(0, 1, 0);

// ---- Road scenery: trees, rocks and small buildings (solid), poles with power lines, amber street lights and a river in the gap ----
const roadGroup = new THREE.Group();
scene.add(roadGroup);
const ROAD_OBS = [];                                   // solid things beside the road: { r } round (trees, rocks) or { x0, x1, z0, z1 } boxes (buildings), each with y0..y1
const roadLight = { value: 0 };                        // 0 in daylight .. 1 at night: the street lights follow it
const roadLensMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
function roadAt(s) {
  let i = 0; while (i < ROAD.n - 2 && ROAD.s[i + 1] < s) i++;
  const t = Math.min(1, Math.max(0, (s - ROAD.s[i]) / (ROAD.s[i + 1] - ROAD.s[i]))), dx = ROAD.x[i + 1] - ROAD.x[i], dz = ROAD.z[i + 1] - ROAD.z[i], l = Math.hypot(dx, dz);
  return { x: ROAD.x[i] + dx * t, z: ROAD.z[i] + dz * t, tx: dx / l, tz: dz / l, h: ROAD.h[i] + (ROAD.h[i + 1] - ROAD.h[i]) * t };
}
// Tree bark: the same trick as the ground grit (a little height field turned into bumps from screen-space slopes, with the pits
// darkened), but stretched into long vertical furrows that run up the trunk. Sized in world units, so a giant trunk gets
// proportionally more furrows instead of bigger ones, and every layer fades out before it gets finer than a pixel.
// (`finer`: how many times finer the furrows are than on an ordinary tree; the Giant Tree needs it, because you ride right past its trunk.)
function makeBarkMaterial(finer = 1) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: finer > 1 ? 1 : 0.95 });
  mat.customProgramCacheKey = () => 'bark' + finer;         // (three.js would otherwise hand every bark the first one's shader)
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBark;\nvarying float vBarkSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float bsc = length(instanceMatrix[0].xyz);
      vBark = vec2(atan(position.x, position.z) * 0.55, position.y) * ${finer.toFixed(1)};
      vBarkSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453) * 100.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      varying vec2 vBark;
      varying float vBarkSeed;
      float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float bNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(bHash(i), bHash(i + vec2(1, 0)), f.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), f.x), f.y); }
      // furrows: noise stretched ~8x along the trunk, three scales, each faded out when finer than the screen can show
      float barkHeight(vec2 q, float fw) {
        float h = 0.0, amp = 0.55, sc = 1.0;
        for (int o = 0; o < 3; o++) {
          vec2 c = vec2(q.x * sc / 0.18, q.y * sc / 1.4) + vBarkSeed;
          float fade = 1.0 - smoothstep(0.5, 1.4, fw * sc / 0.18);
          float n = bNoise(c) * 0.65 + bNoise(c * vec2(2.3, 1.7) + 7.1) * 0.35;
          h += mix(0.5, n, fade) * amp; amp *= 0.5; sc *= 2.7;
        }
        return h / 0.875;
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float bFw = length(fwidth(vBark));
      float bFade = 1.0 - smoothstep(${finer > 1 ? '900.0, 3500.0' : '300.0, 1400.0'}, length(vViewPosition));
      float bH = barkHeight(vBark, bFw);
      diffuseColor.rgb *= mix(1.0, ${finer > 1 ? '0.25 + 1.5 * bH' : '0.55 + 0.9 * bH'}, bFade);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (bFade > 0.0) {
        float gh = bH * ${finer > 1 ? (57.6 / finer).toFixed(1) + ' * smoothstep(0.06, 0.35, abs(dot(normal, normalize(vViewPosition))))' : '0.8'} * bFade;      // (flatter toward the trunk's outline, where bumps would only sparkle)
        vec3 sp = -vViewPosition;
        vec3 sx = dFdx(sp), sy = dFdy(sp);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        vec3 grad = sign(det) * (dFdx(gh) * r1 + dFdy(gh) * r2);
        vec3 gn = abs(det) * normal - grad;
        if (dot(gn, gn) > 1e-14 && dot(gn, normal) > 0.0) normal = normalize(gn);
      }`);
  };
  return mat;
}
const FOREST = [];                                     // every roadside tree: { x, y, z, sc }
(function buildRoadScenery() {
  let seed = 7;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ground = (x, z) => bigHillsWithWarehouse(x, z);
  const clearOfRoad = (x, z, r) => !roadQuery(x, z) || ROADQ.d > ROAD.halfW + 5 + r;
  const nearPad = (x, z, m) => WAREHOUSES.some(W => warehouseBodyDist(x, z, W) < W.padFlat + m);
  const trees = [], rocks = [], sheds = [];
  // Trees are 5x to 50x what they used to be (500% to 5000%). A trunk's collision radius is rc = 0.8 * scale; none may touch the road, the river, a warehouse or each other.
  const TREE_MULT = [5, 50];
  const roadDist = (x, z) => { let bd = 1e18; for (let i = 0; i < ROAD.n - 1; i++) { const ax = ROAD.x[i], az = ROAD.z[i], dx = ROAD.x[i + 1] - ax, dz = ROAD.z[i + 1] - az; let t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez; if (d2 < bd) bd = d2; } return Math.sqrt(bd); };
  const gapAt = roadAt(ROAD.jumps.find(j => j.type === 'gap').s);
  const treeSpots = [];
  const treeFits = (x, z, rc) => roadDist(x, z) > ROAD.halfW + 7 + rc && !nearPad(x, z, 60 + rc) && Math.hypot(x - gapAt.x, z - gapAt.z) > 150 + rc && treeSpots.every(t => Math.hypot(t.x - x, t.z - z) > t.rc + rc + 8);
  const addTree = (x, z, sc) => { if (sc > 30 && ((Math.abs(x - 184) < 6 && Math.abs(z - 271) < 6) || (Math.abs(x - 7643) < 6 && Math.abs(z - 2986) < 6))) return true;   // v4.2.5: the giants right in front of warehouse 1 (left of the road) and nearest warehouse 2 are gone; returning true keeps the seeded layout of every other tree unchanged
    let y = ground(x, z); const rc = 0.8 * sc;
    for (let k = 0; k < 8; k++) y = Math.min(y, ground(x + Math.cos(k * 0.7854) * 0.65 * sc, z + Math.sin(k * 0.7854) * 0.65 * sc)); trees.push({ x, z, y, sc }); treeSpots.push({ x, z, rc, vis: 0.65 * sc });   // (the trunk stands on the LOWEST ground around its foot, so on a slope the downhill side never floats; the uphill side is buried instead)
    ROAD_OBS.push({ r: 0.62 * sc, tree: true, x, z, y0: y, y1: y + 4 * sc }); return true; };      // the wall is a touch INSIDE the drawn trunk (0.65 * scale at the base) and stops at the top of it, so only a real hit counts
  const tryTree = (x, z) => false;                 // (the old small trees are gone; the helpers below still list it)
  const clearOfTrees = (x, z, r) => treeSpots.every(t => Math.hypot(t.x - x, t.z - z) > t.rc + r + 4);
  const tryRock = (x, z, big) => { const sx = (big ? 4.5 : 2.4) + rnd() * 2.2, sy = sx * (0.6 + rnd() * 0.4), r = sx * 0.85; if (nearPad(x, z, 40) || !clearOfRoad(x, z, r) || !clearOfTrees(x, z, r)) return false; const y = ground(x, z); rocks.push({ x, z, y, sx, sy, sz: sx * (0.8 + rnd() * 0.4), ry: rnd() * 6 }); ROAD_OBS.push({ r, x, z, y0: y - 1, y1: y + sy * 0.9 }); return true; };
  const tryShed = (x, z) => { const hx = 8, hz = 10; if (nearPad(x, z, 60) || !clearOfRoad(x, z, 16) || !clearOfTrees(x, z, 14)) return false; const y = ground(x, z); sheds.push({ x, z, y, hx, hz }); ROAD_OBS.push({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, y0: y - 2, y1: y + 7 }); return true; };
  // Giants first. On the inside of every real bend one trunk is sized to the bend's own radius, so the road wraps round it.
  const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const bends = [];
  for (let sB = 100; sB < ROAD.len - 100; sB += 20) {
    const a = roadAt(sB - 55), b = roadAt(sB), c = roadAt(sB + 55);
    const turn = wrap(Math.atan2(c.tx, c.tz) - Math.atan2(a.tx, a.tz));
    if (Math.abs(turn) < 0.08) continue;
    bends.push({ s: sB, R: 110 / Math.abs(turn), side: turn > 0 ? -1 : 1 });          // (turn > 0 = bending toward -X of its heading's left? the sign is tested below)
  }
  const bendSpots = [];
  for (let i = 0; i < bends.length; i++) { const b = bends[i]; if (bends[i - 1] && Math.abs(bends[i - 1].R - b.R) < 1e-9) continue; if ((bends[i - 1] && bends[i - 1].R < b.R) || (bends[i + 1] && bends[i + 1].R < b.R)) continue; if (b.R < 700) bendSpots.push(b); }
  for (const b of bendSpots) {
    const p = roadAt(b.s);
    // the inside of the bend is the side the road turns toward: test both normals against the road a little further on
    const q = roadAt(b.s + 80), nx = -p.tz, nz = p.tx;
    const inside = (q.x - p.x) * nx + (q.z - p.z) * nz > (q.x - p.x) * -nx + (q.z - p.z) * -nz ? 1 : -1;
    let sc = clamp((b.R - ROAD.halfW - 10) / 0.8, 10, 190), placed = false;
    for (let n = 0; n < 14 && !placed; n++, sc *= 0.88) {
      if (sc < 10) break;
      const off = ROAD.halfW + 8 + 0.8 * sc, x = p.x + nx * inside * off, z = p.z + nz * inside * off;
      if (treeFits(x, z, 0.8 * sc)) placed = addTree(x, z, sc);
    }
  }
  // roadside giants along the whole way, either side, spaced by their own size
  for (let sR = 220; sR < ROAD.len - 220;) {
    const p = roadAt(sR), side = rnd() < 0.5 ? 1 : -1, sc = (2.0 + rnd() * 1.8) * (TREE_MULT[0] + rnd() * (TREE_MULT[1] - TREE_MULT[0])), rc = 0.8 * sc;
    let placed = false;
    for (const sd of [side, -side]) { const off = (ROAD.halfW + 8 + rc + rnd() * 30) * sd, x = p.x - p.tz * off, z = p.z + p.tx * off; if (treeFits(x, z, rc)) { placed = addTree(x, z, sc); break; } }
    sR += placed ? 140 + rc + rnd() * 160 : 60;
  }
  // clusters on the inside of every bend, so cutting a corner means meeting something big
  const C = ROAD.ctrl;
  for (let k = 1; k < C.length - 1; k++) {
    const ix = C[k][0] - C[k - 1][0], iz = C[k][1] - C[k - 1][1], ox = C[k + 1][0] - C[k][0], oz = C[k + 1][1] - C[k][1];
    const il = Math.hypot(ix, iz), ol = Math.hypot(ox, oz);
    let bx = ox / ol - ix / il, bz = oz / ol - iz / il; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;       // points to the inside of the turn
    const tx = ox / ol + ix / il, tz = oz / ol + iz / il, tl = Math.hypot(tx, tz) || 1;
    const kinds = k % 3 === 0 ? ['shed', 'rock'] : k % 3 === 1 ? ['rock', 'rock'] : ['rock'];
    if (k === 3 || k === 8 || k === 12) kinds.unshift('shed');
    let placed = 0;
    for (const kind of kinds) for (let tries = 0; tries < 8; tries++) {
      const off = 26 + rnd() * 26, along = (rnd() - 0.5) * 90, x = C[k][0] + bx * off + tx / tl * along, z = C[k][1] + bz * off + tz / tl * along;
      if (kind === 'shed' ? tryShed(x, z) : kind === 'rock' ? tryRock(x, z, true) : tryTree(x, z)) { placed++; break; }
    }
  }
  // roadside trees and small rocks along the whole way
  for (let s = 140; s < ROAD.len - 140; s += 75 + rnd() * 70) {
    const p = roadAt(s), side = rnd() < 0.5 ? 1 : -1, off = (14 + rnd() * 40) * side;
    const x = p.x - p.tz * off, z = p.z + p.tx * off;
    if (rnd() < 0.3) tryRock(x, z, false);
  }
  // trees: the trunks, drawn instanced (trees.js puts the needles on them)
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.65, 4, 12, 6), gritty(makeBarkMaterial(), { photo: SURF.bark, size: 9, wear: 0.85, bump: 1.4, world: true }), Math.max(1, trees.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc3 = new THREE.Vector3();
  trees.forEach((t, i) => {
    sc3.set(t.sc, t.sc, t.sc);
    trunk.setMatrixAt(i, m4.compose(v3.set(t.x, t.y + 2 * t.sc, t.z), q.identity(), sc3));
    FOREST.push(t);
  });
  trunk.count = trees.length; trunk.castShadow = trunk.receiveShadow = true; trunk.frustumCulled = false; roadGroup.add(trunk);
  // Repair pickups: a wheel-sized sphere with a wrench on it, tucked on the far side of some trees (away from the road). Ride into one for +5 hp.
  const wrenchTex = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#1f9d55'; g.fillRect(0, 0, 512, 256);
    for (const cx of [128, 384]) {                   // the icon twice, so it faces out on both sides as the ball spins
      g.save(); g.translate(cx, 128); g.scale(1.25, 1.25); g.rotate(-Math.PI / 4); g.translate(0, -2); g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff';
      g.fillRect(-9, -42, 18, 100);                                     // handle
      g.beginPath(); g.arc(0, -52, 26, 0, Math.PI * 2); g.fill();      // jaw
      g.fillStyle = '#1f9d55'; g.fillRect(-9, -84, 18, 30);                 // the notch in the jaw
      g.beginPath(); g.arc(0, 58, 12, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
      g.restore();
    }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  })();
  const PICK = { r: 0.55, heal: 5, grab: 2.4 };
  const pickMat = new THREE.MeshStandardMaterial({ map: wrenchTex, roughness: 0.35, metalness: 0.1, emissive: 0x0f5a30, emissiveIntensity: 0.6 });
  ROAD.pickups = [];
  treeSpots.forEach((t, i) => {
    if (i % 3 !== 1 || t.rc > 125) return;                            // some of the trees, and not the very biggest (the walk round would be too long)
    const d = roadDist(t.x, t.z); if (d < 1) return;
    let bi = 0, bd = 1e18; for (let j = 0; j < ROAD.n; j++) { const e = Math.hypot(ROAD.x[j] - t.x, ROAD.z[j] - t.z); if (e < bd) { bd = e; bi = j; } }
    const ox = (t.x - ROAD.x[bi]) / bd, oz = (t.z - ROAD.z[bi]) / bd, x = t.x + ox * (t.vis + 3.5), z = t.z + oz * (t.vis + 3.5), y = ground(x, z) + PICK.r + 0.5;
    if (roadDist(x, z) < ROAD.halfW + 6 || !treeSpots.every((o, k) => k === i || Math.hypot(o.x - x, o.z - z) > o.rc + 3)) return;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(PICK.r, 24, 16), pickMat); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.frustumCulled = false; roadGroup.add(mesh);
    ROAD.pickups.push({ x, y, z, mesh, taken: false, ph: rnd() * 6.28 });
  });
  ROAD.PICK = PICK;
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), gritty(new THREE.MeshStandardMaterial({ color: 0x8c8880, roughness: 0.95, flatShading: true }), { photo: SURF.rock, size: 5.5, bump: 1.8, mud: 0.3, world: true }), Math.max(1, rocks.length));
  rocks.forEach((r, i) => { q.setFromAxisAngle(WORLD_UP_V, r.ry); rockMesh.setMatrixAt(i, m4.compose(v3.set(r.x, r.y + r.sy * 0.25, r.z), q, sc3.set(r.sx, r.sy, r.sz))); });
  rockMesh.count = rocks.length; rockMesh.castShadow = true; rockMesh.receiveShadow = true; rockMesh.frustumCulled = false; roadGroup.add(rockMesh);
  const shedMat = gritty(new THREE.MeshStandardMaterial({ color: 0xb8a98a, roughness: 0.9 }), { photo: SURF.plank, size: 5, bump: 1.4, mud: 0.45, bare: 0.25, turn: true, world: true });
  const roofM = gritty(new THREE.MeshStandardMaterial({ color: 0x6a5f58, roughness: 0.8 }), { photo: SURF.tin, size: 3.6, bump: 1.4, rust: 0.85, world: true }), doorM = gritty(new THREE.MeshStandardMaterial({ color: 0x4a3f38, roughness: 0.8 }), { photo: SURF.plank, size: 3.4, bump: 1.4, mud: 0.5, turn: true, world: true });
  for (const b of sheds) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, 8, b.hz * 2), shedMat); body.position.set(b.x, b.y + 2, b.z); body.castShadow = body.receiveShadow = true; roadGroup.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2 + 1.6, 0.8, b.hz * 2 + 1.6), roofM); roof.position.set(b.x, b.y + 6.4, b.z); roof.castShadow = true; roadGroup.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 0.3), doorM); door.position.set(b.x, b.y + 0.5, b.z - b.hz - 0.1); roadGroup.add(door);
  }
  // poles every ~100 units down one side, wires between them, and a street light every quarter mile (about 575 units)
  const poleMat = gritty(new THREE.MeshStandardMaterial({ color: 0x7a5a3e, roughness: 0.95 }), { photo: SURF.plank, size: 3, bump: 1.2, mud: 0.3, turn: true, world: true }), metalMat = gritty(new THREE.MeshStandardMaterial({ color: 0x5c6168, roughness: 0.6, metalness: 0.4 }), { photo: SURF.paint, size: 2, wear: 0.4, rust: 0.6, world: true });
  const spans = [], lights = [];
  let nextLight = 300;
  for (let s = 40; s < ROAD.len - 30; s += 200) {          // poles 200 apart
    const p = roadAt(s), off = -11, x = p.x - p.tz * off, z = p.z + p.tx * off;
    if (nearPad(x, z, 25)) continue;
    const y = ground(x, z), isLight = s >= nextLight;
    if (isLight) nextLight += 575;
    spans.push({ x, z, y, nx: -p.tz, nz: p.tx, light: isLight, s });
  }
  const poleCount = spans.length;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.42, 40, 7), poleMat, Math.max(1, poleCount));
  const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 0.28, 0.28), poleMat, Math.max(1, poleCount));
  spans.forEach((p, i) => {
    poles.setMatrixAt(i, m4.compose(v3.set(p.x, p.y + 20, p.z), q.identity(), sc3.set(1, 1, 1)));
    q.setFromAxisAngle(WORLD_UP_V, Math.atan2(p.nz, p.nx) * -1);
    arms.setMatrixAt(i, m4.compose(v3.set(p.x, p.y + 38.3, p.z), q, sc3.set(1, 1, 1)));
  });
  poles.castShadow = true; poles.frustumCulled = false; arms.frustumCulled = false; roadGroup.add(poles); roadGroup.add(arms);
  const wp = [];
  for (let i = 0; i < spans.length - 1; i++) {
    const a = spans[i], b = spans[i + 1];
    if (Math.hypot(b.x - a.x, b.z - a.z) > 300) continue;
    for (const lateral of [-1.7, 0, 1.7]) {
      const ax = a.x + a.nx * lateral, az = a.z + a.nz * lateral, bx = b.x + b.nx * lateral, bz = b.z + b.nz * lateral, ay = a.y + 39, by = b.y + 39;
      let px = ax, py = ay, pz = az;
      for (let k = 1; k <= 14; k++) {
        const u = k / 14, x = ax + (bx - ax) * u, z = az + (bz - az) * u, y = ay + (by - ay) * u - 6 * (1 - (2 * u - 1) * (2 * u - 1));
        wp.push(px, py, pz, x, y, z); px = x; py = y; pz = z;
      }
    }
  }
  const wireGeo = new THREE.BufferGeometry(); wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  const wires = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x2c3036, transparent: true, opacity: 0.5 })); wires.frustumCulled = false; roadGroup.add(wires);
  // street lights: a taller steel pole with an arm reaching out over the road, an amber lamp and a cone of light that comes on in the dark
  const H = 84, LR = 38, coneMat = new THREE.ShaderMaterial({
    uniforms: { uI: roadLight, uColor: { value: new THREE.Color(1.0, 0.62, 0.18) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vA; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vA = clamp(-position.y / ' + H.toFixed(1) + ', 0.0, 1.0); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uI; varying vec3 vN; varying vec3 vV; varying float vA; void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = 0.62 * pow(f, 2.4) * pow(1.0 - vA, 1.3) * smoothstep(0.0, 0.06, vA) * uI; gl_FragColor = vec4(uColor, a); }'
  });
  const coneGeo = new THREE.ConeGeometry(LR, H, 28, 1, true); coneGeo.translate(0, -H / 2, 0);
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { uI: roadLight, uColor: { value: new THREE.Color(1.0, 0.62, 0.18) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uI; varying vec2 vP; void main() { float d = length(vP) / ' + LR.toFixed(1) + '; float a = pow(max(0.0, 1.0 - d), 1.6) * uI * 1.2; gl_FragColor = vec4(uColor, a); }'
  });
  const poolGeo = new THREE.CircleGeometry(LR, 32);
  for (const p of spans) {
    if (!p.light) continue;
    const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); roadGroup.add(g);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.6, H, 8), metalMat); pole.position.y = H / 2; pole.castShadow = true; g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 12), metalMat); arm.position.set(0, H - 0.4, 0); arm.rotation.y = Math.atan2(p.nx, p.nz); arm.position.x = -p.nx * 6; arm.position.z = -p.nz * 6; g.add(arm);
    const lx = -p.nx * 11.4, lz = -p.nz * 11.4;
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 1.5), metalMat); head.position.set(lx, H - 0.5, lz); head.rotation.y = arm.rotation.y; g.add(head);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 1.2), roadLensMat); lens.position.set(lx, H - 0.8, lz); lens.rotation.y = arm.rotation.y; g.add(lens);
    const cone = new THREE.Mesh(coneGeo, coneMat); cone.position.set(lx, H - 0.8, lz); cone.renderOrder = 4; g.add(cone);
    const gh = ground(p.x + lx, p.z + lz) - p.y;
    const pool = new THREE.Mesh(poolGeo, poolMat); pool.rotation.x = -Math.PI / 2; pool.position.set(lx, gh + 0.35, lz); pool.renderOrder = 4; g.add(pool);
  }
  // the river in the gap
  const gj = ROAD.jumps.find(j => j.type === 'gap'), gp = roadAt(gj.s);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(240, gj.flat + gj.ramp * 2), new THREE.MeshStandardMaterial({ color: 0x2f6f9f, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.85 }));
  water.rotation.order = 'YXZ'; water.rotation.set(-Math.PI / 2, Math.atan2(gp.tx, gp.tz), 0); water.position.set(gp.x, gp.h - 1.8, gp.z); roadGroup.add(water);
  // the bridge: a smooth level deck with girders down to the water, rails and piers
  {
    const len = gj.flat + gj.ramp * 2 + 2, bw = ROAD.halfW + 1, br = new THREE.Group();
    const ha = roadAt(gj.s - len / 2).h, hb = roadAt(gj.s + len / 2).h;       // the deck follows the road's own slope, so it meets the ground flush at both ends
    br.position.set(gp.x, (ha + hb) / 2, gp.z); br.rotation.order = 'YXZ'; br.rotation.set(-Math.atan2(hb - ha, len), Math.atan2(gp.tx, gp.tz), 0); roadGroup.add(br);
    const conc = gritty(new THREE.MeshStandardMaterial({ color: 0x85817b, roughness: 0.9 }), { photo: SURF.concrete, size: 5, mud: 0.4, world: true }), steel = gritty(new THREE.MeshStandardMaterial({ color: 0x666d76, roughness: 0.55, metalness: 0.5 }), { photo: SURF.paint, size: 2.6, wear: 0.4, rust: 0.7, world: true });
    const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; br.add(m); return m; };
    { const dk = box(bw * 2, 0.5, len, conc, 0, 0.03 - 0.25, 0); { const from = dk.material; dk.material = from.clone(); dk.material.onBeforeCompile = from.onBeforeCompile; dk.material.customProgramCacheKey = from.customProgramCacheKey; } dk.material.polygonOffset = true; dk.material.polygonOffsetFactor = -2; dk.material.polygonOffsetUnits = -2; }                                    // deck, its top just above the road surface
    for (const sd of [-1, 1]) {
      box(0.7, 5.2, len, conc, sd * (bw - 0.3), -2.5, 0);                              // side girders down toward the water
      box(0.22, 0.22, len, steel, sd * (bw - 0.3), 1.15, 0);                           // top rail
      for (let z = -len / 2 + 1; z <= len / 2 - 0.5; z += 4) box(0.2, 1.2, 0.2, steel, sd * (bw - 0.3), 0.6, z);   // rail posts
    }
    for (const z of [-len / 4, len / 4]) box(bw * 2 - 1.4, 3.8, 1.2, conc, 0, -2.2, z);   // piers
  }
  ROAD.scenery = { trees: trees.length, rocks: rocks.length, sheds: sheds.length, poles: poleCount, lights: spans.filter(p => p.light).length };
})();
function resetPickups() { for (const p of ROAD.pickups || []) { p.taken = false; p.mesh.visible = true; } }
function playPickup() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  [660, 990].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, now + i * 0.08); g.gain.linearRampToValueAtTime(0.25, now + i * 0.08 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.3); o.connect(g); g.connect(out); o.start(now + i * 0.08); o.stop(now + i * 0.08 + 0.32); });
}
function stepPickups() {
  if (!WAREHOUSE.active || !ROAD.pickups || !ROAD.pickups.length) return;
  const ps = player.state, t = performance.now() / 1000;
  for (const p of ROAD.pickups) {
    if (p.taken) continue;
    p.mesh.rotation.y = t * 1.6 + p.ph; p.mesh.position.y = p.y + Math.sin(t * 2 + p.ph) * 0.12;
    if (ps.crashed || player.health >= GUN.maxHealth) continue;
    const dx = ps.pos.x - p.x, dz = ps.pos.z - p.z, dy = ps.pos.y + 0.8 - p.y;
    if (dx * dx + dz * dz + dy * dy < ROAD.PICK.grab * ROAD.PICK.grab) {
      p.taken = true; p.mesh.visible = false;
      player.health = Math.min(GUN.maxHealth, player.health + ROAD.PICK.heal);
      playPickup(); dbgLog('Repair pickup: +' + ROAD.PICK.heal + ' hp (now ' + Math.ceil(player.health) + ')');
    }
  }
}
function updateRoadLights() {
  roadLight.value = smoothStepJS(10, -4, sky.elevation);
  const k = 0.35 + 0.65 * roadLight.value;
  roadLensMat.color.setRGB(1.0 * k, 0.7 * k, 0.28 * k);
}
// Pushes a bike out of the trees, rocks and sheds beside the road
function collideObstacles(s) {
  if (CAMP.collide) CAMP.collide(s);
  if (!WAREHOUSE.active) return;
  collideGiantTree(s);
  const x = s.pos.x, z = s.pos.z;
  const y0 = s.pos.y, y1 = s.pos.y + 1.8, R = 0.9;
  for (const o of ROAD_OBS) {
    if (y1 < o.y0 || y0 > o.y1) continue;
    if (o.r) {
      const dx = x - o.x, dz = z - o.z; if (Math.abs(dx) > o.r + 3 || Math.abs(dz) > o.r + 3) continue;
      const d = Math.hypot(dx, dz), lim = o.r + (o.tree ? 0.3 : R);
      if (d < lim && d > 1e-6) { const nx = dx / d, nz = dz / d; s.pos.x = o.x + nx * lim; s.pos.z = o.z + nz * lim; const vn = s.vel.x * nx + s.vel.z * nz; if (vn < 0) { s.vel.x -= vn * nx; s.vel.z -= vn * nz; } }
    } else {
      if (x < o.x0 - R || x > o.x1 + R || z < o.z0 - R || z > o.z1 + R) continue;
      const dL = x - (o.x0 - R), dR = (o.x1 + R) - x, dB = z - (o.z0 - R), dF = (o.z1 + R) - z, m = Math.min(dL, dR, dB, dF);
      if (m === dL) { s.pos.x = o.x0 - R; if (s.vel.x > 0) s.vel.x = 0; } else if (m === dR) { s.pos.x = o.x1 + R; if (s.vel.x < 0) s.vel.x = 0; }
      else if (m === dB) { s.pos.z = o.z0 - R; if (s.vel.z > 0) s.vel.z = 0; } else { s.pos.z = o.z1 + R; if (s.vel.z < 0) s.vel.z = 0; }
    }
  }
}
// The giant tree's one wall: the end of the top landing (the ramp edges and exit roads are open, so you can ride off and glide)
function collideGiantTree(s) {
  const dx = s.pos.x - GT.cx, dz = s.pos.z - GT.cz, rho = Math.hypot(dx, dz);
  if (rho > GT.reach || rho < 1) return;
  const out = GT.R + GT.Wr;
  if (rho >= GT.R - 2 && rho <= out + 2) {                                      // the very end of the spiral is a wall
    const phi = Math.atan2(dz, dx), ys = giantRampY(phi, s.pos.y, rho);
    if (ys > -1e8 && Math.abs(s.pos.y - ys) < 4 && GT.layerTh > GT.thEnd - 0.03) {
      const pe = GT.phi0 - GT.thEnd + 0.03, tx = Math.sin(pe), tz = -Math.cos(pe);
      s.pos.x = GT.cx + Math.cos(pe) * rho; s.pos.z = GT.cz + Math.sin(pe) * rho;
      const vt = s.vel.x * tx + s.vel.z * tz; if (vt > 0) { s.vel.x -= vt * tx; s.vel.z -= vt * tz; }
    }
  }
}
function obstacleAt(x, y, z, m) {
  if (CAMP.solidAt && CAMP.solidAt(x, y, z, m)) return true;
  if (!WAREHOUSE.active) return false;
  for (const o of ROAD_OBS) {
    if (y < o.y0 - m || y > o.y1 + m) continue;
    if (o.r) { if (Math.hypot(x - o.x, z - o.z) < o.r + m) return true; }
    else if (x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m) return true;
  }
  return false;
}

// Pushes a bike (or rider) out of the walls and stops it against them
function collideWarehouse(s) {
  if (!WAREHOUSE.active) return;
  for (const W of WAREHOUSES) {
    if (Math.abs(s.pos.x - W.x) > W.hx + 3 || Math.abs(s.pos.z - W.z) > W.hz + 3) continue;
    const R = 0.9, y0 = s.pos.y, y1 = s.pos.y + 1.8;
    for (const b of W.boxes) {
      if (y1 < b.y0 || y0 > b.y1) continue;
      const x = s.pos.x, z = s.pos.z;
      if (x < b.x0 - R || x > b.x1 + R || z < b.z0 - R || z > b.z1 + R) continue;
      const dL = x - (b.x0 - R), dR = (b.x1 + R) - x, dB = z - (b.z0 - R), dF = (b.z1 + R) - z;
      const m = Math.min(dL, dR, dB, dF);
      if (m === dL) { s.pos.x = b.x0 - R; if (s.vel.x > 0) s.vel.x = 0; }
      else if (m === dR) { s.pos.x = b.x1 + R; if (s.vel.x < 0) s.vel.x = 0; }
      else if (m === dB) { s.pos.z = b.z0 - R; if (s.vel.z > 0) s.vel.z = 0; }
      else { s.pos.z = b.z1 + R; if (s.vel.z < 0) s.vel.z = 0; }
    }
  }
}

// True if the segment (x0,y0,z0)->(x1,y1,z1) passes through a wall, column or crate; returns the fraction along it, or 2
function warehouseBoxAt(x, y, z, m) {
  if (!WAREHOUSE.active) return false;
  for (const W of WAREHOUSES) {
    if (Math.abs(x - W.x) > W.hx + 3 || Math.abs(z - W.z) > W.hz + 3) continue;
    for (const b of W.boxes) if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m && y > b.y0 - m && y < b.y1 + m) return true;
    // inside the roof itself (above the wall tops, below the roof surface): the gable ends and the underside
    if (x > W.x - W.hx && x < W.x + W.hx && z > W.z - W.hz && z < W.z + W.hz && y > W.floorY + W.wallH && y < warehouseRoofY(x, W) - 1.5) return true;
  }
  return false;
}

function warehouseSegmentHit(x0, y0, z0, x1, y1, z1) {
  let best = CAMP.segHit ? CAMP.segHit(x0, y0, z0, x1, y1, z1) : 2;
  if (!WAREHOUSE.active) return best;
  for (const W of WAREHOUSES) best = Math.min(best, warehouseSegmentHitOne(W, x0, y0, z0, x1, y1, z1));
  return best;
}
function warehouseSegmentHitOne(W, x0, y0, z0, x1, y1, z1) {
  if (Math.min(x0, x1) > W.x + W.hx + 1 || Math.max(x0, x1) < W.x - W.hx - 1 || Math.min(z0, z1) > W.z + W.hz + 1 || Math.max(z0, z1) < W.z - W.hz - 1) return 2;
  let best = 2;
  const d = [x1 - x0, y1 - y0, z1 - z0], o = [x0, y0, z0];
  for (const b of W.boxes) {
    const lo = [b.x0, b.y0, b.z0], hi = [b.x1, b.y1, b.z1];
    let tn = 0, tf = 1, ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) ok = false; continue; }
      let t1 = (lo[a] - o[a]) / d[a], t2 = (hi[a] - o[a]) / d[a];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tn = Math.max(tn, t1); tf = Math.min(tf, t2);
      if (tn > tf) ok = false;
    }
    if (ok && tn < best) best = tn;
  }
  // the sloped roof: the segment crosses it when its two ends are on opposite sides of the surface
  const inside = (x, z) => x >= W.x - W.hx - 0.8 && x <= W.x + W.hx + 0.8 && z >= W.z - W.hz - 1.2 && z <= W.z + W.hz + 0.8;
  if (inside(x0, z0) && inside(x1, z1)) {
    const d0 = y0 - warehouseRoofY(x0, W), d1 = y1 - warehouseRoofY(x1, W);
    if (d0 * d1 <= 0 && d0 !== d1) best = Math.min(best, d0 / (d0 - d1));
  }
  return best;
}

// ---- The ambush: come within 50 yards and a squad rides out of the door, hunting you
function resetWarehouse() {
  const W = WAREHOUSE;
  W.triggered = false; W.spawned = 0; W.spawnTimer = 0; W.phase = 'idle'; W.phaseTimer = 0; W.bossSpawned = false; W.ramCool = 0; W.chaser = null; W.chaserSpawned = false; W.chaserFreeAt = 0; W.gunTipAt = 0; W.bossWait = false; resetPickups();
  for (let i = aiRiders.length - 1; i >= 0; i--) if (aiRiders[i].ai.hostile) removeRiderAt(i);
}
function refreshWarehouse() {
  const was = WAREHOUSE.active;
  WAREHOUSE.active = currentLevel.id === 'big';
  warehouseGroup.visible = WAREHOUSE.active;
  roadGroup.visible = WAREHOUSE.active;
  if (was !== WAREHOUSE.active) for (const ring of terrainLevels) ring.invalidate();   // the concrete pad colours change with it
}
// The chaser: one extra, faster rider sent out of the first warehouse so that he is a little way behind you (inside gun range) when the narrator says you can look back.
// While you ride, the gap he is allowed shrinks steadily from where it was at the start to CHASER.gapAtLook at the 25% mark; after the tip he stays on you for a while, then rides like the others.
const CHASER = { ratio: 1.2, gapAtLook: 120, holdSec: 20, maxMph: 95, power: 1.9 };
const chaserLookS = () => ROAD.len * 0.25;
const chaserSpawnS = () => ((CHASER.ratio - 1) * chaserLookS() + CHASER.gapAtLook) / CHASER.ratio;       // where on the road you are when he leaves, if he gains a fifth on you
function spawnChaser(ps) {
  const W = WAREHOUSE;
  W.chaserSpawned = true;
  const r = addHostileRider(5);
  r.ai.chaser = true; r.ai.chaseWant = CHASER.gapAtLook; r.ai.chaseFF = 0; r.ai.chaseFree = false;
  r.setup.power *= CHASER.power; r.pwrBase = r.setup.power;
  W.chaser = r; W.chaseG0 = Math.hypot(ps.pos.x - W.x, ps.pos.z - W.z);
  dbgLog('CHASER sent out of warehouse 1 (player is ' + W.chaseG0.toFixed(0) + ' units ahead)');
}
function stepChaser(ms, ps) {
  const W = WAREHOUSE, ch = W.chaser, ai = ch.ai;
  if (ch.dead || ch.state.crashed || !aiRiders.includes(ch)) { if (!ai.chaseDownLogged) { ai.chaseDownLogged = true; dbgLog('Chaser is down'); } return; }
  // Not on you by 5/8 of the way up the road: a big boost, enough to close the whole gap in about 10 seconds (it ends when he is on you)
  if (!ai.chaseBoost && !ai.chaseBoosted && roadQuery(ps.pos.x, ps.pos.z) && ROADQ.s > ROAD.len * 5 / 8 && Math.hypot(ps.pos.x - ch.state.pos.x, ps.pos.z - ch.state.pos.z) > 40) {
    ai.chaseBoost = true; ai.chaseBoosted = true; ai.chaseBoostAt = ms.steps; ai.chaseFree = true; ch.setup.power *= 1.6; ch.pwrBase = ch.setup.power;
    dbgLog('Chaser boosted: ' + Math.hypot(ps.pos.x - ch.state.pos.x, ps.pos.z - ch.state.pos.z).toFixed(0) + ' units back at 5/8 of the road - closing in about 10 s');
  }
  if (ai.chaseBoost && Math.hypot(ps.pos.x - ch.state.pos.x, ps.pos.z - ch.state.pos.z) < 25) { ai.chaseBoost = false; dbgLog('Chaser has caught up'); }
  if (ai.chaseFree) return;
  if (W.chaserFreeAt && ms.steps >= W.chaserFreeAt) { ai.chaseFree = true; dbgLog('Chaser released: now attacks like the others'); return; }
  const s0 = chaserSpawnS(), s1 = chaserLookS();
  let f = 1;
  if (roadQuery(ps.pos.x, ps.pos.z)) f = clamp((ROADQ.s - s0) / (s1 - s0), 0, 1);
  else f = ai.chaseLastF || 0;
  ai.chaseLastF = f;
  ai.chaseWant = W.chaseG0 + (CHASER.gapAtLook - W.chaseG0) * f;
  ai.chaseFF = f < 1 ? Math.max(0, (W.chaseG0 - CHASER.gapAtLook) / (s1 - s0)) : 0;      // closing speed needed, as a share of yours
}
// Five seconds after the Commander appears: 'you're gonna need some machine guns'. Two forward guns and one rear gun, all the lightest round (the 9mm).
function upgradeMachineGuns() {
  player.gunOn = [true, true, true]; player.gunLink = true;
  [gun1Check, gun2Check, gun3Check].forEach(c => { c.checked = true; });
  gunLinkCheck.checked = true;
  for (let gi = 0; gi < 3; gi++) { player.gunCal[gi] = CALIBERS.mm9; document.getElementById('bs-cal' + (gi + 1)).value = 'mm9'; }
  updateAmmoHud();
}
// After the Commander takes off: as soon as you face him (within about 8 degrees) your own glider opens by itself. Then the
// narrator says how to glide, and a few seconds later how to change the camera.
function stepAutoGlide(ms) {
  const b = ms.autoGlideBoss; if (!b || ms.autoGlideDone || ms.done) return;
  const ps = player.state;
  if (b.dead || b.state.crashed || !b.ai || b.ai.mode !== 'glide' || !aiRiders.includes(b)) { ms.autoGlideBoss = null; return; }      // landed or dead: nothing to chase in the air
  if (!b.glider.on || ps.crashed || game.paused) return;
  if (!player.glider.on) {
    const bearing = Math.atan2(b.state.pos.x - ps.pos.x, b.state.pos.z - ps.pos.z);
    if (Math.abs(wrapAngle(bearing - ps.yaw)) > 8 * Math.PI / 180) return;
    toggleGlider(player);
    if (!player.glider.on) return;
    dbgLog('Player glider opened automatically: facing the Commander');
  }
  ms.autoGlideDone = true;
  const key = actionLabel('glider'), kv = actionLabel('view'), kc = actionLabel('camDist');
  const live = () => game.mission === ms && !ms.done && !game.paused;
  speakLine('Press ' + key + ' to glide', 'Press ' + key + ' to glide.', () => setTimeout(() => {
    if (live()) speakLine('Press ' + kv + ' for first person, and ' + kc + ' for third', 'Press ' + kv + ' for first person, and ' + kc + ' for third.');
  }, 4000));
}
function stepWarehouse() {
  const W = WAREHOUSE;
  if (!W.active) return;
  const ps = player.state;
  const ms = game.mission && game.mission.m.clan ? game.mission : null;      // the clan only exists in the mission that has one: never in free ride or other missions
  if (!ms) return;
  if (ms.done) return;                            // the mission is already won (even if you chose Keep Playing): none of its triggers, spawns or tips run any more
  if (ms && !ms.done) {
    ms.steps++;
    if (W.spawned >= W.enemyCount && !aiRiders.some(r => r.ai.hostile && !r.state.crashed) && !(W.phase === 'flee' && !W.bossSpawned)) missionSuccess();   // (the boss fight always comes first)
  }
  if (ms && !ms.done && !ms.lookTip && ps && !ps.crashed && roadQuery(ps.pos.x, ps.pos.z) && ROADQ.s > ROAD.len * 0.25) {      // a quarter of the way up the road: a couple of tips, with the keys read from your bindings
    ms.lookTip = true;
    dbgLog('TIP: look behind (25% of the road)' + (W.chaser && !W.chaser.dead ? ' - chaser is ' + Math.hypot(W.chaser.state.pos.x - ps.pos.x, W.chaser.state.pos.z - ps.pos.z).toFixed(0) + ' units away' : ' - no chaser'));
    if (W.chaser && !W.chaserFreeAt) W.chaserFreeAt = ms.steps + stepsFor(CHASER.holdSec * 60);
    const kb = actionLabel('behind'), kv = actionLabel('view'), kc = actionLabel('camDist');
    const live = () => game.mission === ms && !ms.done && !game.paused;
    speakLine((lookToggleMode ? 'Press ' : 'Hold ') + kb + ' to look behind you sugar.', (lookToggleMode ? 'Press ' : 'Hold ') + kb.replace('-', ' ') + ' to look behind you, sugar.', () => setTimeout(() => {
      if (!live()) return;
      speakLine('You can shoot looking back too', 'You can shoot looking back too.', () => setTimeout(() => {
        if (!live() || !ps || ps.crashed || !roadQuery(ps.pos.x, ps.pos.z)) return;
        const myS = ROADQ.s;                                                                   // is anyone still somewhere behind you on the road?
        const behind = aiRiders.some(r => r.ai.hostile && !r.state.crashed && !r.dead && roadQuery(r.state.pos.x, r.state.pos.z) && ROADQ.s < myS - 15);
        if (behind) speakLine("I think there's one guy left behind you", "I think there's one guy left behind you.");
      }, 6500));
    }, 1000));
  }
  if (!W.triggered && ms && ps && !ps.crashed && warehouseBodyDist(ps.pos.x, ps.pos.z) <= W.triggerDist) {
    W.triggered = true; W.spawnTimer = 0; W.phase = 'attack'; W.phaseTimer = -1;
    dbgLog('TRIGGER: player within ' + W.triggerDist + ' units of warehouse 1 - squad released');
    if (ms && !ms.alerted) { ms.alerted = true; speakLine("Oh no! It's the Cat Slash Clan! Get em!"); }      // the narrator spots them as they ride out
  }
  if (W.triggered && !W.chaserSpawned && ps && !ps.crashed && roadQuery(ps.pos.x, ps.pos.z) && ROADQ.s > chaserSpawnS()) spawnChaser(ps);
  if (W.chaser) stepChaser(ms, ps);
  stepAutoGlide(ms);
  if (W.gunTipAt && ms.steps >= W.gunTipAt && !ms.done) { W.gunTipAt = 0; speakLine("Here, you're gonna need some machine guns"); upgradeMachineGuns(); dbgLog('Player bike upgraded: 2 front + 1 rear machine guns (9mm)'); }
  if (W.triggered && W.spawned < W.enemyCount && --W.spawnTimer <= 0) {
    addHostileRider(W.spawned);
    W.spawned++; dbgLog('Rider ' + W.spawned + ' of ' + W.enemyCount + ' out of the door');
    W.spawnTimer = stepsFor(80);   // one every ~1.3 s so they pour out of the door in a line
  }
  if (W.phase === 'attack' && W.spawned >= W.enemyCount) {
    if (W.phaseTimer < 0) { W.phaseTimer = stepsFor(5 + Math.random() * 5); dbgLog('All ' + W.enemyCount + ' out - they attack for ' + (W.phaseTimer / 144).toFixed(1) + ' s'); }        // once they are all out they attack for 5 to 10 seconds
    else if (--W.phaseTimer <= 0) {
      W.phase = 'flee'; dbgLog('PHASE: flee - the squad runs for warehouse 2');
      for (const r of aiRiders) if (r.ai.hostile && !r.ai.chaser && !r.state.crashed) { r.ai.mode = 'flee'; r.ai.target = { x: WAREHOUSE2.x, z: WAREHOUSE2.z - WAREHOUSE2.hz - 40 }; r.ai.fleeAt = 0; }
      if (ms && !ms.fled) { ms.fled = true; speakLine('Stop them, before they get away with our goods!', undefined, () => setTimeout(() => {
        if (game.mission === ms && !ms.done && !game.paused) speakLine('You can melee with ' + meleeLabel(), 'You can melee with ' + meleeLabel() + '.', () => setTimeout(() => {
          if (game.mission === ms && !ms.done && !game.paused) speakLine('You can mash melee for a high attack speed', 'You can mash melee for a high attack speed.');
        }, 1200));
      }, 2500)); }
    }
  }
  if (W.phase === 'flee') {                       // the squad stays together: whoever has fallen behind the leader gets more power and speed to catch up
    const fl = aiRiders.filter(r => r.ai.hostile && !r.ai.boss && !r.ai.chaser && r.ai.mode === 'flee' && !r.state.crashed && !r.dead);
    let lead = -1; const prog = fl.map(r => { if (roadQuery(r.state.pos.x, r.state.pos.z)) { lead = Math.max(lead, ROADQ.s); return ROADQ.s; } return -1; });
    fl.forEach((r, i) => { const lag = prog[i] >= 0 ? lead - prog[i] : 0; r.catchup = 1 + clamp((lag - 120) / 600, 0, 0.6); if (r.pwrBase) r.setup.power = r.pwrBase * (r.boosted ? 1.5 : 1) * r.catchup; });
  }
  if (W.phase === 'flee' && !W.bossSpawned && ps) {       // one rider left racing for the warehouse: 50% more power
    const left = aiRiders.filter(r => r.ai.hostile && !r.ai.boss && !r.ai.chaser && !r.state.crashed && !r.dead);
    if (left.length === 1 && left[0].ai.mode === 'flee') {
      const last = left[0];
      if (!last.boosted) { last.boosted = true; dbgLog('Last squad rider gets +50% power'); }
    } else if (left.length === 0 && !W.bossWait && !aiRiders.some(r => r.ai.hostile && !r.ai.boss && !r.state.crashed && !r.dead)) {      // every rider is down before anyone got there: the Commander waits until you are near his warehouse
      W.bossWait = true; dbgLog('All riders down before the warehouse - the Commander waits for you to get within 300 units');
      speakLine('Great job, sugar. Now get to that warehouse at the end of the road!');
    }
  }
  if (ms && !ms.done && W.bossWait && !W.bossSpawned && ps && !ps.crashed && warehouseBodyDist(ps.pos.x, ps.pos.z, WAREHOUSE2) <= 300) {
    W.bossSpawned = true; addBoss(); W.gunTipAt = ms.steps + stepsFor(300); dbgLog('BOSS spawned (you are within 300 units of warehouse 2)'); speakLine('Oh shit! It\'s the Cat Slash Commander!!');
  }
  if (ms && !ms.done && W.bossSpawned && !ms.bossDownTip) {      // the Commander is down but a rider is still out there
    const boss = aiRiders.find(r => r.ai.boss);
    if (!boss || boss.dead || boss.state.crashed) {
      ms.bossDownTip = true; dbgLog('Boss is down');
      if (aiRiders.some(r => r.ai.hostile && !r.ai.boss && !r.state.crashed && !r.dead)) { game.enemyBars = true; dbgLog('Enemy health bars switched on'); speakLine('Nice work! Now get that last rider!'); }
    }
  }
  if (ms && W.bossSpawned) {                      // a glider ram: both fall out of the sky
    const b = aiRiders.find(r => r.ai.boss && r.glider.on && !r.state.crashed && !r.dead);
    if (b && player.glider.on && !ps.crashed && !(W.ramCool > 0)) {
      const bp = b.state.pos, dx = bp.x - ps.pos.x, dz = bp.z - ps.pos.z, dy = bp.y - ps.pos.y;
      if (Math.hypot(dx, dz) < 3 + 3.5 * 1.4 && Math.abs(dy) < 3 + 3.5) {
        W.ramCool = stepsFor(120); dbgLog('Glider ram: both riders take 3 hp');
        spawnPuffs((bp.x + ps.pos.x) / 2, (bp.y + ps.pos.y) / 2, (bp.z + ps.pos.z) / 2, 14, 'blast');
        playWreckBoom(ps.pos.x, ps.pos.y, ps.pos.z);
        b.glider.on = false; b.gliderDeploy = 0;
        tumbleRecover(player, 3);                                  // you both come down hard, 3 hp each
        damageRider(b, player, 3, bp.x, bp.y, bp.z);
      }
    }
    if (W.ramCool > 0) W.ramCool--;
  }
  if (W.phase === 'flee') {                       // anyone who gets within 200 m of the second warehouse turns on you again
    for (const r of aiRiders) {
      if (!r.ai.hostile || r.ai.mode !== 'flee' || r.state.crashed) continue;
      if (warehouseBodyDist(r.state.pos.x, r.state.pos.z, WAREHOUSE2) <= WAREHOUSE2.arriveDist) {
        r.ai.mode = 'attack'; r.ai.breakTimer = 0;
        if (!W.bossSpawned) { W.bossSpawned = true; addBoss(); W.gunTipAt = ms.steps + stepsFor(300); dbgLog('BOSS spawned (a rider reached warehouse 2)'); speakLine('Oh shit! It\'s the Cat Slash Commander!!'); }   // somebody made it to the second warehouse
      }
    }
  }
}

let selectedLevel = LEVELS[1];
(() => { const saved = LEVELS.find(l => l.id === loadSetting('level', 'big')); if (saved && !saved.locked) selectedLevel = saved; })();

function playLevel(level, keepLook) {
  if (CAMP.leave) CAMP.leave();                                           // whatever the last story mission left standing is cleared away
  defaultCamera(); setModeFov('free', 50);
  game.mission = null; spawnOverride = null;
  if (!keepLook) setBikeColor(player.model, 'orange');
  selectedLevel = level;
  saveSetting('level', level.id);
  if (currentLevel !== level) loadLevel(level);
  else { resetPlayer(); resetWarehouse(); for (const rider of aiRiders) if (isFreeRider(rider)) respawnAiRider(rider); }
  camera.clearViewOffset();
  applyFov();                       // the title's film-style lens goes back to the player's field of view
  setPaused(false);
}

// "Just Ride": a random level and rider look every time, on the 125 with three 9mm Full-Auto guns. Nothing here is saved, so your own Bike Setup comes back next launch.
const pickRandom = arr => arr[Math.floor(Math.random() * arr.length)];
function startJustRide(level) {
  defaultCamera(); setModeFov('free', 50);
  level = level || pickRandom(LEVELS.filter(l => !l.locked));
  const bikeId = 'b125';                                   // Just Ride always starts on the 125
  for (const k in bikeChecks) bikeChecks[k].checked = k === bikeId;
  player.bike = BIKES[bikeId];
  setBikeDefaultGear(bikeId);
  const mask = [true, true, true];                         // ...with all three guns on
  player.gunOn = mask;
  [gun1Check, gun2Check, gun3Check].forEach((c, i) => { c.checked = mask[i]; });
  for (let gi = 0; gi < 3; gi++) {
    const id = loadSetting('cal' + gi, '') === 'rocket' ? 'rocket' : 'mm9';     // 9mm Full-Auto, unless you set that hard point to rockets in Bike Setup
    player.gunCal[gi] = CALIBERS[id];
    document.getElementById('bs-cal' + (gi + 1)).value = id;
  }
  const jc = pickRandom(JACKET_COLORS), jl = pickRandom(JACKET_LOGOS.map(l => l.id).concat('none'));
  setJacketColor(player, jc.id); document.getElementById('bs-jacket').value = jc.id;
  setJacketLogo(player, jl); document.getElementById('bs-logo').value = jl;
  aiSlider.value = level.id === 'wavy' ? 3 : 0;
  aiSlider.dispatchEvent(new Event('input'));
  playLevel(level, true);
  setBikeColor(player.model, pickRandom(BIKE_COLORS).id);
  if (CAMP.fitJets) CAMP.fitJets(player, 2);                 // free ride comes with a pair of Fuse's jets
}

// A top-down, shaded map of a level for its tile (drawn once, from the level's real height function)
function renderLevelPreview(level) {
  if (level.previewCanvas) return level.previewCanvas;
  const W = 220, H = 165;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const c2 = canvas.getContext('2d');
  if (level.locked) {
    c2.fillStyle = '#2a3038'; c2.fillRect(0, 0, W, H);
    c2.strokeStyle = 'rgba(255,255,255,0.06)'; c2.lineWidth = 8;
    for (let i = -H; i < W; i += 22) { c2.beginPath(); c2.moveTo(i, H); c2.lineTo(i + H, 0); c2.stroke(); }
    level.previewCanvas = canvas;
    return canvas;
  }
  const pv = level.preview;
  const gx = pv.w / W, gz = pv.h / H;
  const hs = new Float32Array((W + 2) * (H + 2));
  for (let r = -1; r <= H; r++) {
    for (let c = -1; c <= W; c++) {
      hs[(r + 1) * (W + 2) + (c + 1)] = level.height(pv.cx + ((c + 0.5) / W - 0.5) * pv.w, pv.cz + (0.5 - (r + 0.5) / H) * pv.h);
    }
  }
  const img = c2.createImageData(W, H);
  const lx = -0.55, ly = 0.75, lz = 0.35;                         // light from the upper left of the map
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const i = (r + 1) * (W + 2) + (c + 1);
      const sx = (hs[i + 1] - hs[i - 1]) / (2 * gx) * pv.relief;
      const sz = (hs[i - (W + 2)] - hs[i + (W + 2)]) / (2 * gz) * pv.relief;   // rows run toward -z, so up the map is +z
      const inv = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
      const lit = Math.max(0, (-sx * lx + ly - sz * lz) * inv);
      const shade = Math.min(1.25, 0.42 + 0.78 * lit);
      const x = pv.cx + ((c + 0.5) / W - 0.5) * pv.w, z = pv.cz + (0.5 - (r + 0.5) / H) * pv.h;
      const col = getTerrainColor(hs[i], x, z, 0, level.palette);
      const o = (r * W + c) * 4;
      img.data[o] = Math.min(255, col.r * 255 * shade);
      img.data[o + 1] = Math.min(255, col.g * 255 * shade);
      img.data[o + 2] = Math.min(255, col.b * 255 * shade);
      img.data[o + 3] = 255;
    }
  }
  c2.putImageData(img, 0, 0);
  // Where you start
  const sx0 = ((0 - pv.cx) / pv.w + 0.5) * W, sy0 = (0.5 - (0 - pv.cz) / pv.h) * H;
  if (sx0 > 0 && sx0 < W && sy0 > 0 && sy0 < H) {
    c2.fillStyle = '#ff6b35'; c2.strokeStyle = '#fff'; c2.lineWidth = 2;
    c2.beginPath(); c2.arc(sx0, sy0, 5, 0, 7); c2.fill(); c2.stroke();
  }
  level.previewCanvas = canvas;
  return canvas;
}

let levelCursor = 0;
function buildLevelTiles() {
  levelGridEl.innerHTML = '';
  levelCursor = Math.max(0, LEVELS.indexOf(selectedLevel));
  LEVELS.forEach(level => {
    const tile = document.createElement('div');
    tile.className = 'level-tile' + (level.locked ? ' locked' : '') + (level === LEVELS[levelCursor] ? ' selected' : '');
    const view = document.createElement('canvas');
    view.width = 220; view.height = 165;
    view.getContext('2d').drawImage(renderLevelPreview(level), 0, 0);
    const label = document.createElement('div');
    label.className = 'level-name';
    label.innerHTML = '<b>' + level.name + '</b>' + (level.locked ? '' : '<span>' + level.blurb + '</span>');
    tile.appendChild(view);
    tile.appendChild(label);
    if (!level.locked) {
      tile.addEventListener('click', () => { if (game.quit) startJustRide(level); else playLevel(level); });   // picking a level drops you straight into it
    }
    levelGridEl.appendChild(tile);
  });
}

function moveLevelCursor(d) {
  levelCursor = clamp(levelCursor + d, 0, LEVELS.length - 1);
  [...levelGridEl.children].forEach((t, i) => t.classList.toggle('selected', i === levelCursor));
}
window.addEventListener('keydown', e => {
  if (!game.levelSelect || game.page || game.capture) return;
  const cols = (getComputedStyle(levelGridEl).gridTemplateColumns || '').split(' ').length || 2;
  const lv = LEVELS[levelCursor];
  if (e.code === 'ArrowLeft') moveLevelCursor(-1);
  else if (e.code === 'ArrowRight') moveLevelCursor(1);
  else if (e.code === 'ArrowUp') moveLevelCursor(-cols);
  else if (e.code === 'ArrowDown') moveLevelCursor(cols);
  else if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) { if (!lv.locked) { if (game.quit) startJustRide(lv); else playLevel(lv); } }
  else return;
  e.preventDefault(); e.stopPropagation();
}, true);

function showLevelSelect(show) {
  game.levelSelect = show;
  if (show) buildLevelTiles();
  setPaused(true);
}

// ---- Mission select (Singleplayer): the same layout as the level select; every mission is grayed out for now
const MISSIONS = [
  { name: 'Mission 1: The Big Break', blurb: 'Take out the whole warehouse clan on Big Hills', level: 'big', ready: true, noGlider: true, clan: true },   // clan: the warehouse riders, the boss and every tip along the road belong to this mission only
  { name: 'Mission 2: Cat Slash Country', blurb: 'Start on the summit of the big mountain', level: 'big', ready: true, summit: true },
  { name: 'Mission 3: ???', blurb: 'Coming soon', level: null },
  { name: 'Mission 4: ???', blurb: 'Coming soon', level: null },
];
function buildMissionTiles() {
  missionGridEl.innerHTML = '';
  for (const m of MISSIONS) {
    const lvl = LEVELS.find(l => l.id === m.level);
    const tile = document.createElement('div');
    tile.className = 'level-tile mission' + (m.ready ? '' : ' locked');
    const view = document.createElement('canvas');
    view.width = 220; view.height = 165;
    view.getContext('2d').drawImage(renderLevelPreview(lvl || LEVELS[LEVELS.length - 1]), 0, 0);
    const label = document.createElement('div');
    label.className = 'level-name';
    label.innerHTML = '<b>' + m.name + '</b><span>' + m.blurb + '</span>';
    tile.appendChild(view); tile.appendChild(label);
    if (!m.ready) { const soon = document.createElement('div'); soon.className = 'soon'; soon.textContent = 'LOCKED'; tile.appendChild(soon); }
    else tile.addEventListener('click', () => openWorkshop(m));
    missionGridEl.appendChild(tile);
  }
}
// Debug mode (Settings > Game): the Bike Setup page stays available during missions
{
  const box = document.getElementById('st-debug');
  game.debug = false; box.checked = false;                      // debug mode always starts off; it is not remembered between launches
  box.addEventListener('change', e => { game.debug = e.target.checked; document.body.classList.toggle('debug-on', game.debug); if (game.debug) renderDbg(); setPaused(game.paused); e.target.blur(); });
}
// A mission runs on its level with your own Bike Setup; the clock counts only while the game is running
function startMission(m) {
  defaultCamera();
  playLevel(LEVELS.find(l => l.id === m.level), true);
  setModeFov(m.clan ? 'm1' : 'mission', m.fov || 40);                            // missions start on the narrower lens
  game.mission = { m, steps: 0, done: false };
  while (fxRings.length) { const f = fxRings.pop(); const o = f.flash || f.mesh; scene.remove(o); }   // leftover crash effects from a previous run
  if (m.summit) { spawnOverride = findSummit(); resetPlayer(); }      // mission 2 starts on top of the mountain
  resetMissionGuns();
  dbgLines.length = 0; renderDbg(); dbgLog('Mission started');
  setDayTime(m.time || 15 / 24); applySky(); syncTimeControls();      // missions start at 3 PM unless the story says otherwise
  if (CAMP.begin) CAMP.begin(game.mission);
  document.body.classList.toggle('hide-tuning', !game.debug);
}
function formatMissionTime(steps) {
  const t = steps * FIXED_STEP, mins = Math.floor(t / 60), sec = t - mins * 60;
  return mins + ':' + (sec < 10 ? '0' : '') + sec.toFixed(1);
}
// Mission success: a brass fanfare, and about halfway through it a rolled victory chord with a cymbal crash joins in
function playSuccessSound() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, out = getAudioOut(ctx).master, t0 = ctx.currentTime + 0.05;
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);
  const note = (t, n, dur, o) => {
    const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.cut;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol, t + 0.01); g.gain.setValueAtTime(o.vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g); g.connect(out);
    o.waves.forEach((w, i) => { const os = ctx.createOscillator(); os.type = w; os.frequency.value = hz(n) * (1 + (i - 0.5) * o.detune); os.connect(f); os.start(t); os.stop(t + dur + 0.05); });
  };
  const brass = { waves: ['sawtooth', 'square'], detune: 0.006, vol: 0.08, cut: 2800 };
  [[0, 0.15, [60, 67, 72]], [0.18, 0.15, [62, 69, 74]], [0.36, 0.15, [64, 71, 76]], [0.56, 1.4, [67, 72, 76, 79]]].forEach(([dt, d, ns]) => ns.forEach(n => note(t0 + dt, n, d, brass)));
  const t1 = t0 + 1.0;                                                                         // F joins halfway through the fanfare
  [48, 55, 60, 64, 67, 72].forEach((n, i) => note(t1 + i * 0.07, n, 2.2, { waves: ['sawtooth', 'triangle'], detune: 0.008, vol: 0.09, cut: 3000 }));
  const t = t1 + 0.4, dur = 1.8, len = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2; bp.frequency.setValueAtTime(9000, t); bp.frequency.exponentialRampToValueAtTime(5000, t + dur);
  const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.22, t + dur * 0.9); ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp); bp.connect(ng); ng.connect(out); src.start(t);
}
function missionSuccess() {
  const ms = game.mission; ms.done = true; if (CAMP.onSuccess) CAMP.onSuccess(ms); dbgLog('MISSION SUCCESS');
  const mi = MISSIONS.indexOf(ms.m);
  if (ms.m.noGlider) profile.glider = true;
  if (ms.m.clan) profile.mg = true;                                            // the Commander's machine guns stay on your bike                                     // the hang glider is yours from now on
  if (profile.name && mi + 1 > profile.progress) { profile.progress = mi + 1; }
  saveProfile();
  document.getElementById('mission-time').textContent = formatMissionTime(ms.steps);
  game.missionDone = true;
  setPaused(true);
  playSuccessSound();
}
document.getElementById('mission-replay-btn').addEventListener('click', e => { e.target.blur(); const m = game.mission.m; startMission(m); });
document.getElementById('mission-fail-restart').addEventListener('click', e => { e.target.blur(); const m = game.mission && game.mission.m; if (m) startMission(m); });
document.getElementById('mission-fail-quit').addEventListener('click', e => { e.target.blur(); quitToMenu(); });
// Keep Playing: close the end screen and let the level run on. The win was saved the moment it happened; nothing after that counts for any mission or equipment progress
document.getElementById('mission-keep-btn').addEventListener('click', e => { e.target.blur(); if (game.mission) game.mission.keepPlaying = true; setPaused(false); });
document.getElementById('mission-setup-btn').addEventListener('click', e => { e.target.blur(); quitToMenu(); openWorkshop(); });      // Continue: back to Bike Setup with the next mission already selected and anything you unlocked

function showMissionSelect(show) {
  game.missionSelect = show;
  if (show) buildMissionTiles();
  setPaused(true);
}

justRideBtn.addEventListener('click', () => { justRideBtn.blur(); startJustRide(); });
singleBtn.addEventListener('click', () => { singleBtn.blur(); openWorkshop(); });
settingsBtn.addEventListener('click', () => { settingsBtn.blur(); showHub(true); });
levelBackBtn.addEventListener('click', () => { levelBackBtn.blur(); showLevelSelect(false); });
missionBackBtn.addEventListener('click', () => { missionBackBtn.blur(); showMissionSelect(false); });

// ---- Title screen: pixel logo, keyboard menu, slow cinematic camera over the real game world -------------------
const TITLE_LOGO_ROWS = [
  '........######....#######...............................................#####....######..............................................................',
  '.......#######...#######...................####........................######....#####................................####...........................',
  '.......#######...#######..................#####........................#####....######...............................#####...........................',
  '......########..########..................####.........................#####....#####................................#####...........................',
  '......#######...#######.....########...##########...########..........######....#####..#####..#####...####..#####..#########....########....####..###',
  '.....########..########....##########..##########..##########.........#####....######..#####..#####..#####.######.##########...##########..##########',
  '.....########..########..############..#########..###########.........##############..#####...#####..############.#########..############..#########.',
  '....#########.#########.######..#####..######....#####..######.......###############..#####..#####..#############..######...#####...#####.##########.',
  '....#########.########..#####...#####..#####....#####...######.......###############..#####..#####..######..#####..#####....#####..######.#######.#..',
  '....####.###.###.#####.######...#####..#####....#####...#####........##############..#####...#####..#####..#####...#####...#####..######..######.....',
  '...#####.#######.#####.#####....#####..#####...#####....#####.......######...######..#####..#####..######..#####..#####....############..######......',
  '...#####.######.#####..#####...######.#####....#####...######.......#####....#####..######..#####..#####..######..#####...###########....#####.......',
  '..#####.#######.#####.######...#####..#####...######...#####.......######....#####..#####..######..#####..#####..#####....#######........#####.......',
  '..#####.######..#####.#####...######..#####...######..######.......#####....######..#####.######..#####...#####..#####....#####.........#####........',
  '.#####..######.#####..#############..########.#############........#####....#####..#############..#####..######..#######..###########...#####........',
  '.#####..#####..#####..############...########..###########........######....#####..############..######..#####...########.###########..######........',
  '######.........#####...##########.....#######..##########.........#####....######..############..#####...#####...########..##########..#####.........',
  '.####..........####.....#######........#####....#######.............................####...###...#####...####.....#####.....#######....#####.........'
];
(function drawTitleLogo() {
  const cv = document.getElementById('title-logo');
  const rowsN = TITLE_LOGO_ROWS.length, colsN = TITLE_LOGO_ROWS[0].length, pad = 3;
  cv.width = colsN + pad * 2 + 2; cv.height = rowsN + pad * 2 + 2;
  const c = cv.getContext('2d');
  const on = (x, y) => x >= 0 && y >= 0 && x < colsN && y < rowsN && TITLE_LOGO_ROWS[y][x] === '#';
  const ox = pad, oy = pad;
  for (let y = -2; y < rowsN + 2; y++) for (let x = -2; x < colsN + 2; x++) {
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (on(x + dx, y + dy)) { near = true; break; }
    if (near) { c.fillStyle = '#0a0430'; c.fillRect(x + ox, y + oy, 1, 1); }                // dark outline
  }
  for (let y = 0; y < rowsN; y++) for (let x = 0; x < colsN; x++) if (on(x, y)) { c.fillStyle = '#5a1fc0'; c.fillRect(x + ox + 1, y + oy + 1, 1, 1); }   // purple drop shadow
  for (let y = 0; y < rowsN; y++) for (let x = 0; x < colsN; x++) {
    if (!on(x, y)) continue;
    const t = y / (rowsN - 1);
    c.fillStyle = t < 0.18 ? '#ffffff' : t < 0.5 ? '#96fff5' : t < 0.56 ? '#ff78be' : '#ff2d8c';
    c.fillRect(x + ox, y + oy, 1, 1);
  }
})();

const titleButtons = [...document.querySelectorAll('#title-buttons .tbtn')];
let titleIdx = 0;
function setTitleIdx(i) { titleIdx = (i + titleButtons.length) % titleButtons.length; titleButtons.forEach((b, k) => b.classList.toggle('active', k === titleIdx)); }
titleButtons.forEach((b, k) => b.addEventListener('mouseenter', () => setTitleIdx(k)));
setTitleIdx(0);
const titleShowing = () => game.quit && game.paused && !game.workshop && !game.page && !game.hub && !game.levelSelect && !game.missionSelect;
window.addEventListener('keydown', e => {
  if (!titleShowing() || game.capture) return;
  if (e.code === 'ArrowDown' || e.code === 'KeyS') { setTitleIdx(titleIdx + 1); e.preventDefault(); }
  else if (e.code === 'ArrowUp' || e.code === 'KeyW') { setTitleIdx(titleIdx - 1); e.preventDefault(); }
  else if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) { titleButtons[titleIdx].click(); e.preventDefault(); }
});

// The camera drifts around the parked bike in a few different shots, cutting with a quick fade
const titleCam = { shot: -1, t0: 0 };
const TITLE_SHOTS = [
  { len: 13, fov: 42 },   // slow orbit around the bike
  { len: 11, fov: 34 },   // low, pushing along the ground toward the mountains
  { len: 12, fov: 50 },   // high side pan
];
function updateTitleCamera(now) {
  const secs = now / 1000;
  const total = TITLE_SHOTS.reduce((a, b) => a + b.len, 0);
  let tt = secs % total, k = 0;
  while (tt >= TITLE_SHOTS[k].len) { tt -= TITLE_SHOTS[k].len; k++; }
  if (k !== titleCam.shot) {
    titleCam.shot = k; titleCam.t0 = secs;
    titleFadeEl.style.opacity = 1; setTimeout(() => { titleFadeEl.style.opacity = 0; }, 120);
  }
  const p = player.state.pos, u = tt / TITLE_SHOTS[k].len, yaw = player.state.yaw;
  const gy = getTerrainHeight(p.x, p.z);
  let cx, cy, cz, lx, ly, lz;
  if (k === 0) {                                   // orbit
    const a = Math.PI + Math.sin(secs * 0.17) * 1.0, r = 13 - u * 2;         // swings behind the bike, so the mountains stay in view
    cx = p.x + Math.sin(a) * r; cz = p.z + Math.cos(a) * r; cy = gy + 2.0 + u * 0.9;
    lx = p.x; ly = gy + 1.3; lz = p.z;
  } else if (k === 1) {                            // low track toward the mountains
    cx = p.x - 3.2 + u * 1.4; cz = p.z - 11 + u * 3.5; cy = gy + 0.9;
    lx = p.x + 0.4; ly = gy + 1.8 + u * 3.5; lz = p.z + 260;
  } else {                                         // high side pan
    cx = p.x + 16; cz = p.z - 9 + u * 18; cy = gy + 5.5 - u * 2.5;
    lx = p.x; ly = gy + 1.2; lz = p.z + (u - 0.5) * 3;
  }
  camera.position.set(cx, Math.max(cy, getTerrainHeight(cx, cz) + 0.6), cz);
  camera.lookAt(lx, ly, lz);
  const fov = TITLE_SHOTS[k].fov;
  camera.fov = fov;
  camera.setViewOffset(window.innerWidth, window.innerHeight, window.innerWidth * 0.22, 0, window.innerWidth, window.innerHeight);   // shifts the picture so the bike sits left of the menu
  camera.updateProjectionMatrix();
}

window.addEventListener('keydown', e => {
  // Rebinding: the next key pressed becomes the key for that action (Esc cancels)
  if (game.capture) {
    e.preventDefault();
    if (game.capturePad) {                       // waiting for a controller button: only Esc (from the keyboard) cancels
      if (e.code === 'Escape' && !e.repeat) { game.capture = null; game.capturePad = false; renderKeyRows(); }
      return;
    }
    if (!e.repeat) {
      if (e.code !== 'Escape') assignKey(game.capture, e.code);
      game.capture = null;
      renderKeyRows();
    }
    return;
  }
  if (e.code === 'KeyV' && e.shiftKey) {
    if (!e.repeat) toggleInterface();
    return;
  }
  if ((e.code === 'KeyP' || e.code === 'Pause') && !game.quit && !game.missionDone && !game.page && !game.hub && !game.levelSelect && !game.missionSelect) {
    e.preventDefault();
    if (!e.repeat) { if (game.soft) setSoftPause(false); else if (!game.paused) setSoftPause(true); }
    return;
  }
  if (e.code === 'Escape') {
    if (!e.repeat) {
      if (game.workshop) closeWorkshop();
      else if (game.page) closePage();                    // Esc steps back one menu at a time
      else if (game.hub) showHub(false);
      else if (game.levelSelect) showLevelSelect(false);
      else if (game.missionSelect) showMissionSelect(false);
      else if (!game.quit && !game.missionDone && !game.missionFailed) setPaused(game.soft ? true : !game.paused);  // (nothing to back out of on the title screen)
    }
    return;
  }
  if (game.paused) return;
  initAudio(); // browsers only unlock sound after a user gesture
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Enter' || e.code === 'Backslash' || e.code === 'Tab') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;

  doAction(codeToAction[e.code]);
});

const meleeLabel = () => inputIsPad && padBindings.melee >= 0 ? 'the ' + actionLabel('melee') + ' button' : actionLabel('meleeL') + ' and ' + actionLabel('meleeR') + ' buttons';
// What a key or controller button does when it is pressed (the held actions are read from heldAct() instead)
function doAction(action) {
  if (!action) return;
  if (action === 'gas' && ui.auto) {                 // the first time you ride, the panels get out of the way
    ui.auto = false;
    setPanel('left', false);
    setPanel('right', false);
  }
  if (CAMP.action && CAMP.action(action)) return;
  if (action === 'reset') { if (!(game.mission && !game.debug && !game.mission.done)) resetPlayer(); }      // no respawning in the middle of a mission
  else if (action === 'mute') { audio.muted = !audio.muted; applyVolumes(); }
  else if (action === 'rings') setTerrainDebugTint(!terrainDebugTint);
  else if (action === 'engine') toggleEngine();
  else if (action === 'lights') player.lights = !player.lights;
  else if (action === 'healthbars') game.enemyBars = !game.enemyBars;
  else if (action === 'glider') toggleGlider(player);
  else if (action === 'target') { if (CAMP.pressTarget) CAMP.pressTarget(); else if (CAMP.nextTarget) CAMP.nextTarget(); }
  else if (action === 'gunLink') setGunLink(!player.gunLink);
  else if (action === 'cruise') player.cruise = !player.cruise;
  else if (action === 'view') setViewMode(viewMode === 1 ? 2 : 1);   // chase -> first person, then between the two first person views
  else if (action === 'camDist') cycleCamDist();
  else if (action === 'mirror') cycleMirror();
  else if (action === 'behind' && lookToggleMode) lookToggled = !lookToggled;

  // Manual shifting; auto-shift still runs too
  const s = player.state;
  if (s && !s.crashed) {
    if (action === 'shiftUp' && s.gear < s.bike.gears) {
      s.gear++;
      s.shiftCooldown = stepsFor(MANUAL_SHIFT_COOLDOWN);
    } else if (action === 'shiftDown' && s.gear > 1) {
      s.gear--;
      s.shiftCooldown = stepsFor(MANUAL_SHIFT_COOLDOWN);
    }
  }
}

window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('keydown', e => { if (e.isTrusted) setInputPad(false); initAudio(); }, true);        // browsers only allow sound after a key press or click, so the menu music starts on the first one
window.addEventListener('pointerdown', () => initAudio(), true);
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });


/* ============================================================================
   10b. TOUCH CONTROLS (phones and tablets)
   They feed the same controls object as a pad (see getKeyboardControls), so the physics can't tell them apart.
     * Left thumb: a steering stick that appears where you put your thumb. Left / right steers; up / down leans your body in
       the air, or tilts the hang glider (forward = dive, back = flare), the same as a pad's left stick.
     * Right thumb: a throttle lever. Above the line is gas (the higher, the more), below it is the brake. Gas stays where you
       leave it (like a real hand throttle) so your thumb is free for FIRE and GLIDER; the brake springs back to the line.
     * Top: pause, camera distance, first person, reset and fullscreen. Dragging an empty part of the screen orbits the camera.
   They show from the start on a touch device, or the first time the screen is touched, and hide again when a key or pad is used.
   ========================================================================== */
const touchCtl = {
  on: false, gas: 0, brake: 0, sx: 0, sy: 0, fire: false, steering: false,
  lever: 0.25,                                       // the lever's position, 0 (bottom) .. 1 (top)
  hold: loadSetting('touchHold', '1') === '1',       // gas stays put when you let go (Settings > Touch controls)
};
const TOUCH_NEUTRAL = 0.25;                          // the lever's rest line: above it gas, below it brake
const STICK_RADIUS = 56;                             // CSS pixels from the middle to the edge of the steering stick
const touchEl = document.getElementById('touch');
const tStickZone = document.getElementById('t-steer-zone'), tStickBase = document.getElementById('t-stick-base'), tStickKnob = document.getElementById('t-stick-knob');
const tLever = document.getElementById('t-throttle'), tLeverKnob = document.getElementById('t-thr-knob'), tLeverFill = document.getElementById('t-thr-fill');
const tFire = document.getElementById('t-fire'), tGlider = document.getElementById('t-glider');

function setTouchOn(on) {
  if (touchCtl.on === on) return;
  touchCtl.on = on;
  document.body.classList.toggle('touch-on', on);
  if (!on) releaseTouches();
}
function releaseTouches() {
  touchCtl.sx = touchCtl.sy = 0; touchCtl.fire = false; touchCtl.steering = false; touchCtl.brake = 0;
  stick.id = null; tStickBase.classList.remove('live'); tStickKnob.style.transform = '';
  tFire.classList.remove('down');
  if (touchCtl.lever < TOUCH_NEUTRAL || !touchCtl.hold) setLever(TOUCH_NEUTRAL);
}

{ const cb = document.getElementById('touch-hold');
  if (cb) { cb.checked = touchCtl.hold; cb.addEventListener('change', () => { touchCtl.hold = cb.checked; saveSetting('touchHold', cb.checked ? '1' : '0'); cb.blur(); }); } }

// ---- Steering stick
const stick = { id: null, x: 0, y: 0 };
const axis = (v, dead) => { const a = Math.abs(v); return a <= dead ? 0 : Math.sign(v) * Math.min(1, (a - dead) / (1 - dead)); };
tStickZone.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (stick.id !== null) return;
  stick.id = e.pointerId;
  const r = tStickZone.getBoundingClientRect();
  stick.x = e.clientX; stick.y = e.clientY;
  tStickBase.style.left = (e.clientX - r.left) + 'px'; tStickBase.style.top = (e.clientY - r.top) + 'px';
  tStickBase.classList.add('live');
  touchCtl.steering = true;
  try { tStickZone.setPointerCapture(e.pointerId); } catch (err) {}
});
tStickZone.addEventListener('pointermove', e => {
  if (e.pointerId !== stick.id) return;
  let dx = e.clientX - stick.x, dy = e.clientY - stick.y;
  const m = Math.hypot(dx, dy);
  if (m > STICK_RADIUS) { dx *= STICK_RADIUS / m; dy *= STICK_RADIUS / m; }
  tStickKnob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  touchCtl.sx = axis(dx / STICK_RADIUS, 0.06);      // steering: a small dead zone, then straight through to full lock
  touchCtl.sy = axis(dy / STICK_RADIUS, 0.3);       // lean / glider tilt: only a deliberate push up or down, so steering never leans by accident
});
const endStick = e => {
  if (e.pointerId !== stick.id) return;
  stick.id = null; touchCtl.sx = touchCtl.sy = 0; touchCtl.steering = false;
  tStickBase.classList.remove('live'); tStickBase.style.left = tStickBase.style.top = ''; tStickKnob.style.transform = '';
};
tStickZone.addEventListener('pointerup', endStick);
tStickZone.addEventListener('pointercancel', endStick);

// ---- Throttle lever
function setLever(v) {
  touchCtl.lever = clamp(v, 0, 1);
  const n = TOUCH_NEUTRAL, d = touchCtl.lever - n;
  touchCtl.gas = d > 0.02 ? Math.min(1, (d - 0.02) / (1 - n - 0.02)) : 0;
  touchCtl.brake = d < -0.02 ? Math.min(1, (-d - 0.02) / (n - 0.02)) : 0;
  tLeverKnob.style.bottom = (touchCtl.lever * 100) + '%';
  tLeverFill.style.bottom = (Math.min(n, touchCtl.lever) * 100) + '%';
  tLeverFill.style.height = (Math.abs(d) * 100) + '%';
  tLeverFill.className = d > 0 ? 'gas' : 'brake';
}
const lever = { id: null };
function leverFromEvent(e) { const r = tLever.getBoundingClientRect(); setLever(1 - (e.clientY - r.top) / r.height); }
tLever.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (lever.id !== null) return;
  lever.id = e.pointerId; leverFromEvent(e);
  try { tLever.setPointerCapture(e.pointerId); } catch (err) {}
});
tLever.addEventListener('pointermove', e => { if (e.pointerId === lever.id) leverFromEvent(e); });
const endLever = e => {
  if (e.pointerId !== lever.id) return;
  lever.id = null;
  if (touchCtl.lever < TOUCH_NEUTRAL || !touchCtl.hold) setLever(TOUCH_NEUTRAL);      // the brake (and, with Hold off, the gas too) springs back
};
tLever.addEventListener('pointerup', endLever);
tLever.addEventListener('pointercancel', endLever);
setLever(TOUCH_NEUTRAL);

// ---- Buttons
const fireIds = new Set();
tFire.addEventListener('pointerdown', e => { e.preventDefault(); fireIds.add(e.pointerId); touchCtl.fire = true; tFire.classList.add('down'); try { tFire.setPointerCapture(e.pointerId); } catch (err) {} });
const endFire = e => { fireIds.delete(e.pointerId); if (!fireIds.size) { touchCtl.fire = false; tFire.classList.remove('down'); } };
tFire.addEventListener('pointerup', endFire);
tFire.addEventListener('pointercancel', endFire);
const tapButton = (el, fn) => el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
tapButton(tGlider, () => { if (!game.paused) doAction('glider'); });
tapButton(document.getElementById('t-pause'), () => { if (!game.paused) setPaused(true); });
tapButton(document.getElementById('t-cam'), () => { if (!game.paused) doAction(viewMode ? 'view' : 'camDist'); });
tapButton(document.getElementById('t-view'), () => { if (!game.paused) setViewMode(viewMode ? 0 : 1); });
tapButton(document.getElementById('t-reset'), () => { if (!game.paused) doAction('reset'); });
// Fullscreen: the top bar in a ride, and a button on the title screen. An iPhone has no fullscreen for web pages, so there the title
// button explains Add to Home Screen instead (and goes away once the game is opened from the home screen, which is already fullscreen).
const CAN_FULLSCREEN = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const STANDALONE = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches));
const toggleFullscreen = () => { if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else goFullscreen(); };
const tFull = document.getElementById('t-full');
if (!CAN_FULLSCREEN) tFull.style.display = 'none';
tapButton(tFull, toggleFullscreen);
const titleFull = document.getElementById('title-full');
if (STANDALONE) titleFull.style.display = 'none';
titleFull.addEventListener('click', e => {
  e.stopPropagation(); titleFull.blur();
  if (CAN_FULLSCREEN) toggleFullscreen();
  else {                                                     // shown for a few seconds where the "tap to start" hint sits
    const h = document.getElementById('title-hint');
    h.textContent = 'FULLSCREEN: TAP SHARE, THEN ADD TO HOME SCREEN'; h.style.animation = 'none'; h.style.visibility = 'visible';
    clearTimeout(titleFull.t); titleFull.t = setTimeout(() => { h.style.visibility = 'hidden'; }, 5000);
  }
});

// ---- Fullscreen, held sideways (Android; an iPhone gets there with Share > Add to Home Screen instead, see the manifest)
function goFullscreen() {
  const de = document.documentElement, req = de.requestFullscreen || de.webkitRequestFullscreen;
  if (!req || document.fullscreenElement || document.webkitFullscreenElement) return;
  try {
    const p = req.call(de, { navigationUI: 'hide' });
    const lock = () => { try { const q = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (q && q.catch) q.catch(() => {}); } catch (e) {} };
    if (p && p.then) p.then(lock, () => {}); else lock();
  } catch (e) {}
}

// ---- Turning the touch controls on and off, and the first tap
let firstTap = true;
window.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch') return;
  setTouchOn(true);
  if (inputIsPad) setInputPad(false);
}, true);
// iPhones only start sound from the end of a tap (touchend / click), not from the moment the finger lands
const tapUnlock = () => {
  initAudio(); unlockMedia();
  if (audio.ctx && fileMusic.cur === null && !fileMusic.paused) updateFileMusic(0);     // start the music right here, inside the tap, where Safari allows it
  if (firstTap && TOUCH_DEVICE) { firstTap = false; goFullscreen(); }
};
window.addEventListener('touchend', tapUnlock, true);
window.addEventListener('click', tapUnlock, true);
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}   // iPhone: play the game's sound even with the ringer switch on silent
window.addEventListener('keydown', e => {                    // a keyboard (or a pad, below) takes over
  const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT');      // (not the phone's own keyboard, typing a name)
  if (e.isTrusted && !typing) setTouchOn(false);
}, true);
if (TOUCH_DEVICE) setTouchOn(true);
if (TOUCH_DEVICE) { const h = document.getElementById('title-hint'); if (h) h.textContent = 'TAP TO START'; }
document.addEventListener('gesturestart', e => e.preventDefault());      // iPhone: no pinch-zooming the page in the middle of a ride

// Once a frame: hide the controls behind menus, follow the glider and the pad
const touchShow = { hidden: null, glider: null, gliderOk: null };
function updateTouchControls() {
  if (inputIsPad && touchCtl.on) setTouchOn(false);
  if (!touchCtl.on) return;
  const hidden = game.paused || game.quit;
  if (hidden !== touchShow.hidden) { touchShow.hidden = hidden; touchEl.classList.toggle('hidden', hidden); if (hidden) releaseTouches(); }
  if (game.quit && touchCtl.lever !== TOUCH_NEUTRAL) setLever(TOUCH_NEUTRAL);        // every ride starts with the throttle closed
  const gl = !!player.glider.on, ok = gliderAllowed();
  if (gl !== touchShow.glider) { touchShow.glider = gl; tGlider.classList.toggle('active', gl); }
  if (ok !== touchShow.gliderOk) { touchShow.gliderOk = ok; tGlider.classList.toggle('off', !ok); }
}

// Turns the keyboard into a "controls" object.
// Every rider is driven by one of these: { gas, brake, steer, pitchUp, pitchDown }
// (steer: -1 = full right ... +1 = full left)
function getKeyboardControls() {
  if (BOT.controls || BOT.auto) return botControls();
  const live = pad.on && !game.paused;
  const tl = touchCtl.on && !game.paused;                                           // the touch controls (section 10b): an analog stick and throttle, like a pad's
  const gasAmt = Math.max(keys[bindings.gas] ? 1 : 0, live ? padVal('gas') : 0, tl ? touchCtl.gas : 0);       // the triggers are analog
  const brakeAmt = Math.max(keys[bindings.brake] ? 1 : 0, live ? padVal('brake') : 0, tl ? touchCtl.brake : 0);
  const kb = (keys[bindings.left] ? 1 : 0) - (keys[bindings.right] ? 1 : 0);
  const stick = clamp((live ? -pad.lx : 0) + (tl ? -touchCtl.sx : 0), -1, 1);
  const stickSteer = player.glider.on ? stick : stickCurve(stick, Math.abs(hudInfo.forwardSpeed) * MPH_PER_UNIT);      // (the wing banks as directly as ever)
  const stickY = (live ? pad.ly : 0) + (tl ? touchCtl.sy : 0);                      // + = stick pulled back (down)
  return {
    gas: gasAmt > 0.02,
    brake: brakeAmt > 0.02,
    gasAmt, brakeAmt,
    kGas: keys[bindings.gas] ? 1 : 0, kBrake: keys[bindings.brake] ? 1 : 0,        // the keyboard's own gas / brake (the glider's tilt keys; the pad's right trigger is the jet throttle in the air)
    rearBrake: Math.max(keys[bindings.rearBrake] ? 1 : 0, live ? padVal('rearBrake') : 0),
    steer: clamp(kb + stickSteer, -1, 1),
    bodyLean: ((live || tl) && !player.glider.on) ? clamp(stickY, -1, 1) : 0,   // left stick back / forward: the rider leans his body back / forward a little in the air (and tilts the bike a little, see applyPitchControls)
    glideTilt: ((live || tl) && player.glider.on) ? clamp(-stickY, -1, 1) : 0,         // in the air under the wing the left stick also tilts it: forward = dive, back = flare
    analog: ((inputIsPad && live) || (tl && touchCtl.steering)) && kb === 0,          // a stick: the bars and the lean follow it at once
    pitchUp: heldAct('wheelie'),
    pitchDown: heldAct('nose'),
    jet: Math.max(heldAct('jet') ? 1 : 0, tl && touchCtl.jet ? 1 : 0, player.glider.on && player.jets ? Math.max(live ? padVal('gas') : 0, tl ? touchCtl.gas : 0) : 0),   // under the wing the pad's right trigger and the touch lever are the jets' throttle
    fire: (heldAct('fire') || (tl && touchCtl.fire)) && !game.paused,
    gun1: heldAct('gun1') && !game.paused,
    gun2: heldAct('gun2') && !game.paused,
    gun3: heldAct('gun3') && !game.paused,
  };
}


/* ============================================================================
   11. PHYSICS (works on any rider)
   ========================================================================== */

function applyDriveTwist(state, accel) {
  const th = (state.terrainPitch || 0) - state.pitch;            // nose-up angle relative to the ground
  const c = Math.cos(th), sn = Math.sin(th);
  const height = CG_HEIGHT * c + CG_AHEAD * sn;
  const ahead = CG_AHEAD * c - CG_HEIGHT * sn;
  const twist = POSITION_STEP * (accel * height - GRAVITY * ahead) / CG_K2;   // rad per step^2, + = nose up
  // squatting under power is soaked up by the suspension; only a real lift-off (or an already-raised front) shows
  if (twist > 0 || (th > 0.03 && (!state.frontGround || accel > 0))) state.angVel.x -= perStep(twist);     // (with the front tyre down, only the throttle matters, as before)
}
// The player's front wheel: torque about the rear contact patch from (a) the bike speeding up or slowing down (a * height of the
// centre of gravity), (b) gravity pulling the centre of gravity back down (weight x how far it is ahead of the patch) and (c) the slope
// (an uphill drags the centre of gravity backwards along the ground, so less angle is needed to reach the balance point).
// Balance (no acceleration): the centre of gravity right over the patch, at atan(ahead / height) - slope. Past it gravity tips the bike
// over backwards, below it gravity brings the front down, and the nearer the ground the faster it falls.
const WHEELIE = { inertia: 2.5, hold: 1.4, reach: 0.05 };   // inertia: a rider's wheelie swings more slowly than a bare point mass would; hold: the reflexes that keep it near balance
function applyPitchTorque(state, accel) {
  const A = state.cgA, H = state.cgH, K2 = A * A + H * H;
  const slope = -(state.terrainPitch || 0);                           // uphill ahead is positive
  const th = (state.terrainPitch || 0) - state.pitch;                 // nose-up angle relative to the ground
  const c = Math.cos(th), sn = Math.sin(th), ca = Math.cos(slope), sa = Math.sin(slope);
  const height = H * c + A * sn, ahead = A * c - H * sn;
  const k = POSITION_STEP / (K2 * (state.frontGround ? 1 : WHEELIE.inertia));   // lifting off is quick; once up it swings slowly
  let twist = k * (accel * height + GRAVITY * sa * height - GRAVITY * ca * ahead);   // rad per step^2, + = nose up
  const thB = Math.atan2(A * ca - H * sa, H * ca + A * sa);           // balance: the centre of gravity right over the rear patch
  state.wheelieAngle = th; state.balanceAngle = thB;
  // A rider's reflexes near the balance point: he pulls toward a hair in front of it and damps the swings, so the wheelie can be held with
  // the throttle and his weight. Only close to balance: the lower the front wheel, the more gravity wins, and past balance nothing holds it.
  if (!state.frontGround && th > 0.05) {
    const thRef = Math.atan2(CG_AHEAD * ca - CG_HEIGHT * sa, CG_HEIGHT * ca + CG_AHEAD * sa);      // balance with the rider sitting normally: he never aims past that, so leaning forward lets the front fall
    const d = th - (Math.min(thB, thRef) - WHEELIE.reach);
    const w = d < 0 ? 1 - smoothstep01((-d - 0.1) / 0.3) : 1 - smoothstep01(d / 0.09);
    if (w > 0) { twist -= k * WHEELIE.hold * GRAVITY * H * d * w; state.angVel.x *= decayPerStep(1 - 0.12 * w); }
  }
  if (twist > 0 || th > 0.03) state.angVel.x -= perStep(twist);
}


// ---- Suspension: a quarter-car model per wheel, in the game's own units (position units, 60 Hz ticks).
// The sprung mass is BIKE_MASS and each wheel carries its share of it. The spring sits behind a leverage (motion) ratio
// that changes through the stroke (a progressive linkage: wheel travel per shock travel falls as it compresses), so the
// force at the wheel is  F = k_spring x shockTravel(x) x MR(x), with MR = 1/leverageRatio. The spring rate is set from the
// sag the mechanic dials in (static sag as a share of travel under the bike's own weight). Damping is a fraction of critical
// (stiffer on rebound than on compression), also passed through the leverage ratio squared; the last part of the stroke
// adds a progressive bump stop.
function suspWheel(bike, isRear) {
  const S = bike.susp, W = isRear ? S.rear : S.front;
  if (W.k) return W;
  const T = S.travel, mr = x => 1 / (W.lr0 + (W.lr1 - W.lr0) * Math.min(1, x / T));
  const shock = x => { const m0 = 1 / W.lr0, m1 = 1 / W.lr1; return m0 * x + (m1 - m0) * x * x / (2 * T); };
  const weight = W.share * BIKE_MASS * G_POS, xs = W.sag * T;
  W.mr = mr; W.shock = shock;
  W.k = weight / (shock(xs) * mr(xs));                          // spring rate (force per unit of shock travel)
  W.weight = weight; W.xs = xs;
  const kw = weight / xs;                                       // wheel rate at sag
  W.c0 = 2 * Math.sqrt(kw * W.share * BIKE_MASS) / mr(xs) / mr(xs);   // critical damping, referred to the shock
  return W;
}
function suspForce(bike, isRear, x, v, T) {                    // wheel force (mass x position units / tick^2) for compression x and compression speed v
  const W = suspWheel(bike, isRear), s0 = bike.susp.travel, sc = T / s0;   // sc: tilt shortens the usable stroke
  x /= sc; v /= sc;
  const m = W.mr(x), spring = W.k * W.shock(x) * m;
  const damp = ((v >= 0 ? W.zc : W.zr) + (v >= 0 ? W.qc : W.qr) * Math.abs(v) / 0.12) * W.c0 * m * m * v;      // linear (low speed) plus a squared term: oil through a valve resists fast strokes much harder
  const u = Math.max(0, (x - 0.8 * s0) / (0.2 * s0));          // bump stop over the last 20% of travel
  const stop = W.weight * BUMP_STOP * u * u * (v >= 0 ? 1 : 0.15);   // the foam bump stop gives back much less than it takes
  return Math.max(0, spring + damp) + stop;
}
function restSag(bike) { const f = suspWheel(bike, false), r = suspWheel(bike, true); return f.share * f.xs + r.share * r.xs; }   // how far the body sits down from fully extended at rest

// Suspension, contact, traction and drive forces for ONE wheel of a rider.
// Returns { comp, grounded, sliding }.
function solveWheelPhysics(rider, mountWorld, prevComp, isRear, gas, brake, forwardDir, rightDir, ctl) {
  const state = rider.state;
  const setup = rider.setup;
  const gasAmt = gas ? (ctl && ctl.gasAmt !== undefined ? ctl.gasAmt : 1) : 0;          // how far the throttle / brake is pulled (the keyboard and the AI are all or nothing)
  const brakeAmt = brake ? (ctl && ctl.brakeAmt !== undefined ? ctl.brakeAmt : 1) : 0;
  const rb = (ctl && ctl.rearBrake) || 0;                                               // rear brake: 0..1
  if (isRear) { state.rearLock = 0; state.rearPush = 0; }

  const mine = state === player.state;
  let groundY = getTerrainHeight(mountWorld.x, mountWorld.z), bad = mine ? badGround(mountWorld.x, mountWorld.z) : 0;
  if (bad > 0 && groundY > currentLevel.height(mountWorld.x, mountWorld.z) + 0.01) bad = 0;      // (on a bridge or a ramp the weeds are below you)
  if (bad > 0) groundY += bad * badBump(mountWorld.x, mountWorld.z);
  const normal = getTerrainNormal(mountWorld.x, mountWorld.z);

  // Account for bike pitch/roll tilt along the suspension strut
  const tiltFactor = Math.max(0.5, Math.cos(state.pitch) * Math.cos(state.roll));
  const effectiveRest = state.restLength * tiltFactor;
  const bottomY = mountWorld.y - effectiveRest - state.wheelRadius;

  if (bottomY < groundY) {
    const penetration = groundY - bottomY;
    const maxTravel = state.bike.susp.travel * tiltFactor;
    const comp = Math.min(maxTravel, penetration);

    // Prevent landing spike on first frame of contact
    // The wheel can't be pushed in faster than the bike comes down on the ground (and a bit, for bumps): without that limit, the edge of a
    // roof or a dock turning up under a wheel in mid-air counted as a huge blow and threw the bike as high as a house
    const closing = Math.max(0, -state.vel.dot(normal)) * POSITION_STEP + 0.3;
    const compVel = prevComp > 0.001 ? Math.min(closing, (comp - prevComp) / TICK_SCALE) : 0;   // per 60 Hz tick, whatever the step

    // Progressive spring rate (stiffens smoothly near full compression instead of hard-bouncing)
    const travelRatio = comp / maxTravel;
    const force = suspForce(state.bike, isRear, comp, compVel, maxTravel);   // position units per tick
    const springForce = (force / BIKE_MASS / POSITION_STEP) / 0.016;        // the same push in the units the traction code below uses
    state.vel.addScaledVector(normal, springForce * perStep(0.016));

    // Smoothly redirect downward valley momentum along the rising slope
    const normalVel = state.vel.dot(normal);
    if (normalVel < 0) {
      state.vel.addScaledVector(normal, -normalVel * gainPerStep(penetration >= maxTravel ? 0.35 : 0.03));   // the suspension now soaks up the landing; only a bottomed-out bike gets stopped by the ground
    }

    // Critically damped pitch & roll alignment (eliminates valley porpoising)
    const localNormal = normal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -state.yaw);
    const targetPitch = Math.atan2(localNormal.z, localNormal.y);          // (+ = downhill ahead)
    const frontUp = Math.max(0, Math.min(state.wheelie, LEAN_WHEELIE.top + targetPitch));
    const terrainRoll = -Math.atan2(localNormal.x, localNormal.y);
    // The bike only partly follows a sideways slope (see BALANCE), with the cornering lean on top
    const targetRoll = terrainRoll * BALANCE.bikeRollFollow + state.leanTarget;
    state.terrainRoll = terrainRoll;
    state.terrainPitch = targetPitch;

    const wheelieNow = isRear && state.leanModel && !state.frontGround && (targetPitch - state.pitch) > 0.03;     // front wheel up: the bike pivots on its rear tyre, the ground does not level it
    state.angVel.x += ((wheelieNow ? 0 : (targetPitch - frontUp - state.pitch) * 0.028) - state.angVel.x * 0.14) * TICK_SCALE;
    state.angVel.z += state.fastLean ? ((targetRoll - state.roll) * 0.16 - state.angVel.z * 0.5) * TICK_SCALE : ((targetRoll - state.roll) * 0.032 - state.angVel.z * 0.14) * TICK_SCALE;

    // Gentle safety floor only if completely bottomed out
    if (penetration > maxTravel) {
      state.pos.y += (penetration - maxTravel) * gainPerStep(0.25);
    }

    // Slope tangent vectors
    const slopeForward = forwardDir.clone().sub(normal.clone().multiplyScalar(forwardDir.dot(normal))).normalize();
    const slopeRight = rightDir.clone().sub(normal.clone().multiplyScalar(rightDir.dot(normal))).normalize();
    const forwardSpeed = state.vel.dot(slopeForward);

    // Account for wheel rotational velocity at the contact patch
    const wheelYawVel = state.yawRate * (state.wheelBase / 2) / (POSITION_STEP * TICK_SCALE);   // how fast the turn swings each wheel sideways
    const contactLateralVel = state.vel.dot(slopeRight) + (isRear ? -wheelYawVel : wheelYawVel);

    // Surface friction coefficients & normal load factor (G-force loaded in valleys)
    const grip = getSurfaceGrip(mountWorld.x, mountWorld.z);
    const normalLoad = Math.min(1.8, Math.max(0.25, springForce / 14.0));
    const slide = mine ? state.slide : 0;
    if (mine && isRear) { state.rearLoad += (normalLoad / 0.82 - state.rearLoad) * gainPerStep(0.15); state.rearMu = grip.staticMu + (BAD_GROUND.mu - grip.staticMu) * bad; state.rearPull = 0; state.climb = slopeForward.y; }      // (0.82: the bike standing still)

    // Longitudinal forces: engine torque through the gearbox, engine braking, wheel brakes.
    // Wheel push = torque x gearing: a shorter gear (lower top speed) multiplies it, just like
    // a real gearbox, so 1st gear shoves hard and top gear is gentle.
    let longForce = 0, aLong = 0;                     // aLong: how hard the bike is being sped up (+) or slowed (-), for the front-wheel torque
    if (isRear) state.wheelSlip = 0;
    if (isRear && gas) {
      // Rev limiter: once the wheels are turning the engine as fast as the limiter allows in this gear, the drive cuts out,
      // however much power there is, so the top speed in a gear is set by the gearing and not by the power slider
      const gearTopMph = state.bike.gearMph[state.gear] / setup.gearRatio;
      const limiter = clamp((1 - Math.max(0, forwardSpeed * MPH_PER_UNIT) / gearTopMph) / 0.03, 0, 1);
      const engineDrive = getWheelDrive(state.bike, setup, state.gear, state.rpm) * limiter;
      state.climb = slopeForward.y;                              // how steep the ground is ahead, for the automatic gearbox

      const pulled = mine ? clamp(state.wheelie / 0.1, 0, 1) : 0;                               // leaning back must not be a way to go faster: with the front up the rear tyre carries the whole bike,
      const driveLoad = pulled > 0 ? Math.min(normalLoad, 1.8 + (0.76 - 1.8) * pulled) : normalLoad;      // but what it can push then is no more than on two wheels
      const maxDrive = grip.staticMu * driveLoad * 0.72 / BIKE_MASS * (1 + (state.bike.bite || 0) * clamp(state.climb / 0.35, 0, 1));
      if (mine) state.rearPull = engineDrive / Math.max(1e-6, grip.staticMu * 0.82 * 0.72 / BIKE_MASS);
      // Past the tyres' grip the rear wheel spins. Extra power above the 200% default still helps a little
      // (the more power, the more the spinning tyre claws), so cranking the slider keeps paying off.
      const powerRatio = Math.max(1, setup.power * state.bike.powerScale / 2.0);
      if (engineDrive > maxDrive) {
        longForce = Math.min(engineDrive, maxDrive * (1 + 1.1 * Math.log(powerRatio)));
        state.wheelSlip = clamp(0.35 * Math.log(powerRatio), 0, 1);
      } else {
        longForce = engineDrive;
      }
      longForce *= gasAmt * (1 - 0.9 * rb);                      // half a trigger pull = half the push (on top of whatever the tyre could hold)
      state.wheelSlip *= gasAmt;
      if (slide > 0) {                                           // a sliding tyre spins, and pushes less
        longForce *= 1 - slide * (SLIDE.spinLoss + SLIDE.pivotLoss * powerTurn(forwardSpeed)) * clamp(1 - 2 * state.climb, 0, 1);
        state.wheelSlip = Math.max(state.wheelSlip, 0.8 * slide * gasAmt);
      }
      aLong += longForce;
      state.rearPush = longForce;
      state.vel.addScaledVector(slopeForward, perStep(longForce));
      // Weight transfer: the drive force pushes at the ground, so it twists the bike about the rear contact patch
      // by (acceleration x height of the centre of gravity above that patch). Gravity twists it back by
      // (weight x horizontal distance of the centre of gravity ahead of the patch). Only when the first beats
      // the second does the front end come up, and as it rises the CG moves back over the wheel until it balances.
      if (!state.leanModel) applyDriveTwist(state, longForce);
    } else if (isRear && forwardSpeed > 0.5 && state.engineOn) {
      // Off the throttle the engine drags the rear wheel, more at high rpm and in short gears
      const rpmFraction = clamp((state.rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1);
      const gearPush = setup.gearRatio * (state.bike.gearMph[state.bike.gears] / state.bike.gearMph[state.gear]);
      state.vel.addScaledVector(slopeForward, -Math.min(forwardSpeed, perStep(ENGINE_BRAKING * rpmFraction * gearPush / BIKE_MASS)));
    }
    if (brake) {
      if (forwardSpeed > 0.5) {
        longForce = Math.min(0.62, grip.staticMu * normalLoad * 0.75) / BIKE_MASS * brakeAmt;
        aLong -= longForce * (state.frontGround ? 2 : 1);
        state.vel.addScaledVector(slopeForward, -perStep(longForce));
      } else {
        state.vel.addScaledVector(slopeForward, -perStep(0.22 / BIKE_MASS * brakeAmt));
      }
    }
    // Rear brake: the rear wheel locks and skids. It slows the bike less than both brakes (a sliding tyre grips less) and lets the back end swing out
    if (isRear && rb > 0.05 && forwardSpeed > 0.5) {
      state.rearLock = rb;
      const lockF = Math.min(0.62, grip.kineticMu * normalLoad * 0.75) / BIKE_MASS * rb;
      state.vel.addScaledVector(slopeForward, -Math.min(perStep(lockF), forwardSpeed));
      aLong -= lockF;
    }
    if (isRear && state.leanModel) applyPitchTorque(state, aLong);
    const lockSlide = (state.rearLock > 0.3 && forwardSpeed > 3) ? smoothstep01((state.rearLock - 0.3) / 0.5) : 0;   // both tyres let go of the sideways grip a little, the locked rear most

    // Engine off and in gear: the rear wheel is locked. It only moves if something drags the bike
    // harder than the tyre can hold (a steep slope, a shove), and then it skids with less grip.
    if (isRear && !state.engineOn) {
      const cap = perStep((Math.abs(forwardSpeed) < 0.12 ? grip.staticMu : grip.kineticMu) * normal.y * GRAVITY * 1.1);
      state.vel.addScaledVector(slopeForward, -clamp(forwardSpeed, -cap, cap));
    }

    // Remaining lateral grip budget (traction circle)
    const throttleSlipPenalty = (isRear && gas) ? 0.52 : 1.0;
    const frontBias = isRear ? 0.85 : 1.15;
    const maxStaticLateral = grip.staticMu * normalLoad * throttleSlipPenalty * frontBias * 3.2;

    if (!grip.slick || Math.abs(contactLateralVel) <= maxStaticLateral) {   // ordinary ground never lets a tyre slide sideways
      // Tyres bite harder the slower you go (a crawling bike should hold a hillside, not skate down it)
      const crawl = 1 - smoothstep01((Math.abs(forwardSpeed) - 4) / 10);
      const holdGain = Math.max(grip.slick ? 0 : 0.6, 0.32 + 0.68 * crawl) * Math.min(1 - (isRear ? 0.93 : 0.8) * lockSlide, slide > 0 ? Math.pow(isRear ? SLIDE.rearHold : SLIDE.frontHold, slide) : 1);   // 1 = a crawling tyre grips completely; a locked rear tyre barely holds sideways
      const bite = contactLateralVel * gainPerStep(holdGain);
      state.vel.addScaledVector(slopeRight, -bite);
      if (slide > 0 && forwardSpeed > 2) { const side = state.vel.dot(slopeRight); if (side * bite > 0) state.vel.addScaledVector(slopeForward, SLIDE.carry * slide * Math.min(Math.abs(side * bite) / forwardSpeed, Math.abs(bite))); }

      // Static friction also stops the bike from SHUFFLING sideways: undo the sideways distance it
      // just moved (only while crawling and inside the grip limit, so real slides are untouched)
      if (crawl > 0 && state.lastMove) {
        const sideX = slopeRight.x, sideZ = slopeRight.z;
        const sideLen = Math.hypot(sideX, sideZ);
        if (sideLen > 1e-6) {
          const moved = (state.lastMove.x * sideX + state.lastMove.z * sideZ) / sideLen;
          const anchor = crawl * 0.5 * (1 - slide);   // a share of each step's sideways movement, so it is the same at any step rate
          state.pos.x -= (sideX / sideLen) * moved * anchor;
          state.pos.z -= (sideZ / sideLen) * moved * anchor;
        }
      }
    } else {
      const kineticSlideGrip = grip.kineticMu * normalLoad * throttleSlipPenalty * frontBias * 1.35;
      const slideCorrection = Math.sign(contactLateralVel) * Math.min(Math.abs(contactLateralVel), perStep(kineticSlideGrip * 0.28));
      state.vel.addScaledVector(slopeRight, -slideCorrection);

      if (isRear) {
        state.yaw -= contactLateralVel * perStep(0.0022);
      }
    }

    if (lockSlide > 0) state.yaw -= contactLateralVel * perStep(0.003 * lockSlide);      // the sliding back end swings the bike round

    // Rolling resistance: a small constant drag, shared by the two wheels
    const rollSpeed = state.vel.length();
    if (rollSpeed > 1e-6) {
      state.vel.multiplyScalar(Math.max(0, 1 - Math.min(rollSpeed, perStep(ROLLING_RESISTANCE / 2 / BIKE_MASS)) / rollSpeed));
    }

    return { comp, grounded: true, sliding: !!grip.slick && Math.abs(contactLateralVel) > maxStaticLateral };
  }

  return { comp: prevComp * decayPerStep(0.85), grounded: false, sliding: false };
}

const powerTurn = speed => 1 - smoothstep01((Math.abs(speed) * MPH_PER_UNIT - SLIDE.slowMph) / (SLIDE.fastMph - SLIDE.slowMph));       // 1 at walking pace .. 0 at speed
// How much of the rear tyre's grip the rider is asking for, and what happens when that is too much (see SLIDE).
//   bars: how far the bars are over, -1..1 of what they can do at this speed. Returns the extra turning for this step (rad).
// Nothing here pushes the bike around: it only lets go of the sideways grip (solveWheelPhysics) and swings the back end out. The drift is what is left:
// the bike keeps going where it was going while the wheel drives it where it points now.
function updateSlide(state, controls, forwardSpeed, bars) {
  const S = SLIDE, speed = Math.hypot(state.vel.x, state.vel.z), slow = powerTurn(speed), going = smoothstep01((speed - 0.6) / 1.4);
  const angle = speed > 0.6 ? wrapAngle(state.yaw - Math.atan2(state.vel.x, state.vel.z)) : 0;
  let want = 0;
  if (state.rearGround && forwardSpeed > -0.4 && !(state.rearLock > 0.3)) {
    const keys = controls.kGas || controls.kBrake || player.cruise ? S.onOff : 1;
    const s = forwardSpeed * POSITION_STEP, env = PLAYER_STEERING.gripBase + PLAYER_STEERING.gripGain * smoothstep01(Math.abs(forwardSpeed) / PLAYER_STEERING.gripSpeed);
    const corner = S.corner * Math.min(1, s * s * Math.abs(Math.tan(state.steerAngle)) / state.wheelBase / env);
    const gas = controls.gas ? Math.pow(controls.gasAmt !== undefined ? controls.gasAmt : 1, S.powerCurve) * S.power * (1 - Math.exp(-S.powerBend * state.rearPull)) : 0;
    const brake = controls.brake && forwardSpeed > 1 ? (controls.brakeAmt !== undefined ? controls.brakeAmt : 1) * S.brake : 0;
    const budget = Math.pow(state.rearMu / S.mu, S.muPower) * Math.sqrt(clamp(state.rearLoad, 0.35, 1.3)) * (1 + S.climb * clamp(state.climb || 0, 0, 0.6)) * (1 - S.hang * state.slide);
    const turning = Math.max(smoothstep01((Math.abs(bars) - 0.1) / 0.35), state.slide * smoothstep01(Math.abs(angle) / 0.25)) * (1 - clamp(state.wheelie / 0.12, 0, 1));      // straight ahead a spinning wheel just spins, and a bike on its back wheel has all its weight on it
    want = smoothstep01((Math.hypot(corner, Math.max(gas, brake) * keys) / budget - 1) / S.window) * turning;
  }
  state.slide += (want - state.slide) * gainPerStep(want > state.slide ? S.rise : S.fall);
  if (state.slide < 0.002) state.slide = 0;
  state.slipAngle += (clamp(angle, -1.4, 1.4) * going * Math.min(1, state.slide * 3) - state.slipAngle) * gainPerStep(0.15);
  if (!state.slide || !state.rearGround) return 0;
  const most = S.maxAngle + (S.maxPivot - S.maxAngle) * slow, out = angle * Math.sign(bars) * going;       // out: how far it already hangs out on this side
  const room = 1 - smoothstep01((out - most + 0.25) / 0.5);
  const gasAmt = controls.gas ? (controls.gasAmt !== undefined ? controls.gasAmt : 1) : 0;
  return state.slide * room * (S.swing * state.yawRate + S.pivot * TICK_SCALE * slow * gasAmt * bars);
}

// Handlebar steering -> turning -> lean.
//  1. The key moves the handlebars. How far they can turn shrinks with speed: the tyres can only
//     hold so much sideways acceleration, and that is all a fast corner ever needs.
//  2. The bars turn the bike like a real bike: yaw rate = speed x tan(bar angle) / wheelbase.
//     So a slow bike can turn very tightly and a fast bike turns in wide, smooth arcs.
//  3. The bike leans so its weight balances the cornering force (more speed or tighter = more lean).
// A heavy bike (bike.weight above 1) ends up turning just as tightly, but takes longer to get there and to come back: `stick` and `keys` are how
// quickly the bars follow (per step), `lean` how quickly it tips over, `air` how readily it moves under you in the air. All 1 at the normal weight.
const HEFT = { lag: 0.3, lean: 0.28, keys: 1.5, air: 1 };      // lag, lean: seconds per unit of extra weight; keys, air: powers of the weight
const HEFTS = new Map();
function bikeHeft(bike) {
  const w = bike.weight || 1;
  if (!HEFTS.has(w)) {
    const gain = secs => (secs > 0 ? 1 - Math.exp(-1 / 60 / secs) : 1);
    HEFTS.set(w, { stick: gain(HEFT.lag * (w - 1)), lean: gain(HEFT.lean * (w - 1)), keys: Math.pow(w, -HEFT.keys), air: Math.pow(w, -HEFT.air) });
  }
  return HEFTS.get(w);
}
function applySteeringAndLean(state, controls, forwardSpeed) {
  const heft = bikeHeft(state.bike);
  const cfg = state === player.state ? PLAYER_STEERING : STEERING;
  const s = forwardSpeed * POSITION_STEP * TICK_SCALE;   // world distance per step
  const sAbs = Math.abs(s);

  // 1. How far the bars may turn at this speed
  const grip = (cfg.gripBase + cfg.gripGain * smoothstep01(Math.abs(forwardSpeed) / cfg.gripSpeed)) * TICK_SCALE * TICK_SCALE;   // acceleration per step^2
  const tanLimit = sAbs > 1e-4 ? Math.min(Math.tan(cfg.lockAngle), grip * state.wheelBase / (sAbs * sAbs)) : Math.tan(cfg.lockAngle);
  const maxBarAngle = Math.atan(tanLimit * (1 - (1 - LEAN_WHEELIE.turn) * state.frontUp));       // on the back wheel the bike only turns a little
  const fast = !!controls.analog;                         // stick: the bars follow it at once (on a heavy bike, nearly)
  state.fastLean = fast;
  state.steerAngle += (controls.steer * maxBarAngle - state.steerAngle) * gainPerStep(fast ? heft.stick : cfg.response * heft.keys);

  // 2. Bars -> turning
  const tanBars = Math.tan(state.steerAngle);
  state.yawRate = s * tanBars / state.wheelBase * (1 + (state.rearLock > 0.3 ? 0.5 : 0));   // a locked rear wheel lets the back end swing round faster
  if (state === player.state) state.yawRate += updateSlide(state, controls, forwardSpeed, clamp(state.steerAngle / maxBarAngle, -1, 1));
  state.yaw += state.yawRate;

  // 3. Turning -> lean (cornering force over gravity, softly limited so it never tips over)
  const gravityStep = GRAVITY * POSITION_STEP * TICK_SCALE * TICK_SCALE;
  const leanRaw = Math.atan(s * s * Math.abs(tanBars) / (state.wheelBase * gravityStep));
  const lean = cfg.leanMax * Math.tanh(leanRaw / cfg.leanMax);
  state.leanTarget += (-Math.sign(state.steerAngle) * lean - state.leanTarget) * gainPerStep(fast ? Math.min(0.7, heft.lean) : cfg.leanResponse * heft.keys);
  state.steerInput += (controls.steer - state.steerInput) * gainPerStep(fast ? heft.stick : cfg.response * heft.keys);

  // On the ground the wheels place the lean (see solveWheelPhysics); in the air it leans over on its own
  if (!state.grounded) {
    state.angVel.z += (state.leanTarget - state.roll) * perStep(cfg.airLeanPull * heft.air);
  }
}

// Manual wheelie / air pitch (Up / Down arrows)
// The rider shifts his weight (stick back / wheelie key = back over the rear wheel, stick forward / nose key = forward over the bars).
// That moves the centre of gravity of bike + rider: back by up to LEAN.back, forward by up to LEAN.fwd (bike units). Whether the front
// wheel then comes up is plain physics: see applyPitchTorque.
function applyPitchControls(state, controls) {
  state.leanModel = false;                                          // the weight-shift wheelie model is retired: the bike uses the plain drive twist + direct pitch nudges again
  const cmd = clamp((controls.bodyLean || 0) + (controls.pitchUp ? 1 : 0) - (controls.pitchDown ? 1 : 0), -1, 1);   // the rider's weight shift: stick back / wheelie key = back, stick forward / nose key = forward
  state.leanBack += (cmd - state.leanBack) * gainPerStep(LEAN.response);   // purely visual (on the ground and in the air): tilts and shifts the rider figure; the bike's physics ignore it
  let up = 0;
  state.frontUp += ((state.wheelie > 0.05 && state.rearGround && !state.frontGround ? 1 : 0) - state.frontUp) * gainPerStep(0.12);
  if (state === player.state && controls.bodyLean > 0 && state.rearGround) {        // stick back on the gas: the front comes up a little
    const W = LEAN_WHEELIE, mph = Math.hypot(state.vel.x, state.vel.z) * MPH_PER_UNIT;
    up = W.angle * smoothstep01((controls.bodyLean - W.stick[0]) / (W.stick[1] - W.stick[0])) * (1 - (W.steer + (W.steerUp - W.steer) * state.frontUp) * Math.abs(controls.steer)) *
      clamp(state.rearPush / W.push, 0, 1) * (1 - smoothstep01((mph - W.mph[0]) / (W.mph[1] - W.mph[0]))) * (1 - state.slide);
  }
  state.wheelie += (up - state.wheelie) * gainPerStep(LEAN_WHEELIE.response);
  if (controls.pitchUp) state.angVel.x -= perStep(0.0085);
  if (controls.pitchDown) state.angVel.x += perStep(0.0085);
  if (!state.grounded && controls.bodyLean) state.angVel.x -= perStep(0.00125 * controls.bodyLean * bikeHeft(state.bike).air);   // left stick in the air: back tilts the nose up, forward tips it down, gently and in proportion to the stick
}

// Move the bike by its velocity and integrate angular velocity
function integrateMotion(state) {
  const prevPos = state.pos.clone();
  state.pos.addScaledVector(state.vel, POSITION_STEP * TICK_SCALE);
  state.distance += state.pos.distanceTo(prevPos);
  state.lastMove = state.pos.clone().sub(prevPos);   // used by the low-speed grip (static friction)

  state.pitch += state.angVel.x * TICK_SCALE;
  state.roll += state.angVel.z * TICK_SCALE;
  // A full flip is the same attitude as no flip: keep the angles in -PI..PI so landing on the wheels afterwards is a normal landing
  state.pitch -= Math.PI * 2 * Math.round(state.pitch / (Math.PI * 2));
  state.roll -= Math.PI * 2 * Math.round(state.roll / (Math.PI * 2));
  state.angVel.multiplyScalar(decayPerStep(0.86));
}

// Works out where each wheel mounts in world space, then solves both wheels.
// Returns the bike's orientation plus each wheel's result.
function solveWheels(rider, controls, forward, rightVec) {
  const state = rider.state;
  const euler = new THREE.Euler(state.pitch, state.yaw, state.roll, 'YXZ');
  const rearOffset = new THREE.Vector3(0, 0, -state.wheelBase / 2).applyEuler(euler);
  const frontOffset = new THREE.Vector3(0, 0, state.wheelBase / 2).applyEuler(euler);

  const rearMount = state.pos.clone().add(rearOffset);
  const frontMount = state.pos.clone().add(frontOffset);

  const rear = solveWheelPhysics(rider, rearMount, state.rearComp, true, controls.gas, controls.brake, forward, rightVec, controls);
  const front = solveWheelPhysics(rider, frontMount, state.frontComp, false, controls.gas, controls.brake, forward, rightVec, controls);

  state.rearComp = rear.comp;
  state.frontComp = front.comp;
  state.frontGround = front.grounded; state.rearGround = rear.grounded;
  state.grounded = rear.grounded || front.grounded;

  return { euler, rear, front };
}

// Engine RPM, 6-speed auto/manual shifting, rev limiter, and wheel spin animation
function updateDrivetrain(rider, controls, forwardSpeed, rearRes, frontRes) {
  const state = rider.state;
  const gas = controls.gas;
  const currentMph = Math.max(0, forwardSpeed * MPH_PER_UNIT), sliding = state.slide > 0.15;
  const groundSpin = forwardSpeed * 0.08;   // wheel spin per step that matches the ground speed
  if (state.shiftCooldown > 0) state.shiftCooldown--;

  if (state.startTimer > 0) state.startTimer--;

  if (!state.engineOn) {
    // Engine off: the revs fall to zero and the bike just rolls
    state.rpm += (0 - state.rpm) * gainPerStep(0.1);
    if (state.rpm < 20) state.rpm = 0;
  } else if (forwardSpeed < -0.4) {
    // Reversing
    state.gear = 1;
    state.rpm = IDLE_RPM + Math.min(3500, Math.abs(forwardSpeed) * 280);
  } else if (rearRes.grounded) {
    // Wheel speed dictates engine RPM through the current gear ratio.
    // Higher gearRatio = shorter gears (lower top speed per gear, higher RPM at the same MPH)
    const gearMax = state.bike.gearMph[state.gear] / rider.setup.gearRatio;
    const targetRpm = IDLE_RPM + (currentMph / gearMax) * (REDLINE_RPM - IDLE_RPM);
    const wheelRpm = Math.min(targetRpm, state.rpm);
    // Pinning the throttle at low speed slips the clutch, so the engine revs up to where it has torque instead of bogging down
    const slipBoost = (gas && targetRpm < CLUTCH_RPM) ? (CLUTCH_RPM - targetRpm) * 0.8 * (state.gear === 1 ? 1 : 0.5) : 0;
    state.rpm += ((targetRpm + slipBoost) - state.rpm) * gainPerStep(state.startTimer > 0 ? 0.05 : 0.25);   // slow spool-up right after a start
    if (gas && state.wheelSlip > 0) state.rpm += (REDLINE_RPM * 0.96 - state.rpm) * gainPerStep(0.12 * state.wheelSlip);   // a spinning tyre lets the engine rev out

    // Smart auto-shift (unless the rider just shifted manually)
    if (state.shiftCooldown === 0) {
      // On a climb the gearbox stays in the gear that can hold the hill: no change up into a gear too weak for it, and a change down as soon as this one is
      const bike = state.bike, setup = rider.setup, upshift = bike.upshift || AUTO_UPSHIFT_RPM, hill = GRAVITY * Math.max(0, state.climb || 0) + ROLLING_RESISTANCE / BIKE_MASS;
      const holds = gear => getWheelDrive(bike, setup, gear, getGearRpm(bike, setup, gear, currentMph)) > hill * 1.08;
      if (gas && (sliding ? Math.min(state.rpm, targetRpm) : state.rpm) > upshift && state.gear < bike.gears) {
        if (state.climb < 0.06 || holds(state.gear + 1)) {
          state.gear++;
          state.shiftCooldown = stepsFor(AUTO_SHIFT_COOLDOWN);
        }
      } else if (state.gear > 1 && (wheelRpm < AUTO_DOWNSHIFT_RPM ||
        gas && state.climb > 0.06 && !holds(state.gear) && getGearRpm(bike, setup, state.gear - 1, currentMph) < upshift - 400)) {
        state.gear--;
        state.shiftCooldown = stepsFor(AUTO_SHIFT_COOLDOWN);
      }
    }
  } else {
    // Airborne: the rear wheel keeps the spin it had (momentum), the throttle spins it up and the
    // brake stops it. With no throttle the engine just follows the wheel instead of dropping to idle.
    if (gas) {
      state.rpm += (REDLINE_RPM - state.rpm) * gainPerStep(0.14);
    } else {
      const gearMax = state.bike.gearMph[state.gear] / rider.setup.gearRatio;
      const wheelRpm = IDLE_RPM + (Math.max(0, state.wheelSpinVel * 30) / gearMax) * (REDLINE_RPM - IDLE_RPM);
      state.rpm += (Math.min(REDLINE_RPM - 200, wheelRpm) - state.rpm) * gainPerStep(0.08);
    }
  }

  // Rev limiter bounce at redline
  if (state.rpm > REDLINE_RPM) {
    state.rpm = REDLINE_RPM - Math.random() * 180;
  }

  // Wheel spin: locked to the ground when touching it, free-spinning (with momentum) in the air
  const spinBefore = state.wheelSpinVel;
  if (rearRes.grounded) {
    state.wheelSpinVel = (state.engineOn ? groundSpin : 0) * (1 - (state.rearLock || 0));   // locked wheel when the engine is off (or the rear brake is on)
    if (gas && state.wheelSlip > 0) state.wheelSpinVel = groundSpin + ((state.rpm / REDLINE_RPM) * 0.65 - groundSpin) * state.wheelSlip;   // spinning up past the ground speed
  } else if (gas) {
    state.wheelSpinVel += ((state.rpm / REDLINE_RPM) * 0.65 - state.wheelSpinVel) * gainPerStep(0.06);
  } else if (controls.brake || controls.rearBrake > 0.1) {
    state.wheelSpinVel *= decayPerStep(controls.rearBrake > 0.1 ? 0.88 : 0.93);
  } else {
    state.wheelSpinVel *= decayPerStep(SPIN_COAST);
  }
  if (!rearRes.grounded && state.engineOn) {
    // In the air the wheel and the frame push on each other: speeding the wheel up rocks the nose back,
    // stopping it (rear brake) rocks the nose forward. The wheel just slowly coasting down barely does anything,
    // so a plain jump stays level instead of the nose dropping on its own
    const coasting = !gas && !controls.brake && !(controls.rearBrake > 0.1);
    if (gas) state.angVel.x -= perStep(AIR_THROTTLE_PITCH) * (0.4 + 0.6 * clamp(state.rpm / REDLINE_RPM, 0, 1));
    state.angVel.x -= (gas ? Math.max(0, state.wheelSpinVel - spinBefore) : state.wheelSpinVel - spinBefore) * AIR_WHEEL_REACTION * (coasting ? AIR_COAST_SHARE : 1);
  }
  state.wheelSpin += state.wheelSpinVel * TICK_SCALE;

  state.frontSpinVel = frontRes.grounded ? groundSpin : state.frontSpinVel * decayPerStep(FRONT_SPIN_COAST);
  state.frontSpin += state.frontSpinVel * TICK_SCALE;
}

// Nobody wipes out just because the bike ends up off its wheels: it costs health and the rider is stood back up where he fell.
// Only running out of health is a wipeout (and for AI riders, a respawn).
const TUMBLE_DAMAGE = 10, GLIDER_CRASH_DAMAGE = 30, TUMBLE_GRACE = 0.7;   // hp, hp, seconds of safety after being stood up
function tumbleRecover(rider, damage) {
  const s = rider.state;
  rider.health = Math.max(0, rider.health - damage);
  spawnPuffs(s.pos.x, s.pos.y + 0.8, s.pos.z, 10, 'spark');
  if (rider === player) playCrashSound();
  if (rider.health <= 0) { s.crashed = true; rider.onCrash(rider); return; }
  rider.glider.on = false; rider.gliderDeploy = 0;
  s.vel.multiplyScalar(0.2); s.vel.y = Math.max(0, s.vel.y);
  s.angVel.set(0, 0, 0);
  s.pitch = 0; s.roll = 0; s.steerAngle = 0; s.leanTarget = 0; s.groundBlend = 0;
  s.pos.y = getTerrainHeight(s.pos.x, s.pos.z) + 1.0;           // back on both wheels, same spot, same heading
  s.tumbleGrace = TUMBLE_GRACE / FIXED_STEP;
  resetRiderTracks(rider);
}


// ---- Looping out: pull the front wheel past the point of no return and the bike goes over backwards. The rider keeps his torso, head
// and arms upright, the bike comes out from under him and crashes out in front, and he lands on his feet. A second later the bike
// is back under him, where he stands, with everything as it was.
const BAIL = { angle: 1.31, time: 1.0, damage: 5 };       // nose-up angle (rad, about 75 degrees), seconds on foot, hp lost
function buildBailFigure(model) {
  const g = new THREE.Group();
  const boot = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.75 });
  const add = (geo, m, x, y, z, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = true; g.add(o); return o; };
  [-1, 1].forEach(sd => {
    add(new THREE.BoxGeometry(0.22, 0.3, 0.4), boot, sd * 0.16, 0.15, 0.05);
    add(new THREE.CylinderGeometry(0.115, 0.1, 0.95, 10), model.pantsMat, sd * 0.16, 0.78, 0);
    add(new THREE.CylinderGeometry(0.075, 0.065, 0.8, 8), model.jerseyMat, sd * 0.37, 1.55, 0.02, sd * 0.07);
    add(new THREE.SphereGeometry(0.085, 10, 8), boot, sd * 0.4, 1.12, 0.03);
  });
  add(new THREE.BoxGeometry(0.5, 0.3, 0.3), model.pantsMat, 0, 1.3, 0);
  add(new THREE.BoxGeometry(0.56, 0.78, 0.32), model.jerseyMat, 0, 1.78, 0);
  add(new THREE.SphereGeometry(0.25, 16, 16), model.helmetMat, 0, 2.38, 0.02);
  add(new THREE.BoxGeometry(0.32, 0.12, 0.2), model.visorMat, 0, 2.38, 0.2);
  g.scale.setScalar(RIDER_SCALE);
  return g;
}
function startBail(rider) {
  const s = rider.state, m = rider.model;
  botEvent('bail', (rider === player ? 'player' : 'rider#' + rider.id) + ' thrown off at ' + s.pos.x.toFixed(0) + ',' + s.pos.y.toFixed(0) + ',' + s.pos.z.toFixed(0));
  rider.health = Math.max(0, rider.health - BAIL.damage);
  if (rider === player) playCrashSound();
  if (rider.health <= 0) { s.crashed = true; rider.onCrash(rider); return; }
  m.group.updateMatrixWorld(true);
  const hip = new THREE.Vector3(0, 0.65, -0.1).applyMatrix4(m.group.matrixWorld);
  if (!rider.bailFig) rider.bailFig = buildBailFigure(m);
  const fig = rider.bailFig, gy = getTerrainHeight(hip.x, hip.z);
  fig.position.set(hip.x, Math.max(gy, hip.y - 1.3 * RIDER_SCALE), hip.z); fig.rotation.set(0, s.yaw, 0); fig.scale.setScalar(RIDER_SCALE);
  scene.add(fig);
  m.rider.visible = false; for (const a of m.arms) a.upper.visible = a.fore.visible = a.elbow.visible = a.glove.visible = false;
  rider.bail = {
    t: 0, fig, squash: 0, landed: false, fvy: Math.max(0, s.vel.y * 0.3), fv: new THREE.Vector3(s.vel.x * 0.6, 0, s.vel.z * 0.6),
    wreck: { pos: s.pos.clone(), vel: s.vel.clone(), pitch: s.pitch, roll: s.roll, yaw: s.yaw, av: Math.min(s.angVel.x, -0.012), hit: 0 },
  };
  s.engineOn = false; s.vel.set(0, 0, 0); s.angVel.set(0, 0, 0); s.pitch = 0; s.roll = 0; s.steerAngle = 0; s.leanTarget = 0; s.leanBack = 0; s.grounded = false;
  s.cgA = CG_AHEAD; s.cgH = CG_HEIGHT;
  rider.glider.on = false; rider.gliderDeploy = 0; rider.cruise = false;
  resetRiderTracks(rider);
}
function endBail(rider, silent) {
  const b = rider.bail, s = rider.state, m = rider.model;
  if (!b) return;
  rider.bail = null;
  scene.remove(b.fig);
  m.rider.visible = true;
  if (silent) return;
  const x = b.fig.position.x, z = b.fig.position.z;
  s.pos.set(x, getTerrainHeight(x, z) + s.restLength + s.wheelRadius - restSag(s.bike), z);
  s.vel.set(0, 0, 0); s.angVel.set(0, 0, 0); s.pitch = 0; s.roll = 0; s.groundBlend = 0; s.rearComp = 0; s.frontComp = 0; s.wheelSpinVel = 0; s.frontSpinVel = 0;
  s.engineOn = true; s.startTimer = 0; s.gear = 1; s.rpm = IDLE_RPM; s.tumbleGrace = TUMBLE_GRACE / FIXED_STEP; s.frontGround = true; s.rearGround = true;
  spawnPuffs(x, s.pos.y, z, 8, 'spark');
  resetRiderTracks(rider);
}
function stepBail(rider) {
  const b = rider.bail, s = rider.state, m = rider.model, fig = b.fig;
  b.t += FIXED_STEP;
  // the rider: falls the short way to his feet and keeps going a little
  const h = s.restLength + s.wheelRadius - restSag(s.bike);
  b.fvy -= perStep(GRAVITY);
  fig.position.x += b.fv.x * POSITION_STEP * TICK_SCALE; fig.position.z += b.fv.z * POSITION_STEP * TICK_SCALE; fig.position.y += b.fvy * POSITION_STEP * TICK_SCALE;
  const gy = getTerrainHeight(fig.position.x, fig.position.z);
  if (fig.position.y <= gy) {
    if (!b.landed) { b.landed = true; b.squash = clamp(-b.fvy * 0.06, 0.04, 0.2); spawnPuffs(fig.position.x, gy + 0.1, fig.position.z, 5, 'dirt'); }
    fig.position.y = gy; b.fvy = 0; b.fv.multiplyScalar(decayPerStep(0.93));
  }
  b.squash *= decayPerStep(0.93);
  fig.scale.set(RIDER_SCALE, RIDER_SCALE * (1 - b.squash), RIDER_SCALE);
  fig.rotation.y = s.yaw;
  fig.visible = !(rider === player && viewMode === 1);
  s.pos.set(fig.position.x, fig.position.y + h, fig.position.z);       // the camera and everyone aiming at you follow the rider
  s.vel.set(0, 0, 0);
  // the bike: thrown on forward, still turning over, then it hits the ground and slides to a stop on its side
  const w = b.wreck, g0 = getTerrainHeight(w.pos.x, w.pos.z);
  w.vel.y -= perStep(GRAVITY);
  w.pos.addScaledVector(w.vel, POSITION_STEP * TICK_SCALE);
  const floor = getTerrainHeight(w.pos.x, w.pos.z) + 0.8;
  const onGround = w.pos.y <= floor;
  if (onGround) {
    if (w.vel.y < -0.8 && w.hit < 3) { w.hit++; spawnPuffs(w.pos.x, floor - 0.6, w.pos.z, 6, 'spark'); spawnPuffs(w.pos.x, floor - 0.6, w.pos.z, 4, 'dirt'); if (rider === player) playCrashSound(); }
    w.pos.y = floor; w.vel.y = w.vel.y < 0 ? -w.vel.y * 0.25 : w.vel.y;
    w.vel.x *= decayPerStep(0.96); w.vel.z *= decayPerStep(0.96); w.av *= decayPerStep(0.9);
    w.pitch -= Math.PI * 2 * Math.round(w.pitch / (Math.PI * 2));
    w.pitch += (0 - w.pitch) * gainPerStep(0.04); w.roll += ((w.roll >= 0 ? 1.45 : -1.45) - w.roll) * gainPerStep(0.05);
  }
  w.pitch += w.av * TICK_SCALE;
  m.group.position.copy(w.pos); m.mudLow.value = w.pos.y - 0.75; m.group.rotation.set(w.pitch, w.yaw, w.roll, 'YXZ');
  if (b.t >= BAIL.time) endBail(rider);
  return { forward: new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)), forwardSpeed: 0 };
}

function checkCrash(rider, euler) {
  const state = rider.state;
  if (rider === player && !rider.bail && !state.frontGround && -state.pitch > BAIL.angle) { startBail(rider); return; }
  if (state.tumbleGrace > 0) { state.tumbleGrace--; return; }
  const headOffset = new THREE.Vector3(0, 1.75, 0).applyEuler(euler);
  const headWorld = state.pos.clone().add(headOffset);
  if (headWorld.y < getTerrainHeight(headWorld.x, headWorld.z) + 0.15) {
    tumbleRecover(rider, TUMBLE_DAMAGE);
  }
}

// ---- Hang glider flight ----------------------------------------------------------------------------
// Pops the wing out (from the ground it also gives a small hop) / folds it away again
function gliderAllowed() {
  const ms = game.mission;
  if (!ms || !ms.m.noGlider) return true;
  return game.debug || !!ms.glideOk || !!(profile.glider && MISSION_LOADOUT.glider);      // in the first mission: once the Commander takes off on his, if you have already unlocked it, or in debug mode
}
function toggleGlider(rider) {
  const s = rider.state, g = rider.glider;
  if (!s || s.crashed || rider.bail) return;
  if (rider === player && !gliderAllowed()) return;      // no hang glider in the first mission until the boss shows you
  if (rider === player) botEvent('glider', g.on ? 'folded' : 'opened');
  if (g.on) { g.on = false; return; }               // folded: the bike just drops
  g.on = true;
  const h0 = clamp(Math.hypot(s.vel.x, s.vel.z) * bulletWorldScale, s.grounded ? GLIDER.trimSpeed : GLIDER.minSpeed, GLIDER.maxSpeed);
  const v0 = s.vel.y * bulletWorldScale + (s.grounded ? GLIDER.launchHop : 0);
  g.gamma = clamp(Math.atan2(v0, h0), -0.9, 0.9);
  g.speed = Math.hypot(h0, Math.max(v0, -h0 * 2));
  g.alpha = 0;
  g.vy = v0;
  g.assist = s.grounded ? GLIDER.launchLift : 0;      // a ground launch gets a burst of lift that fades over a couple of seconds
  g.bank = 0;
  if (s.grounded) s.pos.y += 1.0;
  s.grounded = false;
}

// One fixed step of glider flight: constant-ish airspeed, tiny sink, bank to turn, dive to go faster
function stepGlide(rider, controls) {
  const s = rider.state, g = rider.glider, dt = FIXED_STEP;
  // W / Down tilts the wing forward (dive), S / Up tilts it back (flare). The wing's angle to the airflow decides the lift,
  // and the lift bends the flight path toward where the wing points: tilt back and you swing UP into a climb, trading
  // speed for height; tilt forward and you swing down and pick speed up. Nothing is faked: speed and height just trade.
  const dive = (controls.pitchDown ? 1 : (controls.kGas !== undefined ? controls.kGas : (controls.gas ? 1 : 0))) - (controls.pitchUp ? 1 : (controls.kBrake !== undefined ? controls.kBrake : (controls.brake ? 1 : 0))) + (controls.glideTilt || 0);   // W / S (or the pitch keys) and the left stick tilt the wing; the stick as far as it is pushed
  g.alpha += ((dive < 0 ? GLIDER.flareAlpha * Math.min(1, -dive) : dive > 0 ? GLIDER.diveAlpha * Math.min(1, dive) : 0) - g.alpha) * gainPerStep(0.05);   // wing angle relative to the airflow
  const sw = g.sweep || 0, push = rider.jet ? rider.jet.fire * JET.thrust * (rider.jet.power || 1) : 0;
  const v = g.speed, vt = GLIDER.trimSpeed * (1 + GLIDER.sweepTrim * sw), ratio = GLIDER.glideRatio + (GLIDER.sweepRatio - GLIDER.glideRatio) * sw;
  const stall = v < 36 ? Math.max(0.2, (v - 20) / 16) : 1;                          // too slow and the wing stops lifting
  const own = rider === player, over = own ? Math.min(1, Math.abs(g.bank) / GLIDER.maxBank) : 0, carve = over * clamp(g.alpha / GLIDER.flareAlpha, 0, 1);      // how far your wing is over, and how hard it is pulled round
  const liftRatio = Math.max(0, (v / vt) * (v / vt) * (1 + GLIDER.alphaLift * g.alpha * (1 - PLAYER_WING.carveClimb * carve)) * stall);   // 1 = just enough lift to hold the path
  const drag = GLIDER.gravity / ratio * (v / vt) * (v / vt) * (1 + 3 * g.alpha * g.alpha + PLAYER_WING.carveDrag * carve);
  g.gamma += (GLIDER.gravity * (liftRatio - Math.cos(g.gamma)) / v - GLIDER.pathDamping * (g.gamma + Math.atan(1 / GLIDER.glideRatio))) * dt;
  g.gamma = clamp(g.gamma, -1.05, 0.9);
  g.speed = clamp(v + (push - GLIDER.gravity * Math.sin(g.gamma) - drag) * dt, 15, 160 + GLIDER.sweepTop * sw);

  // Ridge lift: air blown up a slope that faces the wind (lets you soar along a ridge)
  let lift = 0;
  const wl = Math.hypot(GLIDER.windX, GLIDER.windZ), wx = GLIDER.windX / wl, wz = GLIDER.windZ / wl;
  const h0 = getTerrainHeight(s.pos.x, s.pos.z);
  const clearance = s.pos.y - h0;
  if (clearance < 300) {
    const slope = (getTerrainHeight(s.pos.x + wx * 40, s.pos.z + wz * 40) - h0) / 40;
    lift = GLIDER.windSpeed * clamp(slope, 0, 0.8) * (1 - smoothstep01((clearance - 40) / 240));
  }
  g.assist *= decayPerStep(0.992);
  const hSpeed = g.speed * Math.cos(g.gamma);
  g.vy = g.speed * Math.sin(g.gamma) + lift + g.assist;     // world climb rate: the path plus the rising air

  g.bank += (controls.steer * GLIDER.maxBank - g.bank) * gainPerStep(controls.analog ? 0.12 : own ? PLAYER_WING.keyBank : 0.04);   // a stick banks the wing quickly
  s.yaw += g.bank * GLIDER.turnRate * (1 + PLAYER_WING.dig * over * over * over + PLAYER_WING.carve * carve) * (1 - (1 - GLIDER.sweepTurn) * sw) * (rider.glideTurn || 1) * dt;
  s.steerAngle *= decayPerStep(0.9);

  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  const gs = rider.glideScale || 1;
  s.pos.x += sy * hSpeed * gs * dt; s.pos.z += cy * hSpeed * gs * dt; s.pos.y += g.vy * gs * dt;
  s.vel.set(sy * hSpeed * gs / bulletWorldScale, g.vy * gs / bulletWorldScale, cy * hSpeed * gs / bulletWorldScale);
  s.angVel.set(0, 0, 0);

  const wantPitch = -(g.gamma + g.alpha) * 0.9;   // the wing (and the bike hanging from it) points where the wing points
  s.pitch += (wantPitch - s.pitch) * gainPerStep(0.08);
  s.roll += (-g.bank * (0.7 + PLAYER_WING.lean * over * over) - s.roll) * gainPerStep(0.08);
  s.grounded = false;
  s.rearComp *= decayPerStep(0.9); s.frontComp *= decayPerStep(0.9);
  s.wheelSpinVel *= decayPerStep(SPIN_COAST); s.wheelSpin += s.wheelSpinVel * TICK_SCALE;
  s.frontSpinVel *= decayPerStep(FRONT_SPIN_COAST); s.frontSpin += s.frontSpinVel * TICK_SCALE;
  if (s.engineOn) s.rpm += (IDLE_RPM * 1.4 - s.rpm) * gainPerStep(0.05);
  resetRiderTracks(rider);

  // Touching the ground: a gentle touchdown puts you back on the bike, a hard hit is a wipeout
  const ground = getTerrainHeight(s.pos.x, s.pos.z);
  const hitWall = warehouseBoxAt(s.pos.x, s.pos.y, s.pos.z, 0.6) || obstacleAt(s.pos.x, s.pos.y, s.pos.z, 0.6);      // flew into the building's wall, a column or a crate
  if (s.pos.y <= ground + 1.2 || hitWall) {
    const n = getTerrainNormal(s.pos.x, s.pos.z);
    const impact = hitWall ? 1e3 : -(sy * g.speed * n.x + g.vy * n.y + cy * g.speed * n.z);
    g.on = false;
    if (impact > GLIDER.crashImpact) {
      if (rider === player) tumbleRecover(rider, GLIDER_CRASH_DAMAGE);
      else { s.crashed = true; rider.onCrash(rider); }
    } else {
      s.pos.y = ground + 1.3;
      s.pitch = 0; s.roll = 0;
      s.vel.y = 0;
      s.groundBlend = 0;
    }
  }

  const euler = new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ');
  syncBikeMeshes(rider, euler, g.speed / bulletWorldScale);
  return { forward: new THREE.Vector3(sy, 0, cy), forwardSpeed: g.speed / bulletWorldScale };
}

// The wing unfolds / folds over a fraction of a second
function updateGliderVisuals(dt) {
  for (const rider of [player, ...aiRiders]) {
    const m = rider.model;
    if (!m.glider) continue;
    const goal = rider.glider.on ? 1 : 0;
    rider.gliderDeploy += (goal - rider.gliderDeploy) * Math.min(1, dt * 9);
    if (Math.abs(goal - rider.gliderDeploy) < 0.01) rider.gliderDeploy = goal;
    m.glider.visible = rider.gliderDeploy > 0.02;
    if (m.setWingSweep && m.glider.visible) m.setWingSweep(smoothstep01(rider.glider.sweep || 0));
    const sc = Math.max(0.02, rider.gliderDeploy);
    m.glider.scale.set(sc * GLIDER.drawScale, sc * GLIDER.drawScale, sc * GLIDER.drawScale);
  }
}

// One fixed physics step for one rider, driven by `controls`.
// Returns { forward, forwardSpeed } (used by the player's camera/HUD),
// or null if the rider is already crashed.
function stepRider(rider, controls) {
  if (!rider.state || rider.state.crashed) return null;
  groundRefY = rider.state.pos.y;
  try { return stepRiderInner(rider, controls); } finally { groundRefY = -1e9; }
}
function stepRiderInner(rider, controls) {
  const state = rider.state;
  if (state.crashed) return null;
  if (rider.bail) return stepBail(rider);
  if (rider.glider.on) return stepGlide(rider, controls);
  if (rider.tires) controls = CAMP.limpControls(rider, controls);                       // riding on a flat (weapons/tires.js)

  // Gravity & air drag (drag grows steeply with speed, so a bike keeps its momentum until it is really flying)
  state.vel.y -= perStep(GRAVITY);
  const airSpeed = state.vel.length();
  state.vel.multiplyScalar(Math.max(0, 1 - perStep(AERO_DRAG * airSpeed * airSpeed / BIKE_MASS)));

  // Direction vectors (from this step's starting yaw)
  const forward = new THREE.Vector3(Math.sin(state.yaw), 0, Math.cos(state.yaw));
  const rightVec = new THREE.Vector3(-Math.cos(state.yaw), 0, Math.sin(state.yaw));
  const forwardSpeed = state.vel.dot(forward);

  applySteeringAndLean(state, controls, forwardSpeed);
  applyPitchControls(state, controls);
  if (rider.jet && rider.jet.fire > 0.02) {                                          // jets on the ground (or in a jump): a hard shove from behind, fading out as you near their top speed
    const room = clamp((JET.groundTop - forwardSpeed * bulletWorldScale) / 40, 0, 1);
    state.vel.addScaledVector(forward, perStep(JET.thrust * JET.groundShare * rider.jet.fire * (rider.jet.power || 1) * room / bulletWorldScale / 60));
  }
  integrateMotion(state);
  collideWarehouse(state);
  collideObstacles(state);

  const { euler, rear, front } = solveWheels(rider, controls, forward, rightVec);

  updateDrivetrain(rider, controls, forwardSpeed, rear, front);
  checkCrash(rider, euler);
  if (rider.bail) return { forward, forwardSpeed: 0 };                                 // just looped out: the bike is a wreck now (see stepBail)
  syncBikeMeshes(rider, euler, forwardSpeed);
  layRiderTracks(rider, euler, rear.grounded, front.grounded);

  return { forward, forwardSpeed };
}

// The HUD and engine sound are updated once per DRAWN frame (not per physics step), from this
const hudInfo = { forwardSpeed: 0, gas: false };

// One fixed step for the player: physics, then camera + light
function stepPlayer() {
  const controls = getKeyboardControls();
  if (controls.brake || player.state.crashed || !player.state.engineOn) player.cruise = false;   // braking, a crash or killing the engine cancels cruise
  if (player.bail) { controls.fire = controls.gun1 = controls.gun2 = controls.gun3 = false; controls.gas = false; controls.gasAmt = 0; }
  if (player.cruise && !player.glider.on) { controls.gas = true; controls.gasAmt = 1; }
  if (!player.state.engineOn || player.state.startTimer > 0) { controls.gas = false; controls.gasAmt = 0; }   // no power while the engine is off or cranking
  const fireMain = controls.fire || controls.gun1, any = fireMain || controls.gun2;
  if (game.paused || player.state.crashed) lookToggled = false;
  look.held = (lookToggleMode ? lookToggled : heldAct('behind')) && !game.paused;
  look.amt += ((look.held ? 1 : 0) - look.amt) * gainPerStep(0.2);
  if (Math.abs(look.amt - (look.held ? 1 : 0)) < 0.002) look.amt = look.held ? 1 : 0;
  const behind = look.amt > 0.5;
  {                                                                   // which triggers were just pressed (for the semi-automatic pistol)
    const linkedFire = player.gunLink && controls.fire && !behind;
    const held = [!behind && (linkedFire || fireMain), !behind && (linkedFire || controls.gun2), behind ? (any || controls.gun3) : controls.gun3];
    player.semiRise = held.map((h, i) => h && !player.semiPrev[i]); player.semiPrev = held;
  }
  if (behind && !player.gunOn[2] && player.semiRise[2]) {              // looking back with a pistol: it fires backward, over the shoulder
    for (let gi = 0; gi < 2; gi++) if (player.gunOn[gi] && isSemi(player, gi)) { fireSemi(player, gi, true); break; }
  }
  stepAmmo(player);
  if (!heldAct('melee')) player.punchSide = 0; else if (!player.punchSide) player.punchSide = punchSide(player);      // (the side is chosen when you press, and kept until you let go)
  const canPunch = !game.paused && !player.bail;
  stepMelee(player, canPunch && (heldAct('meleeL') || player.punchSide > 0), canPunch && (heldAct('meleeR') || player.punchSide < 0));
  // a hard point loaded with rockets fires with that hard point's own trigger (left/right front gun, or the rear gun): see weapons/rockets.js
  if (CAMP.fireRockets) CAMP.fireRockets([
    !behind && (controls.fire || controls.gun1),
    !behind && ((player.gunLink && controls.fire) || controls.gun2),
    behind ? (any || controls.gun3) : controls.gun3,
  ], behind);
  // looking back: the fire keys work the rear gun instead of the front ones
  if (behind) { stepGun(player, [false, false], player.gunLink); stepRearGun(player, any || controls.gun3); }
  else {
    stepRearGun(player, controls.gun3);                                         // the 3 key always fires the rear gun
    if (player.gunLink && controls.fire) stepGun(player, [true, true], true);   // linked: the fire key shoots every gun that is on, in step
    else stepGun(player, [fireMain, controls.gun2], false);                      // the 1 and 2 keys always fire just their own gun, linked or not
  }
  if (pad.on && (pad.rx || pad.ry) && !viewMode) {                      // right stick: orbit the chase camera (the camera button re-centers)
    camOrbit.yaw = ((camOrbit.yaw - pad.rx * 2.6 * FIXED_STEP + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    camOrbit.pitch = clamp(camOrbit.pitch + pad.ry * 1.4 * FIXED_STEP, -0.5, 1.1);
  }
  player.sweepKey = (controls.jet || 0) > 0.05;
  stepJets(player, controls.jet || 0);
  if (CAMP.beforePlayer) CAMP.beforePlayer(controls);
  const result = stepRider(player, controls);
  if (!result) return;
  updateGForce(result.forward);

  // Kept inside the fixed step so camera smoothing behaves the same as before
  updateShadowLight();
  updateChaseCamera(result.forward);
  applyViewVisibility();
  hudInfo.forwardSpeed = result.forwardSpeed;
  hudInfo.gas = controls.gas && !player.glider.on;   // W dives the glider; it is not engine throttle
}


/* ============================================================================
   12. VISUAL SYNC (bike meshes, shadow light, chase camera)
   ========================================================================== */

// Copies a rider's physics state onto its bike's 3D parts
function placeLimb(mesh, a, b, radiusScale) {
  _armD.set(b.x - a.x, b.y - a.y, b.z - a.z);
  const len = _armD.length();
  mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(_armUp, _armD.multiplyScalar(1 / (len || 1)));
}
// Two-bone arm from each shoulder to the matching grip; the elbow bends out and down
const _zAxis = new THREE.Vector3(0, 0, 1);
function updateRiderArms(model, barAngle) {
  const rider = model.rider, hb = model.handlebar;
  const cy = Math.cos(barAngle), sy = Math.sin(barAngle);
  const fp = viewMode === 2 && model === player.model;   // first person: the upper arm is drawn on past the shoulder, out of the picture, so it never ends or gets cut in view
  const shoulder = ARM.shoulder, upperLen = ARM.upper, foreLen = ARM.fore;
  const hideArms = fp && look.amt > 0.5;      // looking behind from the saddle: the arms are in front of you, out of the picture
  for (const arm of model.arms) {
    const side = arm.side;
    arm.upper.visible = arm.fore.visible = arm.elbow.visible = arm.glove.visible = !hideArms;
    _armS.set(side * shoulder[0], shoulder[1], shoulder[2]).applyEuler(rider.rotation).add(rider.position);
    _armG.set(hb.position.x + side * ARM.grip * cy, hb.position.y, hb.position.z - side * ARM.grip * sy);
    if (model.meleeSide === side && model.meleeExt > 0) {                        // punching: the glove leaves the grip and flies out to that side
      _armD.set(side * 0.95, 0.08, 0.3).normalize();
      const L = upperLen + foreLen - 0.03, e = model.meleeExt;
      _armG.set(_armG.x + (_armS.x + _armD.x * L - _armG.x) * e, _armG.y + (_armS.y + _armD.y * L - _armG.y) * e, _armG.z + (_armS.z + _armD.z * L - _armG.z) * e);
    }
    if (side === -1 && model.backAim > 0.02 && !(model.meleeSide === side && model.meleeExt > 0)) {   // the right arm bends back with the pistol
      _armD.set(-0.22, 0.12, -1).normalize();
      const L = upperLen + foreLen - 0.05, e = model.backAim;
      _armG.set(_armG.x + (_armS.x + _armD.x * L - _armG.x) * e, _armG.y + (_armS.y + _armD.y * L - _armG.y) * e, _armG.z + (_armS.z + _armD.z * L - _armG.z) * e);
      if (!model.pistol) { model.pistol = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.26), new THREE.MeshStandardMaterial({ color: 0x25272b, roughness: 0.4, metalness: 0.6 })); arm.glove.parent.add(model.pistol); }
      model.pistol.visible = e > 0.5;
      model.pistol.position.set(_armG.x + _armD.x * 0.12, _armG.y + 0.02, _armG.z + _armD.z * 0.12);
      model.pistol.quaternion.setFromUnitVectors(_zAxis, _armD);
    } else if (side === -1 && model.pistol) model.pistol.visible = false;
    _armD.set(_armG.x - _armS.x, _armG.y - _armS.y, _armG.z - _armS.z);
    const reach = _armD.length();
    const dist = Math.min(reach, upperLen + foreLen - 0.02);
    _armD.multiplyScalar(1 / (reach || 1));
    const h = Math.sqrt(Math.max(0, upperLen * upperLen - (dist / 2) * (dist / 2)));
    _armP.set(side * 1.0, -0.35, 0.1);
    _armP.addScaledVector(_armD, -_armP.dot(_armD));        // bend direction, square to the arm
    _armP.normalize();
    _armE.set(_armS.x + _armD.x * dist / 2 + _armP.x * h, _armS.y + _armD.y * dist / 2 + _armP.y * h, _armS.z + _armD.z * dist / 2 + _armP.z * h);
    if (fp) { _armE.set(_armG.x + (_armE.x - _armG.x) * 1.75, _armG.y + (_armE.y - _armG.y) * 1.75, _armG.z + (_armE.z - _armG.z) * 1.75); _armD.set(side * 0.2, -0.4, -0.9).normalize(); _armP.set(_armE.x + _armD.x * ARM_FP_EXTEND, _armE.y + _armD.y * ARM_FP_EXTEND, _armE.z + _armD.z * ARM_FP_EXTEND); placeLimb(arm.upper, _armP, _armE); }
    else placeLimb(arm.upper, _armS, _armE);
    placeLimb(arm.fore, _armE, _armG);
    arm.elbow.position.set(_armE.x, _armE.y, _armE.z);
    arm.glove.position.set(_armG.x, _armG.y, _armG.z);
  }
}

function syncBikeMeshes(rider, euler, forwardSpeed) {
  const state = rider.state;
  const model = rider.model;

  model.group.position.copy(state.pos); model.mudLow.value = state.pos.y - 0.75;
  model.group.rotation.copy(euler);

  // Lean over the tyre contact patch, not around the bike's middle: shift the bike sideways by
  // however far the lean would have swung the tyres off their path
  const leanAngle = state.roll - state.terrainRoll * BALANCE.bikeRollFollow;
  if (state.grounded && Math.abs(leanAngle) > 1e-4) {
    const h = state.restLength - 0.5 * (state.rearComp + state.frontComp) + state.wheelRadius;
    const straight = new THREE.Euler(euler.x, euler.y, euler.z - leanAngle, 'YXZ');
    const withLean = new THREE.Vector3(0, -h, 0).applyEuler(euler);
    const noLean = new THREE.Vector3(0, -h, 0).applyEuler(straight);
    model.group.position.x += noLean.x - withLean.x;
    model.group.position.z += noLean.z - withLean.z;
  }

  const bs = rider.bossScale || 1;
  if (bs !== 1) {                                       // the boss: scaled about his tyres' contact point so he still sits on the ground
    model.group.scale.setScalar(bs);
    model.group.position.y += (state.restLength - 0.5 * (state.rearComp + state.frontComp) + state.wheelRadius) * (bs - 1);
  }

  // Normalized lateral cornering load (0 = straight, 1 = max side load)
  const lateralLoad = Math.min(1, Math.abs(state.steerAngle * forwardSpeed) * 0.18);
  // ~0.5 inch (0.018 units) max runout & slight spoke flex under peak side load
  const runoutOffset = Math.sin(state.wheelSpin) * 0.018 * lateralLoad;
  const sideDeflection = -Math.sign(state.steerAngle) * 0.014 * lateralLoad;

  // Rear wheel locked to swingarm plane + subtle stress runout
  model.rearWheel.hub.position.set(
    sideDeflection + runoutOffset,
    -(state.restLength - state.rearComp),
    -state.wheelBase / 2
  );
  model.rearWheel.hub.rotation.set(0, 0, sideDeflection * 0.8);
  model.rearWheel.spin.rotation.x = state.wheelSpin;

  // Front wheel locked to steering head + subtle stress runout
  model.frontWheel.hub.position.set(
    sideDeflection - runoutOffset,
    -(state.restLength - state.frontComp),
    state.wheelBase / 2
  );
  const drawnBars = state.steerAngle * 0.6 + state.steerInput * STEERING.barDisplay - clamp(state.slipAngle, -0.75, 0.75) * 0.9;      // in a slide the front wheel keeps pointing where the bike is going
  model.frontWheel.hub.rotation.set(0, drawnBars, sideDeflection * 0.8);
  model.frontWheel.spin.rotation.x = state.frontSpin;
  if (rider.tires) CAMP.drawTires(rider);
  updateSwingarm(model);

  // Front fork aligned with steering angle and compression
  model.frontFork.position.set(0, 0.35 - state.frontComp * 0.5, 1.09);
  model.frontFork.rotation.set(-0.35, drawnBars, 0, 'YXZ');
  model.handlebar.rotation.set(0, drawnBars, 0);

  // The rider balances closer to upright than the bike: undo part of the slope tilt on him
  state.groundBlend += ((state.grounded ? 1 : 0) - state.groundBlend) * gainPerStep(0.1);
  model.rider.rotation.set(
    -(1 - BALANCE.riderPitchFollow) * state.terrainPitch * state.groundBlend - LEAN.tilt * state.leanBack,
    0,
    (BALANCE.riderRollFollow - BALANCE.bikeRollFollow) * state.terrainRoll * state.groundBlend
  );
  model.rider.position.z = -0.1 - (state.leanBack > 0 ? LEAN.bodyBack : LEAN.bodyFwd) * state.leanBack;   // his body shifts back over the rear wheel / forward over the bars
  { const want = rider === player && look.amt > 0.5 && !rider.gunOn[2] && [0, 1].some(i => rider.gunOn[i] && isSemi(rider, i)) ? 1 : 0;      // the pistol hand swings back while you look behind
    rider.backAim = (rider.backAim || 0) + (want - (rider.backAim || 0)) * 0.3; model.backAim = rider.backAim; }
  model.meleeSide = rider.melee && rider.melee.t > 0 ? rider.melee.side : 0;
  model.meleeExt = 0;
  if (rider.melee && rider.melee.total && rider.melee.t > 0) {                         // the glove snaps out almost at once, holds a beat, then eases home
    const p = 1 - rider.melee.t / rider.melee.total;
    model.meleeExt = p < 0.12 ? 1 - Math.pow(1 - p / 0.12, 3) : p < 0.3 ? 1 : 1 - smoothstep01((p - 0.3) / 0.7);
  }
  updateRiderArms(model, drawnBars);
}

// Keeps the shadow-casting sun centered on the player
function setShadowDistance(d) { shadowFar.dist = d; shadowFar.valid = false; }
function updateFarShadow(p) {
  const E = shadowFar.dist, now = performance.now();
  const moved = Math.hypot(p.x - shadowFar.cx, p.z - shadowFar.cz);
  if (shadowFar.valid && moved < E * 0.2 && now - shadowFar.last < 4000) return;           // redrawn when you have gone a fifth of the way out, or now and then as the sun moves
  _shC.copy(p); _shC.x = Math.round(_shC.x / 64) * 64; _shC.z = Math.round(_shC.z / 64) * 64;   // a coarse grid, so it jumps rarely...
  snapToShadowTexels(_shC, E, farLight.shadow.mapSize.x);                                                         // ...and always by whole texels, so the shadows keep their place
  shadowFar.cx = _shC.x; shadowFar.cy = _shC.y; shadowFar.cz = _shC.z; shadowFar.valid = true; shadowFar.last = now;
  const sh = farLight.shadow, c = sh.camera, ts = 2 * E / sh.mapSize.x;
  c.left = -E; c.right = E; c.top = E; c.bottom = -E; c.near = 1; c.far = Math.max(E * 1.6, NEAR_SHADOW_D) + E * 1.8; c.updateProjectionMatrix();
  sh.bias = -0.0004; sh.normalBias = ts * 1.2;
  const back = Math.max(E * 1.6, NEAR_SHADOW_D);   // far enough back that a giant tree's crown, thousands of units along a low sun's ray, is still inside the shadow camera
  farLight.position.set(shadowFar.cx + sky.lightDir.x * back, shadowFar.cy + sky.lightDir.y * back, shadowFar.cz + sky.lightDir.z * back);
  farLight.target.position.set(shadowFar.cx, shadowFar.cy, shadowFar.cz);
  sh.needsUpdate = true;
}
// Shadow maps are centred on a grid of whole shadow-map texels, measured across the sun's own picture plane. Centring on the
// exact player position would slide the whole map by a fraction of a texel every step, so every shadow edge would shimmer.
const _snapR = new THREE.Vector3(), _snapU = new THREE.Vector3();
function snapToShadowTexels(c, extent, mapSize) {
  const d = sky.lightDir, t = 2 * extent / mapSize;
  _snapR.set(d.z, 0, -d.x).normalize();                                                  // sideways in the sun's picture (horizontal, across the rays)
  _snapU.set(d.y * d.x, -(d.x * d.x + d.z * d.z), d.y * d.z).normalize();                // up/down in the sun's picture
  const a = c.x * _snapR.x + c.y * _snapR.y + c.z * _snapR.z, b = c.x * _snapU.x + c.y * _snapU.y + c.z * _snapU.z;
  const da = a - Math.round(a / t) * t, db = b - Math.round(b / t) * t;
  c.x -= _snapR.x * da + _snapU.x * db; c.y -= _snapR.y * da + _snapU.y * db; c.z -= _snapR.z * da + _snapU.z * db;
  return c;
}
const _shC = new THREE.Vector3();
const NEAR_SHADOW_D = 3200;                      // how far back along the sun's rays the close shadow camera sits
function updateShadowLight() {
  const p = player.state.pos;
  updateFarShadow(p);
  snapToShadowTexels(_shC.copy(p), SHADOW_EXTENT, dirLight.shadow.mapSize.x);
  dirLight.position.set(_shC.x + sky.lightDir.x * NEAR_SHADOW_D, _shC.y + sky.lightDir.y * NEAR_SHADOW_D, _shC.z + sky.lightDir.z * NEAR_SHADOW_D);
  dirLight.target.position.copy(_shC);
}

// Smooth chase camera that stays above the terrain
const WORLD_UP = new THREE.Vector3(0, 1, 0);

// ---- First-person view (C cycles: 0 chase, 1 first person with just the crosshair, 2 first person with bars, arms, guns, glider)
const FP_EYE = new THREE.Vector3(0, 1.99, -0.5);        // the rider's eyes, in the bike's own frame
const FP_LOOK_DOWN = 0.3;   // radians: a rider glances a little down at the bars, so they show at the bottom of the picture (the crosshair is placed separately, so it stays on the guns' line)
const _fpFlip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _fpDown = new THREE.Quaternion(), _fpAxisX = new THREE.Vector3(1, 0, 0), _fpAxisY = new THREE.Vector3(0, 1, 0), _fpTurn = new THREE.Quaternion();
const _fpEuler = new THREE.Euler(), _fpQuat = new THREE.Quaternion(), _fpTarget = new THREE.Quaternion(), _fpV = new THREE.Vector3();
let fpQuatReady = false;

// The crosshair: a floating, side-lit metal ring (light from the upper left), drawn pixel by pixel.
// 5 px notches centred on 1 px cross lines; every size is odd so the lines sit exactly in the middle.
const crosshairEl = document.createElement('canvas');
const rearCrosshairEl = document.createElement('canvas');             // the same crosshair, 30% smaller, used when looking behind
const CROSS_R = 38, CROSS_SIZE = 2 * (CROSS_R + 10) + 1, CROSS_C = CROSS_R + 10;
const CROSS_R_REAR = Math.round(CROSS_R * 0.7), CROSS_SIZE_REAR = 2 * (CROSS_R_REAR + 10) + 1, CROSS_C_REAR = CROSS_R_REAR + 10;
function paintCrosshair(el, R, notchHalf) {
  // Drawn at the screen's real pixel density with anti-aliased edges.
  // Everything stays centred on one pixel: odd-width notches around 1 px cross lines.
  const SIZE = 2 * (R + 10) + 1, C = R + 10;
  const dpr = window.devicePixelRatio || 1;
  el.width = el.height = Math.round(SIZE * dpr);
  el.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;display:' + el.style.display + ';z-index:5;width:' + SIZE + 'px;height:' + SIZE + 'px';
  const c = el.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, SIZE, SIZE);
  const m = C + 0.5;                                                  // m = centre of the middle pixel
  const HI = '#8a8e96', EDGE = '#5a5d66', MID = '#3a3c42', LO = '#141518', WIRE = '#282a2e';
  const lit = (col0, col1, r) => { const g = c.createLinearGradient(m - r, m - r, m + r, m + r); g.addColorStop(0.15, col0); g.addColorStop(0.85, col1); return g; };
  const sc = R / CROSS_R, nw = 2 * notchHalf + 1;
  const notches = () => {
    const a = R - Math.round(12 * sc), b = R + Math.round(6 * sc), len = b - a + 1, k = C;       // whole-pixel boxes: pixels a..b on each side
    for (const x0 of [k + a, k - b]) {
      const h = c.createLinearGradient(0, k - notchHalf, 0, k + notchHalf + 1);
      for (const [o, col] of [[0, HI], [0.3, EDGE], [0.5, MID], [0.8, MID], [1, LO]]) h.addColorStop(o, col);
      c.fillStyle = h; c.fillRect(x0, k - notchHalf, len, nw);
      const v = c.createLinearGradient(k - notchHalf, 0, k + notchHalf + 1, 0);
      for (const [o, col] of [[0, HI], [0.3, EDGE], [0.5, MID], [0.8, MID], [1, LO]]) v.addColorStop(o, col);
      c.fillStyle = v; c.fillRect(k - notchHalf, x0, nw, len);
    }
  };
  // the ring: three 1 px strokes lit from the upper left (outer lit side bright, inner lit side on the far side)
  c.lineWidth = 1.05;
  for (const [dr, g] of [[1, lit(HI, LO, R)], [0, lit(EDGE, MID, R)], [-1, lit(LO, HI, R)]]) { c.strokeStyle = g; c.beginPath(); c.arc(m, m, R + dr, 0, Math.PI * 2); c.stroke(); }
  c.fillStyle = WIRE; c.fillRect(C - R + 3, C, 2 * R - 5, 1); c.fillRect(C, C - R + 3, 1, 2 * R - 5);
  notches();
}
function drawCrosshair() { paintCrosshair(crosshairEl, CROSS_R, 2); paintCrosshair(rearCrosshairEl, CROSS_R_REAR, 1); }
drawCrosshair();
document.body.appendChild(crosshairEl);
document.body.appendChild(rearCrosshairEl);
window.addEventListener('resize', drawCrosshair);

let camSnap = false;
function setViewMode(mode) {
  if (!mode) camSnap = true;                           // back to the chase camera: put it straight behind the bike, with no swing across from where it was
  viewMode = mode;
  camera.fov = mode ? camSettings.fovFP : camSettings.fovChase;
  camera.near = mode ? 0.25 : 2.0;
  camera.updateProjectionMatrix();
  fpQuatReady = false;
  crosshairEl.style.display = mode ? 'block' : 'none';
  rearCrosshairEl.style.display = 'none';
  applyViewVisibility();
}

// What of the bike you see from the saddle: nothing (mode 1), or the bars, arms, guns and glider but not the rider's own body (mode 2)
function applyViewVisibility() {
  const m = player.model;
  m.group.visible = viewMode !== 1;
  m.rider.visible = viewMode === 0 && !player.bail;
}

function updateFirstPersonCamera() {
  const s = player.state;
  _fpEuler.set(s.pitch, s.yaw, s.roll, 'YXZ');
  _fpTarget.setFromEuler(_fpEuler);
  if (!fpQuatReady) { _fpQuat.copy(_fpTarget); fpQuatReady = true; }
  else _fpQuat.slerp(_fpTarget, gainPerStep(0.5));        // takes the harshest bumps out of the picture, never the lean or slope
  camera.position.copy(_fpV.copy(FP_EYE).applyEuler(_fpEuler).add(s.pos));
  _fpTurn.setFromAxisAngle(_fpAxisY, Math.PI * (1 - look.amt));     // a camera looks down its own -Z; the bike's front is +Z, hence the half turn (none at all when looking behind)
  camera.quaternion.copy(_fpQuat).multiply(_fpTurn).multiply(_fpDown.setFromAxisAngle(_fpAxisX, -FP_LOOK_DOWN));
}

// Puts the crosshair where the guns point at infinite distance (straight along the bike), however the camera lags
function updateCrosshair() {
  const show = viewMode && !game.paused;
  const back = look.amt > 0.5;
  const wantFront = show && !back ? 'block' : 'none', wantRear = show && back ? 'block' : 'none';
  if (crosshairEl.style.display !== wantFront) crosshairEl.style.display = wantFront;
  if (rearCrosshairEl.style.display !== wantRear) rearCrosshairEl.style.display = wantRear;
  if (!show) return;
  const s = player.state;
  _fpEuler.set(s.pitch, s.yaw, s.roll, 'YXZ');
  _fpV.set(0, 0, back ? -1 : 1).applyEuler(_fpEuler).multiplyScalar(20000).add(camera.position);   // straight ahead of the guns (or straight back from the rear gun)
  camera.updateMatrixWorld();
  _fpV.project(camera);
  const x = Math.round((_fpV.x * 0.5 + 0.5) * window.innerWidth), y = Math.round((-_fpV.y * 0.5 + 0.5) * window.innerHeight);
  const dpr = window.devicePixelRatio || 1;   // land on whole device pixels so the lines stay sharp
  const el = back ? rearCrosshairEl : crosshairEl, C = back ? CROSS_C_REAR : CROSS_C;
  el.style.transform = 'translate(' + (Math.round((x - C) * dpr) / dpr) + 'px,' + (Math.round((y - C) * dpr) / dpr) + 'px)';
}

// Drag the camera round the bike with the left mouse button; it stays where you leave it until the camera-distance key re-centers it.
// That key cycles close / medium / far follow distances (and when the camera has been dragged off centre, the first press just re-centers it).
const _camX = new THREE.Vector3(1, 0, 0);
const _camLookPt = new THREE.Vector3(), _camReach = new THREE.Vector3();
const camOrbit = { yaw: 0, pitch: 0 };
const CAM_DISTS = [{ name: 'Close', k: 0.6 }, { name: 'Medium', k: 1 }, { name: 'Far', k: 1.7 }];
let camDistIdx = 1;
let gliderCamIdx = 2;      // while gliding the chase camera sits far back by default; it only changes when you cycle the distance during a flight
// Each game mode starts with its own third-person field of view (mission 1 and the other missions 40, free ride and Just Ride 50),
// unless you already changed the slider while playing that mode.
function setModeFov(mode, deg) {
  fovMode = mode;
  let mine = ''; try { mine = loadSetting('cam2.fovChase.' + mode, ''); } catch (e) {}
  const v = (mine !== '' && !isNaN(parseFloat(mine))) ? parseFloat(mine) : deg;
  camSettings.fovChase = v;
  const el = document.getElementById('fov-chase'), out = document.getElementById('fov-chase-val');
  if (el) el.value = v; if (out) out.innerHTML = Math.round(v) + '&deg;';
  applyFov();
}
function defaultCamera() { camDistIdx = 1; camOrbit.yaw = 0; camOrbit.pitch = 0; camOccScale = 1; if (viewMode) setViewMode(0); }   // every level starts on the medium chase camera
function cycleCamDist() {
  if (viewMode) { setViewMode(0); return; }       // from first person, V goes straight back to the chase camera
  if (Math.abs(camOrbit.yaw) > 0.01 || Math.abs(camOrbit.pitch) > 0.01) { camOrbit.yaw = 0; camOrbit.pitch = 0; showCamNote('Camera re-centered'); return; }
  if (player.glider.on) { gliderCamIdx = (gliderCamIdx + 1) % CAM_DISTS.length; showCamNote('Glider camera: ' + CAM_DISTS[gliderCamIdx].name); return; }
  camDistIdx = (camDistIdx + 1) % CAM_DISTS.length;
  showCamNote('Camera: ' + CAM_DISTS[camDistIdx].name);
}
let camNoteEl = null, camNoteT = 0;
function showCamNote(text) {
  if (!camNoteEl) { camNoteEl = document.createElement('div'); camNoteEl.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);padding:6px 16px;border-radius:999px;background:rgba(0,0,0,0.55);color:#fff;font:600 16px Calibri,Segoe UI,sans-serif;pointer-events:none;z-index:5;transition:opacity 0.4s'; document.body.appendChild(camNoteEl); }
  camNoteEl.textContent = text; camNoteEl.style.opacity = 1;
  clearTimeout(camNoteT); camNoteT = setTimeout(() => { camNoteEl.style.opacity = 0; }, 1200);
}
/* ----------------------------------------------------------------------------
   12b. REAR-VIEW MIRROR (key N, or D-pad down)
   One button goes round: the whole mirror, only its glass, no mirror. The world behind the bike is drawn a second time into a small picture (with the shadows
   that are already there), and the glass shows it the wrong way round, as a mirror does. The crosshair in the glass is where the rear gun points; it turns red
   when the aim assist has somebody. While you look behind there is no mirror.
   -------------------------------------------------------------------------- */
const MIRROR_MODES = ['Off', 'Glass only', 'Full'];
const MIRROR = { aspect: 3.5, fov: 17, down: 0.02 };        // the glass (width / height), the height of its view in degrees, and how far it looks down (radians)
const mirror = { mode: clamp(parseInt(loadSetting('mirror', GFX_PHONE ? '0' : '2'), 10) || 0, 0, 2), shown: false, room: 0, wide: 0, scene: null, cam: null, view: null, body: null, glass: null, rt: null, ready: false, last: 0 };
function setMirrorMode(mode) {
  mirror.mode = mode; saveSetting('mirror', String(mode));
  const el = document.getElementById('mirror-mode'); if (el) el.value = String(mode);
}
{ const el = document.getElementById('mirror-mode'); if (el) { el.value = String(mirror.mode); el.addEventListener('change', () => { setMirrorMode(+el.value); el.blur(); }); } }
function cycleMirror() { setMirrorMode((mirror.mode + 2) % 3); showCamNote('Mirror: ' + MIRROR_MODES[mirror.mode]); }

// The outline of the glass and its housing: a wide rounded shape, a little narrower at the bottom
function mirrorShape(w, h, r, S = THREE.Shape) {
  const s = new S(), X = w / 2, Y = h / 2, k = 0.955, x1 = X * k;       // k: how much narrower the bottom is
  s.moveTo(-X + r, Y); s.quadraticCurveTo(0, Y * 1.05, X - r, Y); s.quadraticCurveTo(X, Y, X - 0.002, Y - r); s.lineTo(x1 + 0.004, -Y + r);
  s.quadraticCurveTo(x1, -Y, x1 - r, -Y); s.quadraticCurveTo(0, -Y * 1.05, -x1 + r, -Y); s.quadraticCurveTo(-x1, -Y, -x1 - 0.004, -Y + r); s.lineTo(-X + 0.002, Y - r); s.quadraticCurveTo(-X, Y, -X + r, Y);
  return s;
}
function buildMirror() {
  const W = 1, H = 1 / MIRROR.aspect, sc = mirror.scene = new THREE.Scene(), body = mirror.body = new THREE.Group();
  mirror.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 20); mirror.cam.position.z = 10;
  mirror.view = new THREE.PerspectiveCamera(MIRROR.fov, MIRROR.aspect, 0.5, camera.far);
  mirror.sky = new THREE.HemisphereLight(0xffffff, 0x4a4036, 0.8); mirror.sun = new THREE.DirectionalLight(0xffffff, 0.8); mirror.sun.position.set(-3, 6, 7); sc.add(mirror.sky, mirror.sun);
  const plastic = new THREE.MeshStandardMaterial({ color: 0x25262a, roughness: 0.6 }), metal = new THREE.MeshStandardMaterial({ color: 0x3a3c41, roughness: 0.45, metalness: 0.3 });
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; body.add(m); return m; };
  const rim = mirrorShape(W + 0.05, H + 0.05, 0.085); rim.holes.push(mirrorShape(W - 0.004, H - 0.004, 0.06, THREE.Path));
  add(new THREE.ExtrudeGeometry(rim, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 5, curveSegments: 14 }), plastic, 0, 0, 0);
  add(new THREE.ExtrudeGeometry(mirrorShape(W + 0.02, H + 0.02, 0.085), { depth: 0.09, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.03, bevelSegments: 6, curveSegments: 14 }), plastic, 0, 0.012, -0.16);
  add(new THREE.CylinderGeometry(0.024, 0.034, 0.3, 16), metal, 0, H / 2 + 0.17, -0.13, 0.25);                        // the stem to the roof, its ball joint, and the night-time tab underneath
  add(new THREE.SphereGeometry(0.046, 18, 12), metal, 0, H / 2 + 0.055, -0.1);
  add(new THREE.ExtrudeGeometry(mirrorShape(0.1, 0.05, 0.02), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 3 }), metal, 0, -H / 2 - 0.052, 0.0);
  sc.add(body);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { tView: { value: null }, uH: { value: H }, uPx: { value: 400 }, uAim: { value: new THREE.Vector2(9, 9) }, uHot: { value: 0 }, uBare: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec2 vP; uniform sampler2D tView; uniform float uH, uPx, uHot, uBare; uniform vec2 uAim;      // vP: the place on the glass, 1 = its width; uPx: how many pixels wide it is
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float line(float d, float w) { return 1.0 - smoothstep(w - 0.5, w + 0.5, abs(d)); }                    // d and w in pixels
      void main() {
        vec3 c = texture2D(tView, vec2(0.5 - vP.x, 0.5 + vP.y / uH)).rgb * vec3(0.93, 0.955, 0.95);
        vec2 e = vec2(0.5 - 0.022 * (0.5 - vP.y / uH), uH * 0.51) - abs(vP); float edge = min(e.x, e.y);
        float dust = smoothstep(0.5, 0.95, n2(vP * vec2(9.0, 14.0)) * 0.6 + n2(vP * 41.0) * 0.4) + 0.5 * smoothstep(0.06, 0.0, edge) * n2(vP * 23.0);      // road dust, thickest along the rim
        c = mix(c, vec3(dot(c, vec3(0.333))) * vec3(1.0, 0.93, 0.8) + 0.07, 0.3 * dust);
        float bevel = 1.0 - smoothstep(0.0, 0.011, edge); c = mix(c, c * 0.55 + mix(0.08, 0.32, smoothstep(-0.12, 0.13, vP.y)), bevel * (0.35 + 0.45 * uBare));                 // the ground edge of the glass
        vec2 d = (vP - uAim) * uPx; float k = clamp(uPx / 400.0, 0.75, 2.2), r = length(d), R = 13.0 * k;
        float ring = line(r - R, 0.8 * k), cross = max(line(d.x, 0.5 * k) * step(abs(d.y), R + 5.0 * k) * step(3.0 * k, abs(d.y)), line(d.y, 0.5 * k) * step(abs(d.x), R + 5.0 * k) * step(3.0 * k, abs(d.x)));
        float halo = max(line(r - R, 2.0 * k), max(line(d.x, 1.6 * k) * step(abs(d.y), R + 6.0 * k), line(d.y, 1.6 * k) * step(abs(d.x), R + 6.0 * k)) * step(2.0 * k, r));
        c = mix(c, vec3(0.05), 0.45 * halo); c = mix(c, mix(vec3(1.0, 0.9, 0.62), vec3(1.0, 0.27, 0.13), uHot), max(ring, cross));
        gl_FragColor = vec4(c, 1.0);
      }` });
  const glass = mirror.glass = new THREE.Mesh(new THREE.ShapeGeometry(mirrorShape(W, H, 0.06), 14), mat); glass.position.z = 0.02; sc.add(glass);
}
const _mirE = new THREE.Euler(), _mirQ = new THREE.Quaternion(), _mirT = new THREE.Quaternion(), _mirV = new THREE.Vector3(), _mirSize = new THREE.Vector2();
// Called once a frame, after the main picture
function drawMirror(now) {
  const show = mirror.mode > 0 && !game.quit && !game.workshop && !look.held && look.amt < 0.02 && !CAMP.cut && !player.bail && !player.dead && !document.body.classList.contains('ui-hidden');
  renderer.getSize(_mirSize); const vw = _mirSize.x, vh = _mirSize.y, w = Math.min(vw * 0.31, vh * 0.72, 520), h = w / MIRROR.aspect, full = mirror.mode === 2, top = full ? h * 0.36 : 12;
  if (show !== mirror.shown || show && Math.round(top + h) !== mirror.room) {                    // the mission clock, the boss's health bar and the markers move down to make room
    mirror.shown = show; mirror.room = Math.round(top + h); mirror.wide = w; mirror.ready = false; document.documentElement.style.setProperty('--mirror', show ? Math.round(mirror.room + (full ? h * 0.24 : 0)) + 'px' : '0px');
  }
  if (!show) return;
  if (!mirror.scene) buildMirror();
  const dpr = renderer.getPixelRatio(), pw = Math.min(1024, Math.round(w * dpr)), ph = Math.round(pw / MIRROR.aspect);
  if (!mirror.rt || mirror.rt.width !== pw) {
    if (mirror.rt) mirror.rt.dispose();
    const opt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    mirror.rt = renderer.capabilities.isWebGL2 && !GFX_PHONE ? new THREE.WebGLMultisampleRenderTarget(pw, ph, opt) : new THREE.WebGLRenderTarget(pw, ph, opt);
    mirror.glass.material.uniforms.tView.value = mirror.rt.texture;
  }
  // Where it looks from: the rider's eyes, straight back. It is steadier than the bike, and in the chase view it only leans a little with it
  const s = player.state, V = mirror.view, u = mirror.glass.material.uniforms, dt = Math.min(0.1, Math.max(0, now - mirror.last) / 1000); mirror.last = now;
  _mirQ.setFromEuler(_mirE.set(s.pitch, s.yaw, s.roll * (viewMode ? 1 : 0.35), 'YXZ'));
  if (!mirror.ready) { _mirT.copy(_mirQ); mirror.ready = true; } else _mirT.slerp(_mirQ, 1 - Math.exp(-28 * dt));
  _mirE.set(s.pitch, s.yaw, s.roll, 'YXZ'); V.position.copy(FP_EYE).applyEuler(_mirE).add(s.pos);
  V.quaternion.copy(_mirT).multiply(_mirQ.setFromAxisAngle(_fpAxisX, -MIRROR.down));
  V.updateMatrixWorld();
  _mirV.set(0, 0, -20000).applyEuler(_mirE).add(V.position).project(V);
  const gun = player.gunOn[2] && !s.crashed; u.uAim.value.set(gun ? -_mirV.x / 2 : 9, _mirV.y / 2 / MIRROR.aspect); u.uHot.value = player.rearLock ? 1 : 0; u.uPx.value = pw; u.uBare.value = full ? 0 : 1;

  const mine = player.model.group, seen = mine.visible, auto = renderer.shadowMap.autoUpdate, clear = renderer.autoClear;
  mine.visible = false; renderer.shadowMap.autoUpdate = false;                                  // your own bike is not in the way, and the shadows of the main picture are used again
  renderer.setRenderTarget(mirror.rt); renderer.render(scene, V); renderer.setRenderTarget(null);
  mine.visible = seen; renderer.shadowMap.autoUpdate = auto;

  const C = mirror.cam; C.left = -vw / 2; C.right = vw / 2; C.top = vh / 2; C.bottom = -vh / 2; C.updateProjectionMatrix();
  for (const o of [mirror.glass, mirror.body]) { o.scale.setScalar(w); o.position.y = vh / 2 - top - h / 2; }
  C.far = 10 + w; C.updateProjectionMatrix(); C.position.z = 5 + w * 0.2; mirror.glass.position.z = w * 0.02;
  mirror.body.visible = full; mirror.body.rotation.x = 0.1;
  mirror.sky.intensity = 0.25 + hemiLight.intensity * 0.75; mirror.sun.intensity = dirLight.intensity * 0.8; mirror.sun.color.copy(dirLight.color);
  renderer.autoClear = false; renderer.clearDepth(); renderer.render(mirror.scene, C); renderer.autoClear = clear;
}

let camDrag = null;
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button !== 0 || game.paused || game.quit || viewMode) return;
  camDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) {}
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!camDrag || e.pointerId !== camDrag.id) return;
  camOrbit.yaw = ((camOrbit.yaw - (e.clientX - camDrag.x) * 0.006 + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  camOrbit.pitch = clamp(camOrbit.pitch + (e.clientY - camDrag.y) * 0.004, -0.5, 1.1);
  camDrag.x = e.clientX; camDrag.y = e.clientY;
});
const endCamDrag = e => { if (camDrag && e.pointerId === camDrag.id) camDrag = null; };
renderer.domElement.addEventListener('pointerup', endCamDrag);
renderer.domElement.addEventListener('pointercancel', endCamDrag);

function updateChaseCamera(forward) {
  const cfg = CAMERA_CONFIG;
  const state = player.state;
  if (viewMode) { camBase = null; updateFirstPersonCamera(); return; }

  const camYaw = state.yaw - state.slipAngle * 0.6;                  // in a slide the camera looks more along the way you are going, so you see the bike hang out
  // Carry the camera along with the bike. A share of the bike's movement is carried (1 = all of it); the rest is left to the smoothing,
  // which is what pulls the camera back at speed. The slider sets the share: left = stays close, right = trails by a quarter of the old full lag.
  const carry = 1 - camSettings.zoom;
  if (camBase) { const dx = state.pos.x - camBase.x, dy = state.pos.y - camBase.y, dz = state.pos.z - camBase.z; camPos.x += dx * carry; camPos.y += dy * carry; camPos.z += dz * carry; camLook.x += dx; camLook.y += dy; camLook.z += dz; }
  else camBase = new THREE.Vector3();
  camBase.copy(state.pos);

  const turn = Math.PI * look.amt;                                  // looking behind swings the camera round to the front of the bike
  const orbK = 1 - look.amt, orbYaw = camOrbit.yaw * orbK, orbPitch = camOrbit.pitch * orbK;     // looking behind straightens out a dragged camera first, so it really looks behind you instead of just flipping 180 degrees from the odd angle
  const idealCamOffset = cfg.offset.clone().multiplyScalar(CAM_DISTS[player.glider.on ? gliderCamIdx : camDistIdx].k).applyAxisAngle(_camX, orbPitch).applyAxisAngle(WORLD_UP, camYaw + turn + orbYaw);
  const idealCamPos = state.pos.clone().add(idealCamOffset);
  const minCamHeight = getTerrainHeight(idealCamPos.x, idealCamPos.z) + cfg.minHeightAboveGround;
  if (idealCamPos.y < minCamHeight) idealCamPos.y = minCamHeight;

  // Keep the bike in sight: if a wall or rock is between the camera and the bike, bring the camera in front of it, then ease it back out once the way is clear.
  const lookPoint = _camLookPt.copy(state.pos); lookPoint.y += cfg.lookHeight;
  const rawClear = cameraClearFrac(lookPoint.x, lookPoint.z, idealCamPos.x, idealCamPos.z, Math.min(lookPoint.y, idealCamPos.y), Math.max(lookPoint.y, idealCamPos.y));
  camOccScale = rawClear < camOccScale ? rawClear : camOccScale + (rawClear - camOccScale) * gainPerStep(CAM_OCC.recover);     // pull in at once, ease back out
  if (camOccScale < 0.999) idealCamPos.lerpVectors(lookPoint, idealCamPos, camOccScale);

  if (camSnap) camPos.copy(idealCamPos); else camPos.lerp(idealCamPos, gainPerStep(cfg.positionLerp));
  // while a wall is in the way, don't let the smoothing lag the camera back out through it (only then: otherwise the ordinary follow is untouched)
  if (camOccScale < 0.999) {
    const reach = _camReach.subVectors(camPos, lookPoint), maxReach = idealCamPos.distanceTo(lookPoint);
    if (reach.length() > maxReach + 0.05) { reach.setLength(maxReach); camPos.copy(lookPoint).add(reach); }
  }
  camera.position.copy(camPos);

  const idealLook = state.pos.clone()
    .add(forward.clone().applyAxisAngle(WORLD_UP, turn - state.slipAngle * 0.6).multiplyScalar(cfg.lookAhead * clamp(1 - Math.abs(orbYaw) / 0.6, 0, 1)))   // dragged round the bike: aim at the bike itself
    .add(new THREE.Vector3(0, cfg.lookHeight, 0));
  if (camSnap) { camLook.copy(idealLook); camSnap = false; } else camLook.lerp(idealLook, gainPerStep(cfg.lookLerp));
  camera.lookAt(camLook);
}


/* ============================================================================
   13. HUD
   ========================================================================== */

// ---- G-force meter: what the rider's body feels (acceleration plus gravity), per bike direction
const gForce = { pv: null, lon: 0, lat: 0, vert: 1, trail: [] };
function updateGForce(forward) {
  const v = player.state.vel, yaw = player.state.yaw;
  if (!gForce.pv) gForce.pv = v.clone();
  const k = 1 / (TICK_SCALE * GRAVITY);                          // velocity change per step -> G
  const ax = (v.x - gForce.pv.x) * k, ay = (v.y - gForce.pv.y) * k + 1, az = (v.z - gForce.pv.z) * k;
  gForce.pv.copy(v);
  const lon = ax * Math.sin(yaw) + az * Math.cos(yaw);           // + = speeding up
  const right = -ax * Math.cos(yaw) + az * Math.sin(yaw);         // + = pushed toward the bike's right
  const sm = gainPerStep(0.12);
  gForce.lon += (lon - gForce.lon) * sm;
  gForce.lat += (right - gForce.lat) * sm;
  gForce.vert += (ay - gForce.vert) * sm;
}
// (made here if an older Dirtbike3D.html without the meter is being used, so the script never dies on a missing element)
let gCanvas = document.getElementById('gmeter');
if (!gCanvas) {
  gCanvas = document.createElement('canvas'); gCanvas.id = 'gmeter'; gCanvas.width = gCanvas.height = 140;
  gCanvas.style.cssText = 'position:fixed;right:240px;bottom:20px;width:70px;height:70px;pointer-events:none';
  document.body.appendChild(gCanvas);
}
const gCtx = gCanvas.getContext('2d');
let gToggle = document.getElementById('gmeter-toggle') || { checked: true, addEventListener() {} };
const G_MAX = 1.5, G_TRAIL_SECONDS = 1.6;
function setGMeterVisible(on) { gCanvas.style.display = on ? 'block' : 'none'; }
gToggle.addEventListener('change', e => { setGMeterVisible(e.target.checked); saveSetting('gmeter', e.target.checked ? '1' : '0'); e.target.blur(); });
{ const on = loadSetting('gmeter', '1') === '1'; gToggle.checked = on; setGMeterVisible(on); }

function drawGMeter(now) {
  if (!gToggle.checked) return;
  const c = gCtx, w = gCanvas.width, cx = w / 2, R = w / 2 - 6;
  c.clearRect(0, 0, w, w);
  c.fillStyle = 'rgba(10, 14, 22, 0.62)'; c.beginPath(); c.arc(cx, cx, R + 4, 0, 7); c.fill();
  c.strokeStyle = 'rgba(190, 205, 225, 0.85)'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cx, R, 0, 7); c.stroke();
  c.strokeStyle = 'rgba(190, 205, 225, 0.28)'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(cx, cx, R * 2 / 3, 0, 7); c.stroke();            // 1.0 G ring
  c.beginPath(); c.arc(cx, cx, R / 3, 0, 7); c.stroke();                // 0.5 G ring
  c.strokeStyle = 'rgba(190, 205, 225, 0.55)'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(cx - R, cx); c.lineTo(cx + R, cx); c.moveTo(cx, cx - R); c.lineTo(cx, cx + R); c.stroke();
  // clamp inside the circle: top = accelerating, bottom = braking, left/right = sideways
  let px = gForce.lat / G_MAX, py = -gForce.lon / G_MAX;
  const len = Math.hypot(px, py); if (len > 1) { px /= len; py /= len; }
  gForce.trail.push({ x: px, y: py, t: now });
  while (gForce.trail.length && now - gForce.trail[0].t > G_TRAIL_SECONDS * 1000) gForce.trail.shift();
  c.lineCap = 'round';
  for (let i = 1; i < gForce.trail.length; i++) {
    const a = gForce.trail[i - 1], b = gForce.trail[i], age = (now - b.t) / (G_TRAIL_SECONDS * 1000);
    c.strokeStyle = 'rgba(255, 140, 70, ' + (0.9 * (1 - age)).toFixed(3) + ')'; c.lineWidth = 3.2 * (1 - age * 0.6);
    c.beginPath(); c.moveTo(cx + a.x * R, cx + a.y * R); c.lineTo(cx + b.x * R, cx + b.y * R); c.stroke();
  }
  c.fillStyle = '#ffd9b8'; c.strokeStyle = '#ff6b35'; c.lineWidth = 2.5;
  c.beginPath(); c.arc(cx + px * R, cx + py * R, 6, 0, 7); c.fill(); c.stroke();
  c.fillStyle = 'rgba(220, 230, 245, 0.85)'; c.font = '700 15px sans-serif'; c.textAlign = 'center';
  c.fillText(Math.hypot(gForce.lat, gForce.lon).toFixed(1) + ' G', cx, w - 14);
}

function updateHud(forwardSpeed, gas) {
  const state = player.state;
  const mph = Math.round(Math.abs(forwardSpeed) * MPH_PER_UNIT);
  const distMeters = Math.round(state.distance);

  statsEl.textContent = 'Distance: ' + distMeters + 'm';
  drawTachometer(state.rpm, mph, forwardSpeed < -0.4 ? 'R' : state.gear, state.bike.tachMax);
  drawGMeter(performance.now());
  updateEngineSound(state.rpm, gas, state.crashed || !state.engineOn);
  const status = (state.engineOn || player.bail) ? '' : 'ENGINE OFF - press ' + actionLabel('engine') + ' to start';
  if (statusEl.textContent !== status) statusEl.textContent = status;
}

// ---- Framerate readout (the "Show FPS" checkbox) ---------------------------

const fpsMeter = { show: fpsToggle.checked, frames: 0, seconds: 0 };

function setFpsVisible(show) {
  fpsMeter.show = show;
  fpsMeter.frames = 0;
  fpsMeter.seconds = 0;
  fpsEl.style.display = show ? 'block' : 'none';
}

// Called once per rendered frame with the REAL time that frame took (seconds).
// The text refreshes twice a second so it is readable and costs next to nothing.
function updateFpsMeter(frameSeconds) {
  if (!fpsMeter.show || frameSeconds > 1) return; // ignore the gap after switching tabs
  fpsMeter.frames++;
  fpsMeter.seconds += frameSeconds;
  if (fpsMeter.seconds < 0.5) return;

  const fps = fpsMeter.frames / fpsMeter.seconds;
  fpsEl.textContent = Math.round(fps) + ' FPS \u00b7 ' + (1000 / fps).toFixed(1) + ' ms';
  fpsMeter.frames = 0;
  fpsMeter.seconds = 0;
}

setFpsVisible(fpsMeter.show);

// ---- Tachometer -----------------------------------------------------------

function drawTachometer(rpm, mph, gearLabel, limK = 9) {   // limK = where the rev limiter (and the red zone) starts, in thousands of rpm; the dial runs 1,000 past it
  const ctx = tachCtx;
  const w = tachCanvas.width;
  const h = tachCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const radius = 92;

  ctx.clearRect(0, 0, w, h);

  // Outer dial background
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 20, 26, 0.85)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  const startAngle = Math.PI * 0.75; // 135 deg (0 RPM)
  const endAngle = Math.PI * 2.25;   // 405 deg (the dial's last number)
  const maxK = limK + 1;
  const totalSweep = endAngle - startAngle;

  // Powerband arc (6k - 7.5k peak zone in teal)
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 10, startAngle + totalSweep * (limK * (6 / 9) / maxK), startAngle + totalSweep * (limK * (7.5 / 9) / maxK));
  ctx.strokeStyle = '#4ecdc4';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Redline arc (7.5k - 9k in red)
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 10, startAngle + totalSweep * (limK / maxK), endAngle);
  ctx.strokeStyle = '#ff4757';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Tick marks & numbers (0 to 9)
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= maxK; i++) {
    const frac = i / maxK;
    const angle = startAngle + frac * totalSweep;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    ctx.beginPath();
    ctx.moveTo(cx + cos * (radius - 16), cy + sin * (radius - 16));
    ctx.lineTo(cx + cos * (radius - 5), cy + sin * (radius - 5));
    ctx.strokeStyle = i >= limK ? '#ff4757' : '#e2e8f0';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = i >= limK ? '#ff4757' : '#cbd5e1';
    ctx.fillText(i.toString(), cx + cos * (radius - 28), cy + sin * (radius - 28));
  }

  // Digital MPH readout (upper center)
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(mph.toString(), cx, cy - 16);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 10px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('MPH', cx, cy + 2);

  // Gear indicator badge (lower center)
  ctx.fillStyle = 'rgba(255, 107, 53, 0.18)';
  ctx.strokeStyle = '#ff6b35';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cx - 18, cy + 26, 36, 34, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ff6b35';
  ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(gearLabel.toString(), cx, cy + 44);

  // RPM needle
  const clampedRpm = Math.max(0, Math.min(REDLINE_RPM, rpm));
  const needleAngle = startAngle + (clampedRpm / REDLINE_RPM) * (limK / maxK) * totalSweep;     // the limiter sits exactly where the red zone starts
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(needleAngle);

  ctx.beginPath();
  ctx.moveTo(-12, -2.5);
  ctx.lineTo(radius - 12, 0);
  ctx.lineTo(-12, 2.5);
  ctx.closePath();
  ctx.fillStyle = clampedRpm >= REDLINE_RPM * 0.97 ? '#ff4757' : '#ff6b35';
  ctx.fill();
  ctx.restore();

  // Center cap
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ff6b35';
  ctx.stroke();
}


/* ============================================================================
   14. WHEEL TRAILS

   Every wheel touching the ground lays a faint dark track that fades out over
   TRAIL_CONFIG.life seconds. The same code serves the player and the AI bikes.

   How it stays cheap:
     * All tracks of all bikes share ONE mesh made from a fixed pool of quads (a ring
       buffer). New pieces reuse the oldest slots, so memory never grows.
     * Only the newly laid pieces are uploaded to the GPU each frame.
     * Fading happens on the GPU: every piece stores the time it was laid and the shader
       works out its age, so nothing is updated per piece per frame.
     * Only pieces that are still alive are drawn.
     * Heights come from the terrain mesh as actually DRAWN (getDrawnTerrainHeight), not
       from the true terrain function, so tracks sit on the visible surface instead of
       sinking into it or floating over it.
   ========================================================================== */

let simTime = 0;   // seconds of simulated time (advances in fixed steps, so it pauses with the game)

// Height of the ground exactly as drawn at (x, z): the finest grid covering the point,
// interpolated over the same triangles the mesh uses.
function getDrawnTerrainHeight(x, z) {
  const N = TERRAIN_LOD.segments;
  const V = N + 1;
  const half = N / 2;

  for (let i = 0; i < terrainLevels.length; i++) {
    const level = terrainLevels[i];
    const lx = (x - level.snapX) / level.cell + half;
    const lz = (z - level.snapZ) / level.cell + half;
    if (lx < 1 || lz < 1 || lx > N - 1 || lz > N - 1) continue; // outside this grid (or at its blended edge)

    const ix = Math.floor(lx);
    const iz = Math.floor(lz);
    const fx = lx - ix;
    const fz = lz - iz;
    const P = level.positions;
    const a = (iz * V + ix) * 3 + 1;
    const ya = P[a];
    const yb = P[a + 3];
    const yd = P[a + V * 3];
    const yc = P[a + V * 3 + 3];

    // Each cell is two triangles split along the (ix,iz) -> (ix+1,iz+1) diagonal
    return fx >= fz
      ? ya + fx * (yb - ya) + fz * (yc - yb)
      : ya + fz * (yd - ya) + fx * (yc - yd);
  }
  return getTerrainHeight(x, z); // beyond every grid
}

// The pool of track pieces + the mesh that draws them
const trailPool = (() => {
  const cfg = TRAIL_CONFIG;
  const S = cfg.maxSegments;

  // Each piece is a quad: previous-left, previous-right, new-left, new-right
  const positions = new Float32Array(S * 12);   // 4 corners x (x, y, z)
  const info = new Float32Array(S * 8);         // 4 corners x (time laid, 0 = left edge / 1 = right edge)
  for (let i = 0; i < S * 4; i++) {
    info[i * 2] = -1e9;       // "laid ages ago": invisible until used
    info[i * 2 + 1] = i & 1;  // corners 0 and 2 are left, 1 and 3 are right
  }

  const indices = new Uint32Array(S * 6);
  for (let q = 0; q < S; q++) {
    const v = q * 4;
    const k = q * 6;
    indices[k] = v;      indices[k + 1] = v + 1; indices[k + 2] = v + 2;
    indices[k + 3] = v + 1; indices[k + 4] = v + 3; indices[k + 5] = v + 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const infoAttr = new THREE.BufferAttribute(info, 2);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  infoAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aInfo', infoAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLife: { value: cfg.life },
      uOpacity: { value: cfg.opacity },
      uColor: { value: new THREE.Color(cfg.color) },
      uFadeNear: { value: cfg.fadeNear },
      uFadeFar: { value: cfg.fadeFar },
    },
    vertexShader: `
      attribute vec2 aInfo;
      uniform float uTime;
      varying float vAge;
      varying float vEdge;
      varying float vDist;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vAge = uTime - aInfo.x;
        vEdge = aInfo.y;
        vDist = distance(world.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform float uLife;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uFadeNear;
      uniform float uFadeFar;
      varying float vAge;
      varying float vEdge;
      varying float vDist;
      void main() {
        float t = vAge / uLife;
        if (t >= 1.0) discard;
        float edge = abs(vEdge * 2.0 - 1.0);               // 0 in the middle, 1 at the sides
        float soft = 1.0 - smoothstep(0.55, 1.0, edge);    // soft-edged track
        float near = 1.0 - smoothstep(uFadeNear, uFadeFar, vDist);
        float alpha = uOpacity * (1.0 - t) * soft * near;
        if (alpha < 0.01) discard;   // also keeps invisible edge pixels from claiming the stencil below
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,        // nudge toward the camera so the track never z-fights the ground
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    // Darken each screen pixel only ONCE: the first piece drawn at a pixel claims it, later ones are
    // skipped. Without this, a bike's front and rear wheel (which follow the same line) would blend
    // twice and draw a darker stripe than a single wheel does. Pieces are drawn newest-first (see
    // `push`), so where two tracks cross the freshest one wins.
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  });

  // An array of materials lets us draw up to two ranges of the pool (it wraps around)
  const mesh = new THREE.Mesh(geo, [material]);
  mesh.frustumCulled = false;   // pieces are spread over the whole map; the GPU clips them anyway
  mesh.renderOrder = 10;
  mesh.visible = false;
  scene.add(mesh);

  // Pieces are written at DECREASING slot numbers, so the newest piece always has the lowest
  // slot and the GPU (which draws triangles in index order) paints newest first.
  let next = S - 1;     // slot the next piece will be written to
  let count = 0;        // live pieces; they occupy slots next+1 (newest) ... next+count (oldest), wrapping
  let dirtyLow = S;     // lowest / highest slot written since the last upload
  let dirtyHigh = -1;
  let dirtyAll = false; // the write cursor wrapped around, so just upload everything

  return {
    mesh,

    // Number of pieces currently alive (for debugging / tests)
    get liveCount() { return count; },

    // Adds one piece. Corners: previous-left, previous-right, new-left, new-right (x, y, z each)
    push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) {
      const p = next * 12;
      positions[p] = ax;      positions[p + 1] = ay;  positions[p + 2] = az;
      positions[p + 3] = bx;  positions[p + 4] = by;  positions[p + 5] = bz;
      positions[p + 6] = cx;  positions[p + 7] = cy;  positions[p + 8] = cz;
      positions[p + 9] = dx;  positions[p + 10] = dy; positions[p + 11] = dz;

      const i = next * 8;
      info[i] = info[i + 2] = info[i + 4] = info[i + 6] = simTime;

      if (next < dirtyLow) dirtyLow = next;
      if (next > dirtyHigh) dirtyHigh = next;

      next--;
      if (next < 0) { next = S - 1; dirtyAll = true; }
      if (count < S) count++;
    },

    // Once per frame, before rendering: retire old pieces, upload new ones, choose what to draw
    update(time) {
      // Pieces are laid in time order, so only the oldest end can have expired
      while (count > 0 && time - info[((next + count) % S) * 8] > cfg.life) count--;

      if (dirtyHigh >= 0) {
        // Upload only what changed (everything, in the rare case the pool wrapped around)
        posAttr.updateRange.offset = dirtyAll ? 0 : dirtyLow * 12;
        posAttr.updateRange.count = dirtyAll ? -1 : (dirtyHigh - dirtyLow + 1) * 12;
        infoAttr.updateRange.offset = dirtyAll ? 0 : dirtyLow * 8;
        infoAttr.updateRange.count = dirtyAll ? -1 : (dirtyHigh - dirtyLow + 1) * 8;
        posAttr.needsUpdate = true;
        infoAttr.needsUpdate = true;
        dirtyLow = S;
        dirtyHigh = -1;
        dirtyAll = false;
      }

      // Draw only the live pieces, newest first: slots [start, start + count), which may wrap
      geo.clearGroups();
      if (count > 0) {
        const start = (next + 1) % S;
        if (start + count <= S) {
          geo.addGroup(start * 6, count * 6, 0);
        } else {
          geo.addGroup(start * 6, (S - start) * 6, 0);
          geo.addGroup(0, (start + count - S) * 6, 0);
        }
      }
      mesh.visible = count > 0;
      material.uniforms.uTime.value = time;
    },
  };
})();

// ---- Laying tracks --------------------------------------------------------

// The track one wheel is currently laying
function createWheelTrack() {
  return { active: false, hasEdges: false, x: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0 };
}

function resetRiderTracks(rider) {
  rider.trails.rear.active = false;
  rider.trails.front.active = false;
}

// Adds track at (x, z) for one wheel. Call every physics step.
function layWheelTrack(track, x, z, grounded) {
  const cfg = TRAIL_CONFIG;
  if (!cfg.enabled) return;

  // Airborne: the track breaks here
  if (!grounded) { track.active = false; return; }

  // First ground contact: just remember where
  if (!track.active) {
    track.active = true;
    track.hasEdges = false;
    track.x = x;
    track.z = z;
    return;
  }

  const dx = x - track.x;
  const dz = z - track.z;
  const dist = Math.hypot(dx, dz);
  if (dist > cfg.maxGap) { track.hasEdges = false; track.x = x; track.z = z; return; } // teleported
  if (dist < cfg.spacing) return;                                                      // not far enough yet

  // Sideways half-width, perpendicular to the direction of travel
  const px = -dz / dist * cfg.width * 0.5;
  const pz = dx / dist * cfg.width * 0.5;

  // First piece of a track: its start edge sits at the previous point
  if (!track.hasEdges) {
    track.lx = track.x + px; track.lz = track.z + pz;
    track.rx = track.x - px; track.rz = track.z - pz;
    track.ly = getDrawnTerrainHeight(track.lx, track.lz) + cfg.lift;
    track.ry = getDrawnTerrainHeight(track.rx, track.rz) + cfg.lift;
    track.hasEdges = true;
  }

  const lx = x + px, lz = z + pz;
  const rx = x - px, rz = z - pz;
  const ly = getDrawnTerrainHeight(lx, lz) + cfg.lift;
  const ry = getDrawnTerrainHeight(rx, rz) + cfg.lift;

  // Each piece starts exactly where the last one ended, so the track is continuous
  trailPool.push(track.lx, track.ly, track.lz, track.rx, track.ry, track.rz, lx, ly, lz, rx, ry, rz);

  track.lx = lx; track.ly = ly; track.lz = lz;
  track.rx = rx; track.ry = ry; track.rz = rz;
  track.x = x;
  track.z = z;
}

// A sliding, spinning tyre throws dirt out behind it
function throwRoost(x, z, s) {
  const n = 2 + Math.round(3 * s.slide), first = puffs.next, spin = 2.5 + 6 * s.wheelSlip, fx = -Math.sin(s.yaw) * spin, fz = -Math.cos(s.yaw) * spin;
  spawnPuffs(x, getTerrainHeight(x, z) + 0.1, z, n, 'dirt');
  for (let k = 0; k < n; k++) {
    const i = (first + k) % MAX_PUFFS, r = 0.5 + Math.random() * 0.8, dust = k === 0;            // clods, and one soft puff of dust that hangs in the air
    puffs.vel[i * 3] = puffs.vel[i * 3] * 1.8 + fx * r + s.vel.x * 2; puffs.vel[i * 3 + 1] *= dust ? 0.4 : 0.8 + 0.7 * s.slide; puffs.vel[i * 3 + 2] = puffs.vel[i * 3 + 2] * 1.8 + fz * r + s.vel.z * 2;
    if (dust) { puffs.size[i] = 0.55; puffs.grow[i] = 2.6; puffs.alpha[i] = 0.2 + 0.25 * s.slide; puffs.buoy[i] = 5.6; puffs.life[i] = puffs.maxLife[i] = 0.9 + 0.5 * Math.random(); }
    else puffs.size[i] *= 1.3 + Math.random();
  }
}

// Where a wheel touches the ground is straight below its hub
const _hubWorld = new THREE.Vector3();

function layRiderTracks(rider, euler, rearGrounded, frontGrounded) {
  const s = rider.state;

  _hubWorld.set(0, -(s.restLength - s.rearComp), -s.wheelBase / 2).applyEuler(euler).add(s.pos);
  layWheelTrack(rider.trails.rear, _hubWorld.x, _hubWorld.z, rearGrounded);
  if (s.rearLock > 0.3 && rearGrounded && s.vel.length() > 3 && (s.skidT = (s.skidT || 0) + 1) % 5 === 0) spawnPuffs(_hubWorld.x, getTerrainHeight(_hubWorld.x, _hubWorld.z) + 0.05, _hubWorld.z, 2, 'dirt');   // the skidding tyre kicks up dirt

  else if (s.slide > 0.15 && rearGrounded && (s.skidT = (s.skidT || 0) + 1) % 4 === 0) throwRoost(_hubWorld.x, _hubWorld.z, s);

  _hubWorld.set(0, -(s.restLength - s.frontComp), s.wheelBase / 2).applyEuler(euler).add(s.pos);
  layWheelTrack(rider.trails.front, _hubWorld.x, _hubWorld.z, frontGrounded);
}


/* ============================================================================
   15. AI RIDERS

   Each AI rider wanders between random waypoints near the player. Every
   physics step it produces the same "controls" object the keyboard does
   (gas / brake / steer / pitch), so it uses exactly the same physics as you.
   If it wipes out it lies there briefly, then respawns near the player.
   Two driving styles (AI_STYLES): careful and reckless (checkbox, on by default).
   ========================================================================== */

const aiRiders = [];

// Live AI options (the "Reckless AI" checkbox writes here; on by default)
const aiOptions = { reckless: true };

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// Wraps an angle into -PI..PI
function wrapAngle(a) { return a - Math.PI * 2 * Math.round(a / (Math.PI * 2)); }

// The clan always drives the same way: fast and committed (reckless speeds and slowdowns) but without the weaving or stunts. The Reckless AI box only affects free-roam riders.
AI_STYLES.clan = Object.assign({}, AI_STYLES.reckless, { steerWobble: 0, stuntChancePerSec: 0, stuntSteps: 0, waypointCandidates: 3 });
function getAiStyle(rider) { if (rider && rider.ai && rider.ai.hostile) return AI_STYLES.clan; return aiOptions.reckless ? AI_STYLES.reckless : AI_STYLES.careful; }

// ---- 14a. Creating, removing and respawning -------------------------------

function onAiCrash(rider) {
  rider.ai.respawnTimer = stepsFor(AI_CONFIG.respawnDelaySteps);
}

function addAiRider() {
  const index = aiRiders.length;
  const rider = createRider({
    palette: AI_PALETTES[index % AI_PALETTES.length],
    setup: AI_CONFIG.setup,
    onCrash: onAiCrash,
  });

  rider.ai = {
    target: { x: 0, z: 0 },        // current waypoint
    speedRoll: Math.random(),      // 0..1: where this rider sits in the style's speed range
    wobblePhase: Math.random() * 100,
    stuntTimer: 0,                 // steps left in a deliberate wheelie
    respawnTimer: 0,               // counts down while crashed
    stuckSteps: 0,                 // how long it has barely moved
    replanCooldown: 0,             // stops rapid re-planning
  };

  respawnAiRider(rider);
  aiRiders.push(rider);
}

function removeRiderAt(i) {
  const [rider] = aiRiders.splice(i, 1);
  if (rider) { disposeBikeModel(rider.model); if (rider.barEl) rider.barEl.remove(); }
}

// Removes one ordinary (slider-controlled) rider; the ambush riders are not part of the slider's count
function removeAiRider() {
  for (let i = aiRiders.length - 1; i >= 0; i--) if (isFreeRider(aiRiders[i])) { removeRiderAt(i); return; }
}

// The ambush squad: they start inside the warehouse, ride out of the door and hunt the player. Half carry gun 1, half gun 2.
// When one is destroyed it stays dead (no respawn) and the wreck is cleared away after a few seconds.
const HOSTILE_PALETTE = { bike: 0x1b1b1f, jersey: 0x1c1c22, pants: 0x111111, helmet: 0x7a1010, backPatch: 'claws' };   // the Cat Slash clan: black jackets with red claw marks
function addHostileRider(n, at) {
  const W = WAREHOUSE;
  const bike = n % 3 === 1 ? BIKES.b80 : (n % 3 === 0 || n % 2 === 0 ? BIKES.b125 : BIKES.b80);   // a mix of both bikes
  // slower than the player's bikes so they can be caught: 90% of its power on the 80cc, 60% on the 125cc
  const setup = Object.assign({}, AI_CONFIG.setup, { power: AI_CONFIG.setup.power * (bike === BIKES.b80 ? 1.05 : 0.55) });
  const rider = createRider({ palette: HOSTILE_PALETTE, setup, onCrash: onHostileCrash, bike });
  rider.pwrBase = setup.power; rider.catchup = 1;
  rider.ai = { target: { x: 0, z: 0 }, speedRoll: Math.random(), wobblePhase: Math.random() * 100, stuntTimer: 0, respawnTimer: 0, stuckSteps: 0, replanCooldown: 0,
    hostile: true, mode: 'attack', fleeAt: 0, wreckTimer: 0, remove: false, burst: 0, breakTimer: 0, breakX: 0, breakZ: 0, circle: Math.random() < 0.5 ? 1 : -1 };
  rider.caliber = CALIBERS.hostile;
  rider.spread = 0.0025;
  rider.fireRate = 8;                           // slower than yours (20/s), but each round hits as hard
  rider.ai.burst = Math.floor(Math.random() * 200);   // riders do not all start and pause together
  rider.gunOn = [n % 2 === 0, n % 2 === 1];     // alternate gun 1 / gun 2
  rider.gunCal = [CALIBERS[n % 5 < 2 || n % 5 === 4 ? 'w762' : 'mm9'], CALIBERS[n % 3 === 0 ? 'mm9' : 'w762'], CALIBERS.w762];   // a mix of calibers
  rider.gunLink = true;
  const lanes = [-4, -1.4, 1.4, 4];
  if (at) placeRider(rider, at.x, at.z, at.yaw);
  else placeRider(rider, W.x + lanes[n % lanes.length], W.z + W.hz - 6, Math.PI);   // at the back of the building, facing the door
  rider.ai.target = { x: W.x, z: W.z - W.hz - 20 };
  rider.maxHealth = 12; rider.health = 12;        // the warehouse clan goes down fast
  aiRiders.push(rider);
  return rider;
}
function onHostileCrash(rider) { botEvent('enemy-down', (rider.ai.boss ? 'boss' : 'clan rider') + ' wrecked at ' + rider.state.pos.x.toFixed(0) + ',' + rider.state.pos.z.toFixed(0)); rider.ai.wreckTimer = stepsFor(500); }

const TEAM_SAFE = { reach: 3.5, width: 1.8 };   // a teammate within about 10 ft ahead of a shooter, and within about 6 ft of his aim line, stops him firing
// Shooting: aim where the player will be when the bullet arrives, fire short bursts only when the bike points close to that
function stepHostileGun(rider) {
  const s = rider.state, ai = rider.ai, ps = player.state;
  const dx = ps.pos.x - s.pos.x, dy = ps.pos.y + 0.9 - (s.pos.y + 1.1), dz = ps.pos.z - s.pos.z;
  const dist = Math.hypot(dx, dy, dz);
  let fire = false;
  rider.aimDir = null; rider.rearShot = false;
  if (!ps.crashed && !s.crashed && (!isFleeing(ai) || ai.mode === 'flee') && dist < 300 && dist > 10) {
    const k = bulletWorldScale, lead = dist / (GUN.muzzleSpeed * (rider.gunCal[rider.gunOn[0] ? 0 : 1].speed));
    const ax = dx + (ps.vel.x - s.vel.x) * k * lead, az = dz + (ps.vel.z - s.vel.z) * k * lead;
    const ay = dy + (ps.vel.y - s.vel.y) * k * lead + 0.5 * GUN.gravity * lead * lead;   // aim a touch high for the bullet's sag
    const bearing = Math.atan2(ax, az);
    let err = Math.abs(wrapAngle(bearing - s.yaw));
    if (ai.mode === 'flee' && err > Math.PI / 2) { err = Math.abs(wrapAngle(bearing - s.yaw - Math.PI)); rider.rearShot = true; }   // you are behind them: shoot back over the shoulder
    ai.burst = (ai.burst + 1) % stepsFor(200);                       // ~1.6 s of fire then ~1.7 s pause
    fire = err < 0.45 && ai.burst < stepsFor(ai.mode === 'flee' || (ai.chaser && !ai.chaseFree) ? 24 : 95) &&      // on the road they only fire a quarter as much
       warehouseSegmentHit(s.pos.x, s.pos.y + 1, s.pos.z, ps.pos.x, ps.pos.y + 1, ps.pos.z) > 1;
    // Aim gets worse the faster you move, and much worse the faster you sweep across their view (angular speed)
    const rvx = (ps.vel.x - s.vel.x) * k, rvy = (ps.vel.y - s.vel.y) * k, rvz = (ps.vel.z - s.vel.z) * k;
    const cx = dy * rvz - dz * rvy, cy = dz * rvx - dx * rvz, cz = dx * rvy - dy * rvx;
    const sweep = Math.hypot(cx, cy, cz) / (dist * dist);                       // rad/s the player crosses their line of sight
    const speed = Math.hypot(ps.vel.x, ps.vel.z) * k;                            // world units / s
    rider.spread = Math.min(0.05, 0.007 + 0.00012 * speed + 0.03 * sweep);
    if (fire) {                                                                // team awareness: hold fire while a teammate stands in the line of fire right next to you
      const al = Math.hypot(ax, ay, az) || 1, ux = ax / al, uy = ay / al, uz = az / al;
      for (const o of aiRiders) {
        if (o === rider || !o.ai.hostile || o.dead || o.state.crashed) continue;
        const ox = o.state.pos.x - s.pos.x, oy = o.state.pos.y + 0.9 - (s.pos.y + 1.1), oz = o.state.pos.z - s.pos.z;
        const along = ox * ux + oy * uy + oz * uz;                              // how far ahead along the aim line
        if (along < 0 || along > TEAM_SAFE.reach) continue;
        const px = ox - ux * along, py = oy - uy * along, pz = oz - uz * along;
        if (Math.hypot(px, py, pz) < TEAM_SAFE.width) { fire = false; rider.rearShot = false; break; }
      }
    }
    if (rider.rearShot && !fire) rider.rearShot = false;
    if (fire) rider.aimDir = _hAim.set(ax, ay, az).normalize();   // the guns swivel to the lead point (only fired when it is within ~26 degrees of the nose)
  }
  stepGun(rider, [fire, fire], true);
}
const _hAim = new THREE.Vector3();

// Called by the slider: adds or removes riders until there are `count`
function setAiRiderCount(count) {
  count = clamp(count, 0, AI_CONFIG.maxRiders);
  let n = aiRiders.filter(isFreeRider).length;
  while (n < count) { addAiRider(); n++; }
  while (n > count) { removeAiRider(); n--; }
}

// Puts an AI rider on gentle ground in a ring around the player, preferably out of
// the player's view (so riders don't visibly pop into existence in front of you)
function respawnAiRider(rider) {
  const cfg = AI_CONFIG;
  const p = player.state.pos;
  const fx = Math.sin(player.state.yaw);
  const fz = Math.cos(player.state.yaw);

  let spot = null;
  for (let i = 0; i < 24; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = cfg.spawnMinDist + Math.random() * (cfg.spawnMaxDist - cfg.spawnMinDist);
    const dx = Math.sin(angle);
    const dz = Math.cos(angle);
    const x = p.x + dx * dist;
    const z = p.z + dz * dist;
    spot = { x, z };
    const inView = dx * fx + dz * fz > cfg.viewConeCos;
    const gentle = getTerrainNormal(x, z).y > 0.94 && getTerrainHeight(x, z) < Math.max(cfg.maxSpawnHeight, p.y + 40);   // gentle ground, not a mountain slope above you
    if (gentle && !inView) break;
  }

  placeRider(rider, spot.x, spot.z, Math.random() * Math.PI * 2);
  if (rider.tires) CAMP.freshTires(rider);
  rider.ai.respawnTimer = 0;
  rider.ai.stuckSteps = 0;
  rider.ai.replanCooldown = 0;
  rider.ai.stuntTimer = 0;
  pickWaypoint(rider, 0);
}

// ---- 14b. Choosing where to go --------------------------------------------

// How rough the straight line (x0,z0)->(x1,z1) is: the steepest grade along it,
// plus a penalty for ending up high on a mountain. Lower is better.
function scoreRoute(x0, z0, x1, z1) {
  const samples = 8;
  const segLen = Math.hypot(x1 - x0, z1 - z0) / samples;
  let prevH = getTerrainHeight(x0, z0);
  let maxGrade = 0;

  for (let i = 1; i <= samples; i++) {
    const t = i / samples;
    const h = getTerrainHeight(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
    maxGrade = Math.max(maxGrade, Math.abs(h - prevH) / segLen);
    prevH = h;
  }
  return maxGrade + Math.max(0, prevH - 60) * 0.02;
}

// Picks a new waypoint: tries a few random ones and keeps the gentlest route
// (careful riders try several, reckless riders barely look).
//   turnAway: 0 = any direction ahead; -1 / +1 = force a turn to that side (steep ground ahead)
function pickWaypoint(rider, turnAway) {
  const cfg = AI_CONFIG;
  const style = getAiStyle(rider);
  const s = rider.state;
  const p = player.state.pos;

  // Heading back toward the player if wandered too far, otherwise roughly straight ahead
  const distToPlayer = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);
  const baseAngle = distToPlayer > cfg.leashRadius
    ? Math.atan2(p.x - s.pos.x, p.z - s.pos.z)
    : s.yaw;

  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < style.waypointCandidates; i++) {
    const angle = turnAway
      ? baseAngle + turnAway * (0.7 + Math.random() * 1.0)
      : baseAngle + (Math.random() - 0.5) * 2.6;
    const dist = cfg.waypointMinDist + Math.random() * (cfg.waypointMaxDist - cfg.waypointMinDist);
    const x = s.pos.x + Math.sin(angle) * dist;
    const z = s.pos.z + Math.cos(angle) * dist;

    const score = scoreRoute(s.pos.x, s.pos.z, x, z);
    if (score < bestScore) {
      bestScore = score;
      best = { x, z };
    }
  }

  rider.ai.target = best;
}

// The way up the mountain: a few candidate points between here and the goal, keeping the one with the gentlest ground that still makes progress
function pickFleeWaypoint(rider, turnAway, gx, gz) {
  const s = rider.state, dx = gx - s.pos.x, dz = gz - s.pos.z, dist = Math.hypot(dx, dz);
  if (dist < 90) { rider.ai.target = { x: gx, z: gz }; return; }
  const bearing = Math.atan2(dz, dx), step = clamp(dist * 0.5, 70, 170);
  let best = null, bestScore = Infinity;
  for (const off of [0, 0.25, -0.25, 0.5, -0.5, 0.85, -0.85]) {
    if (turnAway && Math.sign(off) === -turnAway) continue;
    const a = bearing + off, x = s.pos.x + Math.cos(a) * step, z = s.pos.z + Math.sin(a) * step;
    let maxGrade = 0, prev = getTerrainHeight(s.pos.x, s.pos.z);
    for (let i = 1; i <= 8; i++) {
      const t = i / 8, h = getTerrainHeight(s.pos.x + (x - s.pos.x) * t, s.pos.z + (z - s.pos.z) * t);
      maxGrade = Math.max(maxGrade, Math.abs(h - prev) / (step / 8)); prev = h;
    }
    const score = maxGrade * 100 + Math.hypot(gx - x, gz - z) * 0.02 + Math.abs(off) * 3;
    if (score < bestScore) { bestScore = score; best = { x, z }; }
  }
  rider.ai.target = best;
}

// Where a fleeing rider heads next: along the road to the second warehouse, or (the wounded boss) directly away from you
function pickFleeTarget(rider, turnAway) {
  const ai = rider.ai, s = rider.state, g2 = WAREHOUSE2;
  if (ai.mode === 'run') {
    // the wounded boss runs straight away from you
    const p = player.state.pos, away = Math.atan2(s.pos.x - p.x, s.pos.z - p.z);
    const bx = s.pos.x + Math.sin(away) * 500, bz = s.pos.z + Math.cos(away) * 500;
    pickFleeWaypoint(rider, turnAway, bx, bz);
    return;
  }
  if (WAREHOUSE.active) {                                                         // find the nearest bit of road
    let bi = 0, bd = Infinity;
    for (let i = 0; i < ROAD.n; i++) { const d = (ROAD.x[i] - s.pos.x) ** 2 + (ROAD.z[i] - s.pos.z) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (bd < 45 * 45) {                                                           // on the road: follow it, a little way ahead of where you are
      const q = roadAt(Math.min(ROAD.len, ROAD.s[bi] + 80));
      ai.target = { x: q.x, z: q.z };
    } else {                                                                      // off it (chased you across country): rejoin the road first
      const j = Math.min(ROAD.n - 1, bi + 2);
      pickFleeWaypoint(rider, turnAway, ROAD.x[j], ROAD.z[j]);
    }
    return;
  }
  pickFleeWaypoint(rider, turnAway, g2.x, g2.z - g2.hz - 40);
}
const isFreeRider = r => !r.ai.hostile && !r.ai.camp;            // an ordinary rider (not the clan, not someone the campaign brought)
const isFleeing = ai => ai.mode === 'flee' || ai.mode === 'run';

// The Cat Slash Commander: a 3.5x bigger rider on a 125cc with three times the health
const BOSS_PALETTE = Object.assign({}, HOSTILE_PALETTE, { jersey: 0x0d0d0f, helmet: 0x8a1010 });
// The Commander's red aura: a flickering rim of red light round his whole silhouette plus a pool of red on the ground under him.
// Both are additive and skip the depth buffer write, so they cost almost nothing and never hide anything behind them.
const AURA_T = { value: 0 };
function addBossAura(rider) {
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), new THREE.ShaderMaterial({
    uniforms: { uT: AURA_T, uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() { vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uT; uniform float uA; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float f = pow(rim, 1.3) * (1.0 - pow(rim, 6.0)) * 1.7;       // brightest a little in from the edge and fading out smoothly at it
        float lick = 0.62 + 0.38 * sin(vP.y * 7.0 - uT * 5.5 + vP.x * 5.0 + sin(vP.z * 4.0 + uT * 2.0) * 1.5);
        float pulse = 0.8 + 0.2 * sin(uT * 3.1);
        vec3 c = mix(vec3(0.85, 0.02, 0.0), vec3(1.0, 0.32, 0.08), f * lick);
        gl_FragColor = vec4(c * f * lick * pulse * 2.4 * uA, 1.0);
      }` }));
  shell.scale.set(1.25, 1.8, 2.7); shell.position.set(0, 0.4, 0.1); shell.frustumCulled = false; shell.renderOrder = 5;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.8, 32), new THREE.ShaderMaterial({
    uniforms: { uT: AURA_T }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vU; void main() { vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec2 vU;
      void main() { float r = length(vU) / 2.8; float a = pow(1.0 - clamp(r, 0.0, 1.0), 2.0) * (0.75 + 0.25 * sin(uT * 3.1 + r * 6.0));
        gl_FragColor = vec4(vec3(1.0, 0.1, 0.03) * a * 1.3, 1.0); }` }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(0, -1.2, 0.1); pool.frustumCulled = false; pool.renderOrder = 4;
  shell.visible = false; rider.auraShell = shell; rider.auraHit = 0;                      // the red aura only flares for a few seconds after he is hit; the ground glow stays
  rider.model.group.add(shell); rider.model.group.add(pool);
}
function addBoss() {
  const W = WAREHOUSE2;
  const setup = Object.assign({}, AI_CONFIG.setup, { power: AI_CONFIG.setup.power * 0.66 });
  const rider = createRider({ palette: BOSS_PALETTE, setup, onCrash: onHostileCrash, bike: BIKES.b125 });
  rider.bossScale = 3.5;
  addBossAura(rider);
  rider.ai = { target: { x: W.x, z: W.z - W.hz - 25 }, speedRoll: 0.9, wobblePhase: 0, stuntTimer: 0, respawnTimer: 0, stuckSteps: 0, replanCooldown: 0,
    hostile: true, boss: true, mode: 'attack', fleeAt: 0, wreckTimer: 0, remove: false, burst: 0, breakTimer: 0, breakX: 0, breakZ: 0, circle: 1 };
  rider.caliber = CALIBERS.hostile; rider.spread = 0.0025; rider.fireRate = 8;
  rider.gunOn = [true, true, false]; rider.gunCal = [CALIBERS.w762, CALIBERS.w762, CALIBERS.w762]; rider.gunLink = true;
  placeRider(rider, W.x, W.z + W.hz - 6, Math.PI);
  rider.maxHealth = 36; rider.health = 36;
  aiRiders.push(rider);
  return rider;
}

// The Commander at 5% health: he announces he is leaving, unfolds a hang glider and sails off. Your own glider is enabled from here.
function startBossGlide(rider) {
  const ai = rider.ai, ms = game.mission;
  dbgLog('Boss at 5% health - hang glider launch');
  ai.glided = true; ai.mode = 'glide'; ai.noRun = true; ai.glideCheck = 0; ai.glideHeading = rider.state.yaw;
  rider.glideScale = 0.95;                                  // a few percent slower than you, so he can be caught
  rider.glider.on = false; toggleGlider(rider);
  rider.glider.assist = 50;                                 // a good boost on launch, so he has some height to sail away on
  if (ms) ms.glideOk = true;
  speakLine("That's it, I'm outta here!", undefined, undefined, 'commander');
  if (ms && ms.m.clan) { ms.autoGlideBoss = rider; ms.autoGlideDone = false; }               // your own glider opens by itself once you face him (see stepAutoGlide)
}
// Where the gliding boss steers: away from you, but never into rising ground
function stepBossGlide(rider) {
  const s = rider.state, ai = rider.ai, pp = player.state.pos;
  if (--ai.glideCheck <= 0) {
    ai.glideCheck = stepsFor(45);
    const away = Math.atan2(s.pos.x - pp.x, s.pos.z - pp.z);
    let best = -1e9;
    for (const off of [0, 0.3, -0.3, 0.6, -0.6, 1.0, -1.0, 1.5, -1.5, 2.2, -2.2]) {
      const hd = away + off; let margin = 1e9;
      for (const d of [120, 250, 400, 600, 850, 1100]) margin = Math.min(margin, s.pos.y - d / GLIDER.glideRatio - getTerrainHeight(s.pos.x + Math.sin(hd) * d, s.pos.z + Math.cos(hd) * d));
      const score = Math.min(margin, 60) * 1.0 - Math.abs(off) * 8;
      if (score > best) { best = score; ai.glideHeading = hd; }
    }
  }
  const err = wrapAngle(ai.glideHeading - s.yaw);
  rider.gas = false;
  stepRider(rider, { gas: false, brake: false, steer: clamp(err * 1.6, -1, 1), pitchUp: false, pitchDown: false });
}

// Weathered boards: photos (textures/planks*.jpg, 13 boards per tile) with real bumps. Every board takes a different piece of the photo and
// its own shade, so the deck never visibly repeats, and on a deck (width > 0, in world units) the riding line is worn pale, dirt collects in
// patches and moss creeps in from the edges. The geometry's uv is in world units / PLANK_TILE: u along the boards, v across them.
// Until the photos have loaded (or if the game was opened straight from disk, where browsers refuse them) it is the plain color it always was.
const PLANK_TILE = 21;                                    // boards about 1.6 wide: any finer and they turn to clutter at speed
const plankTex = { on: { value: 0 }, map: null, normal: null };
function makePlankMaterial(color, width = 0, moss = 0) {
  if (!plankTex.map) {
    let left = 2;
    const load = file => {
      const t = new THREE.TextureLoader().load('textures/' + file + '?v=' + GAME_VERSION, () => { if (!--left) plankTex.on.value = 1; });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(GFX_PHONE ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    plankTex.map = load('planks.jpg'); plankTex.normal = load('planks_normal.jpg');
  }
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.88, side: THREE.DoubleSide, map: plankTex.map, normalMap: plankTex.normal });
  mat.normalScale.set(1.7, 1.7);
  mat.onBeforeCompile = shader => {
    shader.uniforms.uWoodOn = plankTex.on;
    shader.uniforms.uDetailTex = groundDetail.texture;
    shader.uniforms.uDeck = { value: new THREE.Vector2(width / PLANK_TILE, moss) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      uniform float uWoodOn;
      uniform sampler2D uDetailTex;
      uniform vec2 uDeck;
      float pHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
      vec2 pDx = dFdx(vUv), pDy = dFdy(vUv);
      float board = floor(vUv.y * 13.0), bRnd = pHash(board + 3.7);
      vec2 pUv = vec2(vUv.x + bRnd * 7.31, vUv.y);                                      // (each board slid along by its own amount)
      vec3 wood = texture2DGradEXT(map, pUv, pDx, pDy).rgb / vec3(0.350, 0.274, 0.208);   // divided by the photo's average: 1 = the plain color
      float pFw = length(fwidth(vUv));
      wood *= 1.0 + (pHash(board + 41.3) - 0.5) * 0.42 * (1.0 - smoothstep(0.02, 0.12, pFw));
      float joint = abs(fract(vUv.x / 1.9 + pHash(board + 17.9)) - 0.5) * 1.9;            // where one board ends and the next begins
      wood *= mix(1.0, 0.3 + 0.7 * smoothstep(0.0015, 0.005, joint), 1.0 - smoothstep(0.003, 0.012, pFw));
      if (uDeck.x > 0.0) {
        float across = vUv.x / uDeck.x;
        float n1 = texture2D(uDetailTex, vUv * vec2(0.11, 0.045)).r, n2 = texture2D(uDetailTex, vUv * vec2(0.35, 0.19) + 0.37).g;
        float worn = exp(-pow((across - 0.5 + (n1 - 0.5) * 0.10) / 0.17, 2.0));
        wood *= 0.80 + 0.30 * worn;
        wood = mix(wood, wood * vec3(0.52, 0.47, 0.42), smoothstep(0.50, 0.85, n1 * 0.6 + n2 * 0.4) * (1.0 - 0.6 * worn));      // damp and dirt
        float edge = max(smoothstep(0.26, 0.0, across), 0.55 * smoothstep(0.80, 1.0, across));
        wood = mix(wood, vec3(0.42, 0.66, 0.34) * (0.45 + 0.55 * wood.g), uDeck.y * edge * smoothstep(0.30, 0.62, n2 + edge * 0.25));   // moss
      }
      diffuseColor.rgb *= mix(vec3(1.0), wood, uWoodOn);`)
      .replace('#include <normal_fragment_maps>', `
      if (uWoodOn > 0.5) {
        vec3 mapN = texture2DGradEXT(normalMap, pUv, pDx, pDy).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale;
        normal = perturbNormal2Arb(-vViewPosition, normal, mapN, faceDirection);
      }`);
  };
  return mat;
}
// The giant tree's look: a bark trunk, the wooden spiral ramp and the exit roads (its needles are in trees.js). Nothing here casts a shadow (the tree is far bigger than the shadow maps).
(function buildGiantTree() {
  const TWO = Math.PI * 2, y0 = GT.y0, R = GT.R, out = GT.R + GT.Wr;
  const solid = (c, r = 0.95) => new THREE.MeshStandardMaterial({ color: c, roughness: r, side: THREE.DoubleSide });
  const add = (m, shadowRecv = true) => { m.castShadow = false; m.receiveShadow = shadowRecv; m.frustumCulled = false; roadGroup.add(m); return m; };
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // A ribbon through a list of [a, b] point pairs. The boards lie across it (from a to b), or along it with `along` (beams and side boards).
  // The texture's running length starts over every 40 pairs: kept small, it stays exact however long the ribbon is.
  const band = (pairs, mat, along = false, u0 = 0) => {
    const raw = [], ridx = [];
    pairs.forEach(([a, b]) => raw.push(a[0], a[1], a[2], b[0], b[1], b[2]));
    for (let i = 0; i < pairs.length - 1; i++) { const k = i * 2; ridx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const smooth = new THREE.BufferGeometry(); smooth.setAttribute('position', new THREE.Float32BufferAttribute(raw, 3)); smooth.setIndex(ridx); smooth.computeVertexNormals();
    const rn = smooth.attributes.normal.array, pos = [], nor = [], uv = [], idx = [];
    let s = 0;
    const put = i => {
      const [a, b] = pairs[i], w = dist3(a, b) / PLANK_TILE, l = s / PLANK_TILE;
      for (let k = i * 6; k < i * 6 + 6; k++) { pos.push(raw[k]); nor.push(rn[k]); }
      if (along) uv.push(l, 0, l, w); else uv.push(u0 / PLANK_TILE, l, u0 / PLANK_TILE + w, l);
    };
    for (let i = 0; i < pairs.length; i++) {
      if (i) s += (dist3(pairs[i - 1][0], pairs[i][0]) + dist3(pairs[i - 1][1], pairs[i][1])) / 2;
      put(i);
      if (i && i % 40 === 0) { s %= PLANK_TILE; put(i); }
      if (i < pairs.length - 1) { const k = pos.length / 3 - 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    smooth.dispose();
    return add(new THREE.Mesh(geo, mat));
  };
  const beamMat = makePlankMaterial(0x7d5f40), underMat = makePlankMaterial(0x5e4630), sideMat = makePlankMaterial(0x6f5338);
  const P = (rho, phi, y) => [GT.cx + Math.cos(phi) * rho, y, GT.cz + Math.sin(phi) * rho];
  // trunk: the bark shader, one instance, stands to the foot of the crowns; above that a plain core carries the ramp up through the needles
  const trunkG = new THREE.CylinderGeometry(0.65 * 0.97, 0.65, 4, 48, 8), bark = makeBarkMaterial(8);
  const trunk = new THREE.InstancedMesh(trunkG, bark, 1);
  trunk.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(GT.cx, y0 + 2 * (R / 0.65), GT.cz), new THREE.Quaternion(), new THREE.Vector3(R / 0.65, R / 0.65, R / 0.65)));
  add(trunk, false);
  const coreH = 10.9 * GT.sc - 4 * (R / 0.65);
  const core = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.65 * 0.97, 0.65 * 0.97, coreH / (R / 0.65), 48, 1, true), bark, 1);
  core.setMatrixAt(0, new THREE.Matrix4().makeScale(R / 0.65, R / 0.65, R / 0.65).setPosition(GT.cx, y0 + 4 * (R / 0.65) + coreH / 2, GT.cz)); add(core, false);
  // the spiral ramp
  const top = [], under = [], face = [], topIn = [], underIn = [];
  const step = 0.012;
  for (let th = 0; th <= GT.thEnd + 1e-6; th += step) {
    const t = Math.min(th, GT.thEnd), phi = GT.phi0 - t, y = y0 + GT.h(t);
    const yi = y + GT.bankOf(t, R), yo = y + GT.bankOf(t, out);
    top.push([P(R, phi, yi), P(out, phi, yo)]); topIn.push([P(R - 55, phi, yi), P(R, phi, yi)]);
    under.push([P(R, phi, yi - 5), P(out, phi, yo - 5)]); underIn.push([P(R - 55, phi, yi - 5), P(R, phi, yi - 5)]);
    face.push([P(out, phi, yo - 5), P(out, phi, yo)]);
  }
  band(top, makePlankMaterial(0x9b7a52, GT.Wr, 0.9)); band(topIn, gritty(solid(0x6a543a), { photo: SURF.plank, size: 27, bump: 1.4, mud: 0.4, world: true })); band(under, underMat); band(underIn, underMat); band(face, sideMat, true);
  // A timber along the open edge, a hand high (it is only for the eye: you ride off over it as before), with a gap where an exit road leaves
  const atExit = th => GT.exits.some(e => th >= e.th0 && th <= e.th1 && Math.abs((e.th0 + e.th1) / 2 - th) * out < GT.stripHalf + 2);
  const KERB = 0.28, KW = 1.1;
  let kIn = [], kTop = [], kOut = [];
  const endKerb = () => { if (kTop.length > 1) { band(kIn, beamMat, true); band(kTop, beamMat, true); band(kOut, beamMat, true); } kIn = []; kTop = []; kOut = []; };
  for (let th = 0; th <= GT.thEnd + 1e-6; th += step / 2) {
    if (atExit(th)) { endKerb(); continue; }
    const phi = GT.phi0 - th, y = y0 + GT.h(th) + GT.bankOf(th, out), a = P(out, phi, y + KERB), b = P(out + KW, phi, y + KERB);
    kIn.push([P(out, phi, y - 0.2), a]); kTop.push([a, b]); kOut.push([b, P(out + KW, phi, y - 1.1)]);
  }
  endKerb();
  // What holds it up: log ends poking out through the side, and braces from the trunk. Built in stretches that are only drawn from nearby.
  const logG = new THREE.CylinderGeometry(0.8, 0.8, 4, 10); logG.rotateZ(Math.PI / 2);                    // along x, x = away from the trunk
  const braceG = new THREE.BoxGeometry(1, 2, 2);                                                          // along x, stretched to length
  { const u = braceG.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 6, u.getY(i) * 3 / 13); }
  { const u = logG.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.7, u.getY(i) * 0.57); }
  const STRETCH = 0.9, SEE = GFX_PHONE ? 600 : 1300;
  for (let t0 = 0; t0 < GT.thEnd; t0 += STRETCH) {
    const tm = t0 + STRETCH / 2, mid = new THREE.Vector3(...P(out, GT.phi0 - tm, y0 + GT.h(tm))), logs = [], braces = [];
    const q = new THREE.Quaternion(), rotY = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1);
    const n = Math.round(STRETCH * out / 12);
    for (let i = 0; i < n; i++) {
      const th = t0 + STRETCH * (i + 0.5) / n; if (th > GT.thEnd) break;
      const phi = GT.phi0 - th, y = y0 + GT.h(th), yo = y + GT.bankOf(th, out); rotY.setFromAxisAngle(yAxis, -phi);
      if (GT.h(th) > 4) logs.push(new THREE.Matrix4().compose(new THREE.Vector3(...P(out - 0.4, phi, yo - 2.9)).sub(mid), rotY, one));
      if (i % 3 === 1 && GT.h(th) > 45) {
        const lo = P(R - 14, phi, y - 34), hi = P(out - 2, phi, yo - 5), dx = out - 2 - (R - 14), dy = hi[1] - lo[1], len = Math.hypot(dx, dy);
        q.setFromAxisAngle(zAxis, Math.atan2(dy, dx)).premultiply(rotY);
        braces.push(new THREE.Matrix4().compose(new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).sub(mid), q, new THREE.Vector3(len, 1, 1)));
      }
    }
    const near = new THREE.Group();
    for (const [g, list] of [[logG, logs], [braceG, braces]]) {
      if (!list.length) continue;
      const m = new THREE.InstancedMesh(g, beamMat, list.length); list.forEach((mx, i) => m.setMatrixAt(i, mx));
      m.frustumCulled = false; m.receiveShadow = true; near.add(m);
    }
    const lod = new THREE.LOD(); lod.position.copy(mid); lod.addLevel(near, 0); lod.addLevel(new THREE.Object3D(), SEE); roadGroup.add(lod);
  }
  // the exit roads
  const roadMat = makePlankMaterial(0x9c7846, GT.stripHalf * 2, 0.35);
  for (const e of GT.exits) {
    const ca = Math.cos(e.phi), sa = Math.sin(e.phi), H = GT.stripHalf, yb = y0 + e.yb, tp = [], un = [], sd = [];
    const at = (al, lat, y) => [GT.cx + ca * al - sa * lat, y, GT.cz + sa * al + ca * lat];
    const lipY = al => { const u = al - (e.rEnd - 45); return u > 0 ? 5 * (u / 45) * (u / 45) : 0; };
    for (let al = out; al < e.rEnd; al += 15) { const a = Math.min(al, e.rEnd), y = yb + lipY(a); tp.push([at(a, -H, y), at(a, H, y)]); un.push([at(a, -H, y - 5), at(a, H, y - 5)]); sd.push([at(a, -H, y - 5), at(a, -H, y)]); }
    const last = e.rEnd, yl = yb + lipY(last); tp.push([at(last, -H, yl), at(last, H, yl)]); un.push([at(last, -H, yl - 5), at(last, H, yl - 5)]); sd.push([at(last, -H, yl - 5), at(last, -H, yl)]);
    const sd2 = sd.map(([a, b]) => [[a[0] + 2 * H * -sa, a[1], a[2] + 2 * H * ca], [b[0] + 2 * H * -sa, b[1], b[2] + 2 * H * ca]]);
    band(tp, roadMat); band(un, underMat); band(sd, sideMat, true); band(sd2, sideMat, true);
  }
  ROAD_OBS.push({ r: R + 1.2, tree: true, x: GT.cx, z: GT.cz, y0: y0 - 3, y1: y0 + 10.9 * GT.sc });          // the trunk and core are solid
})();
// ---- Seeing things coming: every AI rider, in every level and mission, looks along several headings ahead and steers onto the
// clearest one nearest to where it wants to go, so nobody drives straight into a tree, rock, shed or warehouse wall. Round things
// (trunks, rocks) are tested as circles and walls, columns and crates as real boxes, so doorways stay usable.
const OBS_GRID = { cell: 160, map: null, key: '' };
function obsGrid() {
  const key = (WAREHOUSE.active ? 1 : 0) + ':' + CAMP.obsVersion + ':' + ROAD_OBS.length + ':' + WAREHOUSES.map(W => W.boxes.length).join(',');
  if (OBS_GRID.map && OBS_GRID.key === key) return OBS_GRID.map;
  const map = new Map(), g = OBS_GRID.cell;
  const put = (o, x0, x1, z0, z1) => { for (let gx = Math.floor(x0 / g); gx <= Math.floor(x1 / g); gx++) for (let gz = Math.floor(z0 / g); gz <= Math.floor(z1 / g); gz++) { const k = gx + ',' + gz; let a = map.get(k); if (!a) map.set(k, a = []); a.push(o); } };
  (WAREHOUSE.active ? ROAD_OBS : []).concat(CAMP.obstacles).forEach(o => {
    if (o.r) put({ round: true, x: o.x, z: o.z, r: o.r, y0: o.y0, y1: o.y1 }, o.x - o.r, o.x + o.r, o.z - o.r, o.z + o.r);
    else put({ x0: o.x0, x1: o.x1, z0: o.z0, z1: o.z1, y0: o.y0, y1: o.y1 }, o.x0, o.x1, o.z0, o.z1);
  });
  if (WAREHOUSE.active) WAREHOUSES.forEach(W => W.boxes.forEach(bx => put(bx, bx.x0, bx.x1, bx.z0, bx.z1)));
  OBS_GRID.map = map; OBS_GRID.key = key;
  return map;
}
const AVOID_OFFS = [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4, 0.6, -0.6, 0.85, -0.85, 1.15, -1.15];
// how far along the ray from (px,pz) in direction (hx,hz) before it comes within m of the obstacle (or L if it doesn't)
function rayHitDist(o, px, pz, hx, hz, m, L) {
  if (o.round) {
    const ox = o.x - px, oz = o.z - pz, along = ox * hx + oz * hz; if (along < -o.r) return L;
    const dist = Math.hypot(ox, oz); if (dist < o.r + m) return along > 0.25 * dist ? 0 : L;       // already at its edge: only the headings that push into it are blocked
    const perp = Math.abs(ox * hz - oz * hx), lim = o.r + m + Math.min(4, Math.max(0, along) * 0.05);
    if (perp >= lim) return L;
    return Math.max(0, along - Math.sqrt(lim * lim - perp * perp));
  }
  const x0 = o.x0 - m, x1 = o.x1 + m, z0 = o.z0 - m, z1 = o.z1 + m;
  if (px > x0 && px < x1 && pz > z0 && pz < z1) return L;                                   // already touching it: leave that to the collision
  let tmin = 0, tmax = L;
  if (Math.abs(hx) < 1e-9) { if (px <= x0 || px >= x1) return L; } else { let t1 = (x0 - px) / hx, t2 = (x1 - px) / hx; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); }
  if (Math.abs(hz) < 1e-9) { if (pz <= z0 || pz >= z1) return L; } else { let t1 = (z0 - pz) / hz, t2 = (z1 - pz) / hz; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); }
  return tmin <= tmax ? tmin : L;
}
function avoidObstacles(rider, want, speed) {
  const ai = rider.ai, s = rider.state;
  if (--ai.avoidT > 0 && ai.avoidWant !== undefined && Math.abs(wrapAngle(want - ai.avoidWant)) < 0.35) return ai.avoidH;      // recomputed a few times a second
  ai.avoidT = stepsFor(3); ai.avoidWant = want;
  const world = Math.max(5, Math.abs(speed)) * bulletWorldScale;                                                        // world units per second
  const L = clamp(world * 1.7, 35, 220), g = OBS_GRID.cell, grid = obsGrid(), near = [];
  const px = s.pos.x, pz = s.pos.z, seen = new Set();
  for (let gx = Math.floor((px - L) / g); gx <= Math.floor((px + L) / g); gx++) for (let gz = Math.floor((pz - L) / g); gz <= Math.floor((pz + L) / g); gz++) {
    const a = grid.get(gx + ',' + gz); if (!a) continue;
    for (const o of a) if (!seen.has(o) && s.pos.y + 3 > o.y0 && s.pos.y < o.y1) { seen.add(o); near.push(o); }
  }
  for (const t of CAMP.dynSolids || []) if (!t.r && Math.abs(t.vx || 0) + Math.abs(t.vz || 0) < 0.5 && Math.hypot(t.x - px, t.z - pz) < L) for (const k of [-0.7, 0, 0.7]) near.push({ round: true, x: t.x + t.s * t.hz * k, z: t.z + t.c * t.hz * k, r: t.hx });   // parked trucks
  if (!near.length) { ai.avoidH = want; ai.avoidBoxed = false; return want; }
  const MARGIN = 2.4;                                                                    // half the bike, a bit of room, and the time it takes to turn
  let best = want, bestScore = -1e9, free0 = L, bestFree = L;
  for (let k = 0; k < AVOID_OFFS.length; k++) {
    const off = AVOID_OFFS[k], h = want + off, hx = Math.sin(h), hz = Math.cos(h);
    let free = L;
    for (const o of near) { const d = rayHitDist(o, px, pz, hx, hz, MARGIN, L); if (d < free) free = d; }
    if (k === 0) free0 = free;
    const score = Math.min(free, L) - Math.abs(off) * 28 + (free >= L ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = h; bestFree = free; }
  }
  ai.avoidFree = bestFree;
  ai.avoidBoxed = free0 < L && bestFree < clamp(world * 0.75, 18, 150);                    // even the clearest line is closer than it can stop: brake as well as turn
  if (free0 >= L) best = want;                                                           // nothing in the way: just go where you were going
  ai.avoidH = best;
  return best;
}

// ---- 14c. Driving ---------------------------------------------------------

// Decides gas / brake / steering / pitch for one AI rider this step
function getAiControls(rider) {
  const cfg = AI_CONFIG;
  const style = getAiStyle(rider);
  const s = rider.state;
  const ai = rider.ai;

  const sinY = Math.sin(s.yaw);
  const cosY = Math.cos(s.yaw);
  const speed = s.vel.x * sinY + s.vel.z * cosY; // speed along the bike's heading

  if (ai.hostile) {
    const W = nearestWarehouse(s.pos.x, s.pos.z), ps = player.state.pos;
    const inside = Math.abs(s.pos.x - W.x) < W.hx && s.pos.z > W.z - W.hz && s.pos.z < W.z + W.hz + 2;
    const px = ps.x - s.pos.x, pz = ps.z - s.pos.z, pd = Math.hypot(px, pz);
    if (inside) { ai.target.x = W.x; ai.target.z = W.z - W.hz - 25; }        // get out of the door first
    else if (isFleeing(ai)) {                                               // speed off toward the second warehouse up the mountain
      const g = WAREHOUSE2, gx = g.x, gz = g.z - g.hz - 40;
      if (--ai.fleeAt <= 0 || Math.hypot(ai.target.x - s.pos.x, ai.target.z - s.pos.z) < 30) { pickFleeTarget(rider, 0); ai.fleeAt = stepsFor(1.5); }
    }
    else if (ai.breakTimer > 0) { ai.breakTimer--; ai.target.x = ai.breakX; ai.target.z = ai.breakZ; }   // after a pass, swing wide to come round again
    else if (pd < 26 && !ai.boss) {                                                          // reached the player: peel off to one side instead of ramming
      ai.breakTimer = stepsFor(190);
      const a0 = Math.atan2(-pz, -px);
      for (const turn of [1.3, -1.3, 2.0, -2.0, 0.7, -0.7]) {                  // a wide point that is not inside or behind the building
        const a = a0 + ai.circle * turn;
        ai.breakX = ps.x + Math.cos(a) * 120; ai.breakZ = ps.z + Math.sin(a) * 120;
        if (WAREHOUSE.active && Math.min(warehouseEdgeDist(ai.breakX, ai.breakZ, WAREHOUSE), warehouseEdgeDist(ai.breakX, ai.breakZ, WAREHOUSE2)) < 40) continue;
        if (!WAREHOUSE.active || warehouseSegmentHit(s.pos.x, s.pos.y + 1, s.pos.z, ai.breakX, s.pos.y + 1, ai.breakZ) > 1) break;
      }
      ai.circle = -ai.circle;
    }
    else if (ai.boss) {                                                          // the Commander does not peel off: he aims to run you down, a little ahead of where you are going
      const lead = Math.min(1.2, pd / 60);
      ai.target.x = ps.x + player.state.vel.x * lead; ai.target.z = ps.z + player.state.vel.z * lead;
    }
    else { ai.target.x = ps.x; ai.target.z = ps.z; }                             // attack run: straight at the player, guns blazing
  }

  if (ai.hostile && WAREHOUSE.active) {      // if the building is in the way, go round it by the nearest clear corner
    const W = nearestWarehouse(s.pos.x, s.pos.z), fy = W.floorY + 1;
    if (warehouseSegmentHit(s.pos.x, fy, s.pos.z, ai.target.x, fy, ai.target.z) <= 1) {
      let best = null, bestLen = Infinity;
      for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
        const x = W.x + cx * (W.hx + 14), z = W.z + cz * (W.hz + 14);
        if (warehouseSegmentHit(s.pos.x, fy, s.pos.z, x, fy, z) <= 1) continue;
        const len = Math.hypot(x - s.pos.x, z - s.pos.z) + Math.hypot(ai.target.x - x, ai.target.z - z);
        if (len < bestLen) { bestLen = len; best = { x, z }; }
      }
      if (best) { ai.target.x = best.x; ai.target.z = best.z; }
    }
  }

  // Reached the waypoint? Choose the next one.
  let dx = ai.target.x - s.pos.x;
  let dz = ai.target.z - s.pos.z;
  if (!ai.hostile && Math.hypot(dx, dz) < cfg.waypointReach) {
    pickWaypoint(rider, 0);
    dx = ai.target.x - s.pos.x;
    dz = ai.target.z - s.pos.z;
  }

  // Steer toward the waypoint (positive heading error = target is to the left),
  // with optional weaving for sloppy riders
  const headingError = wrapAngle(avoidObstacles(rider, Math.atan2(dx, dz), speed) - s.yaw);
  const calm = ai.hostile && isFleeing(ai);                           // riders on the road ride it cleanly: no weaving, gentler steering
  const wobble = calm ? 0 : style.steerWobble * Math.sin(ai.wobblePhase + s.distance * 0.05);
  const boxed = !!ai.avoidBoxed;
  const steer = boxed ? clamp(headingError * 3, -1, 1) : clamp(headingError * (calm ? Math.min(style.steerGain, 2.0) : style.steerGain) + wobble, -1, 1);   // boxed in: full effort on the bars while braking

  // Look ahead for very steep ground; if found, turn away and pick a new route
  const lookAhead = style.lookAheadMin + Math.max(0, speed) * 0.6;
  const hereH = getTerrainHeight(s.pos.x, s.pos.z);
  const aheadH = getTerrainHeight(s.pos.x + sinY * lookAhead, s.pos.z + cosY * lookAhead);
  const grade = (aheadH - hereH) / lookAhead;

  if (ai.replanCooldown > 0) {
    ai.replanCooldown--;
  } else if (ai.hostile && isFleeing(ai) && Math.abs(grade) > style.steepGrade) {
    pickFleeTarget(rider, headingError >= 0 ? 1 : -1);
    ai.fleeAt = stepsFor(1.5);
    ai.replanCooldown = stepsFor(60);
  } else if (!ai.hostile && Math.abs(grade) > style.steepGrade) {
    pickWaypoint(rider, headingError >= 0 ? 1 : -1);
    ai.replanCooldown = stepsFor(60);
  }

  // Target speed: this rider's cruise speed, slowed for sharp turns and steep ground
  let cruise = (style.cruiseMphMin + ai.speedRoll * (style.cruiseMphMax - style.cruiseMphMin)) / MPH_PER_UNIT;
  if (ai.chaser && ai.chaseBoost) {                                          // the late boost: your speed plus whatever closes the gap in what is left of 10 s
    const gap = Math.hypot(player.state.pos.x - s.pos.x, player.state.pos.z - s.pos.z), left = Math.max(2, 10 - ((game.mission ? game.mission.steps : 0) - ai.chaseBoostAt) / 144);
    cruise = Math.min(Math.hypot(player.state.vel.x, player.state.vel.z) + gap / left / bulletWorldScale, 150 / MPH_PER_UNIT);
  }
  else if (ai.chaser && !ai.chaseFree) {                                          // the chaser: match you, plus whatever it takes to close on the gap he is meant to have
    const pv = Math.hypot(player.state.vel.x, player.state.vel.z) * MPH_PER_UNIT, gap = Math.hypot(player.state.pos.x - s.pos.x, player.state.pos.z - s.pos.z);
    cruise = clamp(pv * (1 + ai.chaseFF) + clamp((gap - ai.chaseWant) * 0.2, -25, 25), 25, CHASER.maxMph) / MPH_PER_UNIT;
  }
  else if (ai.hostile) { const pv = Math.hypot(player.state.vel.x, player.state.vel.z); cruise = Math.min(Math.max((58 + ai.speedRoll * 7) / MPH_PER_UNIT, pv * 0.9), 64.5 / MPH_PER_UNIT); if (isFleeing(ai)) cruise = (65.5 + ai.speedRoll * 3) * (rider.catchup || 1) / MPH_PER_UNIT; }   // they top out around 70 mph (more if they have fallen behind)   // fleeing: flat out
  const turnFactor = 1 - Math.min(1, Math.abs(headingError) / 1.2) * style.turnSlowdown;
  const gradeFactor = 1 - Math.min(style.gradeSlowdown, Math.abs(grade));
  const targetSpeed = cruise * turnFactor * gradeFactor * (rider.limp || 1);       // (limp: a tire is shot out)

  const gas = speed < targetSpeed && !boxed;
  const brake = boxed ? speed > 6 : speed > targetSpeed * style.overspeedBrake + 2;

  // Pitch: normally follow the slope (no accidental wheelies / nose-dives).
  // Reckless riders tolerate big pitch swings and sometimes pop deliberate wheelies.
  const n = getTerrainNormal(s.pos.x, s.pos.z);
  const localNormalZ = n.x * sinY + n.z * cosY;
  const slopePitch = Math.atan2(localNormalZ, n.y);
  const pitchError = s.pitch - slopePitch;

  if (ai.stuntTimer > 0) {
    ai.stuntTimer--;
  } else if (style.stuntChancePerSec > 0 && Math.random() < style.stuntChancePerSec * FIXED_STEP) {
    ai.stuntTimer = stepsFor(style.stuntSteps);
  }

  return {
    gas: gas || ai.stuntTimer > 0,
    brake: brake && ai.stuntTimer === 0,
    steer,
    pitchUp: ai.stuntTimer > 0 || pitchError > style.pitchTolerance,
    pitchDown: ai.stuntTimer === 0 && pitchError < -style.pitchTolerance,
  };
}

// ---- The Commander shot down while gliding: he falls, crashes in fire and shockwaves, and only then does the mission end ----
const fxRings = [];                                   // expanding shockwave rings that hug the ground (visual only)
const fxRingMat = new THREE.MeshBasicMaterial({ color: 0xffb25a, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
// Across the ring, from the inside out: [distance from the crest in ring widths, brightness]. It is black (adds nothing) at both rims, so it has no hard outline.
const FX_RING_ROWS = [[-2.4, 0], [-0.9, 0.3], [0, 1], [0.5, 0]];
// The burst: a glow that always faces the camera, white-hot in the middle and gone at the rim. It is drawn a radius closer to the camera, so the ground doesn't cut it off in a line.
const fxFlashMat = new THREE.ShaderMaterial({
  uniforms: { uSize: { value: 1 }, uAlpha: { value: 0.9 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `
    uniform float uSize; varying vec2 vP;
    void main() {
      vP = position.xy;
      vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      mv.xy += position.xy * uSize;
      gl_Position = projectionMatrix * mv;
      vec4 near = projectionMatrix * vec4(mv.xy, min(mv.z + uSize, -0.2), 1.0);
      gl_Position.z = near.z / near.w * gl_Position.w;
    }`,
  fragmentShader: `
    uniform float uAlpha; varying vec2 vP;
    void main() {
      float g = max(0.0, 1.0 - length(vP));
      vec3 col = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.95, 0.8), smoothstep(0.3, 0.9, g));
      gl_FragColor = vec4(col, uAlpha * g * g);
    }`,
});
const fxFlashGeo = new THREE.PlaneGeometry(2, 2);
function spawnShockwave(x, z, speed, maxR, width, delay = 0) {
  const SEG = 96, E = FX_RING_ROWS.length, geo = new THREE.BufferGeometry(), col = new Float32Array((SEG + 1) * E * 3);
  for (let i = 0; i < col.length; i++) col[i] = FX_RING_ROWS[Math.floor(i / 3) % E][1];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(col.length), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const idx = []; for (let i = 0; i < SEG; i++) for (let e = 0; e < E - 1; e++) { const a = i * E + e; idx.push(a, a + 1, a + E, a + 1, a + E + 1, a + E); }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, fxRingMat.clone()); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
  fxRings.push({ mesh, x, z, r: 0, speed, maxR, width, delay, SEG });
}
function spawnFlash(x, y, z, size = 1) {
  const m = new THREE.Mesh(fxFlashGeo, fxFlashMat.clone()); m.position.set(x, y, z); m.renderOrder = 8; m.frustumCulled = false; scene.add(m);
  fxRings.push({ flash: m, age: 0, size });
}
function updateCrashFx(dt) {
  for (let i = fxRings.length - 1; i >= 0; i--) {
    const f = fxRings[i];
    if (f.flash) {                                                                 // the white-hot burst at the moment of impact
      f.age += dt; const k = f.age / (0.55 * Math.sqrt(f.size));
      if (k >= 1) { scene.remove(f.flash); f.flash.material.dispose(); fxRings.splice(i, 1); continue; }
      f.flash.material.uniforms.uSize.value = (4 + 20 * Math.sqrt(k)) * f.size; f.flash.material.uniforms.uAlpha.value = (1 - k) * (1 - k);
      continue;
    }
    if (f.delay > 0) { f.delay -= dt; continue; }
    f.r += f.speed * dt;
    const k = f.r / f.maxR;
    if (k >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); fxRings.splice(i, 1); continue; }
    f.mesh.visible = true; f.mesh.material.opacity = 0.45 * (1 - k) * Math.min(1, k * 8 + 0.3);
    const pos = f.mesh.geometry.attributes.position.array, w = f.width * (0.6 + k), E = FX_RING_ROWS.length;
    for (let j = 0; j <= f.SEG; j++) {
      const a = j / f.SEG * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      for (let e = 0; e < E; e++) {
        const r = Math.max(0, f.r + FX_RING_ROWS[e][0] * w), x = f.x + c * r, z = f.z + sn * r, o = (j * E + e) * 3;
        pos[o] = x; pos[o + 1] = getTerrainHeight(x, z) + 0.7; pos[o + 2] = z;
      }
    }
    f.mesh.geometry.attributes.position.needsUpdate = true;
  }
}
function startBossFall(rider) {
  const ai = rider.ai, s = rider.state;
  dbgLog('BOSS shot down in the air - crashing');
  ai.bossFall = { phase: 'fall', t: 0, spin: Math.random() < 0.5 ? -1 : 1, hold: 0 };
  ai.mode = 'fall';
  s.vel.x *= 0.6; s.vel.z *= 0.6; if (s.vel.y > 0) s.vel.y = 0;                 // the wing is hit: he stops flying
  spawnPuffs(s.pos.x, s.pos.y, s.pos.z, 20, 'blast');
  playWreckBoom(s.pos.x, s.pos.y, s.pos.z);
}
function stepBossFall(rider) {
  const ai = rider.ai, f = ai.bossFall, s = rider.state;
  if (f.phase === 'fall') {
    f.t++;
    s.vel.y -= perStep(GRAVITY * 1.4);
    s.vel.multiplyScalar(Math.max(0, 1 - perStep(0.004)));
    s.pos.addScaledVector(s.vel, POSITION_STEP * TICK_SCALE);
    s.pitch += (-1.1 - s.pitch) * gainPerStep(0.02); s.roll += f.spin * perStep(0.05); s.yaw += f.spin * perStep(0.01);
    s.roll -= Math.PI * 2 * Math.round(s.roll / (Math.PI * 2));
    if (f.t % 2 === 0) { spawnPuffs(s.pos.x, s.pos.y + 0.8, s.pos.z, 2, 'flame'); spawnPuffs(s.pos.x, s.pos.y + 0.8, s.pos.z, 2, 'bsmoke'); }
    if (f.t % 9 === 0) spawnPuffs(s.pos.x, s.pos.y + 0.8, s.pos.z, 3, 'spark');
    const g = getTerrainHeight(s.pos.x, s.pos.z);
    if (s.pos.y <= g + 0.6 || f.t > stepsFor(60 * 30)) {                          // impact
      s.pos.y = g + 0.4; s.vel.set(0, 0, 0); s.pitch = -0.25; s.roll = 0.5 * f.spin;
      rider.glider.on = false;
      f.phase = 'burn'; f.t = 0; f.hold = stepsFor(60 * 3.2);
      const x = s.pos.x, y = s.pos.y, z = s.pos.z;
      spawnPuffs(x, y + 1, z, 140, 'blast'); spawnPuffs(x, y + 1, z, 90, 'flame'); spawnPuffs(x, y + 1, z, 60, 'spark'); spawnPuffs(x, y + 1, z, 40, 'bsmoke'); spawnPuffs(x, y, z, 70, 'dirt');
      spawnFlash(x, y + 2, z);
      spawnShockwave(x, z, 70, 150, 5, 0); spawnShockwave(x, z, 52, 120, 4, 0.18); spawnShockwave(x, z, 38, 90, 3, 0.4);
      playWreckBoom(x, y, z); setTimeout(() => playWreckBoom(x, y, z), 220); setTimeout(() => playWreckBoom(x, y, z), 650);
    }
    return;
  }
  f.t++;                                                                          // burning on the ground for a few seconds, with a second blast
  const x = s.pos.x, y = s.pos.y, z = s.pos.z, j = () => (Math.random() - 0.5) * 3.2;
  if (f.t % 2 === 0) { spawnPuffs(x + j(), y + 0.8, z + j(), 3, 'flame'); }
  if (f.t % 3 === 0) spawnPuffs(x + j(), y + 1.2, z + j(), 2, 'bsmoke');
  if (f.t === stepsFor(60 * 0.7)) { spawnPuffs(x, y + 1, z, 90, 'blast'); spawnPuffs(x, y + 1, z, 50, 'flame'); spawnFlash(x, y + 2, z); spawnShockwave(x, z, 60, 130, 4, 0); playWreckBoom(x, y, z); }
  if (f.t >= f.hold) {                                                            // now he is truly down: the mission can end as normal
    s.crashed = true; ai.bossFall = null;
    ai.wreckTimer = stepsFor(60 * 20);
    rider.onCrash(rider);
  }
}

// One fixed step for one AI rider
function updateAiRider(rider) {
  const cfg = AI_CONFIG;
  const s = rider.state;
  const ai = rider.ai;

  if (ai.camp && CAMP.stepRider && !ai.bossFall) { CAMP.stepRider(rider); return; }      // campaign riders have their own brains (campaign/engine.js)
  if (ai.bossFall) { stepBossFall(rider); return; }                       // the Commander shot down in the air: falling, then the big crash
  // Lying in the dirt after a wipeout, then back on the bike
  if (s.crashed) {
    if (ai.hostile) { if (--ai.wreckTimer <= 0) ai.remove = true; return; }   // destroyed ambush riders do not come back
    if (--ai.respawnTimer <= 0) respawnAiRider(rider);
    return;
  }

  // Too far from the player: bring it back so you keep meeting riders
  const p = player.state.pos;
  if (!ai.hostile && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) > cfg.respawnRadius) {
    respawnAiRider(rider);
    return;
  }

  // Wedged or stalled for a few seconds
  const speed = s.vel.x * Math.sin(s.yaw) + s.vel.z * Math.cos(s.yaw);
  ai.stuckSteps = Math.abs(speed) < 1.0 ? ai.stuckSteps + 1 : 0;
  ai.stuckClock = (ai.stuckClock || 0) + 1;
  if (ai.stuckSteps > stepsFor(cfg.stuckSteps)) {
    // First a small step back and a turn round to face the other way; only if that keeps happening is the rider moved further
    ai.stuckEpisodes = ai.stuckEpisodes || 0;
    ai.stuckEpisodes = (ai.stuckSince !== undefined && ai.stuckClock - ai.stuckSince < stepsFor(60 * 20)) ? ai.stuckEpisodes + 1 : 1;
    ai.stuckSince = ai.stuckClock;
    ai.stuckSteps = 0;
    botEvent('stuck', (ai.hostile ? 'clan rider' : 'rider') + ' stuck at ' + s.pos.x.toFixed(0) + ',' + s.pos.z.toFixed(0) + ' (episode ' + ai.stuckEpisodes + (ai.stuckEpisodes <= 3 ? ', backing up)' : ', moved)'));
    if (ai.stuckEpisodes <= 3) {
      s.pos.x -= Math.sin(s.yaw) * 3; s.pos.z -= Math.cos(s.yaw) * 3; s.yaw = (s.yaw + Math.PI) % (Math.PI * 2); s.vel.x = s.vel.y = s.vel.z = 0;
      if (ai.hostile) { pickFleeTarget(rider, Math.random() < 0.5 ? 1 : -1); ai.fleeAt = stepsFor(1.5); }
      return;
    }
    const hp = rider.health;
    if (ai.hostile) {                                                         // a warehouse rider goes back onto the road beside where he is, facing along it: never far away
      if (roadQuery(s.pos.x, s.pos.z)) { const q = roadAt(ROADQ.s); placeRider(rider, q.x, q.z, Math.atan2(q.tx, q.tz)); ai.stuckEpisodes = 0; ai.stuckSteps = 0; }
      else respawnAiRider(rider);
    } else respawnAiRider(rider);
    if (ai.hostile) rider.health = hp;        // a stuck warehouse rider is moved, but never healed back to full
    return;
  }

  if (ai.boss && ai.mode === 'run' && --ai.runTimer <= 0) { dbgLog('Boss turns back to attack'); ai.mode = 'attack'; ai.noRun = true; ai.breakTimer = 0; }   // after a minute he turns back, and this time it is to the death
  if (ai.boss && ai.mode === 'attack') {                                      // running you over costs 50 hp
    if (ai.ramCool > 0) ai.ramCool--;
    else if (!player.state.crashed) {
      const ps = player.state, dx = ps.pos.x - s.pos.x, dz = ps.pos.z - s.pos.z, dy = ps.pos.y - s.pos.y, d = Math.hypot(dx, dz) || 1;
      if (d < 5 && Math.abs(dy) < 5) {
        ai.ramCool = stepsFor(60 * 3); dbgLog('Boss rams you: -50 hp');
        spawnPuffs(ps.pos.x, ps.pos.y + 0.8, ps.pos.z, 10, 'blast');
        playWreckBoom(ps.pos.x, ps.pos.y, ps.pos.z);
        ps.vel.x += dx / d * 14; ps.vel.z += dz / d * 14; ps.vel.y += 3;       // you are thrown clear
        damageRider(player, rider, 50, ps.pos.x, ps.pos.y + 1, ps.pos.z);
      }
    }
  }
  if (ai.boss && ai.mode === 'glide') {
    if (rider.glider.on) { stepBossGlide(rider); return; }
    ai.mode = 'run'; ai.runTimer = Infinity; ai.fleeAt = 0;                // touched down: he carries on running on the bike
  }
  if (ai.hostile && (ai.mode === 'attack' || ai.mode === 'flee')) stepAiMelee(rider);
  if (ai.hostile) stepHostileGun(rider);
  const controls = getAiControls(rider);
  rider.gas = controls.gas && !rider.glider.on;            // the engine sound needs to know if it is on the throttle
  stepRider(rider, controls);
}


/* ============================================================================
   15b. MACHINE GUNS, BULLETS & HEALTH
   ----------------------------------------------------------------------------
   Written so it can become a multiplayer game later:
   * The SIMULATION (firing, bullet flight, hits, damage, death) runs only in the fixed step and
     uses nothing random or frame-rate dependent: a bullet is fully described by who fired it,
     the tick it was fired on and the rider's state at that tick. A server can run exactly this
     code and clients only need to send "trigger held" inputs and render what the server says.
   * Everything VISUAL (glowing shafts, flashes, dirt puffs, health bars) is only drawn from that
     state and never feeds back into it.
   * Hits are decided by the shooter's owner (here: this simulation), against swept bullet
     segments, so a fast bullet cannot skip over a rider between two steps.
   ========================================================================== */

// ---- Bullets (struct-of-arrays pool; slot i < count is alive) ------------------------------
const bullets = {
  count: 0, nextId: 1,
  px: new Float32Array(GUN.maxBullets), py: new Float32Array(GUN.maxBullets), pz: new Float32Array(GUN.maxBullets),
  vx: new Float32Array(GUN.maxBullets), vy: new Float32Array(GUN.maxBullets), vz: new Float32Array(GUN.maxBullets),
  age: new Float32Array(GUN.maxBullets), skip: new Int16Array(GUN.maxBullets),
  id: new Uint32Array(GUN.maxBullets), caliber: [], owner: [],
};
const bulletWorldScale = POSITION_STEP * TICK_SCALE / FIXED_STEP;   // state.vel -> world units per second

function hashUnit(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

function clearBullets() { bullets.count = 0; bullets.caliber.length = 0; bullets.owner.length = 0; }

function removeBullet(i) {
  const b = bullets, last = --b.count;
  if (i !== last) {
    b.px[i] = b.px[last]; b.py[i] = b.py[last]; b.pz[i] = b.pz[last];
    b.vx[i] = b.vx[last]; b.vy[i] = b.vy[last]; b.vz[i] = b.vz[last];
    b.age[i] = b.age[last]; b.skip[i] = b.skip[last]; b.id[i] = b.id[last];
    b.caliber[i] = b.caliber[last]; b.owner[i] = b.owner[last];
  }
  b.caliber.length = b.owner.length = b.count;
}

const _gunEuler = new THREE.Euler();
const _gunV = new THREE.Vector3();

// Fires one round from `rider`'s gun
function spawnBullet(rider, gi, lag = 0, rear = false) {
  if (bullets.count >= GUN.maxBullets) return;
  const s = rider.state;
  if (rider.rearShot) rear = true;                          // fleeing riders turn in the saddle and shoot back at you
  const id = bullets.nextId++;
  _gunEuler.set(s.pitch, s.yaw, s.roll, 'YXZ');

  const m = rear ? GUN.rearHand : GUN.mounts[gi];           // rear: fired back over the shoulder from the rider's hand
  _gunV.set(m[0], m[1], m[2]).applyEuler(_gunEuler).add(s.pos);
  const i = bullets.count++;
  bullets.px[i] = _gunV.x; bullets.py[i] = _gunV.y; bullets.pz[i] = _gunV.z;

  const sp = rider.spread || GUN.spread;
  const a = (hashUnit(id * 1.37) - 0.5) * 2 * sp, b = (hashUnit(id * 2.91 + 5) - 0.5) * 2 * sp;
  if (rider.aimDir) _gunV.set(rider.aimDir.x + a, rider.aimDir.y + b, rider.aimDir.z).normalize();      // enemy riders aim at where you will be
  else if (rider.lockDir && gi !== 2 && !rear) _gunV.set(rider.lockDir.x + a, rider.lockDir.y + b, rider.lockDir.z).normalize();   // a locked target near the sights: the guns converge on it
  else if (rider.rearLock && (gi === 2 || rear)) _gunV.set(rider.rearLock.x + a, rider.rearLock.y + b, rider.rearLock.z).normalize();   // and the same for the rear gun with a target behind you
  else _gunV.set(a, b, gi === 2 || rear ? -1 : 1).normalize().applyEuler(_gunEuler);
  const k = bulletWorldScale;
  let cal = rider.gunCal[gi] || CALIBERS.w762;
  if (rider.ai && rider.ai.hostile) cal = cal.speed < 1 ? CALIBERS.hostile9 : CALIBERS.hostile;   // enemy tracers are red either way
  const muzzle = GUN.muzzleSpeed * cal.speed;
  bullets.vx[i] = _gunV.x * muzzle + s.vel.x * k;     // the bike's own speed is added, as in real life
  bullets.vy[i] = _gunV.y * muzzle + s.vel.y * k;
  bullets.vz[i] = _gunV.z * muzzle + s.vel.z * k;
  bullets.px[i] -= bullets.vx[i] * lag; bullets.py[i] -= bullets.vy[i] * lag; bullets.pz[i] -= bullets.vz[i] * lag;   // fired `lag` seconds later = that much shorter a flight so far
  bullets.age[i] = 0; bullets.skip[i] = 0; bullets.id[i] = id;
  bullets.caliber[i] = cal; bullets.owner[i] = rider;
  if (!rear) rider.flash[gi] = 1;
}

// Two linked guns never fire at the exact same instant: one trails the other by a fraction of a millisecond,
// and that gap drifts slowly (with a little jitter), which gives the sound a changing, phasing character.
// It depends only on the volley number, so a server and its clients would compute the same gaps.
// Returns [seconds gun 1 is late, seconds gun 2 is late].
function gunStagger(volley) {
  const sweep1 = 0.5 + 0.5 * Math.sin(volley * 0.071 + 1.3);       // slow swing (period ~90 volleys)
  const sweep2 = 0.5 + 0.5 * Math.sin(volley * 0.27 + 4.1);        // quicker wobble (period ~23 volleys)
  const burst = Math.pow(0.5 + 0.5 * Math.sin(volley * 0.019 + 0.4), 3);   // now and then it opens up a bit wider
  let gap = 0.00006 + 0.0003 * sweep1 + 0.00012 * sweep2 + 0.0005 * burst + 0.0001 * (hashUnit(volley * 1.93) - 0.5);
  gap = Math.max(0.00002, gap);
  return hashUnit(volley * 7.31 + 2) > 0.82 ? [gap, 0] : [0, gap];   // usually gun 2 trails, sometimes gun 1
}

// One fixed step of trigger handling. triggers = [gun 1 held, gun 2 held]. Linked guns share one timer so
// they fire exactly together; unlinked guns each keep their own.
// The rear gun (gun 3) has its own trigger and timer: it fires backward while you are looking behind
const isSemi = (rider, gi) => !!(rider.gunCal[gi] && rider.gunCal[gi].semi);
function ammoFor(rider, gi) {
  const c = rider.gunCal[gi];
  if (!rider.ammo) rider.ammo = [];
  let a = rider.ammo[gi];
  if (!a || a.id !== c.id) a = rider.ammo[gi] = { id: c.id, mag: c.mag, reserve: c.mag * c.reserves, reload: 0 };
  return a;
}
// A semi-automatic gun: one round per press. When the magazine runs dry it reloads for a second, until the spare magazines are gone
function fireSemi(rider, gi, rear = false) {
  if (!rider.gunOn[gi] || rider.state.crashed) return;
  const a = ammoFor(rider, gi);
  if (a.reload > 0) return;
  if (a.mag <= 0) { if (rider === player) playDryClick(); return; }
  a.mag--;
  spawnBullet(rider, gi, 0, rear);
  if (rider === player) playGunSound(1, 0, rider.gunCal[gi]);
  if (a.mag === 0 && a.reserve > 0) a.reload = 1.0;
}
function stepAmmo(rider) {
  if (!rider.ammo) return;
  rider.ammo.forEach((a, gi) => {
    if (!a || a.reload <= 0) return;
    a.reload -= FIXED_STEP;
    if (a.reload <= 0) { a.reload = 0; const c = rider.gunCal[gi], n = Math.min(c.mag, a.reserve); a.mag = n; a.reserve -= n; }
  });
}
function stepRearGun(rider, trigger) {
  const dead = rider.state.crashed;
  if (rider.gunCal[2] && rider.gunCal[2].rocket) return;                      // the rear hard point is carrying rockets, not a gun
  if (isSemi(rider, 2)) { if (rider.semiRise && rider.semiRise[2]) fireSemi(rider, 2); return; }
  if (!trigger || dead || !rider.gunOn[2]) { rider.gunCharge[2] = Math.min(rider.gunCharge[2], 1); return; }
  rider.gunCharge[2] += GUN.fireRate * FIXED_STEP;
  let n = 0;
  while (rider.gunCharge[2] >= 1 && n++ < 3) {
    rider.gunCharge[2] -= 1;
    spawnBullet(rider, 2);
    if (rider === player) playGunSound(1, 0, rider.gunCal[2]);
  }
}

// ---- Melee: Q punches to your left, E to your right, RB on a controller to the side somebody is on ---------------------------------------------------
const MELEE = { duration: 0.34, cooldown: 0.113, hitAt: 0.45, reach: 3.2, along: 2.4, damage: 1 };
function playPunch(hit) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const len = Math.floor(ctx.sampleRate * 0.14), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = hit ? 'lowpass' : 'bandpass'; f.frequency.setValueAtTime(hit ? 900 : 2600, now); f.frequency.exponentialRampToValueAtTime(hit ? 150 : 900, now + 0.12); f.Q.value = hit ? 0.6 : 1.2;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(hit ? 0.8 : 0.16, now + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
  src.connect(f); f.connect(g); g.connect(out); src.start(now);
  if (hit) { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(140, now); o.frequency.exponentialRampToValueAtTime(55, now + 0.12); og.gain.setValueAtTime(0.6, now); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.14); o.connect(og); og.connect(out); o.start(now); o.stop(now + 0.16); }
}
function playDryClick() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime;
  if (now - (playDryClick.last || 0) < 0.12) return; playDryClick.last = now;
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = 1800;
  g.gain.setValueAtTime(0.08, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
  o.connect(g); g.connect(getAudioOut(ctx).sfx); o.start(now); o.stop(now + 0.04);
}
// One fixed step of the punch: a press starts a swing on that side; midway through it, anyone close enough alongside is hit
function stepMelee(rider, left, right) {
  const m = rider.melee, s = rider.state;
  if (m.t > 0) m.t--;
  if (m.cool > 0) m.cool--;
  else if (!s.crashed && ((left && !m.prevL) || (right && !m.prevR))) {
    m.side = left && !m.prevL ? 1 : -1;                       // +1 = your left, -1 = your right
    m.total = m.t = Math.round(MELEE.duration / FIXED_STEP); m.hit = true;
    m.cool = Math.round(MELEE.cooldown / FIXED_STEP);          // you can throw the next one long before the arm is home
    meleeHit(rider, m.side);                                   // the blow lands the instant the key goes down; the arm only has to catch up
    if (rider === player) playPunch(false);
  }
  m.prevL = left; m.prevR = right;
}
// Enemy riders swing at you too when you are alongside, about once a second: a small shove and a dull thud
function playThud(x, y, z) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(95, now); o.frequency.exponentialRampToValueAtTime(42, now + 0.18);
  g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.9, now + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
  o.connect(g); g.connect(out); o.start(now); o.stop(now + 0.25);
  const len = Math.floor(ctx.sampleRate * 0.1), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
  const ng = ctx.createGain(); ng.gain.setValueAtTime(0.5, now); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  src.connect(lp); lp.connect(ng); ng.connect(out); src.start(now);
}
function stepAiMelee(rider) {
  const m = rider.melee, ai = rider.ai, s = rider.state, ps = player.state;
  if (m.t > 0) m.t--;
  if (ai.meleeCool > 0) { ai.meleeCool--; return; }
  if (ps.crashed || s.crashed) return;
  const sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw), dx = ps.pos.x - s.pos.x, dz = ps.pos.z - s.pos.z, dy = ps.pos.y - s.pos.y;
  const bs = rider.bossScale || 1, lat = dx * cosY - dz * sinY, fwd = dx * sinY + dz * cosY, al = Math.abs(lat);
  if (al < 0.3 || al > MELEE.reach + 1.5 * (bs - 1) || Math.abs(fwd) > MELEE.along + 2 * (bs - 1) || Math.abs(dy) > 2.5 * bs) return;
  ai.meleeCool = stepsFor(60 + Math.random() * 20);          // about once a second
  m.side = lat > 0 ? 1 : -1; m.total = m.t = Math.round(MELEE.duration / FIXED_STEP); m.hit = true;
  const d = Math.hypot(dx, dz) || 1;
  ps.vel.x += dx / d * 3; ps.vel.z += dz / d * 3;            // slightly knocked back
  damageRider(player, rider, MELEE.damage, ps.pos.x, ps.pos.y + 1.2, ps.pos.z);
  playThud(ps.pos.x, ps.pos.y, ps.pos.z);
}
// Which side to punch when one button does both: where the nearest enemy is, or with nobody close, the other side than last time. 1 = left, -1 = right
function punchSide(rider) {
  const s = rider.state, sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw); let best = 14, side = 0;
  for (const r of aiRiders) {
    if (r.ai.ally || !r.state || r.state.crashed || r.health <= 0) continue;
    const dx = r.state.pos.x - s.pos.x, dz = r.state.pos.z - s.pos.z, d = Math.hypot(dx, dz); if (d < best) { best = d; side = dx * cosY - dz * sinY > 0 ? 1 : -1; }
  }
  return side || -(rider.melee.side || -1);
}
function meleeHit(rider, side) {
  const s = rider.state, sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw);
  const targets = rider === player ? aiRiders.filter(r => !r.ai.ally) : [player].concat(aiRiders.filter(r => r !== rider));
  for (const r of targets) {
    if (!r.state || r.state.crashed || r.health <= 0) continue;
    const bs = r.bossScale || 1, dx = r.state.pos.x - s.pos.x, dz = r.state.pos.z - s.pos.z, dy = r.state.pos.y - s.pos.y;
    const lat = (dx * cosY - dz * sinY) * side, fwd = dx * sinY + dz * cosY;       // lat > 0: on the side you swung toward
    if (lat < 0.3 || lat > MELEE.reach + 1.5 * (bs - 1) || Math.abs(fwd) > MELEE.along + 2 * (bs - 1) || Math.abs(dy) > 2.5 * bs) continue;
    damageRider(r, rider, MELEE.damage, r.state.pos.x - side * cosY * 0.6 * bs, s.pos.y + 1.3, r.state.pos.z + side * sinY * 0.6 * bs);
    r.state.vel.x += side * cosY * 1.2; r.state.vel.z += -side * sinY * 1.2;           // a small shove
    if (rider === player) playPunch(true);
    break;                                                                       // one punch, one rider
  }
}

// Enemy gunfire is heard from a distance: every third round makes a sound, quieter the farther away it is
function enemyGunSound(rider, gi = 0) {
  if (!rider.ai || !(rider.ai.hostile || rider.ai.ally)) return;
  rider.sfx = ((rider.sfx || 0) + 1) % 3;
  if (rider.sfx) return;
  const p = player.state.pos, s = rider.state.pos;
  const level = 0.55 * (1 - Math.min(1, Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) / 320));
  if (level > 0.03) playGunSound(level, 0, rider.gunCal[gi]);
}

function stepGun(rider, triggers, linked) {
  const dead = rider.state.crashed;
  const rkt = gi => !!(rider.gunCal[gi] && rider.gunCal[gi].rocket);          // a hard point loaded with rockets fires no bullets (see weapons/rockets.js)
  const semi = [isSemi(rider, 0), isSemi(rider, 1)], auto = [rider.gunOn[0] && !semi[0] && !rkt(0), rider.gunOn[1] && !semi[1] && !rkt(1)];
  for (let gi = 0; gi < 2; gi++) if (semi[gi] && rider.semiRise && rider.semiRise[gi]) fireSemi(rider, gi);
  if (linked) {
    const held = triggers[0] && !dead && (auto[0] || auto[1]);
    if (!held) { rider.gunCharge[0] = Math.min(rider.gunCharge[0], 1); return; }   // first shot is instant, no stored-up burst
    rider.gunCharge[0] += (rider.fireRate || GUN.fireRate) * FIXED_STEP;
    let n = 0;
    while (rider.gunCharge[0] >= 1 && n++ < 3) {
      rider.gunCharge[0] -= 1;
      const both = auto[0] && auto[1];
      const late = both ? gunStagger(rider.volley++) : [0, 0];
      for (let gi = 0; gi < 2; gi++) {
        if (!auto[gi]) continue;
        spawnBullet(rider, gi, late[gi]);
        if (rider === player) playGunSound(1, late[gi], rider.gunCal[gi]); else enemyGunSound(rider, gi);
      }
    }
    return;
  }
  for (let gi = 0; gi < 2; gi++) {
    if (!triggers[gi] || dead || !auto[gi]) { rider.gunCharge[gi] = Math.min(rider.gunCharge[gi], 1); continue; }
    rider.gunCharge[gi] += (rider.fireRate || GUN.fireRate) * FIXED_STEP;
    let n = 0;
    while (rider.gunCharge[gi] >= 1 && n++ < 3) {
      rider.gunCharge[gi] -= 1;
      spawnBullet(rider, gi);
      if (rider === player) playGunSound(1, 0, rider.gunCal[gi]); else enemyGunSound(rider, gi);
    }
  }
}

// A rider takes a hit; at 0 health the bike is wrecked
// An enemy bike going down: a deep boom (a falling sine plus a low rumble), quieter the farther away it is
function playWreckBoom(x, y, z) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const dist = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z);
  const vol = Math.max(0.3, 1 / (1 + dist / 300));       // a wreck is heard from a long way off, not just up close
  if (dist > 3000) return;
  { const h = ctx.createOscillator(), hg = ctx.createGain(); h.type = 'triangle'; h.frequency.setValueAtTime(140, now); h.frequency.exponentialRampToValueAtTime(56, now + 0.7); hg.gain.setValueAtTime(0.35 * vol, now); hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.7); h.connect(hg); hg.connect(out); h.start(now); h.stop(now + 0.75); }   // an octave up, so small speakers carry the low boom too
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(70, now); o.frequency.exponentialRampToValueAtTime(28, now + 0.9);
  g.gain.setValueAtTime(0.9 * vol, now); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
  o.connect(g); g.connect(out); o.start(now); o.stop(now + 0.95);
  const len = Math.floor(ctx.sampleRate * 0.7), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.setValueAtTime(1500, now); lp.frequency.exponentialRampToValueAtTime(120, now + 0.7);
  const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, now); ng.gain.linearRampToValueAtTime(0.7 * vol, now + 0.003); ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
  src.connect(lp); lp.connect(ng); ng.connect(out); src.start(now);
}
function damageRider(rider, shooter, amount, hx, hy, hz) {
  if (rider.health <= 0) return;
  if (BOT.god && rider === player) return;
  if (CAMP.damage) { amount = CAMP.damage(rider, shooter, amount); if (!(amount > 0)) return; }       // armor, scripted moments, who is shielded
  rider.health = Math.max(0, rider.health - amount);
  if (rider === player) botEvent('hit', 'player took ' + amount.toFixed(1) + ', health ' + Math.round(rider.health));
  if (rider.auraShell) rider.auraHit = 3.0;
  if (shooter === player) rider.barUntil = performance.now() + GUN.barVisibleSec * 1000;   // bars of riders you shoot switch on by themselves
  spawnPuffs(hx, hy, hz, 4, 'spark');
  if (shooter === player && rider !== player) playHitPing(rider.health <= 0);
  if (rider.ai && rider.ai.boss && !rider.ai.camp && rider.health > 0 && rider.health < rider.maxHealth / 2 && rider.ai.mode !== 'run' && !rider.ai.noRun) { rider.ai.mode = 'run'; rider.ai.fleeAt = 0; rider.ai.runTimer = stepsFor(3600); dbgLog('Boss under 50% health - runs for 60 s'); speakLine("Don't let him get away!"); }   // badly hurt: he runs
  if (rider.ai && rider.ai.boss && !rider.ai.camp && rider.health > 0 && rider.health <= rider.maxHealth * 0.25 && !rider.ai.glided) startBossGlide(rider);   // nearly dead: he bolts, on a hang glider
  if (rider.health <= 0) {
    rider.dead = true;
    if (rider.ai && rider.ai.hostile) dbgLog((rider.ai.boss ? 'BOSS' : rider.ai.chaser ? 'Chaser' : 'Squad rider') + ' killed (' + aiRiders.filter(r => r.ai && r.ai.hostile && r !== rider && !r.dead && !r.state.crashed).length + ' hostile left)');
    if (rider.ai && rider.ai.boss && rider.glider.on && !rider.state.crashed) { startBossFall(rider); return; }   // shot down under his wing: he crashes to the ground first (see stepBossFall)
    const s = rider.state;
    s.crashed = true;
    s.vel.y += 5;                                   // small hop as it goes
    spawnPuffs(s.pos.x, s.pos.y + 0.8, s.pos.z, 26, 'blast');
    if (rider !== player) playWreckBoom(s.pos.x, s.pos.y, s.pos.z);
    rider.onCrash(rider);
  }
}

const _bulletClear = { c0: 0 };

// Moves every bullet one fixed step and resolves hits (swept: the whole segment is tested)
function stepBullets() {
  const b = bullets, dt = FIXED_STEP;
  for (let i = b.count - 1; i >= 0; i--) {
    b.age[i] += dt;
    if (b.age[i] > GUN.maxAge) { removeBullet(i); continue; }
    const x0 = b.px[i], y0 = b.py[i], z0 = b.pz[i];
    b.vy[i] -= GUN.gravity * dt;
    const dx = b.vx[i] * dt, dy = b.vy[i] * dt, dz = b.vz[i] * dt;
    const x1 = x0 + dx, y1 = y0 + dy, z1 = z0 + dz;

    // ground: only sample the terrain when the bullet could actually reach it this step
    let tGround = 2;
    if (b.skip[i] > 0) b.skip[i]--;
    else {
      const h = getTerrainHeight(x1, z1);
      const c1 = y1 - h;
      if (c1 <= 0) {
        const c0 = y0 - getTerrainHeight(x0, z0);
        tGround = c0 > 0 ? c0 / (c0 - c1) : 0;
      } else {
        const stepLen = Math.hypot(dx, dy, dz);
        b.skip[i] = Math.min(40, Math.floor(c1 / (stepLen * 2.5)));   // can't touch ground while it is this high (slopes stay below ~2)
      }
    }

    const tWall = warehouseSegmentHit(x0, y0, z0, x1, y1, z1);
    if (tWall < tGround) tGround = tWall;

    // riders: closest point of the segment to each bike
    let tRider = 2, hitRider = null, wheel = -1;
    const segLen2 = dx * dx + dy * dy + dz * dz;
    const owner = b.owner[i];
    const R0 = GUN.hitRadius;
    for (let r = -1; r < aiRiders.length; r++) {
      const rider = r < 0 ? player : aiRiders[r];
      if (rider === owner || !rider.state || rider.state.crashed || (CAMP.sameTeam && CAMP.sameTeam(owner, rider))) continue;
      const p = rider.state.pos, bs = rider.bossScale || 1, R = R0 * bs;
      const cx = p.x - x0, cy = p.y + 0.9 * bs - y0, cz = p.z - z0;
      let t = segLen2 > 0 ? (cx * dx + cy * dy + cz * dz) / segLen2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = cx - dx * t, ey = cy - dy * t, ez = cz - dz * t;
      if (ex * ex + ey * ey + ez * ez <= R * R && t < tRider) { tRider = t; hitRider = rider; wheel = -1; }
      if (owner === player && CAMP.tireHit) { const w = CAMP.tireHit(rider, x0, y0, z0, dx, dy, dz); if (w < 2 && w <= tRider) { tRider = w; hitRider = rider; wheel = CAMP.tireHit.w; } }      // your shots can take a tire out
    }

    const tThing = CAMP.bulletHit ? CAMP.bulletHit(i, x0, y0, z0, dx, dy, dz, Math.min(tGround, tRider)) : 2;      // trucks, tanks, towers: anything that can be shot to bits
    if (tThing <= 1) removeBullet(i);
    else if (hitRider && tRider <= tGround) {
      if (wheel >= 0) CAMP.hurtTire(hitRider, wheel, b.caliber[i].damage, x0 + dx * tRider, y0 + dy * tRider, z0 + dz * tRider);
      else damageRider(hitRider, owner, b.caliber[i].damage, x0 + dx * tRider, y0 + dy * tRider, z0 + dz * tRider);
      removeBullet(i);
    } else if (tGround <= 1) {
      const gx = x0 + dx * tGround, gz = z0 + dz * tGround;
      if (tWall <= tGround) spawnPuffs(gx, y0 + dy * tGround, gz, 3, 'spark');
      else spawnPuffs(gx, getTerrainHeight(gx, gz) + 0.05, gz, 3, 'dirt');
      removeBullet(i);
    } else {
      b.px[i] = x1; b.py[i] = y1; b.pz[i] = z1;
    }
  }
}

// A killed bike keeps tumbling to a stop instead of freezing in mid-air
function stepWreck(rider) {
  const s = rider.state;
  if (!rider.dead || !s) return;
  s.vel.y -= perStep(GRAVITY);
  s.pos.addScaledVector(s.vel, POSITION_STEP * TICK_SCALE);
  const ground = getTerrainHeight(s.pos.x, s.pos.z) + 0.45;
  if (s.pos.y <= ground) {
    s.pos.y = ground;
    if (s.vel.y < 0) s.vel.y = 0;
    const f = decayPerStep(0.97);
    s.vel.x *= f; s.vel.z *= f;
  }
  s.roll += ((s.roll < 0 ? -1.45 : 1.45) - s.roll) * gainPerStep(0.04);
  s.pitch *= decayPerStep(0.98);
  syncBikeMeshes(rider, new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'), 0);
}

// ---- Visuals: golden tracer shafts ---------------------------------------------------------------
const SHAFT_LENGTH = 40;
const shaftGeo = new THREE.InstancedBufferGeometry();
shaftGeo.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]), 2));
shaftGeo.setIndex([0, 1, 2, 2, 1, 3]);
const shaftHead = new THREE.InstancedBufferAttribute(new Float32Array(GUN.maxBullets * 3), 3); shaftHead.setUsage(THREE.DynamicDrawUsage);
const shaftDir = new THREE.InstancedBufferAttribute(new Float32Array(GUN.maxBullets * 3), 3); shaftDir.setUsage(THREE.DynamicDrawUsage);
const shaftCol = new THREE.InstancedBufferAttribute(new Float32Array(GUN.maxBullets * 3), 3); shaftCol.setUsage(THREE.DynamicDrawUsage);
shaftGeo.setAttribute('iHead', shaftHead);
shaftGeo.setAttribute('iDir', shaftDir);
shaftGeo.setAttribute('iCol', shaftCol);
shaftGeo.instanceCount = 0;
const shaftMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,        // normal blending: stays gold against green grass and bright sky (additive turned lime)
  uniforms: { uLen: { value: SHAFT_LENGTH } },
  vertexShader: `
    attribute vec2 corner; attribute vec3 iHead; attribute vec3 iDir; attribute vec3 iCol;
    uniform float uLen;
    varying vec2 vC; varying vec3 vCol;
    void main() {
      float dist = distance(cameraPosition, iHead);
      float len = length(iDir);                                 // (already stretched with distance, and cut short near the gun)
      vec3 dirN = iDir / max(len, 0.001);
      float w = max(0.09, dist * 0.0016);                       // ... and stay about a pixel or two wide
      vec3 toCam = normalize(cameraPosition - iHead);
      vec3 side = normalize(cross(dirN, toCam));
      vec3 p = iHead - dirN * (len * corner.y) + side * (corner.x * w);
      vC = corner; vCol = iCol;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vC; varying vec3 vCol;
    void main() {
      float across = 1.0 - abs(vC.x);
      float along = 1.0 - vC.y;                                 // bright at the head, fading toward the tail
      float a = pow(along, 1.4) * smoothstep(0.0, 0.6, across);
      vec3 col = mix(vCol, vec3(1.0, 0.97, 0.85), pow(across, 3.0) * along * 0.7);   // hot white core
      gl_FragColor = vec4(col, min(1.0, a * 1.25));
    }`,
});
const shafts = new THREE.Mesh(shaftGeo, shaftMat);
shafts.frustumCulled = false;
shafts.renderOrder = 6;
scene.add(shafts);

function updateShaftBuffers() {
  const b = bullets, a = accumulator;       // draw a little ahead so motion is smooth between fixed steps
  for (let i = 0; i < b.count; i++) {
    const vx = b.vx[i], vy = b.vy[i], vz = b.vz[i];
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
    shaftHead.array[i * 3] = b.px[i] + vx * a; shaftHead.array[i * 3 + 1] = b.py[i] + vy * a; shaftHead.array[i * 3 + 2] = b.pz[i] + vz * a;
    const hx = shaftHead.array[i * 3], hy = shaftHead.array[i * 3 + 1], hz = shaftHead.array[i * 3 + 2];
    const dist = Math.hypot(hx - camera.position.x, hy - camera.position.y, hz - camera.position.z);
    const len = Math.min((SHAFT_LENGTH + dist * 0.015) * (b.caliber[i].tracer || 1), b.age[i] * sp + a * sp);   // far shafts stretch a little; a new one grows out of the muzzle
    const k = len / sp;
    shaftDir.array[i * 3] = vx * k; shaftDir.array[i * 3 + 1] = vy * k; shaftDir.array[i * 3 + 2] = vz * k;
    const c = b.caliber[i].color;
    shaftCol.array[i * 3] = c[0]; shaftCol.array[i * 3 + 1] = c[1]; shaftCol.array[i * 3 + 2] = c[2];
  }
  shaftGeo.instanceCount = b.count;
  shaftHead.needsUpdate = shaftDir.needsUpdate = shaftCol.needsUpdate = true;
}

// ---- Visuals: dirt puffs and sparks (cosmetic only) ----------------------------------------------
const MAX_PUFFS = 1000;
const puffs = { alpha: new Float32Array(1000).fill(1), buoy: new Float32Array(1000), glow: new Float32Array(1000) /* how much light it adds */, cool: new Uint8Array(1000) /* 1 = fire that cools, 2 = smoke that thickens first */, n: 0, pos: new Float32Array(MAX_PUFFS * 3), vel: new Float32Array(MAX_PUFFS * 3), life: new Float32Array(MAX_PUFFS), maxLife: new Float32Array(MAX_PUFFS), size: new Float32Array(MAX_PUFFS), grow: new Float32Array(MAX_PUFFS), col: new Float32Array(MAX_PUFFS * 3), next: 0 };
const puffGeo = new THREE.BufferGeometry();
const puffPosAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3); puffPosAttr.setUsage(THREE.DynamicDrawUsage);
const puffColAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 4), 4); puffColAttr.setUsage(THREE.DynamicDrawUsage);
const puffSizeAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 2), 2); puffSizeAttr.setUsage(THREE.DynamicDrawUsage);
puffGeo.setAttribute('position', puffPosAttr);
puffGeo.setAttribute('pcol', puffColAttr);
puffGeo.setAttribute('psize', puffSizeAttr);
puffGeo.setDrawRange(0, 0);
const puffMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,   // smoke covers what is behind it, fire adds light to it (psize.y = how much)
  uniforms: { uPx: { value: 600 } },
  vertexShader: `
    attribute vec4 pcol; attribute vec2 psize; uniform float uPx;
    varying vec4 vCol; varying float vGlow;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vCol = pcol; vCol.a *= smoothstep(0.5, 2.0, -mv.z / max(0.3, psize.x)); vGlow = psize.y;       // (a cloud right at the camera thins out instead of filling the screen)
      gl_PointSize = max(2.0, psize.x * uPx / max(0.1, -mv.z));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying vec4 vCol; varying float vGlow;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      if (d > 1.0) discard;
      float a = min(1.0, vCol.a * (1.0 - d * d) * (1.25 - d * d));   // soft all the way to the rim
      gl_FragColor = vec4(vCol.rgb * a, a * (1.0 - vGlow));
    }`,
});
const puffPoints = new THREE.Points(puffGeo, puffMat);
puffPoints.frustumCulled = false;
puffPoints.renderOrder = 7;
scene.add(puffPoints);

// kinds: 'dirt' (a few inches across), 'spark' (bullet strikes a bike), 'blast' (bike destroyed), 'fireball' and 'plume' (the rolling fire and the smoke of a big explosion)
function spawnPuffs(x, y, z, count, kind) {
  for (let k = 0; k < count; k++) {
    const i = puffs.next; puffs.next = (puffs.next + 1) % MAX_PUFFS; puffs.n = Math.min(MAX_PUFFS, puffs.n + 1);
    const r1 = Math.random() - 0.5, r2 = Math.random() - 0.5, r3 = Math.random();
    let up, spread, life, size, grow, c;
    if (kind === 'dirt') {
      const g = getTerrainColor(y, x, z, 0);
      c = [g.r * 0.55 + 0.25, g.g * 0.45 + 0.2, g.b * 0.3 + 0.12];
      up = 1.3 + r3 * 1.6; spread = 1.4; life = 0.45 + r3 * 0.3; size = 0.14; grow = 0.35;
    } else if (kind === 'smoke') {            // faint black exhaust smoke: drifts up, widens and fades
      c = [0.05, 0.05, 0.06]; up = 0.5 + r3 * 0.4; spread = 0.5; life = 1.3 + r3 * 0.7; size = 0.5; grow = 3.6;
    } else if (kind === 'rsmoke') {           // a rocket's pale trail: it hangs where it was left
      const g = 0.62 + r3 * 0.16; c = [g, g * 0.97, g * 0.92]; up = 0.1 + r3 * 0.3; spread = 0.5; life = 0.7 + r3 * 0.7; size = 0.42; grow = 3.2;
    } else if (kind === 'bsmoke') {           // the boss's thick black smoke
      c = [0.02, 0.02, 0.02]; up = 1.0 + r3 * 0.8; spread = 1.6; life = 1.8 + r3 * 1.0; size = 1.5; grow = 4.5;
    } else if (kind === 'flame') {
      c = [1.0, 0.4 + r3 * 0.4, 0.08]; up = 0.6 + r3; spread = 1.4; life = 0.2 + r3 * 0.25; size = 1.3; grow = 1.2;
    } else if (kind === 'plume') {            // what is left of a big explosion: a loose, dirty cloud that thickens as the fire goes out
      const g = 0.05 + Math.random() * 0.1; c = [g * 1.1, g, g * 0.92]; up = 1.5 + r3 * 6; spread = 17; life = 1.5 + Math.random() * 1.6; size = 1.6 + Math.random() * 1.2; grow = 2.4;
    } else if (kind === 'fireball') {         // starts yellow, cools to a deep red while it rises (see updatePuffs)
      c = [1.0, 0.34 + r3 * 0.4, 0.05 + r3 * 0.12]; up = 1 + r3 * 9; spread = 26; life = 0.4 + Math.random() * 0.75; size = 1.5 + Math.random() * 1.4; grow = 2.2;
    } else if (kind === 'spark') {
      c = [1.0, 0.7 + r3 * 0.2, 0.25];
      up = 1.5 + r3 * 2.5; spread = 4; life = 0.25 + r3 * 0.2; size = 0.12; grow = 0;
    } else {
      c = r3 > 0.5 ? [1.0, 0.55, 0.15] : [0.25, 0.22, 0.2];
      up = 3 + r3 * 5; spread = 7; life = 0.7 + r3 * 0.8; size = 0.6 + r3 * 0.6; grow = 1.2;
    }
    puffs.pos[i * 3] = x; puffs.pos[i * 3 + 1] = y; puffs.pos[i * 3 + 2] = z;
    puffs.vel[i * 3] = r1 * spread; puffs.vel[i * 3 + 1] = up; puffs.vel[i * 3 + 2] = r2 * spread;
    puffs.life[i] = puffs.maxLife[i] = life; puffs.size[i] = size; puffs.grow[i] = grow;
    puffs.alpha[i] = kind === 'smoke' ? 0.38 : kind === 'rsmoke' ? 0.55 : kind === 'bsmoke' ? 0.8 : kind === 'plume' ? 0.6 : 1; puffs.buoy[i] = kind === 'smoke' || kind === 'bsmoke' || kind === 'rsmoke' ? 6.0 : kind === 'flame' ? 3.0 : kind === 'fireball' || kind === 'plume' ? 7.0 : 0;     // smoke is weightless
    puffs.glow[i] = kind === 'flame' || kind === 'spark' ? 0.4 : kind === 'fireball' ? 0.2 : 0; puffs.cool[i] = kind === 'fireball' ? 1 : kind === 'plume' ? 2 : 0;
    puffs.col[i * 3] = c[0]; puffs.col[i * 3 + 1] = c[1]; puffs.col[i * 3 + 2] = c[2];
  }
}

function updatePuffs(dt) {
  let n = 0;
  for (let i = 0; i < MAX_PUFFS; i++) {
    if (puffs.life[i] <= 0) continue;
    puffs.life[i] -= dt;
    if (puffs.life[i] <= 0) continue;
    const k = 1 - puffs.life[i] / puffs.maxLife[i];
    puffs.vel[i * 3 + 1] -= (6 - puffs.buoy[i]) * dt;
    puffs.vel[i * 3] *= 0.96; puffs.vel[i * 3 + 2] *= 0.96;
    puffs.pos[i * 3] += puffs.vel[i * 3] * dt; puffs.pos[i * 3 + 1] += puffs.vel[i * 3 + 1] * dt; puffs.pos[i * 3 + 2] += puffs.vel[i * 3 + 2] * dt;
    puffPosAttr.array[n * 3] = puffs.pos[i * 3]; puffPosAttr.array[n * 3 + 1] = puffs.pos[i * 3 + 1]; puffPosAttr.array[n * 3 + 2] = puffs.pos[i * 3 + 2];
    puffColAttr.array[n * 4] = puffs.col[i * 3]; puffColAttr.array[n * 4 + 1] = puffs.col[i * 3 + 1]; puffColAttr.array[n * 4 + 2] = puffs.col[i * 3 + 2];
    if (puffs.cool[i] === 1) { puffColAttr.array[n * 4] *= 1 - 0.55 * k; puffColAttr.array[n * 4 + 1] *= 1.15 - 1.05 * k; puffColAttr.array[n * 4 + 2] *= Math.max(0, 1.6 - 3 * k); }   // the fireball cools
    puffColAttr.array[n * 4 + 3] = 0.8 * puffs.alpha[i] * (1 - k) * (puffs.cool[i] === 2 ? Math.min(1, k * 5) : 1);
    puffSizeAttr.array[n * 2 + 1] = puffs.glow[i]; puffSizeAttr.array[n * 2] = puffs.size[i] * (1 + puffs.grow[i] * k);
    n++;
  }
  puffGeo.setDrawRange(0, n);
  puffPosAttr.needsUpdate = puffColAttr.needsUpdate = puffSizeAttr.needsUpdate = true;
  puffMat.uniforms.uPx.value = window.innerHeight * renderer.getPixelRatio() * 0.83;
}

// ---- Muzzle flash (small, brief) -------------------------------------------------------------------
function updateMuzzleFlashes(dt) {
  const all = [player, ...aiRiders];
  for (const rider of all) {
    const m = rider.model;
    if (!m.flashes) continue;
    for (let gi = 0; gi < 3; gi++) {
      for (const p of m.gunParts[gi]) p.visible = !!rider.gunOn[gi];
      rider.flash[gi] = Math.max(0, rider.flash[gi] - dt * 18);
      m.flashes[gi].visible = rider.flash[gi] > 0 && !!rider.gunOn[gi];
      if (rider.flash[gi] > 0) {
        m.flashMats[gi].opacity = 0.6 * rider.flash[gi];
        const j = 0.8 + Math.random() * 0.5;
        m.flashes[gi].scale.set(j, j, 1.6 * j);
      }
    }
  }
}

// ---- Gun sound (player's own gun) -------------------------------------------------------------------
let gunNoise = null, gunBus = null, gunBusCtx = null;

// Shared output stage for gunfire: soft saturation adds midrange body, a compressor keeps a stream of shots from piling up
function getGunBus(ctx) {
  if (gunBus && gunBusCtx === ctx) return gunBus;
  const input = ctx.createGain();
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(2.4 * x) / Math.tanh(2.4); }
  shaper.curve = curve;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.09;
  const out = ctx.createGain(); out.gain.value = 0.6;
  input.connect(shaper); shaper.connect(comp); comp.connect(out); out.connect(getAudioOut(ctx).gun);
  gunBus = input; gunBusCtx = ctx; gunNoise = null;
  return gunBus;
}

// 9mm: a thin, fast snap (quick attack, short tail), half as loud as the rifle round
let snapNoise = null;
function playSnap9(level, delay) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime + delay, bus = getGunBus(ctx);
  if (!snapNoise) {
    snapNoise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.07), ctx.sampleRate);
    const d = snapNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-(i / ctx.sampleRate) / 0.012);
  }
  const vary = 0.95 + Math.random() * 0.1, lv = level * 0.5;
  const n = ctx.createBufferSource(); n.buffer = snapNoise;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900 * vary; hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3500 * vary; lp.Q.value = 0.7;
  const ng = ctx.createGain(); ng.gain.value = 1.3 * lv;
  n.connect(hp); hp.connect(lp); lp.connect(ng); ng.connect(bus); n.start(now);
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(420 * vary, now); o.frequency.exponentialRampToValueAtTime(180 * vary, now + 0.05);
  const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, now); og.gain.linearRampToValueAtTime(0.4 * lv, now + 0.002); og.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
  o.connect(og); og.connect(bus); o.start(now); o.stop(now + 0.08);
}

// One round: a low-mid thump (the "punch"), a body of filtered noise, and a quiet crack on top
function playGunSound(level = 1, delay = 0, cal = CALIBERS.w762) {
  if (cal.speed < 1) { playSnap9(level, delay); return; }
  const pitch = 1;
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime + delay;   // `delay` (seconds) is how much later this barrel fires than its twin
  const bus = getGunBus(ctx);
  if (!gunNoise) {
    gunNoise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.16), ctx.sampleRate);
    const d = gunNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
  }
  const vary = (0.94 + Math.random() * 0.12) * pitch;

  // thump: a sine that drops quickly in pitch, like a drum hit
  const osc = ctx.createOscillator(); osc.type = 'sine';
  osc.frequency.setValueAtTime(230 * vary, now);
  osc.frequency.exponentialRampToValueAtTime(95 * vary, now + 0.07);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, now);
  og.gain.linearRampToValueAtTime(0.55 * level, now + 0.004);
  og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  osc.connect(og); og.connect(bus);
  osc.start(now); osc.stop(now + 0.14);

  // body: noise shaped around the low mids
  const body = ctx.createBufferSource(); body.buffer = gunNoise;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100 * vary; lp.Q.value = 0.8;
  const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 450 * vary; bp.gain.value = 10; bp.Q.value = 0.9;
  const bg = ctx.createGain(); bg.gain.value = 1.0 * level;
  body.connect(lp); lp.connect(bp); bp.connect(bg); bg.connect(bus);
  body.start(now);

  // crack: just a little of the old bright sound for definition
  const crack = ctx.createBufferSource(); crack.buffer = gunNoise;
  const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1700 * vary; hp.Q.value = 0.7;
  const cg = ctx.createGain(); cg.gain.value = 0.10 * level;
  crack.connect(hp); hp.connect(cg); cg.connect(bus);
  crack.start(now);
}

// ---- Hit ping: a short metallic "tink" when your bullet strikes another bike
let lastPingAt = 0;
function playHitPing(killed) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime;
  if (now - lastPingAt < 0.045) return;                  // a stream of hits is a rapid patter of pings, not one smeared tone
  lastPingAt = now;
  const out = ctx.createGain(); out.gain.value = 0.8;       // the ping runs through a treble cut and the hit-sound volume slider
  const cut = ctx.createBiquadFilter(); cut.type = 'lowpass'; cut.frequency.value = 3200; cut.Q.value = 0.5;
  out.connect(cut); cut.connect(getAudioOut(ctx).hit);
  const base = (2300 + Math.random() * 900) * (killed ? 0.72 : 1);
  // an inharmonic set of partials is what makes it sound like struck metal rather than a sine beep
  [[1, 0.5, 0.16], [2.76, 0.26, 0.10], [5.4, 0.08, 0.05], [8.9, 0.02, 0.03]].forEach(([ratio, gain, decay]) => {
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.value = base * ratio * (1 + (Math.random() - 0.5) * 0.01);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain * (killed ? 1.5 : 1) * 0.5, now + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decay * (killed ? 2.2 : 1));
    osc.connect(g); g.connect(out);
    osc.start(now); osc.stop(now + decay * 2.4 + 0.02);
  });
}

// ---- Health bars -------------------------------------------------------------------------------------
const barsLayer = document.getElementById('bars');
const hpFill = document.getElementById('hp-fill');
const hpText = document.getElementById('hp-text');
let lastPlayerHp = -1;
const _barV = new THREE.Vector3();

function hpColorFriendly() { return 'linear-gradient(to bottom, #3fbf54 0%, #2a9440 45%, #176226 100%)'; }
function hpColor() { return 'linear-gradient(to bottom, #b3182a 0%, #86101f 45%, #52070f 100%)'; }   // dark crimson

const ammoBox = document.getElementById('ammo-box'), ammoText = document.getElementById('ammo-text'), ammoBar = document.getElementById('ammo-bar'), ammoFill = document.getElementById('ammo-bar-fill');
let missionUiHidden = null;
function syncMissionUi() {                           // the Reckless AI box means nothing in a mission (the clan always rides the same way), so it is not shown there
  const hide = !!game.mission;
  if (hide === missionUiHidden) return;
  missionUiHidden = hide;
  for (const id of ['st-reckless', 'reckless-toggle']) { const el = document.getElementById(id), row = el && el.closest && el.closest('.check-row'); if (row) row.style.display = hide ? 'none' : ''; }
}
function updateAmmoHud() {
  syncMissionUi();
  let gi = -1;
  for (let i = 0; i < 3; i++) if (player.gunOn[i] && isSemi(player, i)) { gi = i; break; }
  if (gi < 0) { ammoBox.style.display = ''; return; }
  const a = ammoFor(player, gi), c = player.gunCal[gi];
  ammoBox.style.display = 'flex';
  ammoText.textContent = a.mag + '/' + a.reserve;
  const empty = a.mag === 0 && a.reserve === 0;
  ammoText.classList.toggle('empty', empty);
  ammoBox.title = c.name;
  ammoBar.style.visibility = a.reload > 0 ? 'visible' : 'hidden';
  ammoFill.style.height = (a.reload > 0 ? (1 - a.reload) * 100 : 0) + '%';
}
function updateHealthBars() {
  updateAmmoHud();
  if (player.health !== lastPlayerHp) {
    lastPlayerHp = player.health;
    const f = player.health / GUN.maxHealth;
    hpFill.style.width = (f * 100) + '%';
    hpFill.style.background = hpColor(f);
    hpText.textContent = Math.ceil(player.health) + ' / ' + GUN.maxHealth;
  }
  const now = performance.now();
  for (const rider of aiRiders) {
    if (!rider.barEl) {
      const el = document.createElement('div');
      el.className = 'enemy-bar';
      const fill = document.createElement('div');
      el.appendChild(fill);
      barsLayer.appendChild(el);
      rider.barEl = el; rider.barFill = fill;
    }
    const p = rider.state.pos;
    const dist = Math.hypot(p.x - camera.position.x, p.y - camera.position.y, p.z - camera.position.z);
    const shown = !rider.dead && (now < rider.barUntil || (game.enemyBars && dist < GUN.barRange));
    let visible = false;
    if (shown) {
      _barV.set(p.x, p.y + 3.6 * (rider.bossScale || 1), p.z).project(camera);
      if (_barV.z < 1 && Math.abs(_barV.x) < 1.05 && Math.abs(_barV.y) < 1.05) {
        visible = true;
        rider.barEl.style.left = ((_barV.x * 0.5 + 0.5) * window.innerWidth) + 'px';
        rider.barEl.style.top = ((-_barV.y * 0.5 + 0.5) * window.innerHeight) + 'px';
        const f = rider.health / (rider.maxHealth || GUN.maxHealth);
        rider.barFill.style.width = (f * 100) + '%';
        rider.barFill.style.background = (rider.ai && rider.ai.hostile) ? hpColor(f) : hpColorFriendly();
      }
    }
    rider.barEl.style.display = visible ? 'block' : 'none';
  }
}

// Everything visual, once per drawn frame
// Enemy riders (the Cat Slash clan) trail a faint line of black smoke from their mufflers
const _tip = new THREE.Vector3();
function updateExhaustSmoke(dt) {
  if (game.paused) return;
  for (const rider of [player].concat(aiRiders)) {
    const isAi = rider !== player, hostile = isAi && rider.ai.hostile, boss = isAi && rider.ai.boss;
    if (rider.dead || !rider.state || rider.state.crashed) continue;
    const burning = rider.health < (rider.maxHealth || GUN.maxHealth) * 0.2;          // any bike under 20% health belches fire and black smoke
    if (!hostile && !burning) continue;
    const tipObj = rider.model.exhaustTip;
    tipObj.updateWorldMatrix(true, false);
    tipObj.getWorldPosition(_tip);
    if (_tip.distanceToSquared(camera.position) > (boss ? 700 : 300) ** 2) continue;      // too far away to see
    if (burning || (boss && rider.ai.mode === 'run')) {
      rider.fireT = (rider.fireT || 0) + dt * 30; rider.blkT = (rider.blkT || 0) + dt * 70;
      while (rider.fireT >= 1) { rider.fireT -= 1; if (Math.random() < 0.6) spawnPuffs(_tip.x, _tip.y, _tip.z, 1, 'flame'); }
      while (rider.blkT >= 1) { rider.blkT -= 1; spawnPuffs(_tip.x, _tip.y, _tip.z, 1, 'bsmoke'); }
      continue;
    }
    rider.smokeT = (rider.smokeT || 0) + dt * (rider.gas ? 60 : 36);          // a bit more when they open the throttle
    while (rider.smokeT >= 1) { rider.smokeT -= 1; spawnPuffs(_tip.x, _tip.y, _tip.z, 1, 'smoke'); }
  }
}

function updateWeaponVisuals(frameTime) {
  for (const r of aiRiders) if (r.auraShell) {                      // the Commander's red aura: a burst that fades over a few seconds after each hit
    if (!game.paused && r.auraHit > 0) r.auraHit = Math.max(0, r.auraHit - frameTime);
    const k = r.auraHit > 0 ? Math.min(1, r.auraHit / 1.2) * (r.auraHit > 2.8 ? 1.0 : 1.0) : 0;
    r.auraShell.visible = k > 0.01; r.auraShell.material.uniforms.uA.value = k * (1.0 + 0.5 * Math.max(0, r.auraHit - 2.6));
  }
  updateRoadLights();
  updateExhaustSmoke(frameTime);
  updateGliderVisuals(frameTime);
  updateShaftBuffers();
  if (!game.paused) { updatePuffs(frameTime); updateCrashFx(frameTime); }
  updateMuzzleFlashes(frameTime);
  updateHealthBars();
}


/* ============================================================================
   16. MAIN LOOP
   ========================================================================== */

// Start with however many AI riders the slider says
setAiRiderCount(parseInt(aiSlider.value, 10));

// One fixed 60 Hz simulation step for everyone
function stepSimulation() {
  stepPlayer();
  stepWarehouse();
  stepPickups();
  if (CAMP.step) CAMP.step();
  for (const rider of aiRiders) updateAiRider(rider);
  for (let i = aiRiders.length - 1; i >= 0; i--) if (aiRiders[i].ai.remove) removeRiderAt(i);   // wrecked ambush riders are cleared away, never respawned
  stepBullets();
  stepWreck(player);
  for (const rider of aiRiders) stepWreck(rider);
  simTime += FIXED_STEP;
}

// Build the ground around the start before the first frame, so the first tracks have a surface to sit on
refreshWarehouse();
updateTerrain(player.state.pos.x, player.state.pos.z);

let lastTime = performance.now();
let accumulator = 0;

// ---- Mission Bike Setup: a workshop scene of its own, with the bike and the rider standing beside it, updated live as you choose ----
const workshop = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(36, 1, 0.1, 100), bike: null, rider: null, built: false, jacket: null, logo: null, gun1: true, starting: false };
const MISSION_LOADOUT = { jacket: loadSetting('jacket2', 'navy'), logo: loadSetting('logo2', 'shield'), gun1: true, gun2: true, gun3: true, rk1: false, rk2: false, rk3: false, bikeColor: 'orange', glider: true };
const BIKE_COLORS = [
  { id: 'orange', name: 'Orange', hex: 0xff6b35 }, { id: 'red', name: 'Red', hex: 0xd62828 }, { id: 'blue', name: 'Blue', hex: 0x2f80ed }, { id: 'green', name: 'Green', hex: 0x27ae60 },
  { id: 'yellow', name: 'Yellow', hex: 0xf2c94c }, { id: 'white', name: 'White', hex: 0xeeeeee }, { id: 'black', name: 'Black', hex: 0x2a2a2e }, { id: 'purple', name: 'Purple', hex: 0x8e44ad },
  { id: 'pink', name: 'Pink', hex: 0xff4fa5 }, { id: 'teal', name: 'Teal', hex: 0x1fb5ad },
];
function setBikeColor(model, id) { const c = BIKE_COLORS.find(c => c.id === id) || BIKE_COLORS[0]; model.bodyMat.color.setHex(c.hex); }

// Player profiles (Singleplayer): a name, the furthest mission reached and the look chosen in the workshop, all kept in localStorage under the name
const profile = { name: '', progress: 0, glider: false, mg: false };          // progress = how many missions the player has finished
const profileKey = (name, what) => 'profile.' + name.toLowerCase() + '.' + what;
function loadProfile(name) {
  profile.name = name.trim();
  profile.progress = 0; profile.glider = false; profile.mg = false;
  if (!profile.name) return;
  profile.glider = loadSetting(profileKey(profile.name, 'glider'), '0') === '1';
  profile.mg = loadSetting(profileKey(profile.name, 'mg'), '0') === '1';
  profile.progress = parseInt(loadSetting(profileKey(profile.name, 'progress'), '0'), 10) || 0;
  try {
    const l = JSON.parse(loadSetting(profileKey(profile.name, 'loadout'), 'null'));
    if (l) { if (JACKET_COLORS.some(c => c.id === l.jacket)) MISSION_LOADOUT.jacket = l.jacket; if (l.logo === 'none' || JACKET_LOGOS.some(g => g.id === l.logo)) MISSION_LOADOUT.logo = l.logo; if (BIKE_COLORS.some(c => c.id === l.bikeColor)) MISSION_LOADOUT.bikeColor = l.bikeColor; if (typeof l.gun2 === 'boolean') MISSION_LOADOUT.gun2 = l.gun2; if (typeof l.gun3 === 'boolean') MISSION_LOADOUT.gun3 = l.gun3; if (typeof l.gun1 === 'boolean') MISSION_LOADOUT.gun1 = l.gun1; if (typeof l.glider === 'boolean') MISSION_LOADOUT.glider = l.glider; for (const k of ['rk1', 'rk2', 'rk3']) if (typeof l[k] === 'boolean') MISSION_LOADOUT[k] = l[k]; }
  } catch (err) {}
}
function saveProfile() {
  if (!profile.name) return;
  saveSetting('lastPlayer', profile.name); addPlayer(profile.name);
  saveSetting(profileKey(profile.name, 'progress'), String(profile.progress));
  saveSetting(profileKey(profile.name, 'glider'), profile.glider ? '1' : '0');
  saveSetting(profileKey(profile.name, 'mg'), profile.mg ? '1' : '0');
  saveSetting(profileKey(profile.name, 'loadout'), JSON.stringify(MISSION_LOADOUT));
}
// The list of saved player profiles (names), so more than one can be kept and picked
function deleteProfile(name) {
  const l = getPlayers().filter(n => n.toLowerCase() !== name.toLowerCase());
  saveSetting('players', JSON.stringify(l));
  for (const w of ['progress', 'glider', 'mg', 'loadout']) { try { localStorage.removeItem('dirtbike.' + profileKey(name, w)); } catch (e) {} }
  const next = l[0] || '';
  saveSetting('lastPlayer', next);
  loadProfile(next);
  if (!l.length) workshop.creating = true;
}
function getPlayers() { try { const a = JSON.parse(loadSetting('players', '[]')); return Array.isArray(a) ? a.filter(n => typeof n === 'string' && n) : []; } catch (e) { return []; } }
function addPlayer(name) { const l = getPlayers(); if (!l.some(n => n.toLowerCase() === name.toLowerCase())) { l.push(name); saveSetting('players', JSON.stringify(l)); } }
const missionsUnlocked = () => Math.min(profile.progress + 1, MISSIONS.filter(m => m.ready).length);   // how many missions the player may pick
function buildStandingRider() {
  const g = new THREE.Group();
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 });
  const worn = (m, photo, size, o) => gritty(m, Object.assign({ photo: SURF[photo], size, seed: 7, low: { value: 0.2 } }, o)), cloth = { wear: 0.9, bump: 1.2, mud: 0.62 };
  const jersey = worn(mat(0x1d3a7a), 'denim', 0.42, cloth), pants = worn(mat(0x1d3557), 'denim', 0.36, cloth), boot = worn(mat(0x2b2622), 'mud', 0.6, { mud: 0.7 }), glove = worn(mat(0x1b1b1b), 'denim', 0.3, { mud: 0.6 });
  const helmet = worn(new THREE.MeshStandardMaterial({ color: 0x86ccff, roughness: 0.25 }), 'paint', 0.7, { wear: 0.25, bump: 0.25, flake: 0.45, mud: 0.45 });
  const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; g.add(o); return o; };
  [-1, 1].forEach(sd => {
    add(new THREE.BoxGeometry(0.22, 0.3, 0.4), boot, sd * 0.16, 0.15, 0.05);                       // boots
    add(new THREE.CylinderGeometry(0.115, 0.1, 0.95, 10), pants, sd * 0.16, 0.78, 0);              // legs
    add(new THREE.CylinderGeometry(0.075, 0.065, 0.8, 8), jersey, sd * 0.37, 1.55, 0.02, 0, sd * 0.07); // arms
    add(new THREE.SphereGeometry(0.085, 10, 8), glove, sd * 0.4, 1.12, 0.03);                      // gloves
  });
  add(new THREE.BoxGeometry(0.5, 0.3, 0.3), pants, 0, 1.3, 0);                                      // hips
  const torso = add(new THREE.BoxGeometry(0.56, 0.78, 0.32), jersey, 0, 1.78, 0);
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.44), new THREE.MeshStandardMaterial({ map: getLogoTexture('shield'), transparent: true, roughness: 0.8 }));
  patch.position.set(0, 0.02, -0.162); patch.rotation.y = Math.PI; torso.add(patch);
  [-1, 1].forEach(sd => { const sh = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), jersey); sh.position.set(sd * 0.3, 0.3, 0); sh.scale.set(1, 0.9, 1); torso.add(sh); });
  add(new THREE.SphereGeometry(0.25, 16, 16), helmet, 0, 2.38, 0.02);
  add(new THREE.BoxGeometry(0.32, 0.12, 0.2), mat(0x4ecdc4), 0, 2.38, 0.2);                         // visor (it faces away from you)
  g.rotation.y = Math.PI;                                                                            // back to the camera
  g.scale.setScalar(RIDER_SCALE);
  return { group: g, jerseyMat: jersey, patch };
}
function buildWorkshopRoom(sc) {
  const lam = (c, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const box = (w, h, d, m, x, y, z, shadow = true) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; sc.add(o); return o; };
  const tex = (draw, w, h, rx, ry) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t; };
  const floorTex = tex((c, w, h) => { c.fillStyle = '#5b5f66'; c.fillRect(0, 0, w, h); for (let i = 0; i < 1800; i++) { c.fillStyle = 'rgba(' + (i % 2 ? '255,255,255' : '0,0,0') + ',0.05)'; c.fillRect(Math.random() * w, Math.random() * h, 3, 3); } c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3; c.strokeRect(0, 0, w, h); }, 256, 256, 8, 6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 2); floor.receiveShadow = true; sc.add(floor);
  const wallTex = tex((c, w, h) => { c.fillStyle = '#6a707a'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 2); for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 2, h); }, 256, 256, 10, 4);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 14), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
  wall.position.set(0, 7, -6); wall.receiveShadow = true; sc.add(wall);
  box(40, 1.6, 0.1, lam(0x2c3038), 0, 0.8, -5.93);                                                    // dark skirting along the wall
  // pegboard with tools
  const pegTex = tex((c, w, h) => { c.fillStyle = '#9a7a52'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,0.45)'; for (let y = 6; y < h; y += 16) for (let x = 6; x < w; x += 16) c.fillRect(x, y, 3, 3); }, 128, 128, 6, 3);
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 3.6), new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.9 })); peg.position.set(-3.4, 4.6, -5.9); sc.add(peg);
  [[-6.4, 0xc0392b], [-5.4, 0x95a5a6], [-4.5, 0x2e86de], [-3.4, 0xf1c40f], [-2.4, 0x95a5a6], [-1.4, 0xc0392b], [-0.5, 0x27ae60]].forEach(([x, c], i) => {
    box(0.16, 1.2 + (i % 3) * 0.3, 0.1, lam(c, 0.4), x, 4.7 + (i % 2) * 0.25, -5.8, false);          // tool handles
    box(0.36, 0.22, 0.1, lam(0x8a9097, 0.3), x, 5.35 + (i % 3) * 0.15 - (i % 2) * 0.2, -5.8, false);
  });
  // workbench
  box(7, 0.2, 1.6, lam(0x8b6b45, 0.7), 5.6, 2.2, -4.8); [-1, 1].forEach(sx => [-1, 1].forEach(sz => box(0.2, 2.2, 0.2, lam(0x30343a), 5.6 + sx * 3.3, 1.1, -4.8 + sz * 0.65)));
  box(6.8, 0.15, 1.4, lam(0x30343a), 5.6, 0.9, -4.8);
  box(1.4, 0.8, 0.8, lam(0xb5271f, 0.5), 3.2, 2.7, -4.8); box(1.2, 0.5, 0.7, lam(0x2a6fb5, 0.5), 5.4, 2.55, -4.9); box(0.5, 0.45, 0.45, lam(0x1b1b1b, 0.5), 7.6, 2.55, -4.8);   // toolbox, case, vise
  [[7.0, 0xe9c46a], [7.5, 0x2a9d8f], [6.5, 0xe76f51]].forEach(([x, c]) => { const can = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 12), lam(c, 0.5)); can.position.set(x, 2.55, -4.5); can.castShadow = true; sc.add(can); });
  // shelf with boxes, tyre stack, oil drum
  box(5, 0.12, 0.7, lam(0x30343a), -9, 3.4, -5.5); [0, 1, 2, 3].forEach(i => box(0.9, 0.7 + (i % 2) * 0.3, 0.6, lam([0xc9a66b, 0x8f6b3f, 0xd7b988, 0xb48a52][i], 0.9), -10.6 + i * 1.15, 3.8 + (i % 2) * 0.15, -5.5));
  for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.22, 10, 24), lam(0x161616, 0.9)); t.rotation.x = Math.PI / 2; t.position.set(-8.3, 0.22 + i * 0.44, -4.6); t.castShadow = true; sc.add(t); }
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.7, 16), lam(0x2d6a4f, 0.5)); drum.position.set(-10.2, 0.85, -4.7); drum.castShadow = true; sc.add(drum);
  // warm hanging lamps + a neon-ish stripe on the wall
  [-6, 0, 6].forEach(x => {
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.6, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x20242a, side: THREE.DoubleSide })); shade.position.set(x, 9.3, 0); sc.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c9 })); bulb.position.set(x, 9.0, 0); sc.add(bulb);
    box(0.04, 3, 0.04, lam(0x111111), x, 10.8, 0, false);
  });
  box(40, 0.12, 0.05, new THREE.MeshBasicMaterial({ color: 0xff2d95 }), 0, 6.9, -5.9, false);
  box(40, 0.06, 0.05, new THREE.MeshBasicMaterial({ color: 0x50f0e6 }), 0, 6.72, -5.9, false);
  // lights
  sc.add(new THREE.HemisphereLight(0xcfe6ff, 0x5a4a3a, 0.7));
  const key = new THREE.DirectionalLight(0xfff0d4, 0.8); key.position.set(-5, 11, 9); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sc.add(key);
  const warm = new THREE.PointLight(0xffc680, 0.4, 30); warm.position.set(0, 8, 2); sc.add(warm);
  const rim = new THREE.PointLight(0x50f0e6, 0.35, 22); rim.position.set(7, 4, 3); sc.add(rim);
}
// Put a bike on the stand: its wheels, engine, name and picture
function setWorkshopBike(bike) {
  workshop.ride = bike;
  const fake = { model: workshop.bike, bike, state: createBikeState(0, 0, -Math.PI / 2, bike) };
  applyBikeLook(fake);
  fake.state.pos.set(0.4, bike.restLength + 0.56 * bike.wheelRadius / BIKES.b125.wheelRadius, 0.2);
  syncBikeMeshes(fake, new THREE.Euler(0, fake.state.yaw, 0, 'YXZ'), 0);
  document.getElementById('ms-bike-name').textContent = bike.name;
}
function buildWorkshop() {
  if (workshop.built) return;
  workshop.built = true;
  const sc = workshop.scene;
  sc.background = new THREE.Color(0x1a1d24);
  buildWorkshopRoom(sc);
  const model = buildBike(PLAYER_PALETTE);
  workshop.bike = model;
  setWorkshopBike(BIKES.b80);
  model.rider.visible = false;
  for (const a of model.arms) { a.upper.visible = a.fore.visible = a.elbow.visible = a.glove.visible = false; }
  model.patch && (model.patch.visible = false);
  sc.add(model.group);
  const r = buildStandingRider();
  r.group.position.set(3.2, 0, 0.6);
  sc.add(r.group);
  workshop.rider = r;
}
function applyWorkshopLook() {
  const L = MISSION_LOADOUT;
  setJacketColor({ model: workshop.rider }, L.jacket);
  setJacketLogo({ model: workshop.rider }, L.logo);
  setBikeColor(workshop.bike, L.bikeColor);
  drawBikeThumb(BIKE_COLORS.find(c => c.id === L.bikeColor).hex);
  { const g = missionGunSet(); workshop.bike.gunParts.forEach((parts, gi) => parts.forEach(p => { p.visible = !!g.on[gi] && g.cals[gi] !== 'rocket'; })); }
  document.querySelectorAll('#ms-bikecolors .ms-swatch').forEach(b => b.classList.toggle('sel', b.dataset.id === L.bikeColor));
  document.querySelectorAll('.ms-swatch').forEach(b => b.classList.toggle('sel', b.dataset.id === L.jacket));
  document.querySelectorAll('.ms-logo').forEach(b => b.classList.toggle('sel', b.dataset.id === L.logo));
  const rkOk = !!(CAMP.up && CAMP.up('rockets') > 0), hpAvail = [true, !!profile.mg, !!profile.mg];
  document.getElementById('ms-gun1').checked = L.gun1 || (rkOk && !!L.rk1);
  [[2, 'Forward'], [3, 'Rear']].forEach(([n, nm]) => { const row = document.getElementById('ms-gun' + n + '-row'), cb = document.getElementById('ms-gun' + n); if (!row || !cb) return;
    row.classList.toggle('locked', !profile.mg); cb.disabled = !profile.mg; cb.checked = !!profile.mg && (L['gun' + n] !== false || (rkOk && !!L['rk' + n]));
    document.getElementById('ms-gun' + n + '-text').innerHTML = 'Gun ' + n + ' &mdash; ' + nm + (profile.mg ? (rkOk && L['rk' + n] ? ' Fire and Forget' : ' 9mm Full-Auto') : ' (locked)'); });
  if (document.getElementById('ms-gun1-text')) document.getElementById('ms-gun1-text').innerHTML = 'Gun 1 &mdash; ' + (rkOk && L.rk1 ? 'Fire and Forget' : (profile.mg ? '9mm Full-Auto' : '9mm Semi-Auto'));
  [1, 2, 3].forEach(n => { const sel = document.getElementById('ms-w' + n); if (!sel) return; const show = rkOk && hpAvail[n - 1]; sel.hidden = !show; sel.value = L['rk' + n] ? 'rocket' : 'mg'; });
  if (CAMP.dressPods && workshop.bike) CAMP.dressPods(workshop.bike, [rkOk && L.rk1 && hpAvail[0], rkOk && L.rk2 && hpAvail[1], rkOk && L.rk3 && hpAvail[2]]);
  { const row = document.getElementById('ms-glider-row'), cb = document.getElementById('ms-glider');       // the hang glider: locked until you have finished the first mission
    row.classList.toggle('locked', !profile.glider); cb.disabled = !profile.glider; cb.checked = !!profile.glider && L.glider !== false;
    document.getElementById('ms-glider-text').innerHTML = 'Hang glider &mdash; ' + actionLabel('glider') + (profile.glider ? '' : ' (locked)'); }
  saveProfile();
  refreshSetupHeader();
}
// The little side-on picture of the bike on the stand, for the bike row
function drawBikeThumb(bodyHex = 0xff6b35) {
  const body = '#' + bodyHex.toString(16).padStart(6, '0');
  const cv = document.getElementById('ms-thumb'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b1a78'); g.addColorStop(1, '#0f0838'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(80,240,230,0.25)'; c.fillRect(0, H * 0.83, W, 3);
  const wheel = (x, y, r) => { c.lineWidth = 12; c.strokeStyle = '#161616'; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.lineWidth = 3; c.strokeStyle = '#aaa'; c.beginPath(); c.arc(x, y, r - 12, 0, 7); c.stroke(); c.fillStyle = '#aaa'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); };
  const ride = workshop.ride || BIKES.b80, big = ride.fourStroke || 0, r = Math.round(38 * ride.wheelRadius / BIKES.b80.wheelRadius), fx = 262, rx = 74, wy = 156 - r;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = '#b9bec7'; c.lineWidth = 7; c.beginPath(); c.moveTo(rx, wy); c.lineTo(132, 106); c.stroke();                 // swingarm
  c.strokeStyle = '#aaa'; c.lineWidth = 8; c.beginPath(); c.moveTo(fx, wy); c.lineTo(232, 60); c.stroke();                      // fork
  c.strokeStyle = '#aaa'; c.lineWidth = 6; c.beginPath(); c.moveTo(220, 54); c.lineTo(252, 50); c.stroke();                     // bars
  wheel(rx, wy, r); wheel(fx, wy, r);
  c.fillStyle = '#222'; c.fillRect(120, 78, 96, 34);                                                                            // frame
  c.fillStyle = body; c.beginPath(); c.moveTo(132, 76); c.lineTo(200, 66); c.lineTo(214, 84); c.lineTo(140, 92); c.closePath(); c.fill();   // tank
  c.fillStyle = '#222'; c.fillRect(70, 72, 66, 11);                                                                             // seat
  c.fillStyle = body; c.beginPath(); c.moveTo(56, 68); c.lineTo(100, 72); c.lineTo(100, 78); c.lineTo(52, 74); c.closePath(); c.fill();     // rear fender
  if (big) { c.fillStyle = '#9aa0a8'; for (let i = 0; i < 4; i++) c.fillRect(150, 84 + i * 7, 46, 4); c.beginPath(); c.arc(172, 118, 15, 0, 7); c.fill(); c.fillStyle = body; c.beginPath(); c.moveTo(186, 70); c.lineTo(222, 66); c.lineTo(214, 104); c.lineTo(196, 96); c.closePath(); c.fill(); }   // finned engine and shroud
  c.strokeStyle = '#c4c7cf'; c.lineWidth = big ? 13 : 9; c.beginPath(); c.moveTo(150, 100); c.lineTo(190, 96); c.lineTo(70, 86 ); c.stroke();
}
(function initWorkshopUi() {
  drawBikeThumb();
  const sw = document.getElementById('ms-swatches');
  JACKET_COLORS.forEach(c => { const b = document.createElement('button'); b.className = 'ms-swatch'; b.dataset.id = c.id; b.title = c.name; b.style.background = '#' + c.hex.toString(16).padStart(6, '0'); b.addEventListener('click', () => { MISSION_LOADOUT.jacket = c.id; applyWorkshopLook(); }); sw.appendChild(b); });
  const bc = document.getElementById('ms-bikecolors');
  BIKE_COLORS.forEach(c => { const b = document.createElement('button'); b.className = 'ms-swatch'; b.dataset.id = c.id; b.title = c.name; b.style.background = '#' + c.hex.toString(16).padStart(6, '0'); b.addEventListener('click', () => { MISSION_LOADOUT.bikeColor = c.id; applyWorkshopLook(); }); bc.appendChild(b); });
  const nameEl = document.getElementById('ms-name');
  nameEl.addEventListener('input', () => { if (!workshop.creating) loadProfile(nameEl.value); refreshSetupHeader(); });   // the very first name counts as you type it
  const selEl = document.getElementById('ms-player');
  const enterProfile = () => { workshop.mIdx = Math.min(profile.progress, MISSIONS.filter(m => m.ready).length - 1); applyWorkshopLook(); };
  nameEl.addEventListener('change', () => {                          // a new name was typed: it becomes a new saved profile
    const name = nameEl.value.trim();
    if (!name) return;
    const known = getPlayers().find(n => n.toLowerCase() === name.toLowerCase());     // an existing name just selects that profile
    workshop.creating = false;
    loadProfile(known || name); saveProfile();
    refreshPlayerUi(); enterProfile();
  });
  selEl.addEventListener('change', () => {
    if (selEl.value === '__new__') { workshop.creating = true; refreshPlayerUi(); nameEl.focus(); refreshSetupHeader(); return; }      // the last choice in the list starts a new profile
    if (selEl.value === '__del__') {
      const nm = profile.name; selEl.blur();
      if (nm && confirm('Delete profile "' + nm + '" and its saved progress?')) deleteProfile(nm);
      refreshPlayerUi(); enterProfile(); refreshSetupHeader(); return;
    }
    loadProfile(selEl.value); saveProfile(); selEl.blur(); refreshPlayerUi(); enterProfile();
  });
  nameEl.addEventListener('blur', () => {                           // left the new-name box empty: back to the list
    if (workshop.creating && !nameEl.value.trim() && getPlayers().length) { workshop.creating = false; refreshPlayerUi(); refreshSetupHeader(); }
  });

  document.getElementById('ms-mprev').addEventListener('click', () => { workshop.mIdx = Math.max(0, workshop.mIdx - 1); refreshSetupHeader(); });
  document.getElementById('ms-mnext').addEventListener('click', () => { workshop.mIdx = Math.min(missionsUnlocked() - 1, workshop.mIdx + 1); refreshSetupHeader(); });
  const lg = document.getElementById('ms-logos');
  JACKET_LOGOS.map(l => l.id).concat('none').forEach(id => {
    const b = document.createElement('button'); b.className = 'ms-logo'; b.dataset.id = id; b.title = id === 'none' ? 'No logo' : (JACKET_LOGOS.find(l => l.id === id) || {}).name;
    if (id === 'none') b.textContent = 'none'; else { const cv = document.createElement('canvas'); const img = getLogoTexture(id).image; cv.width = img.width; cv.height = img.height; cv.getContext('2d').drawImage(img, 0, 0); b.appendChild(cv); }
    b.addEventListener('click', () => { MISSION_LOADOUT.logo = id; applyWorkshopLook(); });
    lg.appendChild(b);
  });
  document.getElementById('ms-glider').addEventListener('change', e => { MISSION_LOADOUT.glider = e.target.checked; saveProfile(); e.target.blur(); });
  [2, 3].forEach(n => document.getElementById('ms-gun' + n) && document.getElementById('ms-gun' + n).addEventListener('change', e => { MISSION_LOADOUT['gun' + n] = e.target.checked; applyWorkshopLook(); e.target.blur(); }));
  document.getElementById('ms-gun1').addEventListener('change', e => { MISSION_LOADOUT.gun1 = e.target.checked; applyWorkshopLook(); e.target.blur(); });
  [1, 2, 3].forEach(n => { const sel = document.getElementById('ms-w' + n); if (sel) sel.addEventListener('change', e => { e.stopPropagation(); MISSION_LOADOUT['rk' + n] = e.target.value === 'rocket'; if (MISSION_LOADOUT['rk' + n]) MISSION_LOADOUT['gun' + n] = true; applyWorkshopLook(); e.target.blur(); }); });
  document.getElementById('ms-back').addEventListener('click', e => { e.target.blur(); closeWorkshop(); });
  document.getElementById('ms-start').addEventListener('click', e => { e.target.blur(); startMissionFromWorkshop(); });
  // Enter starts the mission once the green button is live: the first Enter in the name box just commits a new name (and leaves the box),
  // so a second Enter, with nothing else focused, is the start
  window.addEventListener('keydown', e => {
    if (e.code !== 'Enter' || e.repeat || !game.workshop || workshop.starting || game.paused === false) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.tagName !== 'HTML') return;
    if (!profile.name || workshop.creating || document.getElementById('ms-start').disabled) return;
    e.preventDefault(); startMissionFromWorkshop();
  });

})();
// Shows either the saved-profile picker (with a "new profile" button) or the box to type a new name
function refreshPlayerUi() {
  const sel = document.getElementById('ms-player'), inp = document.getElementById('ms-name');
  const list = getPlayers();
  if (profile.name && !list.some(n => n.toLowerCase() === profile.name.toLowerCase())) { addPlayer(profile.name); list.push(profile.name); }
  const typing = workshop.creating || !list.length;
  sel.innerHTML = '';
  list.forEach(n => { const o = document.createElement('option'); o.value = o.textContent = n; sel.appendChild(o); });
  { const o = document.createElement('option'); o.value = '__new__'; o.textContent = '+ New profile...'; sel.appendChild(o); }
  if (list.length) { const o = document.createElement('option'); o.value = '__del__'; o.textContent = 'Delete this profile...'; sel.appendChild(o); }
  sel.value = list.find(n => n.toLowerCase() === (profile.name || '').toLowerCase()) || list[0] || '';
  sel.style.display = typing ? 'none' : 'block';
  inp.style.display = typing ? 'block' : 'none';
  if (!typing) inp.value = profile.name; else if (!workshop.creating) inp.value = profile.name || '';
  else if (!refreshPlayerUi.was) inp.value = '';
  refreshPlayerUi.was = workshop.creating;
}
function refreshSetupHeader() {
  const nameEl = document.getElementById('ms-name'), hasName = !!profile.name && !workshop.creating;
  const readyCount = MISSIONS.filter(m => m.ready).length;
  workshop.mIdx = clamp(workshop.mIdx || 0, 0, Math.max(0, missionsUnlocked() - 1));
  const m = MISSIONS[workshop.mIdx], lvl = LEVELS.find(l => l.id === m.level);
  const cv = document.getElementById('ms-mthumb'); cv.getContext('2d').drawImage(renderLevelPreview(lvl), 0, 0);
  document.getElementById('ms-mname').textContent = m.name;
  document.getElementById('ms-mblurb').textContent = m.blurb;
  document.getElementById('ms-mprev').disabled = workshop.mIdx <= 0;
  const nextOk = workshop.mIdx + 1 < missionsUnlocked();
  document.getElementById('ms-mnext').disabled = !nextOk;
  document.getElementById('ms-start').disabled = !hasName;
  document.getElementById('ms-name-hint').textContent = hasName ? (profile.progress > 0 ? 'Missions finished: ' + Math.min(profile.progress, readyCount) : 'New player') : 'Create a player name to start';
}
// Typing a player name must not trigger the game's hotkeys
['keydown', 'keyup'].forEach(type => window.addEventListener(type, e => {
  const t = e.target;
  if (!t || t.tagName !== 'INPUT' || t.type !== 'text') return;
  if (e.code === 'Escape') { if (type === 'keydown') t.blur(); return; }
  if (e.code === 'Enter' && type === 'keydown') t.blur();
  e.stopPropagation();
}, true));
function openWorkshop() {
  buildWorkshop();
  game.missionSelect = false; game.workshop = true; workshop.starting = false;
  workshop.creating = false;
  loadProfile(loadSetting('lastPlayer', '') || getPlayers()[0] || '');
  refreshPlayerUi();
  workshop.mIdx = Math.min(profile.progress, MISSIONS.filter(m => m.ready).length - 1);     // the latest mission you can play
  applyWorkshopLook();
  setPaused(true);
}
function closeWorkshop() {
  if (workshop.starting) return;
  game.workshop = false;
  setPaused(true);
}
function renderWorkshop(now) {
  const w = window.innerWidth, h = window.innerHeight, cam = workshop.cam;
  cam.aspect = w / h;
  cam.position.set(1.4 + Math.sin(now * 0.0002) * 0.25, 2.6, 10.8);
  cam.lookAt(1.4, 1.75, 0);
  cam.setViewOffset(w, h, -w * 0.12, 0, w, h);       // slides the picture to the right of the options column
  cam.updateProjectionMatrix();
  renderer.render(workshop.scene, cam);
}
// The title-screen sting: the narrator calling the name with an echo and reverb, then the same engine rev as pressing start as the
// echo dies away. Two recorded versions (in the sound folder); one is picked at random each time the game starts.
const TITLE_STINGS = ['sound/intro_moto_hunter_1.mp3', 'sound/intro_moto_hunter_2.mp3'];
const titleUp = () => titleScreen.style.display !== 'none';     // the title screen itself (not the hub, options, level or mission screens in front of it)
function playTitleIntro() {
  if (!audio.ctx || audio.muted || !titleUp()) return;
  let revved = false, over = false, stopRev = null, watch = 0, tt = 0, safety = 0;
  const finish = () => { over = true; clearInterval(watch); clearTimeout(tt); clearTimeout(safety); };
  const rev = () => { if (!revved && !over && titleUp()) { revved = true; stopRev = playEngineRev(); } };
  let el = null, freed = false;
  const release = () => { if (el && !freed) { freed = true; freeMediaEl(el); } };      // (the element goes back for reuse: see newMediaEl)
  const halt = () => {                                  // the player moved on from the title: the voice and the rev end right there
    finish();
    release();
    if (stopRev) stopRev();
  };
  try {
    el = newMediaEl(TITLE_STINGS[Math.floor(Math.random() * TITLE_STINGS.length)]);
    setMediaVol(el, clamp(volGain(volume.master) * 1.0, 0, 1));
    el.onerror = rev;                                                                           // no recording: just the rev
    el.onended = () => { rev(); release(); };
    el.ontimeupdate = () => { if (el.duration && el.currentTime >= el.duration - 1.0) rev(); };   // rev begins as the echo tail fades
    tt = setTimeout(() => { if (!titleUp()) { halt(); return; } const p = el.play(); if (p && p.catch) p.catch(rev); }, 150);
    safety = setTimeout(() => { rev(); }, 6000);                                                 // safety net
    watch = setInterval(() => { if (!titleUp()) halt(); else if (revved && !stopRev) finish(); }, 80);
    setTimeout(() => { finish(); release(); }, 9000);
  } catch (err) { rev(); }
}
function playEngineRev() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).master;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, now); lp.frequency.linearRampToValueAtTime(2200, now + 0.4); lp.frequency.linearRampToValueAtTime(900, now + 0.9);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.5, now + 0.06); g.gain.setValueAtTime(0.5, now + 0.55); g.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
  lp.connect(g); g.connect(out);
  const oscs = [];
  [['sawtooth', 1, 0.5], ['square', 2, 0.22], ['sawtooth', 0.5, 0.4]].forEach(([type, mult, vol]) => {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(70 * mult, now); o.frequency.exponentialRampToValueAtTime(230 * mult, now + 0.42); o.frequency.exponentialRampToValueAtTime(120 * mult, now + 0.95);
    const og = ctx.createGain(); og.gain.value = vol; o.connect(og); og.connect(lp); o.start(now); o.stop(now + 1.05); oscs.push(o);
  });
  return () => { const t = ctx.currentTime; try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0.0001, t + 0.05); oscs.forEach(o => o.stop(t + 0.06)); } catch (e) {} };
}
// The mission-start line, spoken with the browser's voice (Microsoft David if the device has it) and shown as a caption while it plays
let captionEl = null, captionTimer = 0;
function showCaption(text, ms) {
  if (!captionEl) { captionEl = document.createElement('div'); captionEl.style.cssText = 'position:fixed;left:50%;bottom:12%;transform:translateX(-50%);max-width:80vw;padding:10px 22px;border-radius:10px;background:rgba(0,0,0,0.65);color:#fff;font:600 26px Calibri,Segoe UI,sans-serif;text-align:center;pointer-events:none;z-index:150;transition:opacity 0.3s;opacity:0'; document.body.appendChild(captionEl); }
  captionEl.textContent = text; captionEl.style.opacity = 1;
  clearTimeout(captionTimer); captionTimer = setTimeout(hideCaption, ms);
}
function hideCaption() { clearTimeout(captionTimer); if (captionEl) captionEl.style.opacity = 0; }
function speakLine(text, spoken, then, who) {
  if (CAMP.radio) { CAMP.radio(who || 'rosie', text, { spoken, then }); return; }      // the CB radio in campaign/engine.js plays every spoken line in the game
  dbgLog('NARRATOR: "' + text + '"');
  showCaption(text, 4500);
  let done = false;
  const next = () => { if (done) return; done = true; clearTimeout(captionTimer); captionTimer = setTimeout(then ? () => then() : hideCaption, then ? 350 : 600); };
  try {
    if (!window.speechSynthesis || audio.muted) { setTimeout(next, 2600); return; }
    const voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
    const u = new SpeechSynthesisUtterance(spoken || text);
    u.voice = voices.find(v => /david/i.test(v.name)) || voices.find(v => /^en-US/i.test(v.lang)) || voices[0] || null;
    u.pitch = 0.95; u.rate = 0.95; u.volume = clamp(volume.master / 100, 0, 1);
    u.onend = next;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
    setTimeout(next, 8000);       // if the browser never reports the end
  } catch (err) { setTimeout(next, 2600); }
}
// The mission briefing: the first line, then a reminder of the fire key as it is bound right now
function missionBriefing() {
  if (!game.mission || !game.mission.m.clan) return;
  speakLine('Ok honey, go check out that warehouse!', 'Ok. Honey. Go check out that warehouse.', () => {
    const key = actionLabel('fire');
    if (game.mission && !game.paused) speakLine('Press ' + key + ' to shoot now', 'Press ' + key + ' to shoot now.');
  });
}
function startMissionFromWorkshop() {
  if (workshop.starting || !profile.name) return;
  workshop.starting = true;
  fileMusic.hush = true;
  const fade = document.getElementById('mission-fade'), m = MISSIONS[workshop.mIdx || 0];
  initAudio();
  playEngineRev();
  setTimeout(() => { fade.style.pointerEvents = 'auto'; fade.style.opacity = 1; }, 350);
  setTimeout(() => {
    // the loadout for this mission: the starter 80cc, one forward 9mm gun and the chosen jacket (none of it is saved)
    const L = MISSION_LOADOUT;
    for (const k in bikeChecks) bikeChecks[k].checked = k === 'b80';
    player.bike = BIKES.b80;
    setBikeDefaultGear('b80');
    resetMissionGuns();
    setJacketColor(player, L.jacket); document.getElementById('bs-jacket').value = L.jacket;
    setJacketLogo(player, L.logo); document.getElementById('bs-logo').value = L.logo;
    aiSlider.value = 0; aiSlider.dispatchEvent(new Event('input'));
    workshop.starting = false;
    startMission(m);
    setBikeColor(player.model, L.bikeColor);
    setTimeout(() => { fade.style.opacity = 0; fade.style.pointerEvents = 'none'; fileMusic.hush = false; }, 150);
    setTimeout(missionBriefing, 900);
  }, 1000);
}

// The wide shadow map is only redrawn now and then, so anything that moves must stay out of it (a bike would leave a ghost shadow where it
// used to be). On the frames where it is redrawn, it is drawn on its own with every rider taken out of the casters; the close map is then
// drawn as usual in the main render, so a rider's own shadow never skips a frame.
let farPassRT = null;
function renderMainScene() {
  if (farLight.shadow.needsUpdate) {
    const hidden = [];
    for (const r of [player, ...aiRiders]) if (r.model && r.model.group) r.model.group.traverse(o => { if (o.isMesh && o.castShadow) { o.castShadow = false; hidden.push(o); } });
    dirLight.shadow.autoUpdate = false;                       // only the wide map is drawn in this throwaway 1-pixel render
    if (!farPassRT) farPassRT = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(farPassRT); renderer.render(scene, camera); renderer.setRenderTarget(null);
    dirLight.shadow.autoUpdate = true;
    for (const o of hidden) o.castShadow = true;
  }
  renderer.render(scene, camera);
}
function animate(now = performance.now()) {
  requestAnimationFrame(animate);

  // Fixed-timestep physics: run as many 60 Hz steps as real time requires
  const realSeconds = (now - lastTime) / 1000;
  const frameTime = Math.min(MAX_FRAME_TIME, realSeconds);
  lastTime = now;
  frameBody(frameTime, realSeconds, now, true);
}
// Everything one frame does. `draw` is false when the bot interface (below) advances the game without drawing it.
function frameBody(frameTime, realSeconds, now, draw) {
  if (game.paused) accumulator = 0;     // frozen: no time builds up, so there is no catch-up burst on resume
  else { accumulator += frameTime; advanceSky(frameTime); }
  if (game.quit && game.paused) { sky.clock += frameTime; if (!game.workshop) (CAMP.titleCamera || updateTitleCamera)(now); }    // the title: clouds drift and the camera roams
  updateFpsMeter(realSeconds);
  pollPad(); padMenuTick(frameTime);

  while (accumulator >= FIXED_STEP) {
    stepSimulation();
    accumulator -= FIXED_STEP;
  }

  if (CAMP.frame) CAMP.frame(frameTime, now);
  updateHud(hudInfo.forwardSpeed, hudInfo.gas);
  updateAiSound();
  updateBikeLights();
  updateWeaponVisuals(frameTime);
  updateFileMusic(frameTime);
  const cruiseShown = player.cruise ? 'block' : 'none';
  if (cruiseEl.style.display !== cruiseShown) cruiseEl.style.display = cruiseShown;
  const gunText = (player.gunOn[0] && player.gunOn[1]) ? (player.gunLink ? 'GUNS LINKED' : 'GUNS SPLIT') : '';
  if (gunIndEl.textContent !== gunText) gunIndEl.textContent = gunText;
  updateTerrain(player.state.pos.x, player.state.pos.z);
  updateGroundDetail(player.state.pos.x, player.state.pos.z);
  trailPool.update(simTime);
  if (sky.dirty) applySky();          // also while paused, so the Options time slider shows its effect at once
  skyUniforms.uTime.value = sky.clock; AURA_T.value = sky.clock;
  updateSkyForCamera();
  updateHillShadow();
  updateEnvMap();
  const clockStr = clockText(sky.dayT);
  if (clockEl.textContent !== clockStr) { clockEl.textContent = clockStr; if (game.page === 'settings') syncTimeControls(); }
  updateCrosshair();
  updateTouchControls();
  if (draw) { if (game.workshop) renderWorkshop(now); else { renderMainScene(); drawMirror(now); } }
}


/* ============================================================================
   BOT INTERFACE (only when the page is opened with ?bot=1): lets a script drive the game for testing.
   window.bot.help() lists everything. Nothing here exists in normal play.
   ========================================================================== */
// The bot autopilot: bot.auto(mode, opts) steers the player the way a test script would, one fixed step at a time (modes: goto, path, ramp, approach, hold; opts.upright keeps the bike level in the air)
function botAutoControls() {
  const A = BOT.auto, s = player.state, p = s.pos, sp = Math.hypot(s.vel.x, s.vel.z);
  const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const want = A.speed != null ? A.speed : 25;
  let tx = null, tz = null, stop = A.stop != null ? A.stop : 8, yawWant = null, fire = false, brakeNow = false;
  if (A.mode === 'goto') { tx = A.x; tz = A.z; }
  else if (A.mode === 'path') {
    const pts = A.points, reach = A.reach || 12;
    while (A.i < pts.length - 1 && Math.hypot(pts[A.i][0] - p.x, pts[A.i][1] - p.z) < reach) A.i++;
    tx = pts[A.i][0]; tz = pts[A.i][1]; if (A.i === pts.length - 1) stop = A.stop != null ? A.stop : reach;
  } else if (A.mode === 'approach') {
    let best = null, bd = 1e18;
    for (const r of aiRiders) { if (r.dead || r.health <= 0 || (A.target === 'boss' ? !(r.ai && r.ai.boss) : A.target === 'hostile' ? !(r.ai && r.ai.hostile) : false)) continue; const d = Math.hypot(r.state.pos.x - p.x, r.state.pos.z - p.z); if (d < bd) { bd = d; best = r; } }
    if (best) { tx = best.state.pos.x; tz = best.state.pos.z; stop = A.stop != null ? A.stop : 18; A.lastTarget = { x: tx, z: tz }; if (A.fire && bd < (A.range || 60)) fire = true; }
  } else if (A.mode === 'ramp') {
    const dx = p.x - GT.cx, dz = p.z - GT.cz, rho = Math.max(1, Math.hypot(dx, dz)), ph = Math.atan2(dz, dx);
    const k = (rho - 515) / 12, ex = Math.sin(ph) - k * dx / rho, ez = -Math.cos(ph) - k * dz / rho;       // along the ramp, pulled back toward its middle (515 from the trunk)
    yawWant = Math.atan2(ex, ez);
    if (p.y - GT.y0 >= (A.height != null ? A.height : GT.exits[2].yb) || player.glider.on) { A.done = true; }
  }
  if (tx != null) {
    const d = Math.hypot(tx - p.x, tz - p.z); yawWant = Math.atan2(tx - p.x, tz - p.z);
    if (d < stop) { A.done = true; brakeNow = true; }
  }
  let steer = 0;
  if (yawWant != null) steer = clamp(wrap(yawWant - s.yaw) * 3, -1, 1);
  const done = !!A.done && A.mode !== 'ramp';
  const c = { steer, gas: !done && sp < want, brake: brakeNow && sp > 1 || sp > want * 1.3 + 2 || A.mode === 'hold', gasAmt: clamp((want - sp) / 6, 0, 1), fire };
  if (A.mode === 'hold') { c.gas = false; c.steer = 0; }
  if (A.done && A.mode === 'ramp') { c.gas = true; c.gasAmt = 1; }
  if (A.done && !A.logged) { A.logged = true; botEvent('auto', A.mode + ' finished at ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + ',' + p.z.toFixed(0)); }
  if (A.upright && !s.grounded) {                                       // in the air: bring the nose to the slope under the bike
    const n = getTerrainNormal(p.x, p.z), slope = Math.atan2(n.x * Math.sin(s.yaw) + n.z * Math.cos(s.yaw), n.y), err = s.pitch - slope;
    c.pitchUp = err > 0.12; c.pitchDown = err < -0.12;
  }
  return c;
}
function botControls() {
  const c = BOT.auto ? botAutoControls() : BOT.controls, g = c.gas ? 1 : 0, b = c.brake ? 1 : 0;
  return { gas: !!c.gas, brake: !!c.brake, gasAmt: c.gasAmt != null ? c.gasAmt : g, brakeAmt: c.brakeAmt != null ? c.brakeAmt : b, kGas: g, kBrake: b, rearBrake: c.rearBrake || 0,
    steer: clamp(c.steer || 0, -1, 1), bodyLean: c.bodyLean || 0, glideTilt: c.glideTilt || 0, analog: true, pitchUp: !!c.pitchUp, pitchDown: !!c.pitchDown,
    jet: c.jet || 0, fire: !!c.fire, gun1: !!c.gun1, gun2: !!c.gun2, gun3: !!c.gun3 };
}
if (/[?&]bot=1/.test(location.search) || window.__BOT) {
  BOT.on = true;
  const r2 = v => Math.round(v * 100) / 100;
  const botState = () => {
    const s = player.state, p = s.pos, ground = getTerrainHeight(p.x, p.z);
    const out = {
      time: r2(simTime), dayT: r2(sky.dayT), level: currentLevel.id, paused: !!game.paused,
      mission: game.mission ? { id: game.mission.m.id || MISSIONS.indexOf(game.mission.m), done: !!game.mission.done, failed: !!game.missionFailed } : null,
      player: { x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(s.yaw), pitch: r2(s.pitch), roll: r2(s.roll), vx: r2(s.vel.x), vy: r2(s.vel.y), vz: r2(s.vel.z), speed: r2(Math.hypot(s.vel.x, s.vel.z)), forwardSpeed: r2(hudInfo.forwardSpeed),
        gear: s.gear, rpm: Math.round(s.rpm || 0), grounded: !!s.grounded, heightAboveGround: r2(p.y - ground), gliding: !!player.glider.on, health: Math.round(player.health), dead: !!player.dead, crashed: !!s.crashed, bail: !!player.bail },
      enemies: aiRiders.filter(r => !r.dead && r.health > 0).map(r => { const q = r.state.pos; return { x: r2(q.x), y: r2(q.y), z: r2(q.z), dist: r2(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)), health: Math.round(r.health), hostile: !!(r.ai && r.ai.hostile), boss: !!(r.ai && r.ai.boss) }; }).sort((a, b) => a.dist - b.dist).slice(0, 8)
    };
    out.auto = BOT.auto ? { mode: BOT.auto.mode, done: !!BOT.auto.done } : null; out.events = BOT.log.length;
    if (WAREHOUSE.active) {
      const dx = p.x - GT.cx, dz = p.z - GT.cz, rho = Math.hypot(dx, dz);
      const ys = rho >= GT.R && rho <= GT.R + GT.Wr ? giantRampY(Math.atan2(dz, dx), p.y + 2, rho) : -1e9;
      out.giantTree = { distFromTrunk: r2(rho), onRamp: ys > -1e8 && Math.abs(p.y - ys) < 3, climbed: r2(Math.max(0, p.y - GT.y0)), top: r2(GT.exits[2].yb), exitHeights: GT.exits.map(e => r2(e.yb)) };
    }
    return out;
  };
  const places = {
    spawn: () => null,
    treeBase: () => { const ph = Math.PI / 2 + 0.15; return { x: GT.cx + 515 * Math.cos(ph), z: GT.cz + 515 * Math.sin(ph), yaw: Math.atan2(Math.sin(ph), -Math.cos(ph)) }; },
    treeLanding1: () => treeLanding(0), treeLanding2: () => treeLanding(1), treeLanding3: () => treeLanding(2),
  };
  function treeLanding(i) { const e = GT.exits[i], ca = Math.cos(e.phi), sa = Math.sin(e.phi); return { x: GT.cx + ca * 515, z: GT.cz + sa * 515, y: GT.y0 + e.yb + 1.3, yaw: Math.atan2(ca, sa) }; }
  // Screen-space readouts: bot.shot({labels:true}) draws names, distances and heights onto the picture (the objects the bot cares about)
  const botLabels = () => {
    const L = [], p = player.state.pos, d3 = (x, y, z) => Math.round(Math.hypot(x - p.x, y - p.y, z - p.z));
    for (const r of aiRiders) { if (r.dead || r.health <= 0) continue; const q = r.state.pos, d = d3(q.x, q.y, q.z); if (d > 900) continue; L.push({ x: q.x, y: q.y + 3, z: q.z, text: (r.ai && r.ai.boss ? 'BOSS' : r.ai && r.ai.hostile ? 'clan' : 'rider') + ' ' + d + 'm hp' + Math.round(r.health), col: r.ai && r.ai.hostile ? '#ff5a5a' : '#6dff8a' }); }
    for (const [W, nm] of [[WAREHOUSE, 'warehouse 1'], [WAREHOUSE2, 'warehouse 2']]) { if (!WAREHOUSE.active) break; L.push({ x: W.x, y: (W.floorY || 0) + 14, z: W.z, text: nm + ' ' + d3(W.x, W.floorY || 0, W.z) + 'm', col: '#ffd24a' }); }
    if (WAREHOUSE.active) { GT.exits.forEach((e, i) => L.push({ x: GT.cx + Math.cos(e.phi) * 515, y: GT.y0 + e.yb + 6, z: GT.cz + Math.sin(e.phi) * 515, text: 'tree exit ' + (i + 1) + ' (' + Math.round(e.yb) + ' up) ' + d3(GT.cx + Math.cos(e.phi) * 515, GT.y0 + e.yb, GT.cz + Math.sin(e.phi) * 515) + 'm', col: '#7ad1ff' })); L.push({ x: GT.cx, y: GT.y0 + 40, z: GT.cz, text: 'Giant Tree ' + d3(GT.cx, GT.y0, GT.cz) + 'm', col: '#7ad1ff' }); }
    const A = BOT.auto; if (A) { const tg = A.mode === 'goto' ? A : A.mode === 'path' ? { x: A.points[A.i][0], z: A.points[A.i][1] } : A.lastTarget; if (tg) L.push({ x: tg.x, y: getTerrainHeight(tg.x, tg.z) + 3, z: tg.z, text: 'autopilot target ' + Math.round(Math.hypot(tg.x - p.x, tg.z - p.z)) + 'm', col: '#ff9cf0' }); }
    const s = player.state; L.push({ x: p.x, y: p.y + 4, z: p.z, text: 'YOU ' + Math.round(Math.hypot(s.vel.x, s.vel.z)) + ' u/s  g' + s.gear + '  y ' + Math.round(p.y) + (player.glider.on ? '  gliding' : ''), col: '#ffffff' });
    return L;
  };
  const paintLabels = (ctx, w, h) => {
    ctx.font = '600 ' + Math.max(11, Math.round(h / 45)) + 'px Calibri, Arial, sans-serif'; ctx.textBaseline = 'middle';
    const v = new THREE.Vector3();
    for (const o of botLabels()) {
      v.set(o.x, o.y, o.z).project(camera); if (v.z > 1 || v.z < -1) continue;
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h; if (x < -50 || x > w + 50 || y < -20 || y > h + 20) continue;
      const tw = ctx.measureText(o.text).width + 10, th = Math.round(h / 38);
      ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.fillRect(x - tw / 2, y - th / 2, tw, th);
      ctx.strokeStyle = o.col; ctx.lineWidth = 1.5; ctx.strokeRect(x - tw / 2, y - th / 2, tw, th);
      ctx.fillStyle = o.col; ctx.textAlign = 'center'; ctx.fillText(o.text, x, y + 1);
      ctx.beginPath(); ctx.arc(x, y + th / 2 + 4, 2.5, 0, 6.3); ctx.fill();
    }
  };
  const times = { dawn: 0.27, morning: 0.38, noon: 0.5, afternoon: 0.62, sunset: 0.74, dusk: 0.78, night: 0.95, midnight: 0.0 };
  window.bot = {
    help: () => 'bot.auto(mode,opts) | bot.events(clear) | bot.shot({labels:true}) | bot.state() | bot.act({gas,brake,steer,pitchUp,pitchDown,fire,gun1,gun2,gun3,bodyLean,glideTilt}) (act(null) releases) | bot.step(n) runs n fixed steps without drawing | ' +
      'bot.shot({w,h,pos:[x,y,z],look:[x,y,z],fov}) -> PNG data URL | bot.setup({level,mission,bike,time,freezeTime,place,x,z,y,yaw,speed,glider,guns,god}) | places: ' + Object.keys(places).join(', '),
    state: botState,
    act: c => { BOT.auto = null; BOT.controls = c ? Object.assign({}, c) : null; return !!BOT.controls; },
    // autopilot: auto('goto',{x,z,speed,stop}) | auto('path',{points:[[x,z],...],speed}) | auto('ramp',{speed,height}) | auto('approach',{target:'boss'|'hostile'|'any',fire,range,stop,speed}) | auto('hold') | auto(null) stops. Add upright:true to keep the nose level in the air.
    auto: (mode, o = {}) => { BOT.controls = null; BOT.auto = mode ? Object.assign({ mode, i: 0 }, o) : null; return BOT.auto ? { mode, ok: true } : { ok: true, mode: null }; },
    // event log: bot.events() returns every line since the last clear (deaths, bails, stuck riders, glider, mission events, narrator, hits); bot.events(true) also clears it
    events: (clear) => { const l = BOT.log.slice(); if (clear) BOT.log.length = 0; return l; },
    step: (n = 1) => { n = Math.max(1, Math.floor(n)); for (let i = 0; i < n; i++) stepSimulation(); if (!game.paused) advanceSky(n * FIXED_STEP); frameBody(0, 0, performance.now(), false); return botState(); },
    shot: (o = {}) => {
      const c = renderer.domElement, keep = { fov: camera.fov, near: camera.near, w: c.width, h: c.height };
      if (o.w && o.h) { renderer.setSize(o.w, o.h, false); camera.aspect = o.w / o.h; }
      if (o.pos) { camera.position.set(...o.pos); camera.lookAt(...(o.look || [o.pos[0], o.pos[1], o.pos[2] + 1])); }
      if (o.fov) camera.fov = o.fov; camera.updateProjectionMatrix();
      frameBody(0, 0, performance.now(), true);
      let url;
      if (o.labels) { const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height; const cx = cv.getContext('2d'); cx.drawImage(c, 0, 0); paintLabels(cx, cv.width, cv.height); url = cv.toDataURL('image/png'); }
      else url = c.toDataURL('image/png');
      if (o.w && o.h) { renderer.setSize(keep.w, keep.h, false); camera.aspect = keep.w / keep.h; }
      camera.fov = keep.fov; camera.near = keep.near; camera.updateProjectionMatrix();
      return url;
    },
    setup: (o = {}) => {
      BOT.controls = null; BOT.auto = null; BOT.god = !!o.god;
      if (o.mission != null) { const m = MISSIONS[o.mission]; if (m) { const L = MISSION_LOADOUT; for (const k in bikeChecks) bikeChecks[k].checked = k === 'b80'; player.bike = BIKES.b80; setBikeDefaultGear('b80'); game.paused = false; startMission(m); } }
      else {
        const lv = o.level ? LEVELS.find(l => l.id === o.level) : null;
        if (o.bike && BIKES[o.bike]) { for (const k in bikeChecks) bikeChecks[k].checked = k === o.bike; player.bike = BIKES[o.bike]; setBikeDefaultGear(o.bike); }
        if (o.guns) { player.gunOn = o.guns.slice(); [gun1Check, gun2Check, gun3Check].forEach((c, i) => { c.checked = !!o.guns[i]; }); }
        playLevel(lv || currentLevel, true);
      }
      if (o.time != null) { sky.dayT = typeof o.time === 'string' ? (times[o.time] != null ? times[o.time] : 0.5) : o.time; sky.dirty = true; applySky(); }
      if (o.freezeTime) sky.dayMinutes = 1e6;
      const pl = o.place && places[o.place] ? places[o.place]() : null, x = o.x != null ? o.x : pl && pl.x, z = o.z != null ? o.z : pl && pl.z;
      if (x != null && z != null) {
        const yaw = o.yaw != null ? o.yaw : pl && pl.yaw != null ? pl.yaw : 0;
        placeRider(player, x, z, yaw);
        player.state.pos.y = o.y != null ? o.y : pl && pl.y != null ? pl.y : getTerrainHeight(x, z) + 1.3;
      }
      if (o.speed) { const s = player.state; s.vel.x = Math.sin(s.yaw) * o.speed; s.vel.z = Math.cos(s.yaw) * o.speed; }
      if (o.glider != null && !!player.glider.on !== !!o.glider) toggleGlider(player);
      game.paused = false;
      return botState();
    }
  };
}
game.quit = true;                  // the game opens on the title screen
setPaused(true);
animate();
// Fade in from black once the title screen has drawn a couple of frames, so no bare blue canvas shows while loading
(() => { const el = document.getElementById('boot-fade'); if (!el) return; let n = 0; const go = () => { if (++n < 3) return requestAnimationFrame(go); el.style.opacity = '0'; setTimeout(() => el.remove(), 800); }; requestAnimationFrame(go); })();
