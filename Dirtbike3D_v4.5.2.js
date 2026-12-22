// MOTO HUNTER - 3D Dirtbike Hills | Dirtbike3D_v4.5.2.js | Version 4.5.2 | Built 2026-12-22 16:00 EST (America/New_York) | Author: James Bjarne Kilgus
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

// The two bikes. Everything that differs between them lives here: power, gearbox, suspension travel, wheel size and engine sound.
// (powerScale multiplies the power slider; travelScale scales how far the suspension can compress while keeping the same
// force at full compression, so it is shorter and stiffer, not just bottoming out; sound.sub = the second, deeper pulse.)
const BIKES = {
  b125: {
    id: 'b125', name: '125cc 2-Stroke',
    powerScale: 1, gears: 6, gearMph: [0, 22, 34, 47, 60, 74, 88],
    wheelRadius: 0.55, restLength: 0.65, travelScale: 1, tachMax: 9,
    susp: { travel: 0.55, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.1, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },       // tachMax: the dial's top number (thousands of rpm)
    sound: { sub: 1, pitch: 1, bright: 1, lowCut: 20, level: 1 }, light: { spot: 0xfff0d8, lens: 0xfff2cc, beam: [1.0, 0.93, 0.78] },     // two pulses per cycle, deep
  },
  b80: {
    id: 'b80', name: '80cc 4-Stroke',
    powerScale: 0.32, gears: 3, gearMph: [0, 24, 50, 88],
    wheelRadius: 0.49, restLength: 0.372, travelScale: 0.5, tachMax: 7,
    susp: { travel: 0.30, front: { share: 0.46, lr0: 1.0, lr1: 1.0, sag: 0.30, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 }, rear: { share: 0.54, lr0: 3.0, lr1: 2.5, sag: 0.33, zc: 0.45, zr: 2.2, qc: 0.5, qr: 4 } },   // the limiter is at 7,000           // wheels about 3 inches smaller, half the suspension travel
    sound: { sub: 0, pitch: 1.35, bright: 1.25, lowCut: 140, level: 0.8 }, light: { spot: 0xffd23a, lens: 0xffc82a, beam: [1.0, 0.8, 0.25] },   // a clearly yellow lamp   // a single pulse, higher and thinner
  },
};
const BIKE_LIST = [BIKES.b125, BIKES.b80];
const AUTO_UPSHIFT_RPM = 8000;      // just past the power peak (about 7,850 rpm)
const AUTO_DOWNSHIFT_RPM = 3400;
const AUTO_SHIFT_COOLDOWN = 18;    // physics steps
const MANUAL_SHIFT_COOLDOWN = 45;  // physics steps

// --- Physics
const BOT = { on: false, controls: null, god: false, auto: null, log: [] };
function botEvent(type, msg) { if (!BOT.on) return; BOT.log.push({ t: Math.round(simTime * 100) / 100, type, msg }); if (BOT.log.length > 3000) BOT.log.shift(); }   // the bot's event log (does nothing in normal play)   // the test interface, see the BOT INTERFACE section near the end
const GAME_VERSION = '4.5.2';        // shown on the title screen (see the version rule at the top of this file)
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
  trailFadeCell: 10,  // dirt-trail color fades once cells are wider than the ~10 unit trail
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
  if (sky.cycle) {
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
function hash2D(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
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
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (hash2D(i * 3.7 + 11, j * 5.3 + 2) > 0.55) continue;
        const px = (i + 0.15 + 0.7 * hash2D(i + 31, j + 7)) * cell;
        const pz = (j + 0.15 + 0.7 * hash2D(i + 5, j + 91)) * cell;
        if (pz < 4000) continue;
        const Dc = Math.min(1, Math.max(0, (pz - cfg.gentleUntilZ) / (cfg.fullDifficultyZ - cfg.gentleUntilZ)));
        const hh = (0.35 + 0.65 * hash2D(i + 77, j + 13)) * (200 + 1700 * Dc * Dc);
        addPeak(px, pz, hh, hh * 7, i * 1.3 + j * 0.7);
      }
    }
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
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let k = ci - 1; k <= ci + 1; k++) {
        if (hash2D(k * 2.9 + 5, j * 4.1 + 13) > 0.42) continue;
        const bx = (k + 0.2 + 0.6 * hash2D(k + 3, j + 71)) * cell, bz = (j + 0.2 + 0.6 * hash2D(k + 47, j + 9)) * cell;
        const rad = cell * (0.22 + 0.2 * hash2D(k + 19, j + 53));
        const ex = (wx - bx) / (rad * (1 + 0.8 * hash2D(k + 2, j + 8))), ez = (wz - bz) / rad;   // stretched into a fin
        const u = Math.sqrt(ex * ex + ez * ez) * (0.65 + 0.7 * smoothNoise(wx / (rad * 0.6) + k * 7.1, wz / (rad * 0.6) + j * 3.3));   // ragged outline
        if (u >= 1) continue;
        base += cfg.butteHeight * (0.5 + hash2D(k + 61, j + 29)) * smoothstep01((1 - u) / 0.25) * mw;
      }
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

// ---- Campaign world data that the terrain needs from the start (the rest of the campaign is in its own section near the end)
const CAMP_OBS = [];        // solid props: { r, x, z, y0, y1 } round or { x0, x1, z0, z1, y0, y1 } boxes, like ROAD_OBS
let CAMP_OBS_VER = 0;       // bumped whenever CAMP_OBS changes, so the AI's obstacle grid is rebuilt
const CAMP_DECKS = [];      // rideable surfaces: { x0, x1, z0, z1, y(x, z) } (bridge decks, platforms)
const CAMP_HAZ = [];        // oil slicks: { x, z, r, until }
const CAMP_TARGETS = [];    // things with health that bullets can hit (see the campaign section)
// Flat pads pressed into a level's ground for the buildings on it: { x, z, r (flat radius), blend, y (height, filled in), color }
const LEVEL_PADS = {
  wavy: [
    { x: 260, z: 820, r: 150, blend: 120, color: 'dirt', name: 'town' },            // Saltwell: the co-op town
    { x: -1450, z: 1750, r: 95, blend: 90, color: 'asphalt', name: 'gas' },         // the old gas station on the flats
    { x: 1900, z: -350, r: 140, blend: 110, color: 'asphalt', name: 'drivein' },    // the drive-in theater
  ],
};
function padHeight(baseFn, pads, x, z) {
  const h = baseFn(x, z);
  if (!pads) return h;
  let out = h;
  for (const pd of pads) {
    const d = Math.hypot(x - pd.x, z - pd.z); if (d > pd.r + pd.blend) continue;
    if (pd.y === undefined) pd.y = baseFn(pd.x, pd.z);
    const k = d <= pd.r ? 1 : 1 - smoothstep01((d - pd.r) / pd.blend);
    out = out + (pd.y - out) * k;
  }
  return out;
}
function wavyHillsWithTown(x, z) { return wavyHillsCampaign(x, z); }
// Big Hills: the very top of the giant mountain is cut down into a flat plateau (the clan's lookout, later its fortress)
let SUMMIT_PAD = null;
function bigHillsCampaign(x, z) {
  if (z < 50000) return bigHillsWithWarehouse(x, z);
  if (!SUMMIT_PAD) { const S = findSummit(); SUMMIT_PAD = [{ x: S.x, z: S.z, r: 150, blend: 600, y: bigHillsWithWarehouse(S.x, S.z) - 120 }]; }
  return padHeight(bigHillsWithWarehouse, SUMMIT_PAD, x, z);
}
const TERRAIN_PALETTES = {};          // filled in under 5c: extra ground palettes for the new levels (red rock, snow)

// ---- Levels: each has its own height function and colors; everything else (physics, AI, sky) is shared
const LEVELS = [
  {
    id: 'wavy', name: 'Wavy Hills', height: wavyHillsWithTown,
    blurb: 'Rolling hills and the odd mountain',
    palette: { grassFrom: -20, grassRange: 55, trailMaxH: 110, rockStart: 85, rockRange: 75, snowStart: 185, snowRange: 85 },
    spawn: { x: 0, z: 0, yaw: 0 },
    preview: { cx: 0, cz: 400, w: 3200, h: 2400, relief: 5 },
    cloudHeight: 600,
  },
  {
    id: 'big', name: 'Big Hills', height: bigHillsCampaign,
    blurb: 'Gentle plains that grow into giant mountains',
    fogDensity: 0.00004,
    palette: { grassFrom: -60, grassRange: 300, trailMaxH: 130, rockStart: 560, rockRange: 420, snowStart: 1150, snowRange: 550 },
    spawn: { x: 0, z: 0, yaw: 0 },
    preview: { cx: 0, cz: 33000, w: 92000, h: 69000, relief: 2.2 },
    cloudHeight: 2600,          // the cloud layer sits high, so the long climb takes you up through it
  },
  {
    id: 'quarry', name: 'Red Quarry', height: quarryHeight,
    blurb: 'An open-pit quarry cut into red rock',
    fogDensity: 0.00009,
    palette: { grassFrom: -60, grassRange: 160, trailMaxH: -1e9, rockStart: -40, rockRange: 120, snowStart: 1e9, snowRange: 1, colors: 'quarry' },
    spawn: { x: 0, z: -1150, yaw: 0 },
    preview: { cx: 0, cz: 0, w: 3400, h: 2550, relief: 4 },
    cloudHeight: 900,
  },
  {
    id: 'pass', name: 'Snowline Pass', height: passHeight,
    blurb: 'A snowy road over the high pass',
    fogDensity: 0.00011,
    palette: { grassFrom: 0, grassRange: 400, trailMaxH: -1e9, rockStart: 1e9, rockRange: 1, snowStart: -1e9, snowRange: 60, colors: 'snow' },
    grip: { staticMu: 0.5, kineticMu: 0.3, slick: true },
    spawn: { x: 0, z: -2300, yaw: 0 },
    preview: { cx: 0, cz: 0, w: 5200, h: 3900, relief: 2.5 },
    cloudHeight: 1400,
  },
];
let currentLevel = LEVELS[1];

// The rider currently being stepped (its height): lets the roof and ramp count as ground for it, only when it is above them
let groundRefY = -1e9;
function getTerrainHeight(x, z) {
  const h = currentLevel.height(x, z);
  if (groundRefY > -1e8 && WAREHOUSE.active) { const w = warehouseSurface(x, z, groundRefY); if (w > h) return w; const t = giantSurface(x, z, groundRefY); if (t > h) return t; }
  if (groundRefY > -1e8 && CAMP_DECKS.length) { const d = campDeckSurface(x, z, groundRefY); if (d > h) return d; }      // bridges and platforms the campaign puts up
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
  if (CAMP_HAZ.length) { const hz = campHazardGrip(x, z); if (hz) return hz; }      // oil slicks dropped in a mission
  if (currentLevel.grip) return currentLevel.grip;                                 // snow: the whole level is slick
  if (getTrailValue(x, z) < TRAIL_THRESHOLD) {
    return { staticMu: 0.95, kineticMu: 0.62, slick: false }; // Packed dirt trail (higher bite)
  }
  return { staticMu: 0.72, kineticMu: 0.42, slick: false };   // Grass. `slick: true` (ice, mud, wet...) is the only way tyres may slide sideways
}

// ---- 5c. Terrain coloring -------------------------------------------------

const tempColor = new THREE.Color();


// Breaks up the all-white peaks with soft cool blue-gray mottling so the shape of the mountain reads.
const _snowBlue = new THREE.Color(0x8196ac);
function shadeSnow(x, z) {
  const n1 = smoothNoise(x * 0.004, z * 0.004), n2 = smoothNoise(x * 0.015 + 40, z * 0.015 - 17), n3 = smoothNoise(x * 0.06 - 9, z * 0.06 + 23);
  tempColor.lerp(_snowBlue, Math.min(1, 0.25 + n1 * 0.45 + n2 * 0.35 + n3 * 0.15));
}

// Returns a shared temp color for the given world position and terrain height.
// trailScale (0..1) fades the dirt trail on coarse grids, where the trail is narrower than a cell.
function getTerrainColor(height, x, z, trailScale = 1, palette = currentLevel.palette) {
  const p = palette, c = p.colors ? TERRAIN_PALETTES[p.colors] : TERRAIN_COLORS;
  tempColor.copy(c.grassLow).lerp(c.grassHigh, Math.min(1, Math.max(0, (height - p.grassFrom) / p.grassRange)));
  if (getTrailValue(x, z) < TRAIL_THRESHOLD && height < p.trailMaxH) tempColor.lerp(c.dirt, 0.75 * trailScale);
  if (height > p.rockStart) tempColor.lerp(c.rock, Math.min(1, (height - p.rockStart) / p.rockRange));
  if (height > p.snowStart) {
    tempColor.lerp(c.snow, Math.min(0.92, (height - p.snowStart) / p.snowRange));
    shadeSnow(x, z);
  }
  if (palette.colors === 'quarry') quarryShade(height, x, z);
  if (LEVEL_PADS[currentLevel.id] && palette === currentLevel.palette) campPadColor(x, z);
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
  const trailScale = Math.min(1, cfg.trailFadeCell / cell);
  const halfSize = half * cell;                 // world half-width of this grid
  const bandSize = halfSize * cfg.morphBand;    // width of the morph band / hidden-drop band

  // --- Geometry: x and z never change (the mesh itself moves); y, normals, colors are rewritten
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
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
  geo.setAttribute('position', positionAttr);
  geo.setAttribute('normal', normalAttr);
  geo.setAttribute('color', colorAttr);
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
          }
        }
      }
      raw.set(tmpRaw);
      colors.set(tmpColor);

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
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nuniform sampler2D uDetailTex;\nuniform float uDetailStrength;\nuniform float uGrit;\nuniform vec2 uShadowDir;\nuniform float uShadowAmt;\n' + HILL_GLSL + GRIT_GLSL + CLOUD_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float fwp = length(fwidth(vDetailPos.xz));
      gHillShade = hillShadow(vDetailPos);
      {
        vec2 wp = vDetailPos.xz;
        float dCam = distance(wp, cameraPosition.xz);
        vec3 base = diffuseColor.rgb;
        float lum = dot(base, vec3(0.299, 0.587, 0.114));
        float grassy = smoothstep(0.015, 0.10, base.g - max(base.r, base.b));     // only green ground gets grass-type detail
        float notSnow = 1.0 - smoothstep(0.62, 0.85, lum);
        float farFade = 1.0 - smoothstep(600.0, 3000.0, dCam);

        // Big patches (hundreds of units across)
        vec4 lo  = texture2D(uDetailTex, wp / 380.0);
        vec4 lo2 = texture2D(uDetailTex, wp / 141.0 + vec2(0.37, 0.61));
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
      }
      if (uGrit > 0.5) diffuseColor.rgb *= 1.0 + (gritHeight(vDetailPos.xz, fwp) - 0.5) * 0.3 * (1.0 - smoothstep(60.0, 260.0, distance(vDetailPos.xz, cameraPosition.xz)));   // darker in the pits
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
      if (uGrit > 0.5) {
        float gFwp = length(fwidth(vDetailPos.xz));
        float gFade = 1.0 - smoothstep(60.0, 260.0, distance(vDetailPos.xz, cameraPosition.xz));
        if (gFade > 0.0) {
          // bump mapping from screen-space slopes of a little height field (small stones, clods, grass tufts)
          float gh = gritHeight(vDetailPos.xz, gFwp) * 0.4 * gFade;
          vec3 sp = -vViewPosition;
          vec3 sx = dFdx(sp), sy = dFdy(sp);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(gh) * r1 + dFdy(gh) * r2);
          vec3 gn = abs(det) * normal - grad;
          if (dot(gn, gn) > 1e-14 && dot(gn, normal) > 0.0) normal = normalize(gn);   // never let a degenerate edge pixel turn black
        }
      }`);
  };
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
  addDebrisFade(rockMat, fade);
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
    const h = getDrawnTerrainHeight(px, pz);
    const onTrail = getTrailValue(px, pz) < TRAIL_THRESHOLD * 1.75;
    const grassy = h > 185 ? 0 : h > 85 ? Math.max(0, 1 - (h - 85) / 80) : 1;     // grass thins out on rock and snow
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

function setGroundGrit(on) { groundDetail.grit.value = on ? 1 : 0; }
function setGroundDetail(on) {
  groundDetail.enabled = on;
  groundDetail.strength.value = on ? 1 : 0;
  debrisLayers.forEach(layer => layer.setVisible(on));
}

// Called every frame from the main loop
function updateGroundDetail(px, pz) {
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
  hostile: { name: 'Red tracer', color: [1.00, 0.12, 0.08], damage: 2 },   // the ambush riders: same punch as yours
  hostile9: { name: 'Red tracer (9mm)', color: [1.00, 0.12, 0.08], damage: 1, speed: 0.85, tracer: 1.9 },
  w762:  { id: 'w762', name: '7.62x39 Full-Auto', color: [1.00, 0.66, 0.14], damage: 2, speed: 1 },
  mm9:   { id: 'mm9',  name: '9mm Full-Auto', color: [1.00, 1.00, 1.00], damage: 1, speed: 0.85, tracer: 1.9 },   // white tracer, 85% of the rifle round's speed
};
CALIBERS.pistol = { id: 'pistol', name: '9mm Semi-Auto', color: [1.00, 1.00, 1.00], damage: 1, speed: 0.85, tracer: 1.9, semi: true, mag: 20, reserves: 5 };   // one shot per press; 20 rounds a magazine and 5 spare magazines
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
};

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

  const matBody = new THREE.MeshStandardMaterial({ color: palette.bike, roughness: 0.35 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: 0.7, roughness: 0.3, envMap: envRT.texture, envMapIntensity: 0.9 });
  const matKnob = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
  const matJersey = new THREE.MeshStandardMaterial({ color: palette.jersey, roughness: 0.7 });
  const matPants = new THREE.MeshStandardMaterial({ color: palette.pants, roughness: 0.8 });
  const matHelmet = new THREE.MeshStandardMaterial({ color: palette.helmet, roughness: 0.25 });
  const matVisor = new THREE.MeshStandardMaterial({ color: 0x4ecdc4 });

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
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.6 });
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
  const matAlu = new THREE.MeshStandardMaterial({ color: 0xb9bec7, metalness: 0.65, roughness: 0.35, envMap: envRT.texture, envMapIntensity: 0.9 });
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
  const matPipe = new THREE.MeshStandardMaterial({ color: 0x8d8f96, metalness: 0.75, roughness: 0.4, envMap: envRT.texture, envMapIntensity: 0.9 });
  const matCan = new THREE.MeshStandardMaterial({ color: 0xc4c7cf, metalness: 0.7, roughness: 0.3, envMap: envRT.texture, envMapIntensity: 0.9 });
  addTube(chassis, [0.21, 0.2, 0.42], [0.22, 0.36, -0.22], 0.032, 0.032, matPipe);        // header pipe
  addTube(chassis, [0.22, 0.36, -0.22], [0.25, 0.45, -0.45], 0.032, 0.05, matPipe);         // flares into the muffler
  addTube(chassis, [0.25, 0.45, -0.45], [0.265, 0.6, -1.31], 0.052, 0.074, matCan);         // muffler body
  addTube(chassis, [0.265, 0.6, -1.31], [0.267, 0.615, -1.37], 0.06, 0.06, matDark);       // dark outlet cap
  const exhaustTip = new THREE.Object3D(); exhaustTip.position.set(0.267, 0.62, -1.39); chassis.add(exhaustTip);

  // Front fork (position/rotation driven by steering + compression)
  const frontFork = new THREE.Group();                                      // two fork legs, one each side of the wheel, joined by a crown at the top
  [-1, 1].forEach(sd => { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.33, 8), matMetal); leg.position.set(sd * 0.17, 0.115, 0); leg.castShadow = true; frontFork.add(leg); });
  { const crown = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.09, 0.14), matMetal); crown.position.set(0, 0.76, 0); crown.castShadow = true; frontFork.add(crown); }
  chassis.add(frontFork);

  // --- Machine gun: a plain gray box bolted beside the right grip, with a small muzzle flash
  const matGun = new THREE.MeshStandardMaterial({ color: 0x6b6f75, roughness: 0.55, metalness: 0.4, envMap: envRT.texture, envMapIntensity: 0.9 });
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
  const wingRed = new THREE.MeshStandardMaterial({ color: 0xd62839, roughness: 0.7, side: THREE.DoubleSide });
  const wingWhite = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.7, side: THREE.DoubleSide });
  const wingTri = (a, b, c, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c]), 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };
  const W = (x, y, z) => [x, y, z - 0.55];   // wing points, relative to the grip
  glider.add(wingTri(W(0, 0.7, 1.6), W(-2.8, 0.15, -1.4), W(0, 0.45, -0.9), wingRed));
  glider.add(wingTri(W(0, 0.7, 1.6), W(0, 0.45, -0.9), W(2.8, 0.15, -1.4), wingRed));
  glider.add(wingTri(W(0, 0.72, 1.5), W(-0.3, 0.5, -0.8), W(0.3, 0.5, -0.8), wingWhite));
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
      varying vec3 vN; varying vec3 vV; varying float vAlong;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vAlong = clamp(position.z / uLength, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uIntensity;
      varying vec3 vN; varying vec3 vV; varying float vAlong;
      void main() {
        float f = abs(dot(normalize(vN), normalize(vV)));          // bright in the middle, soft at the edges
        float a = (0.3 + 0.7 * pow(f, 1.2)) * (1.0 - vAlong) * (1.0 - vAlong) * smoothstep(0.0, 0.05, vAlong) * uIntensity;
        gl_FragColor = vec4(uColor, a);
      }`
  });
  const beamGeo = new THREE.ConeGeometry(HEADLIGHT.beamRadius, HEADLIGHT.beamLength, 20, 1, true);
  beamGeo.translate(0, -HEADLIGHT.beamLength / 2, 0);   // apex at the lamp ...
  beamGeo.rotateX(-Math.PI / 2);                        // ... opening forward (+z)
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.rotation.x = 0.12;                               // aimed slightly down at the ground
  beam.renderOrder = 5;
  lamp.add(beam);

  return { group, chassis, frontWheel, rearWheel, frontFork, handlebar, rider, arms, patch: patchMesh, jerseyMat: matJersey, pantsMat: matPants, helmetMat: matHelmet, visorMat: matVisor, bodyMat: matBody, swingArms, exhaustTip, gunParts, flashes, flashMats, glider,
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
// healthy through the midrange (peak at 5,500) and tapering toward the redline.
const TORQUE_CURVE = [
  [1500, 0.66], [2500, 0.78], [3500, 0.90], [4500, 0.98], [5500, 1.00],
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

// Power is torque x rpm. It peaks later than torque does (around 8,000 rpm with this curve).
let enginePeakPower = 0;
for (let r = IDLE_RPM; r < REDLINE_RPM; r += 25) {
  enginePeakPower = Math.max(enginePeakPower, getEngineTorqueFactor(r) * r);
}
function getEnginePowerOutput(rpm) {
  return getEngineTorqueFactor(rpm) * rpm / enginePeakPower;   // 0..1
}

// How loud / aggressive the engine SOUNDS (not a physics curve): 0.50 at idle -> 1.00 at 7,000
// -> 0.87 at 9,000 -> 0 at the limiter.
function getEngineLoudnessFactor(rpm) {
  if (rpm >= REDLINE_RPM) return 0.0; // Rev limiter cut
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

  return {
    comp,   // the shared output stage (other riders' engines plug in here too)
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
      volume.gain.setTargetAtTime(level * cfg.engineLevel * snd.level, now, 0.03);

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
  if (!game.quit && ms && ms.m.camp) return campMusic(ms);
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
  if (MEDIA_VOLUME_FIXED && audio.ctx && location.protocol !== 'file:' && !el.gainNode) {      // (a page opened from disk can't feed Web Audio: it would go silent)
    try { const node = audio.ctx.createMediaElementSource(el); el.gainNode = audio.ctx.createGain(); node.connect(el.gainNode); el.gainNode.connect(audio.ctx.destination); } catch (e) {}
  }
  return el;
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
  el.preload = 'auto'; el.loop = loop;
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
  rider.health = rider.maxHealth || GUN.maxHealth; rider.dead = false; rider.gunCharge = [1, 1, 1]; rider.cruise = false; rider.glider.on = false; rider.gliderDeploy = 0; rider.ammo = []; rider.melee = { t: 0, total: 0, side: 0, hit: false }; rider.semiPrev = [false, false, false]; rider.semiRise = [false, false, false];   // a fresh bike is a healthy bike
  resetRiderTracks(rider); // a teleported bike must not draw a line from where it was
  const s = rider.state;
  syncBikeMeshes(rider, new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'), 0);
}

// ---- The player -----------------------------------------------------------

let camPos;   // smoothed chase-camera position
let camBase = null;   // where the bike was at the last camera update (the camera moves along with the bike, so speed never stretches the follow distance)
let camLook;  // smoothed chase-camera look target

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
  campClear();
  game.workshop = false;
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
  { id: 'lights', label: 'Headlight & tail light', def: 'KeyL' },
  { id: 'mute', label: 'Mute sound', def: 'KeyM' },
  { id: 'reset', label: 'Reset bike', def: 'KeyR' },
  { id: 'fire', label: 'Fire machine gun', def: 'Enter' },
  { id: 'gun1', label: 'Fire gun 1 (left)', def: 'Digit1' },
  { id: 'gun2', label: 'Fire gun 2 (right)', def: 'Digit2' },
  { id: 'gun3', label: 'Fire gun 3 (rear)', def: 'Digit3' },
  { id: 'gunLink', label: 'Link / unlink guns', def: 'KeyK' },
  { id: 'glider', label: 'Hang glider', def: 'Space' },
  { id: 'cruise', label: 'Cruise control (full throttle)', def: 'Backslash' },
  { id: 'healthbars', label: 'Enemy health bars', def: 'KeyH' },
  { id: 'view', label: 'First person view (switches between the two first person views)', def: 'KeyC' },
  { id: 'camDist', label: 'Chase camera (close / medium / far); re-centers a dragged camera', def: 'KeyV' },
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

// ---- Game controller (an Xbox 360 style pad on the browser's standard mapping)
// Triggers are analog (half a pull = half the throttle or brake); the left stick steers (side to side; under the glider up / down tilts the wing);
// the right stick moves the camera. Every button can be rebound in Options > Controls; the sticks and Start are fixed.
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L-Stick', 'R-Stick', 'D-Up', 'D-Down', 'D-Left', 'D-Right', 'Guide'];
const PAD_DEFAULT = { rearBrake: 0, nose: 1, fire: 2, wheelie: 3, meleeL: 4, meleeR: 5, brake: 6, gas: 7, healthbars: 8, glider: 10, behind: 11, lights: 12, engine: 13, view: 14, camDist: 15 };
const PAD_STICK_STEER = { left: 'L-Stick ←', right: 'L-Stick →' };     // fixed on the left stick
const PAD_RESERVED = 9;                                                            // Start always pauses
const padBindings = {}, padToAction = {};
function rebuildPadLookup() { for (const k in padToAction) delete padToAction[k]; for (const a of ACTIONS) if (padBindings[a.id] >= 0) padToAction[padBindings[a.id]] = a.id; }
function setDefaultPadBindings() { for (const a of ACTIONS) padBindings[a.id] = (a.id in PAD_DEFAULT) ? PAD_DEFAULT[a.id] : -1; rebuildPadLookup(); }
function savePadBindings() { saveSetting('padBindings', JSON.stringify(padBindings)); }
function loadPadBindings() {
  let saved = {};
  try { saved = JSON.parse(loadSetting('padBindings', '{}')) || {}; } catch (e) { saved = {}; }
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
const pad = { on: false, id: '', btn: new Array(17).fill(0), prev: new Array(17).fill(0), lx: 0, ly: 0, rx: 0, ry: 0 };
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
function pollPad() {
  let gp = null;
  try { const list = navigator.getGamepads ? navigator.getGamepads() : []; for (const g of list) if (g && g.connected && (!gp || (g.mapping === 'standard' && gp.mapping !== 'standard'))) gp = g; } catch (e) {}
  if (!gp) {
    if (pad.on) { pad.on = false; pad.btn.fill(0); pad.prev.fill(0); pad.lx = pad.ly = pad.rx = pad.ry = 0; if (game.page === 'controls') renderKeyRows(); }
    return;
  }
  if (!pad.on || pad.id !== gp.id) { pad.on = true; pad.id = gp.id; if (game.page === 'controls') renderKeyRows(); }
  for (let i = 0; i < 17; i++) {
    const b = gp.buttons[i];
    pad.prev[i] = pad.btn[i];
    let v = b ? Math.max(b.value || 0, b.pressed ? 1 : 0) : 0;
    if ((i === 6 || i === 7) && v < 0.05) v = 0;
    pad.btn[i] = v;
  }
  [pad.lx, pad.ly] = stickVec(gp.axes[0] || 0, gp.axes[1] || 0, 0.14);
  [pad.rx, pad.ry] = stickVec(gp.axes[2] || 0, gp.axes[3] || 0, 0.16);
  for (let i = 0; i < 17; i++) if (pad.btn[i] >= 0.5 && pad.prev[i] < 0.5) padPressed(i);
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
  const st = document.getElementById('pad-status');
  if (st) st.textContent = pad.on ? 'Controller: ' + pad.id : 'Controller: none found yet (press a button on it)';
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
keysResetBtn.addEventListener('click', () => { keysResetBtn.blur(); setDefaultBindings(); saveBindings(); setDefaultPadBindings(); savePadBindings(); game.capture = null; game.capturePad = false; renderKeyRows(); renderHelp(); });

// The controls list in the top-left panel always shows the current keys
function renderHelp() {
  const k = id => '<b>' + actionLabel(id) + '</b>';
  helpEl.innerHTML = [
    k('gas') + ': Gas &nbsp;|&nbsp; ' + k('brake') + ': Brake / Reverse',
    (inputIsPad ? '<b>L-Stick</b>: Steer &amp; lean, as sharply as you move it (under the glider it also tilts the wing: forward dives, back flares)' : k('left') + ' / ' + k('right') + ': Steer &amp; Lean'),
    k('rearBrake') + ': Rear brake (locks the rear wheel: skid)',
    k('wheelie') + ' / ' + k('nose') + ': Wheelie / Air Pitch',
    k('shiftDown') + ' / ' + k('shiftUp') + ': Shift down / up',
    k('fire') + ': Fire machine gun(s)',
    k('meleeL') + ' / ' + k('meleeR') + ': Punch left / right',
    k('gun1') + ' / ' + k('gun2') + ' / ' + k('gun3') + ': Fire only gun 1 / gun 2 / the rear gun',
    k('gunLink') + ': Link / unlink the guns',
    k('glider') + ': Hang glider out / in (' + (inputIsPad ? '<b>L-Stick</b> tilts forward / back and banks' : k('gas') + ' / ' + k('brake') + ' tilt forward / back') + ')',
    k('cruise') + ': Cruise control (hold throttle)',
    k('view') + ': First person view (again: with / without the bike)',
    k('camDist') + ': Chase camera close / medium / far (re-centers a dragged camera; ' + (inputIsPad ? 'move the <b>R-Stick</b> to orbit)' : 'drag with the left mouse button to orbit)'),
    k('behind') + ': ' + (lookToggleMode ? 'Press to look behind, press again to look forward' : 'Hold to look behind') + ' (' + k('fire') + ' fires the rear gun)',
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
function missionGunSet() { const L = MISSION_LOADOUT, mg = !!profile.mg, a = campAmmoChoice(), b = a === 'hunter' ? (profileHas('w762') ? 'w762' : 'mm9') : a; return { on: [L.gun1, mg && L.gun2 !== false, mg && L.gun3 !== false], cals: [mg || a === 'hunter' ? a : 'pistol', b, b] }; }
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
  sel.addEventListener('change', e => { player.gunCal[gi] = CALIBERS[e.target.value]; saveSetting('cal' + gi, e.target.value); e.target.blur(); });
}
// Bikes: two checkboxes that behave like a choice (the one you pick is the only one ticked); the bike swap restarts you at the spawn
const bikeChecks = { b125: document.getElementById('bs-bike-b125'), b80: document.getElementById('bs-bike-b80') };
// Each bike's own standard final-drive ratio: the 80cc runs 1.00x, the 125 runs 0.71x. Choosing a bike puts the gear slider back to it.
const BIKE_GEAR_RAW = { b80: 25, b125: 7 };                     // slider positions that give 1.00x (80cc) and 0.71x (125)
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
quitBtn.addEventListener('click', () => { quitBtn.blur(); quitToMenu(); });

// ---- Levels: title screen, level select, and switching the world --------------------------------

// Swaps the world: new height function, rebuilt ground, bike and AI riders put back on the ground
function loadLevel(level) {
  currentLevel = level;
  refreshWarehouse();
  campOnLevel(level);                                           // the level's own buildings (the town, the quarry, the pass)
  skyUniforms.uCloudH.value = level.cloudHeight || CLOUD_HEIGHT;
  FOG_DENSITY = level.fogDensity || 0.00014;
  for (const ring of terrainLevels) ring.invalidate();          // every ring recomputes from the new heights
  for (const layer of debrisLayers) layer.reset();
  clearBullets();
  resetPlayer();
  updateTerrain(player.state.pos.x, player.state.pos.z);
  resetWarehouse();
  for (const rider of aiRiders) if (!rider.ai.hostile) respawnAiRider(rider);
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
  const sheet = (len) => { const tx = wallTex.clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(1, Math.round(len / 1.2)) / 8, 1); return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.62, metalness: 0.45 }); };
  const wallMats = { x: sheet(W.hx * 2), z: sheet(W.hz * 2), door: sheet(W.hx - W.doorHalf) };
  box(L, R, F - t, F, 0, H, wallMats.x);                                  // back
  box(L, L + t, B, F, 0, H, wallMats.z);                                  // sides
  box(R - t, R, B, F, 0, H, wallMats.z);
  box(L, W.x - W.doorHalf, B, B + t, 0, H, wallMats.door);                // front, either side of the door
  box(W.x + W.doorHalf, R, B, B + t, 0, H, wallMats.door);
  box(W.x - W.doorHalf, W.x + W.doorHalf, B, B + t, W.doorH, H, wallMats.door);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b5258, roughness: 0.8, metalness: 0.3 });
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
  const trim = new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.6 });
  box(W.x - W.doorHalf - 0.35, W.x - W.doorHalf, B - 0.1, B + t + 0.1, 0, W.doorH + 0.3, trim, false);   // yellow door frame
  box(W.x + W.doorHalf, W.x + W.doorHalf + 0.35, B - 0.1, B + t + 0.1, 0, W.doorH + 0.3, trim, false);
  box(W.x - W.doorHalf - 0.35, W.x + W.doorHalf + 0.35, B - 0.1, B + t + 0.1, W.doorH, W.doorH + 0.5, trim, false);
  const stripe = new THREE.MeshStandardMaterial({ color: 0xc23b22, roughness: 0.7 });
  box(L, R, B - 0.05, B + t + 0.05, H - 1.4, H - 0.9, stripe, false);     // a red band along the top of the front
  // inside: columns, crates and light panels (the sun is blocked by the roof, so the panels glow on their own)
  const colMat = new THREE.MeshStandardMaterial({ color: 0x6d7378, roughness: 0.8 });
  for (const b of W.boxes.slice(6, 12)) box(b.x0, b.x1, b.z0, b.z1, 0, H, colMat);
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.9 });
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
function makeBarkMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 0.95 });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBark;\nvarying float vBarkSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float bsc = length(instanceMatrix[0].xyz);
      vBark = vec2(atan(position.x, position.z) * 0.55, position.y);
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
      float bFade = 1.0 - smoothstep(300.0, 1400.0, length(vViewPosition)) * 1.0;
      float bH = barkHeight(vBark, bFw);
      diffuseColor.rgb *= mix(1.0, 0.55 + 0.9 * bH, bFade);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (bFade > 0.0) {
        float gh = bH * 0.8 * bFade;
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
  // trees: a trunk and two cones of needles, drawn instanced
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.65, 4, 12, 6), makeBarkMaterial(), Math.max(1, trees.length));
  const crown1 = new THREE.InstancedMesh(new THREE.ConeGeometry(3.0, 6.5, 8), new THREE.MeshStandardMaterial({ color: 0x2f5d34, roughness: 0.9 }), Math.max(1, trees.length));
  const crown2 = new THREE.InstancedMesh(new THREE.ConeGeometry(2.1, 5, 8), new THREE.MeshStandardMaterial({ color: 0x3a6f3c, roughness: 0.9 }), Math.max(1, trees.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc3 = new THREE.Vector3();
  trees.forEach((t, i) => {
    sc3.set(t.sc, t.sc, t.sc);
    trunk.setMatrixAt(i, m4.compose(v3.set(t.x, t.y + 2 * t.sc, t.z), q.identity(), sc3));
    crown1.setMatrixAt(i, m4.compose(v3.set(t.x, t.y + 6.2 * t.sc, t.z), q.identity(), sc3));
    crown2.setMatrixAt(i, m4.compose(v3.set(t.x, t.y + 10.0 * t.sc, t.z), q.identity(), sc3));
  });
  trunk.count = crown1.count = crown2.count = trees.length;
  [trunk, crown1, crown2].forEach(m => { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; roadGroup.add(m); });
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
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x80848b, roughness: 0.95, flatShading: true }), Math.max(1, rocks.length));
  rocks.forEach((r, i) => { q.setFromAxisAngle(WORLD_UP_V, r.ry); rockMesh.setMatrixAt(i, m4.compose(v3.set(r.x, r.y + r.sy * 0.25, r.z), q, sc3.set(r.sx, r.sy, r.sz))); });
  rockMesh.count = rocks.length; rockMesh.castShadow = true; rockMesh.receiveShadow = true; rockMesh.frustumCulled = false; roadGroup.add(rockMesh);
  const shedMat = new THREE.MeshStandardMaterial({ color: 0xb8a98a, roughness: 0.9 }), roofM = new THREE.MeshStandardMaterial({ color: 0x4a3f3a, roughness: 0.8 }), doorM = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7 });
  for (const b of sheds) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, 8, b.hz * 2), shedMat); body.position.set(b.x, b.y + 2, b.z); body.castShadow = body.receiveShadow = true; roadGroup.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2 + 1.6, 0.8, b.hz * 2 + 1.6), roofM); roof.position.set(b.x, b.y + 6.4, b.z); roof.castShadow = true; roadGroup.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 0.3), doorM); door.position.set(b.x, b.y + 0.5, b.z - b.hz - 0.1); roadGroup.add(door);
  }
  // poles every ~100 units down one side, wires between them, and a street light every quarter mile (about 575 units)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.95 }), metalMat = new THREE.MeshStandardMaterial({ color: 0x4c5158, roughness: 0.6, metalness: 0.4 });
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
    fragmentShader: 'uniform vec3 uColor; uniform float uI; varying vec3 vN; varying vec3 vV; varying float vA; void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = (0.12 + 0.5 * pow(f, 1.4)) * (1.0 - vA * 0.8) * smoothstep(0.0, 0.06, vA) * uI * 1.3; gl_FragColor = vec4(uColor, a); }'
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
    const conc = new THREE.MeshStandardMaterial({ color: 0x6f6c68, roughness: 0.9 }), steel = new THREE.MeshStandardMaterial({ color: 0x59606a, roughness: 0.55, metalness: 0.5 });
    const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; br.add(m); return m; };
    { const dk = box(bw * 2, 0.5, len, conc, 0, 0.03 - 0.25, 0); dk.material = dk.material.clone(); dk.material.polygonOffset = true; dk.material.polygonOffsetFactor = -2; dk.material.polygonOffsetUnits = -2; }                                    // deck, its top just above the road surface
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
    if (ps.crashed || player.health >= playerMaxHealth()) continue;
    const dx = ps.pos.x - p.x, dz = ps.pos.z - p.z, dy = ps.pos.y + 0.8 - p.y;
    if (dx * dx + dz * dz + dy * dy < ROAD.PICK.grab * ROAD.PICK.grab) {
      p.taken = true; p.mesh.visible = false;
      player.health = Math.min(playerMaxHealth(), player.health + ROAD.PICK.heal);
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
  if (WAREHOUSE.active) collideGiantTree(s);
  const x = s.pos.x, z = s.pos.z;
  const y0 = s.pos.y, y1 = s.pos.y + 1.8, R = 0.9;
  for (const o of obstacleList()) {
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
// The solid things a bike can hit: the road scenery on Big Hills, plus whatever the campaign has put on this level
function obstacleList() { return WAREHOUSE.active ? (CAMP_OBS.length ? ROAD_OBS.concat(CAMP_OBS) : ROAD_OBS) : CAMP_OBS; }
function obstacleAt(x, y, z, m) {
  for (const o of obstacleList()) {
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
  if (!WAREHOUSE.active) return 2;
  let best = 2;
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
        if (game.mission === ms && !ms.done && !game.paused) speakLine('You can melee with ' + actionLabel('meleeL') + ' and ' + actionLabel('meleeR') + ' buttons', 'You can melee with ' + actionLabel('meleeL') + ' and ' + actionLabel('meleeR') + ' buttons.', () => setTimeout(() => {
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
      speakLine('Great job sugar. Now get to that warehouse at the end of the road!');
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
  campClear();                      // whatever the last campaign mission built goes away
  defaultCamera(); setModeFov('free', 50);
  game.mission = null; spawnOverride = null;
  if (!keepLook) setBikeColor(player.model, 'orange');
  selectedLevel = level;
  saveSetting('level', level.id);
  if (currentLevel !== level) loadLevel(level);
  else { resetPlayer(); resetWarehouse(); for (const rider of aiRiders) if (!rider.ai.hostile) respawnAiRider(rider); }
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
    const id = 'mm9';                                      // all three 9mm Full-Auto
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
];                                                   // missions 2 to 10 are added by the campaign section (near the end of this file)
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
  setModeFov(m.clan ? 'm1' : 'mission', 40);                            // missions start on the narrower lens
  game.mission = { m, steps: 0, done: false };
  while (fxRings.length) { const f = fxRings.pop(); const o = f.flash || f.mesh; scene.remove(o); }   // leftover crash effects from a previous run
  if (m.summit) { spawnOverride = findSummit(); resetPlayer(); }      // mission 2 starts on top of the mountain
  resetMissionGuns();
  dbgLines.length = 0; renderDbg(); dbgLog('Mission started');
  setDayTime(m.time !== undefined ? m.time : 15 / 24); applySky(); syncTimeControls();      // missions start at 3 PM unless the mission says otherwise
  document.body.classList.toggle('hide-tuning', !game.debug);
  player.lights = false;
  campApplyParts();                                                                   // armor, engine and tyres from the garage
  if (m.camp) campStart(m);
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
  const ms = game.mission; ms.done = true; dbgLog('MISSION SUCCESS');
  const mi = MISSIONS.indexOf(ms.m);
  if (ms.m.noGlider) profile.glider = true;
  if (ms.m.clan) profile.mg = true;                                            // the Commander's machine guns stay on your bike                                     // the hang glider is yours from now on
  if (profile.name && mi + 1 > profile.progress) { profile.progress = mi + 1; }
  const debrief = campReward(ms);
  saveProfile();
  document.getElementById('mission-time').textContent = formatMissionTime(ms.steps);
  document.getElementById('mission-debrief').innerHTML = debrief.map(([k, v]) => '<div class="db-row"><span>' + k + '</span><b>' + v + '</b></div>').join('');
  document.getElementById('mission-head').textContent = ms.m.name.replace(/^Mission \d+: /, '').toUpperCase();
  game.missionDone = true;
  setPaused(true);
  playSuccessSound();
}
document.getElementById('mission-replay-btn').addEventListener('click', e => { e.target.blur(); const m = game.mission.m; startMission(m); });
document.getElementById('mission-fail-restart').addEventListener('click', e => { e.target.blur(); const m = game.mission && game.mission.m; if (m) startMission(m); });
document.getElementById('mission-fail-quit').addEventListener('click', e => { e.target.blur(); quitToMenu(); });
// Keep Playing: close the end screen and let the level run on. The win was saved the moment it happened; nothing after that counts for any mission or equipment progress
document.getElementById('mission-keep-btn').addEventListener('click', e => { e.target.blur(); if (game.mission) game.mission.keepPlaying = true; setPaused(false); });
document.getElementById('mission-setup-btn').addEventListener('click', e => { e.target.blur(); const m = game.mission && game.mission.m; quitToMenu(); if (m && m.epilogue) { openWorkshop(); campShowCard(m.epilogue, () => {}); } else openWorkshop(); });      // Continue: back to Bike Setup with the next mission already selected and anything you unlocked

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
    if (near) { c.fillStyle = '#1d0d05'; c.fillRect(x + ox, y + oy, 1, 1); }                // dark outline
  }
  for (let y = 0; y < rowsN; y++) for (let x = 0; x < colsN; x++) if (on(x, y)) { c.fillStyle = '#7a2e12'; c.fillRect(x + ox + 1, y + oy + 1, 1, 1); }   // rust drop shadow
  for (let y = 0; y < rowsN; y++) for (let x = 0; x < colsN; x++) {
    if (!on(x, y)) continue;
    const t = y / (rowsN - 1);
    c.fillStyle = t < 0.18 ? '#fff4dc' : t < 0.5 ? '#ffc24a' : t < 0.56 ? '#ff8a2a' : '#e0561c';      // a sunset: cream, amber, orange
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

// What a key or controller button does when it is pressed (the held actions are read from heldAct() instead)
function doAction(action) {
  if (!action) return;
  if (action === 'gas' && ui.auto) {                 // the first time you ride, the panels get out of the way
    ui.auto = false;
    setPanel('left', false);
    setPanel('right', false);
  }
  if (action === 'reset') { if (!(game.mission && !game.debug && !game.mission.done)) resetPlayer(); }      // no respawning in the middle of a mission
  else if (action === 'mute') { audio.muted = !audio.muted; applyVolumes(); }
  else if (action === 'rings') setTerrainDebugTint(!terrainDebugTint);
  else if (action === 'engine') toggleEngine();
  else if (action === 'lights') player.lights = !player.lights;
  else if (action === 'healthbars') game.enemyBars = !game.enemyBars;
  else if (action === 'glider') toggleGlider(player);
  else if (action === 'gunLink') setGunLink(!player.gunLink);
  else if (action === 'cruise') player.cruise = !player.cruise;
  else if (action === 'view') setViewMode(viewMode === 1 ? 2 : 1);   // chase -> first person, then between the two first person views
  else if (action === 'camDist') cycleCamDist();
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
  const stickSteer = (live ? -pad.lx : 0) + (tl ? -touchCtl.sx : 0);
  const stickY = (live ? pad.ly : 0) + (tl ? touchCtl.sy : 0);                      // + = stick pulled back (down)
  return {
    gas: gasAmt > 0.02,
    brake: brakeAmt > 0.02,
    gasAmt, brakeAmt,
    kGas: keys[bindings.gas] ? 1 : 0, kBrake: keys[bindings.brake] ? 1 : 0,        // the keyboard's own gas / brake (the glider's tilt keys; the pad's triggers are kept free for a future propeller)
    rearBrake: Math.max(keys[bindings.rearBrake] ? 1 : 0, live ? padVal('rearBrake') : 0),
    steer: clamp(kb + stickSteer, -1, 1),
    bodyLean: ((live || tl) && !player.glider.on) ? clamp(stickY, -1, 1) : 0,   // left stick back / forward: the rider leans his body back / forward a little in the air (and tilts the bike a little, see applyPitchControls)
    glideTilt: ((live || tl) && player.glider.on) ? clamp(-stickY, -1, 1) : 0,         // in the air under the wing the left stick also tilts it: forward = dive, back = flare
    analog: ((inputIsPad && live) || (tl && touchCtl.steering)) && kb === 0,          // a stick: the bars and the lean follow it at once
    pitchUp: heldAct('wheelie'),
    pitchDown: heldAct('nose'),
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
  if (isRear) state.rearLock = 0;

  const groundY = getTerrainHeight(mountWorld.x, mountWorld.z);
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
    const compVel = prevComp > 0.001 ? (comp - prevComp) / TICK_SCALE : 0;   // per 60 Hz tick, whatever the step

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
    const targetPitch = Math.atan2(localNormal.z, localNormal.y);
    const terrainRoll = -Math.atan2(localNormal.x, localNormal.y);
    // The bike only partly follows a sideways slope (see BALANCE), with the cornering lean on top
    const targetRoll = terrainRoll * BALANCE.bikeRollFollow + state.leanTarget;
    state.terrainRoll = terrainRoll;
    state.terrainPitch = targetPitch;

    const wheelieNow = isRear && state.leanModel && !state.frontGround && (targetPitch - state.pitch) > 0.03;     // front wheel up: the bike pivots on its rear tyre, the ground does not level it
    state.angVel.x += ((wheelieNow ? 0 : (targetPitch - state.pitch) * 0.028) - state.angVel.x * 0.14) * TICK_SCALE;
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
    const grip = gripFor(rider, getSurfaceGrip(mountWorld.x, mountWorld.z));      // (campaign tyres add a little bite)
    const normalLoad = Math.min(1.8, Math.max(0.25, springForce / 14.0));

    // Longitudinal forces: engine torque through the gearbox, engine braking, wheel brakes.
    // Wheel push = torque x gearing: a shorter gear (lower top speed) multiplies it, just like
    // a real gearbox, so 1st gear shoves hard and top gear is gentle.
    let longForce = 0, aLong = 0;                     // aLong: how hard the bike is being sped up (+) or slowed (-), for the front-wheel torque
    if (isRear) state.wheelSlip = 0;
    if (isRear && gas) {
      const torque = getEngineTorqueFactor(state.rpm);
      const gearPush = setup.gearRatio * (state.bike.gearMph[state.bike.gears] / state.bike.gearMph[state.gear]);
      // Rev limiter: once the wheels are turning the engine as fast as the limiter allows in this gear, the drive cuts out,
      // however much power there is, so the top speed in a gear is set by the gearing and not by the power slider
      const gearTopMph = state.bike.gearMph[state.gear] / setup.gearRatio;
      const limiter = clamp((1 - Math.max(0, forwardSpeed * MPH_PER_UNIT) / gearTopMph) / 0.03, 0, 1);
      const engineDrive = DRIVE_FORCE * torque * limiter * setup.power * (rider.powerMul || 1) * state.bike.powerScale * gearPush / BIKE_MASS;

      const maxDrive = grip.staticMu * normalLoad * 0.72 / BIKE_MASS;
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
      aLong += longForce;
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
      const holdGain = Math.max(grip.slick ? 0 : 0.6, 0.32 + 0.68 * crawl) * (1 - (isRear ? 0.93 : 0.8) * lockSlide);   // 1 = a crawling tyre grips completely; a locked rear tyre barely holds sideways
      state.vel.addScaledVector(slopeRight, -contactLateralVel * gainPerStep(holdGain));

      // Static friction also stops the bike from SHUFFLING sideways: undo the sideways distance it
      // just moved (only while crawling and inside the grip limit, so real slides are untouched)
      if (crawl > 0 && state.lastMove) {
        const sideX = slopeRight.x, sideZ = slopeRight.z;
        const sideLen = Math.hypot(sideX, sideZ);
        if (sideLen > 1e-6) {
          const moved = (state.lastMove.x * sideX + state.lastMove.z * sideZ) / sideLen;
          const anchor = crawl * 0.5;   // a share of each step's sideways movement, so it is the same at any step rate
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

// Handlebar steering -> turning -> lean.
//  1. The key moves the handlebars. How far they can turn shrinks with speed: the tyres can only
//     hold so much sideways acceleration, and that is all a fast corner ever needs.
//  2. The bars turn the bike like a real bike: yaw rate = speed x tan(bar angle) / wheelbase.
//     So a slow bike can turn very tightly and a fast bike turns in wide, smooth arcs.
//  3. The bike leans so its weight balances the cornering force (more speed or tighter = more lean).
function applySteeringAndLean(state, controls, forwardSpeed) {
  const cfg = STEERING;
  const s = forwardSpeed * POSITION_STEP * TICK_SCALE;   // world distance per step
  const sAbs = Math.abs(s);

  // 1. How far the bars may turn at this speed
  const grip = (cfg.gripBase + cfg.gripGain * smoothstep01(Math.abs(forwardSpeed) / cfg.gripSpeed)) * TICK_SCALE * TICK_SCALE;   // acceleration per step^2
  const tanLimit = sAbs > 1e-4 ? Math.min(Math.tan(cfg.lockAngle), grip * state.wheelBase / (sAbs * sAbs)) : Math.tan(cfg.lockAngle);
  const maxBarAngle = Math.atan(tanLimit);
  const fast = !!controls.analog;                         // stick: the bars follow it at once
  state.fastLean = fast;
  state.steerAngle += (controls.steer * maxBarAngle - state.steerAngle) * gainPerStep(fast ? 1 : cfg.response);

  // 2. Bars -> turning
  const tanBars = Math.tan(state.steerAngle);
  state.yawRate = s * tanBars / state.wheelBase * (1 + (state.rearLock > 0.3 ? 0.5 : 0));   // a locked rear wheel lets the back end swing round faster
  state.yaw += state.yawRate;

  // 3. Turning -> lean (cornering force over gravity, softly limited so it never tips over)
  const gravityStep = GRAVITY * POSITION_STEP * TICK_SCALE * TICK_SCALE;
  const leanRaw = Math.atan(s * s * Math.abs(tanBars) / (state.wheelBase * gravityStep));
  const lean = cfg.leanMax * Math.tanh(leanRaw / cfg.leanMax);
  state.leanTarget += (-Math.sign(state.steerAngle) * lean - state.leanTarget) * gainPerStep(fast ? 0.7 : cfg.leanResponse);
  state.steerInput += (controls.steer - state.steerInput) * gainPerStep(fast ? 1 : cfg.response);

  // On the ground the wheels place the lean (see solveWheelPhysics); in the air it leans over on its own
  if (!state.grounded) {
    state.angVel.z += (state.leanTarget - state.roll) * perStep(cfg.airLeanPull);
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
  if (controls.pitchUp) state.angVel.x -= perStep(0.0085);
  if (controls.pitchDown) state.angVel.x += perStep(0.0085);
  if (!state.grounded && controls.bodyLean) state.angVel.x -= perStep(0.00125 * controls.bodyLean);   // left stick in the air: back tilts the nose up, forward tips it down, gently and in proportion to the stick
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
  const currentMph = Math.max(0, forwardSpeed * MPH_PER_UNIT);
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
    // Allow slight clutch slip/rev rise when pinning throttle at low speed
    const slipBoost = (gas && targetRpm < 3200) ? (3200 - targetRpm) * 0.35 : 0;
    state.rpm += ((targetRpm + slipBoost) - state.rpm) * gainPerStep(state.startTimer > 0 ? 0.05 : 0.25);   // slow spool-up right after a start
    if (gas && state.wheelSlip > 0) state.rpm += (REDLINE_RPM * 0.96 - state.rpm) * gainPerStep(0.12 * state.wheelSlip);   // a spinning tyre lets the engine rev out

    // Smart auto-shift (unless the rider just shifted manually)
    if (state.shiftCooldown === 0) {
      if (gas && state.rpm > AUTO_UPSHIFT_RPM && state.gear < state.bike.gears) {
        state.gear++;
        state.shiftCooldown = stepsFor(AUTO_SHIFT_COOLDOWN);
      } else if (state.rpm < AUTO_DOWNSHIFT_RPM && state.gear > 1) {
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
  m.group.position.copy(w.pos); m.group.rotation.set(w.pitch, w.yaw, w.roll, 'YXZ');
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
  const v = g.speed, vt = GLIDER.trimSpeed;
  const stall = v < 36 ? Math.max(0.2, (v - 20) / 16) : 1;                          // too slow and the wing stops lifting
  const liftRatio = Math.max(0, (v / vt) * (v / vt) * (1 + GLIDER.alphaLift * g.alpha) * stall);   // 1 = just enough lift to hold the path
  const drag = GLIDER.gravity / GLIDER.glideRatio * (v / vt) * (v / vt) * (1 + 3 * g.alpha * g.alpha);
  g.gamma += (GLIDER.gravity * (liftRatio - Math.cos(g.gamma)) / v - GLIDER.pathDamping * (g.gamma + Math.atan(1 / GLIDER.glideRatio))) * dt;
  g.gamma = clamp(g.gamma, -1.05, 0.9);
  g.speed = clamp(v + (-GLIDER.gravity * Math.sin(g.gamma) - drag) * dt, 15, 160);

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

  g.bank += (controls.steer * GLIDER.maxBank - g.bank) * gainPerStep(controls.analog ? 0.12 : 0.04);   // a stick banks the wing quickly
  s.yaw += g.bank * GLIDER.turnRate * dt;
  s.steerAngle *= decayPerStep(0.9);

  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  const gs = rider.glideScale || 1;
  s.pos.x += sy * hSpeed * gs * dt; s.pos.z += cy * hSpeed * gs * dt; s.pos.y += g.vy * gs * dt;
  s.vel.set(sy * hSpeed * gs / bulletWorldScale, g.vy * gs / bulletWorldScale, cy * hSpeed * gs / bulletWorldScale);
  s.angVel.set(0, 0, 0);

  const wantPitch = -(g.gamma + g.alpha) * 0.9;   // the wing (and the bike hanging from it) points where the wing points
  s.pitch += (wantPitch - s.pitch) * gainPerStep(0.08);
  s.roll += (-g.bank * 0.7 - s.roll) * gainPerStep(0.08);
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
  stepMelee(player, heldAct('meleeL') && !game.paused && !player.bail, heldAct('meleeR') && !game.paused && !player.bail);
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

  model.group.position.copy(state.pos);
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
  model.frontWheel.hub.rotation.set(0, state.steerAngle * 0.6 + state.steerInput * STEERING.barDisplay, sideDeflection * 0.8);
  model.frontWheel.spin.rotation.x = state.frontSpin;
  updateSwingarm(model);

  // Front fork aligned with steering angle and compression
  model.frontFork.position.set(0, 0.35 - state.frontComp * 0.5, 1.09);
  const drawnBars = state.steerAngle * 0.6 + state.steerInput * STEERING.barDisplay;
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
function defaultCamera() { camDistIdx = 1; camOrbit.yaw = 0; camOrbit.pitch = 0; if (viewMode) setViewMode(0); }   // every level starts on the medium chase camera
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

  // Carry the camera along with the bike. A share of the bike's movement is carried (1 = all of it); the rest is left to the smoothing,
  // which is what pulls the camera back at speed. The slider sets the share: left = stays close, right = trails by a quarter of the old full lag.
  const carry = 1 - camSettings.zoom;
  if (camBase) { const dx = state.pos.x - camBase.x, dy = state.pos.y - camBase.y, dz = state.pos.z - camBase.z; camPos.x += dx * carry; camPos.y += dy * carry; camPos.z += dz * carry; camLook.x += dx; camLook.y += dy; camLook.z += dz; }
  else camBase = new THREE.Vector3();
  camBase.copy(state.pos);

  const turn = Math.PI * look.amt;                                  // looking behind swings the camera round to the front of the bike
  const orbK = 1 - look.amt, orbYaw = camOrbit.yaw * orbK, orbPitch = camOrbit.pitch * orbK;     // looking behind straightens out a dragged camera first, so it really looks behind you instead of just flipping 180 degrees from the odd angle
  const idealCamOffset = cfg.offset.clone().multiplyScalar(CAM_DISTS[player.glider.on ? gliderCamIdx : camDistIdx].k).applyAxisAngle(_camX, orbPitch).applyAxisAngle(WORLD_UP, state.yaw + turn + orbYaw);
  const idealCamPos = state.pos.clone().add(idealCamOffset);
  const minCamHeight = getTerrainHeight(idealCamPos.x, idealCamPos.z) + cfg.minHeightAboveGround;
  if (idealCamPos.y < minCamHeight) idealCamPos.y = minCamHeight;

  if (camSnap) camPos.copy(idealCamPos); else camPos.lerp(idealCamPos, gainPerStep(cfg.positionLerp));
  camera.position.copy(camPos);

  const idealLook = state.pos.clone()
    .add(forward.clone().applyAxisAngle(WORLD_UP, turn).multiplyScalar(cfg.lookAhead * clamp(1 - Math.abs(orbYaw) / 0.6, 0, 1)))   // dragged round the bike: aim at the bike itself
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

// Where a wheel touches the ground is straight below its hub
const _hubWorld = new THREE.Vector3();

function layRiderTracks(rider, euler, rearGrounded, frontGrounded) {
  const s = rider.state;

  _hubWorld.set(0, -(s.restLength - s.rearComp), -s.wheelBase / 2).applyEuler(euler).add(s.pos);
  layWheelTrack(rider.trails.rear, _hubWorld.x, _hubWorld.z, rearGrounded);
  if (s.rearLock > 0.3 && rearGrounded && s.vel.length() > 3 && (s.skidT = (s.skidT || 0) + 1) % 5 === 0) spawnPuffs(_hubWorld.x, getTerrainHeight(_hubWorld.x, _hubWorld.z) + 0.05, _hubWorld.z, 2, 'dirt');   // the skidding tyre kicks up dirt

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
  for (let i = aiRiders.length - 1; i >= 0; i--) if (!aiRiders[i].ai.hostile) { removeRiderAt(i); return; }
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
function onHostileCrash(rider) { campOnWreck(rider); botEvent('enemy-down', (rider.ai.boss ? 'boss' : 'clan rider') + ' wrecked at ' + rider.state.pos.x.toFixed(0) + ',' + rider.state.pos.z.toFixed(0)); rider.ai.wreckTimer = stepsFor(500); }

const TEAM_SAFE = { reach: 3.5, width: 1.8 };   // a teammate within about 10 ft ahead of a shooter, and within about 6 ft of his aim line, stops him firing
// Shooting: aim where the player will be when the bullet arrives, fire short bursts only when the bike points close to that
function stepHostileGun(rider) {
  const s = rider.state, ai = rider.ai, ps = aiFoe(rider);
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
        if (o === rider || !o.ai.hostile || o.dead || o.state.crashed || riderTeam(o) !== riderTeam(rider)) continue;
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
  let n = aiRiders.filter(r => !r.ai.hostile).length;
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
  speakLine(ai.glideLine || "That's it, I'm outta here!");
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

// The giant tree's look: a bark trunk, the wooden spiral ramp, the exit roads, and hollow cones of needles (one per branch cluster) with a gap
// wherever an exit road leaves. Nothing here casts a shadow (the tree is far bigger than the shadow maps).
(function buildGiantTree() {
  const TWO = Math.PI * 2, y0 = GT.y0, R = GT.R, out = GT.R + GT.Wr;
  const solid = (c, r = 0.95) => new THREE.MeshStandardMaterial({ color: c, roughness: r, side: THREE.DoubleSide });
  const add = (m, shadowRecv = true) => { m.castShadow = false; m.receiveShadow = shadowRecv; m.frustumCulled = false; roadGroup.add(m); return m; };
  const band = (pairs, mat) => {                          // a ribbon through a list of [a, b] point pairs
    const pos = [], idx = [];
    pairs.forEach(([a, b]) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2]));
    for (let i = 0; i < pairs.length - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return add(new THREE.Mesh(geo, mat));
  };
  const P = (rho, phi, y) => [GT.cx + Math.cos(phi) * rho, y, GT.cz + Math.sin(phi) * rho];
  // trunk: the bark shader, one instance, stands to the foot of the crowns; above that a plain core carries the ramp up through the needles
  const trunkG = new THREE.CylinderGeometry(0.65 * 0.97, 0.65, 4, 48, 8);
  const trunk = new THREE.InstancedMesh(trunkG, makeBarkMaterial(), 1);
  trunk.setMatrixAt(0, new THREE.Matrix4().compose(new THREE.Vector3(GT.cx, y0 + 2 * (R / 0.65), GT.cz), new THREE.Quaternion(), new THREE.Vector3(R / 0.65, R / 0.65, R / 0.65)));
  add(trunk, false);
  const coreH = 10.9 * GT.sc - 4 * (R / 0.65);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.97, R * 0.97, coreH, 48, 1, true), solid(0x4a331f));
  core.position.set(GT.cx, y0 + 4 * (R / 0.65) + coreH / 2, GT.cz); add(core, false);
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
  band(top, solid(0x9b7a52)); band(topIn, solid(0x9b7a52)); band(under, solid(0x5e4630)); band(underIn, solid(0x5e4630)); band(face, solid(0x6f5338));
  // the exit roads
  for (const e of GT.exits) {
    const ca = Math.cos(e.phi), sa = Math.sin(e.phi), H = GT.stripHalf, yb = y0 + e.yb, tp = [], un = [], sd = [];
    const at = (al, lat, y) => [GT.cx + ca * al - sa * lat, y, GT.cz + sa * al + ca * lat];
    const lipY = al => { const u = al - (e.rEnd - 45); return u > 0 ? 5 * (u / 45) * (u / 45) : 0; };
    for (let al = out; al < e.rEnd; al += 15) { const a = Math.min(al, e.rEnd), y = yb + lipY(a); tp.push([at(a, -H, y), at(a, H, y)]); un.push([at(a, -H, y - 5), at(a, H, y - 5)]); sd.push([at(a, -H, y - 5), at(a, -H, y)]); }
    const last = e.rEnd, yl = yb + lipY(last); tp.push([at(last, -H, yl), at(last, H, yl)]); un.push([at(last, -H, yl - 5), at(last, H, yl - 5)]); sd.push([at(last, -H, yl - 5), at(last, -H, yl)]);
    const sd2 = sd.map(([a, b]) => [[a[0] + 2 * H * -sa, a[1], a[2] + 2 * H * ca], [b[0] + 2 * H * -sa, b[1], b[2] + 2 * H * ca]]);
    band(tp, solid(0xc08a3e)); band(un, solid(0x5e4630)); band(sd, solid(0x6f5338)); band(sd2, solid(0x6f5338));
  }
  // the branch clusters: hollow cones of needles, split into arcs so each exit road has a gap through every cluster it passes
  const greens = [0x2f5d34, 0x3a6f3c, 0x2a5530, 0x366a38, 0x2f5d34];
  GT.tiers.forEach((t, i) => {
    const prof = [new THREE.Vector2(t.Rin, t.b), new THREE.Vector2(t.Rb, t.b), new THREE.Vector2(t.Rin, t.b + t.H), new THREE.Vector2(t.Rin, t.b)];
    const gaps = GT.exits.filter(e => e.yb >= t.b - 150 && e.yb <= t.b + t.H).map(e => { const hw = 0.5 * (46 / ((t.Rin + t.Rb) / 2)) + 0.045; let a = ((e.phi - hw) % TWO + TWO) % TWO; return [a, a + 2 * hw]; }).sort((a, b) => a[0] - b[0]);
    const arcs = []; let from = 0;
    if (!gaps.length) arcs.push([0, TWO]);
    else { for (const g of gaps) { if (g[0] > from) arcs.push([from, g[0]]); from = g[1]; } if (from < TWO) arcs.push([from, TWO]); }
    const mat = solid(greens[i % greens.length], 0.9);
    for (const [a, b] of arcs) {
      const geo = new THREE.LatheGeometry(prof, Math.max(6, Math.ceil((b - a) / TWO * 72)), Math.PI / 2 - b, b - a);
      const m = new THREE.Mesh(geo, mat); m.position.set(GT.cx, y0, GT.cz); add(m);
    }
  });
  const tip = new THREE.Mesh(new THREE.ConeGeometry(1.0 * GT.sc, 2.6 * GT.sc, 24), solid(0x2f5d34, 0.9)); tip.position.set(GT.cx, y0 + 11.2 * GT.sc, GT.cz); add(tip);
  ROAD_OBS.push({ r: R + 1.2, tree: true, x: GT.cx, z: GT.cz, y0: y0 - 3, y1: y0 + 10.9 * GT.sc });          // the trunk and core are solid
})();
// ---- Seeing things coming: every AI rider, in every level and mission, looks along several headings ahead and steers onto the
// clearest one nearest to where it wants to go, so nobody drives straight into a tree, rock, shed or warehouse wall. Round things
// (trunks, rocks) are tested as circles and walls, columns and crates as real boxes, so doorways stay usable.
const OBS_GRID = { cell: 160, map: null, key: '' };
function obsGrid() {
  const key = (WAREHOUSE.active ? ROAD_OBS.length : -1) + ':' + CAMP_OBS_VER + ':' + WAREHOUSES.map(W => W.boxes.length).join(',');
  if (OBS_GRID.map && OBS_GRID.key === key) return OBS_GRID.map;
  const map = new Map(), g = OBS_GRID.cell;
  const put = (o, x0, x1, z0, z1) => { for (let gx = Math.floor(x0 / g); gx <= Math.floor(x1 / g); gx++) for (let gz = Math.floor(z0 / g); gz <= Math.floor(z1 / g); gz++) { const k = gx + ',' + gz; let a = map.get(k); if (!a) map.set(k, a = []); a.push(o); } };
  obstacleList().forEach(o => {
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

  if (ai.hostile && !(ai.camp && campAiTarget(rider))) {      // (campaign riders with a job of their own are steered by the campaign)
    const W = nearestWarehouse(s.pos.x, s.pos.z), foe = aiFoe(rider), ps = foe.pos;
    const inside = WAREHOUSE.active && Math.abs(s.pos.x - W.x) < W.hx && s.pos.z > W.z - W.hz && s.pos.z < W.z + W.hz + 2;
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
      ai.target.x = ps.x + foe.vel.x * lead; ai.target.z = ps.z + foe.vel.z * lead;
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
  const targetSpeed = cruise * turnFactor * gradeFactor;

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
const fxRingMat = new THREE.MeshBasicMaterial({ color: 0xffb25a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
const fxFlashMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
function spawnShockwave(x, z, speed, maxR, width, delay = 0) {
  const SEG = 72, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3));
  const idx = []; for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, fxRingMat.clone()); mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh);
  fxRings.push({ mesh, x, z, r: 0, speed, maxR, width, delay, SEG });
}
function spawnFlash(x, y, z) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), fxFlashMat.clone()); m.position.set(x, y, z); m.frustumCulled = false; scene.add(m);
  fxRings.push({ flash: m, age: 0 });
}
function updateCrashFx(dt) {
  for (let i = fxRings.length - 1; i >= 0; i--) {
    const f = fxRings[i];
    if (f.flash) {                                                                 // the white-hot burst at the moment of impact
      f.age += dt; const k = f.age / 0.55;
      if (k >= 1) { scene.remove(f.flash); f.flash.geometry.dispose(); f.flash.material.dispose(); fxRings.splice(i, 1); continue; }
      f.flash.scale.setScalar(2 + 22 * Math.sqrt(k)); f.flash.material.opacity = 0.9 * (1 - k) * (1 - k);
      continue;
    }
    if (f.delay > 0) { f.delay -= dt; continue; }
    f.r += f.speed * dt;
    const k = f.r / f.maxR;
    if (k >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mesh.material.dispose(); fxRings.splice(i, 1); continue; }
    f.mesh.visible = true; f.mesh.material.opacity = 0.85 * (1 - k) * Math.min(1, k * 8 + 0.3);
    const pos = f.mesh.geometry.attributes.position.array, w = f.width * (0.6 + k);
    for (let j = 0; j <= f.SEG; j++) {
      const a = j / f.SEG * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      for (let e = 0; e < 2; e++) {
        const r = f.r + e * w, x = f.x + c * r, z = f.z + sn * r, o = (j * 2 + e) * 3;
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
      if (WAREHOUSE.active && roadQuery(s.pos.x, s.pos.z)) { const q = roadAt(ROADQ.s); placeRider(rider, q.x, q.z, Math.atan2(q.tx, q.tz)); ai.stuckEpisodes = 0; ai.stuckSteps = 0; }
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

// ---- Melee: Q punches to your left, E to your right ---------------------------------------------------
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
  if (riderTeam(rider) === 'coop') return;                   // your wingmen never punch you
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
function meleeHit(rider, side) {
  const s = rider.state, sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw);
  const targets = rider === player ? aiRiders : [player].concat(aiRiders.filter(r => r !== rider));
  for (const r of targets) {
    if (!r.state || r.state.crashed || r.health <= 0 || (riderTeam(r) && riderTeam(r) === riderTeam(rider))) continue;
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
  if (!rider.ai || !rider.ai.hostile) return;
  rider.sfx = ((rider.sfx || 0) + 1) % 3;
  if (rider.sfx) return;
  const p = player.state.pos, s = rider.state.pos;
  const level = 0.55 * (1 - Math.min(1, Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) / 320));
  if (level > 0.03) playGunSound(level, 0, rider.gunCal[gi]);
}

function stepGun(rider, triggers, linked) {
  const dead = rider.state.crashed;
  const semi = [isSemi(rider, 0), isSemi(rider, 1)], auto = [rider.gunOn[0] && !semi[0], rider.gunOn[1] && !semi[1]];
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
  rider.health = Math.max(0, rider.health - amount);
  if (rider === player) botEvent('hit', 'player took ' + amount.toFixed(1) + ', health ' + Math.round(rider.health));
  if (rider.auraShell) rider.auraHit = 3.0;
  if (shooter === player) rider.barUntil = performance.now() + GUN.barVisibleSec * 1000;   // bars of riders you shoot switch on by themselves
  spawnPuffs(hx, hy, hz, 4, 'spark');
  if (shooter === player && rider !== player) playHitPing(rider.health <= 0);
  if (rider.ai && rider.ai.boss && rider.health > 0 && rider.health < rider.maxHealth / 2 && rider.ai.mode !== 'run' && !rider.ai.noRun) { rider.ai.mode = 'run'; rider.ai.fleeAt = 0; rider.ai.runTimer = stepsFor(3600); dbgLog('Boss under 50% health - runs for 60 s'); speakLine("Don't let him get away!"); }   // badly hurt: he runs
  if (rider.ai && rider.ai.boss && rider.health > 0 && rider.health <= rider.maxHealth * 0.25 && !rider.ai.glided) startBossGlide(rider);   // nearly dead: he bolts, on a hang glider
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
    let tRider = 2, hitRider = null;
    const segLen2 = dx * dx + dy * dy + dz * dz;
    const owner = b.owner[i], ownerTeam = riderTeam(owner);
    const R0 = GUN.hitRadius;
    for (let r = -1; r < aiRiders.length; r++) {
      const rider = r < 0 ? player : aiRiders[r];
      if (rider === owner || !rider.state || rider.state.crashed) continue;
      if (ownerTeam && ownerTeam === riderTeam(rider)) continue;          // no friendly fire: the clan never hits the clan, and you never hit your wingman
      const p = rider.state.pos, bs = rider.bossScale || 1, R = R0 * bs;
      const cx = p.x - x0, cy = p.y + 0.9 * bs - y0, cz = p.z - z0;
      let t = segLen2 > 0 ? (cx * dx + cy * dy + cz * dz) / segLen2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = cx - dx * t, ey = cy - dy * t, ez = cz - dz * t;
      if (ex * ex + ey * ey + ez * ez <= R * R && t < tRider) { tRider = t; hitRider = rider; }
    }

    if (CAMP_TARGETS.length) {                                     // the campaign's targets: masts, generators, trucks, gun nests...
      const ct = campSegmentHit(x0, y0, z0, dx, dy, dz, owner);
      if (ct && ct.t < tGround && ct.t < tRider) {
        campDamage(ct.target, owner, b.caliber[i].damage, x0 + dx * ct.t, y0 + dy * ct.t, z0 + dz * ct.t);
        removeBullet(i); continue;
      }
    }
    if (hitRider && tRider <= tGround) {
      damageRider(hitRider, owner, b.caliber[i].damage, x0 + dx * tRider, y0 + dy * tRider, z0 + dz * tRider);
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
const puffs = { alpha: new Float32Array(1000).fill(1), buoy: new Float32Array(1000), n: 0, pos: new Float32Array(MAX_PUFFS * 3), vel: new Float32Array(MAX_PUFFS * 3), life: new Float32Array(MAX_PUFFS), maxLife: new Float32Array(MAX_PUFFS), size: new Float32Array(MAX_PUFFS), grow: new Float32Array(MAX_PUFFS), col: new Float32Array(MAX_PUFFS * 3), next: 0 };
const puffGeo = new THREE.BufferGeometry();
const puffPosAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3); puffPosAttr.setUsage(THREE.DynamicDrawUsage);
const puffColAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 4), 4); puffColAttr.setUsage(THREE.DynamicDrawUsage);
const puffSizeAttr = new THREE.BufferAttribute(new Float32Array(MAX_PUFFS), 1); puffSizeAttr.setUsage(THREE.DynamicDrawUsage);
puffGeo.setAttribute('position', puffPosAttr);
puffGeo.setAttribute('pcol', puffColAttr);
puffGeo.setAttribute('psize', puffSizeAttr);
puffGeo.setDrawRange(0, 0);
const puffMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uPx: { value: 600 } },
  vertexShader: `
    attribute vec4 pcol; attribute float psize; uniform float uPx;
    varying vec4 vCol;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vCol = pcol;
      gl_PointSize = max(2.0, psize * uPx / max(0.1, -mv.z));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying vec4 vCol;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      if (d > 1.0) discard;
      gl_FragColor = vec4(vCol.rgb, vCol.a * (1.0 - d * d));
    }`,
});
const puffPoints = new THREE.Points(puffGeo, puffMat);
puffPoints.frustumCulled = false;
puffPoints.renderOrder = 7;
scene.add(puffPoints);

// kinds: 'dirt' (a few inches across), 'spark' (bullet strikes a bike), 'blast' (bike destroyed)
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
    } else if (kind === 'bsmoke') {           // the boss's thick black smoke
      c = [0.02, 0.02, 0.02]; up = 1.0 + r3 * 0.8; spread = 1.6; life = 1.8 + r3 * 1.0; size = 1.5; grow = 4.5;
    } else if (kind === 'flame') {
      c = [1.0, 0.4 + r3 * 0.4, 0.08]; up = 0.6 + r3; spread = 1.4; life = 0.2 + r3 * 0.25; size = 1.3; grow = 1.2;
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
    puffs.alpha[i] = kind === 'smoke' ? 0.38 : kind === 'bsmoke' ? 0.8 : 1; puffs.buoy[i] = kind === 'smoke' || kind === 'bsmoke' ? 6.0 : kind === 'flame' ? 3.0 : 0;     // smoke is weightless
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
    puffColAttr.array[n * 4 + 3] = 0.8 * puffs.alpha[i] * (1 - k);
    puffSizeAttr.array[n] = puffs.size[i] * (1 + puffs.grow[i] * k);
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
    const f = player.health / playerMaxHealth();
    hpFill.style.width = (f * 100) + '%';
    hpFill.style.background = hpColor(f);
    hpText.textContent = Math.ceil(player.health) + ' / ' + playerMaxHealth();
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
  stepCampaign();
  stepPickups();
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
const MISSION_LOADOUT = { jacket: loadSetting('jacket2', 'navy'), logo: loadSetting('logo2', 'shield'), gun1: true, gun2: true, gun3: true, bikeColor: 'orange', glider: true };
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
  campLoadProfile();                                       // scrap, parts and campaign unlocks
  if (!profile.name) return;
  profile.glider = loadSetting(profileKey(profile.name, 'glider'), '0') === '1';
  profile.mg = loadSetting(profileKey(profile.name, 'mg'), '0') === '1';
  profile.progress = parseInt(loadSetting(profileKey(profile.name, 'progress'), '0'), 10) || 0;
  try {
    const l = JSON.parse(loadSetting(profileKey(profile.name, 'loadout'), 'null'));
    if (l) { if (JACKET_COLORS.some(c => c.id === l.jacket)) MISSION_LOADOUT.jacket = l.jacket; if (l.logo === 'none' || JACKET_LOGOS.some(g => g.id === l.logo)) MISSION_LOADOUT.logo = l.logo; if (BIKE_COLORS.some(c => c.id === l.bikeColor)) MISSION_LOADOUT.bikeColor = l.bikeColor; if (typeof l.gun2 === 'boolean') MISSION_LOADOUT.gun2 = l.gun2; if (typeof l.gun3 === 'boolean') MISSION_LOADOUT.gun3 = l.gun3; if (typeof l.gun1 === 'boolean') MISSION_LOADOUT.gun1 = l.gun1; if (typeof l.glider === 'boolean') MISSION_LOADOUT.glider = l.glider; }
  } catch (err) {}
}
function saveProfile() {
  if (!profile.name) return;
  saveSetting('lastPlayer', profile.name); addPlayer(profile.name);
  saveSetting(profileKey(profile.name, 'progress'), String(profile.progress));
  saveSetting(profileKey(profile.name, 'glider'), profile.glider ? '1' : '0');
  saveSetting(profileKey(profile.name, 'mg'), profile.mg ? '1' : '0');
  saveSetting(profileKey(profile.name, 'loadout'), JSON.stringify(MISSION_LOADOUT));
  campSaveProfile();
}
// The list of saved player profiles (names), so more than one can be kept and picked
function deleteProfile(name) {
  const l = getPlayers().filter(n => n.toLowerCase() !== name.toLowerCase());
  saveSetting('players', JSON.stringify(l));
  for (const w of ['progress', 'glider', 'mg', 'loadout', 'camp']) { try { localStorage.removeItem('dirtbike.' + profileKey(name, w)); } catch (e) {} }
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
  const jersey = mat(0x1d3a7a), pants = mat(0x1d3557), boot = mat(0x1b1b1b), glove = mat(0x1b1b1b), helmet = new THREE.MeshStandardMaterial({ color: 0x86ccff, roughness: 0.25 });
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
function buildWorkshop() {
  if (workshop.built) return;
  workshop.built = true;
  const sc = workshop.scene;
  sc.background = new THREE.Color(0x1a1d24);
  buildWorkshopRoom(sc);
  const bike = BIKES.b80;
  const model = buildBike(PLAYER_PALETTE);
  const fake = { model, bike, state: createBikeState(0, 0, -Math.PI / 2, bike) };
  applyBikeLook(fake);
  const k = bike.wheelRadius / BIKES.b125.wheelRadius;
  fake.state.pos.set(0.4, bike.restLength + 0.56 * k, 0.2);
  syncBikeMeshes(fake, new THREE.Euler(0, fake.state.yaw, 0, 'YXZ'), 0);
  model.rider.visible = false;
  for (const a of model.arms) { a.upper.visible = a.fore.visible = a.elbow.visible = a.glove.visible = false; }
  model.patch && (model.patch.visible = false);
  sc.add(model.group);
  workshop.bike = model;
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
  { const g = missionGunSet(); workshop.bike.gunParts.forEach((parts, gi) => parts.forEach(p => { p.visible = !!g.on[gi]; })); }
  document.querySelectorAll('#ms-bikecolors .ms-swatch').forEach(b => b.classList.toggle('sel', b.dataset.id === L.bikeColor));
  document.querySelectorAll('.ms-swatch').forEach(b => b.classList.toggle('sel', b.dataset.id === L.jacket));
  document.querySelectorAll('.ms-logo').forEach(b => b.classList.toggle('sel', b.dataset.id === L.logo));
  document.getElementById('ms-gun1').checked = L.gun1;
  [[2, 'Forward'], [3, 'Rear']].forEach(([n, nm]) => { const row = document.getElementById('ms-gun' + n + '-row'), cb = document.getElementById('ms-gun' + n); if (!row || !cb) return;
    row.classList.toggle('locked', !profile.mg); cb.disabled = !profile.mg; cb.checked = !!profile.mg && L['gun' + n] !== false;
    document.getElementById('ms-gun' + n + '-text').innerHTML = 'Gun ' + n + ' &mdash; ' + nm + (profile.mg ? ' 9mm Full-Auto' : ' (locked)'); });
  if (document.getElementById('ms-gun1-text')) document.getElementById('ms-gun1-text').innerHTML = 'Gun 1 &mdash; ' + (profile.mg ? '9mm Full-Auto' : '9mm Semi-Auto');
  { const row = document.getElementById('ms-glider-row'), cb = document.getElementById('ms-glider');       // the hang glider: locked until you have finished the first mission
    row.classList.toggle('locked', !profile.glider); cb.disabled = !profile.glider; cb.checked = !!profile.glider && L.glider !== false;
    document.getElementById('ms-glider-text').innerHTML = 'Hang glider &mdash; ' + actionLabel('glider') + (profile.glider ? '' : ' (locked)'); }
  saveProfile();
  refreshSetupHeader();
  campRefreshGarage();
}
// The little side-on picture of the 80cc for the bike row
function drawBikeThumb(bodyHex = 0xff6b35) {
  const body = '#' + bodyHex.toString(16).padStart(6, '0');
  const cv = document.getElementById('ms-thumb'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b1a78'); g.addColorStop(1, '#0f0838'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(80,240,230,0.25)'; c.fillRect(0, H * 0.83, W, 3);
  const wheel = (x, y, r) => { c.lineWidth = 12; c.strokeStyle = '#161616'; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.lineWidth = 3; c.strokeStyle = '#aaa'; c.beginPath(); c.arc(x, y, r - 12, 0, 7); c.stroke(); c.fillStyle = '#aaa'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); };
  const fx = 262, rx = 74, wy = 118, r = 38;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = '#b9bec7'; c.lineWidth = 7; c.beginPath(); c.moveTo(rx, wy); c.lineTo(132, 106); c.stroke();                 // swingarm
  c.strokeStyle = '#aaa'; c.lineWidth = 8; c.beginPath(); c.moveTo(fx, wy); c.lineTo(232, 60); c.stroke();                      // fork
  c.strokeStyle = '#aaa'; c.lineWidth = 6; c.beginPath(); c.moveTo(220, 54); c.lineTo(252, 50); c.stroke();                     // bars
  wheel(rx, wy, r); wheel(fx, wy, r);
  c.fillStyle = '#222'; c.fillRect(120, 78, 96, 34);                                                                            // frame
  c.fillStyle = body; c.beginPath(); c.moveTo(132, 76); c.lineTo(200, 66); c.lineTo(214, 84); c.lineTo(140, 92); c.closePath(); c.fill();   // tank
  c.fillStyle = '#222'; c.fillRect(70, 72, 66, 11);                                                                             // seat
  c.fillStyle = body; c.beginPath(); c.moveTo(56, 68); c.lineTo(100, 72); c.lineTo(100, 78); c.lineTo(52, 74); c.closePath(); c.fill();     // rear fender
  c.strokeStyle = '#c4c7cf'; c.lineWidth = 9; c.beginPath(); c.moveTo(150, 100); c.lineTo(190, 96); c.lineTo(70, 86 ); c.stroke();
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
function showCaption(text, ms, who) {
  if (!captionEl) { captionEl = document.createElement('div'); captionEl.style.cssText = 'position:fixed;left:50%;bottom:12%;transform:translateX(-50%);max-width:80vw;padding:10px 22px;border-radius:10px;background:rgba(0,0,0,0.65);color:#fff;font:600 26px Calibri,Segoe UI,sans-serif;text-align:center;pointer-events:none;z-index:150;transition:opacity 0.3s;opacity:0'; document.body.appendChild(captionEl); }
  captionEl.className = 'radio-caption';
  captionEl.innerHTML = (who ? '<b class="rc-who">' + VOICES[who].name + '</b>' : '') + text.replace(/</g, '&lt;'); captionEl.style.opacity = 1;
  clearTimeout(captionTimer); captionTimer = setTimeout(hideCaption, ms);
}
function hideCaption() { clearTimeout(captionTimer); if (captionEl) captionEl.style.opacity = 0; }
// Who talks on the radio: the name on the caption and how their voice is picked and pitched
const VOICES = {
  rosie: { name: 'ROSIE', pick: [/zira|samantha|female|susan|hazel|aria|jenny|karen|moira|tessa|victoria/i], pitch: 1.05, rate: 0.97 },
  pike:  { name: 'PIKE', pick: [/david|daniel|male|guy|mark|alex|fred/i], pitch: 0.78, rate: 0.92 },
  clan:  { name: 'CLAN', pick: [/david|mark|male|guy|alex|fred/i], pitch: 0.55, rate: 0.9 },
  sable: { name: 'SABLE', pick: [/zira|samantha|female|susan|hazel|aria|jenny|karen/i], pitch: 0.75, rate: 0.95 },
  lynx:  { name: 'THE LYNX', pick: [/david|daniel|mark|male|guy|alex|fred/i], pitch: 0.5, rate: 0.85 },
};
function speakLine(text, spoken, then, who = 'rosie') {
  dbgLog('NARRATOR: "' + text + '"');
  if (!VOICES[who]) who = 'rosie';
  playRadioSquelch();
  showCaption(text, 4500, who);
  let done = false;
  const next = () => { if (done) return; done = true; clearTimeout(captionTimer); captionTimer = setTimeout(then ? () => then() : hideCaption, then ? 350 : 600); };
  try {
    if (!window.speechSynthesis || audio.muted) { setTimeout(next, 2600); return; }
    const voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
    const u = new SpeechSynthesisUtterance(spoken || text);
    const V = VOICES[who];
    u.voice = voices.find(v => V.pick[0].test(v.name)) || voices.find(v => /^en-US/i.test(v.lang)) || voices[0] || null;
    u.pitch = V.pitch; u.rate = V.rate; u.volume = clamp(volume.master / 100, 0, 1);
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
// START: the story card first (Enter or a click moves on), then the engine rev and the fade into the mission
function startMissionFromWorkshop() {
  if (workshop.starting || !profile.name || workshop.carding) return;
  const m = MISSIONS[workshop.mIdx || 0];
  if (m.card) { workshop.carding = true; campShowCard(m.card, () => { workshop.carding = false; startMissionGo(); }); return; }
  startMissionGo();
}
function startMissionGo() {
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
    const bk = campBikeChoice();                                            // the 80cc, or the 125 once you have won it
    for (const k in bikeChecks) bikeChecks[k].checked = k === bk;
    player.bike = BIKES[bk];
    setBikeDefaultGear(bk);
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
  if (game.quit && game.paused) { sky.clock += frameTime; if (!game.workshop) updateTitleCamera(now); }    // the title: clouds drift and the camera roams
  updateFpsMeter(realSeconds);
  pollPad(); padMenuTick(frameTime);

  while (accumulator >= FIXED_STEP) {
    stepSimulation();
    accumulator -= FIXED_STEP;
  }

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
  campUiFrame();
  if (CAMP.spinners) for (const h of CAMP.spinners) h.rotation.z += frameTime * 1.3;
  updateTouchControls();
  if (draw) { if (game.workshop) renderWorkshop(now); else renderMainScene(); }
}


// ==== CAMPAIGN BEGIN
/* ============================================================================
   CAMPAIGN
   ----------------------------------------------------------------------------
   The story missions after Mission 1. Every mission is data plus a small script:
     { id, name, blurb, level, time, act, card: [story lines], setup(M), step(M), music(M) }
   setup() builds the mission's props, targets and riders; step() runs every fixed step and moves the
   story on through M.phase. The pieces they share are here:
     * props      : boxes, cylinders and cones, optionally solid (CAMP_OBS) or rideable (CAMP_DECKS)
     * targets    : things with health that bullets hit (masts, generators, trucks, gun nests), each on a team
     * gunners    : targets that turn and shoot (a sandbag nest, Sable on her gantry)
     * vehicles   : trucks that drive a path at a set speed (escorts and convoys)
     * riders     : clan riders and co-op wingmen, using the same AI as the warehouse clan
     * scrap      : every wreck drops a crate; scrap buys parts in Rosie's garage
     * the HUD    : the objective box, markers over targets and the scrap count
   Teams: 'coop' (you, Pike, the town) and 'clan'. Bullets never hurt their own team.
   ========================================================================== */

// ---- Teams, foes and the player's parts --------------------------------------------------------
function riderTeam(r) {
  if (!r) return null;
  if (r.team) return r.team;
  if (r === player) return 'coop';
  return r.ai && r.ai.hostile ? 'clan' : null;
}
// What an AI rider is fighting right now: something with { pos, vel, crashed } (the player's state by default)
function aiFoe(rider) {
  const f = rider.ai && rider.ai.foe;
  if (f && !f.crashed && !(f.gone && f.gone())) return f;
  return player.state;
}
function playerMaxHealth() { return player.maxHealth || GUN.maxHealth; }
function gripFor(rider, g) {
  const k = rider.gripMul || 1;
  if (k === 1) return g;
  return { staticMu: g.staticMu * k, kineticMu: g.kineticMu * k, slick: g.slick };
}
CALIBERS.hunter = { id: 'hunter', name: "Sable's Rifle", color: [1.0, 0.42, 0.18], damage: 7, speed: 1.35, tracer: 2.6, semi: true, mag: 6, reserves: 8 };

// ---- Ground: palettes for the new levels, and the colour of the pads under buildings ----------
TERRAIN_PALETTES.quarry = {
  grassLow: new THREE.Color(0x8a5a3a), grassHigh: new THREE.Color(0x9b6a44), dirt: new THREE.Color(0xa8714a),
  rock: new THREE.Color(0x7d3f28), snow: new THREE.Color(0xffffff),
};
TERRAIN_PALETTES.snow = {
  grassLow: new THREE.Color(0xdfe6ee), grassHigh: new THREE.Color(0xeef3f8), dirt: new THREE.Color(0x9aa3ad),
  rock: new THREE.Color(0x5a5f66), snow: new THREE.Color(0xf4f7fb),
};
const PAD_COLORS = { dirt: new THREE.Color(0x9c7a55), asphalt: new THREE.Color(0x3b3c3f), concrete: new THREE.Color(0x76777a) };
function campPadColor(x, z) {
  const pads = LEVEL_PADS[currentLevel.id];
  for (const pd of pads) {
    const d = Math.hypot(x - pd.x, z - pd.z); if (d > pd.r + 10) continue;
    const k = 1 - smoothstep01((d - pd.r + 18) / 28);
    const m = 0.9 + 0.2 * hash2D(Math.floor(x * 0.4), Math.floor(z * 0.4));
    tempColor.lerp(PAD_COLORS[pd.color] || PAD_COLORS.dirt, 0.92 * k); tempColor.r *= m; tempColor.g *= m; tempColor.b *= m;
  }
  if (currentLevel.id === 'wavy') {                     // the dry creek bed and the railway embankment
    const c = creekDist(x, z); if (c < 22) tempColor.lerp(PAD_COLORS.dirt, 0.8 * (1 - smoothstep01((c - 10) / 12)));
    const r = railDist(x, z); if (r < 9) tempColor.lerp(_ballast, 0.85 * (1 - smoothstep01((r - 5) / 4)));
  }
  if (currentLevel.id === 'pass') {
    const d = Math.abs(x - passRoadX(z)); if (d < 12) tempColor.lerp(PAD_COLORS.dirt, 0.65 * (1 - smoothstep01((d - 7) / 5)));
  }
}
const _ballast = new THREE.Color(0x6b625a);
LEVEL_PADS.pass = [];
LEVEL_PADS.quarry = [];

// ---- Wavy Hills additions: a dry creek and an old railway embankment, both pressed into the ground ----
const CREEK = [[-2600, -300], [-1900, 400], [-1500, 1100], [-1150, 1500], [-700, 1950], [-100, 2350], [600, 2700], [1500, 2900]];
const RAIL = [[-3200, 2100], [-1600, 1500], [-400, 1050], [700, 700], [2200, 300], [3400, 100]];
function polyDist(P, x, z) {
  let best = 1e9;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i][0], az = P[i][1], bx = P[i + 1][0], bz = P[i + 1][1], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}
const creekDist = (x, z) => polyDist(CREEK, x, z);
const railDist = (x, z) => polyDist(RAIL, x, z);
function wavyHillsCampaign(x, z) {
  let h = padHeight(wavyHillsHeight, LEVEL_PADS.wavy, x, z);
  const c = creekDist(x, z);
  if (c < 40) h -= 9 * (1 - smoothstep01((c - 9) / 31));                          // the creek: a flat sandy bed about 18 wide with sloping banks
  const r = railDist(x, z);
  if (r < 30 && c > 34) h += 5 * (1 - smoothstep01((r - 5) / 25));                // the embankment, cut where it crosses the creek (a trestle spans the gap)
  return h;
}

// ---- Red Quarry: an open pit of spiral benches with one straight haul ramp, in a plateau of red rock ----
const QY = { R0: 900, R1: 230, bw: 95, bh: 16, rampAng: -Math.PI / 2, rampHalf: 0.16, wall: 0.2 };
QY.k = QY.bh / QY.bw;
function quarryHeight(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(z, x);
  const n1 = smoothNoise(x * 0.004 + 3, z * 0.004 - 7), n2 = smoothNoise(x * 0.012 - 11, z * 0.012 + 5);
  let out = 6 + 14 * n1 + 4 * n2 + Math.max(0, r - 1700) * 0.22 + Math.max(0, r - 2600) * 0.35;   // the plateau, rising to hills far off
  for (const [hx, hz, hh, hr] of [[1150, 250, 34, 120], [-1050, 520, 28, 110], [380, 1120, 40, 140]]) {   // spoil heaps beside the rim, to launch off
    const d = Math.hypot(x - hx, z - hz); if (d < hr) out += hh * (1 - (d / hr) ** 1.6);
  }
  if (r >= QY.R0) return out;
  const rimBlend = smoothstep01((QY.R0 - r) / 40);
  const depth = QY.k * (QY.R0 - Math.max(r, QY.R1));
  const u = (QY.R0 - r) / QY.bw + th / (Math.PI * 2), f = u - Math.floor(u);
  let dang = Math.abs(wrapAngle(th - QY.rampAng));
  const ramp = 1 - smoothstep01((dang - QY.rampHalf) / 0.12);                     // 1 on the haul ramp, where the benches give way to a straight slope
  const w = QY.wall + (1 - QY.wall) * ramp;
  const st = clamp((f - 1 + w) / w, 0, 1), S = st * st * (3 - 2 * st);
  const p = QY.bh * f - QY.bh * (S + (st - S) * ramp);                             // periodic in u: flat bench, then a steep face
  const fade = smoothstep01((QY.R0 - r) / QY.bw) * smoothstep01((r - QY.R1 + 20) / 60);
  const pit = -depth + p * fade;
  return out * (1 - rimBlend) + (out - 6 - 14 * n1 * 0.5 + pit) * rimBlend;
}
function quarryShade(height, x, z) {
  const band = 0.5 + 0.5 * Math.sin(height * 0.55 + smoothNoise(x * 0.02, z * 0.02) * 2);     // layered strata on the bench faces
  tempColor.multiplyScalar(0.86 + 0.18 * band);
  const r = Math.hypot(x, z);
  if (r < QY.R1 + 10) tempColor.lerp(PAD_COLORS.dirt, 0.35);
}

// ---- Snowline Pass: a road climbing a snowy valley, a gorge with a timber bridge, and an avalanche gallery ----
const PASS = { gorgeZ: 700, gorgeHalf: 60, bridgeHalf: 90, roadHalf: 9, z0: -2450, z1: 2450 };
function passRoadX(z) {
  const k = smoothstep01((Math.abs(z - PASS.gorgeZ) - 120) / 220);               // straight across the gorge
  return (260 * Math.sin(z * 0.0011) + 70 * Math.sin(z * 0.0043 + 1)) * k + 260 * Math.sin(PASS.gorgeZ * 0.0011) * (1 - k);
}
const passRoadY = z => 40 + z * 0.045;
function passHeight(x, z) {
  const rx = passRoadX(z), d = Math.abs(x - rx), base = passRoadY(z);
  const n = smoothNoise(x * 0.003 + 9, z * 0.003 - 4), n2 = smoothNoise(x * 0.011, z * 0.011);
  let h = base + 2 * n2 * smoothstep01((d - 14) / 20);
  h += Math.max(0, d - 70) * (0.55 + 0.25 * n) + Math.max(0, d - 400) * 0.6 + 80 * n * smoothstep01((d - 120) / 300);   // valley walls
  const g = Math.abs(z - PASS.gorgeZ);
  if (g < PASS.gorgeHalf + 40) h -= 260 * (1 - smoothstep01((g - PASS.gorgeHalf + 25) / 65));      // the gorge
  if (z < PASS.z0) h += (PASS.z0 - z) * 0.6; if (z > PASS.z1) h += (z - PASS.z1) * 0.6;
  return h;
}

// ---- Rideable decks (bridges, platforms) -------------------------------------------------------
function campDeckSurface(x, z, refY) {
  let best = -1e9;
  for (const d of CAMP_DECKS) {
    if (d.off || x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1) continue;
    const y = d.y(x, z);
    if (refY > y - 2.5 && y > best) best = y;                        // only when you are on it or above it (you can ride underneath)
  }
  return best;
}
function campHazardGrip(x, z) {
  for (const h of CAMP_HAZ) if ((x - h.x) ** 2 + (z - h.z) ** 2 < h.r * h.r) return OIL_GRIP;
  return null;
}
const OIL_GRIP = { staticMu: 0.22, kineticMu: 0.14, slick: true };

// ---- Prop kit ------------------------------------------------------------------------------------
// Everything a mission builds goes in CAMP.group (thrown away when the mission ends); a level's own
// buildings go in that level's group and stay. Solid props add a collider to the matching list.
const CAMP = { group: new THREE.Group(), levelGroups: {}, levelObs: {}, obs: [], decks: [], targets: [], gunners: [], vehicles: [], scrap: [], lights: [], fires: [], M: null, mats: {} };
scene.add(CAMP.group);
function campMat(color, rough = 0.85, metal = 0, extra) {
  const key = color + ':' + rough + ':' + metal + (extra ? ':' + extra : '');
  if (!CAMP.mats[key]) CAMP.mats[key] = extra === 'glow' ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  return CAMP.mats[key];
}
// A builder that puts meshes into one group and colliders into one list, with y measured from the ground
function propKit(group, obsList, hf) {
  const K = {
    group, obs: obsList, h: hf || ((x, z) => currentLevel.height(x, z)),
    add(m, cast = true) { m.castShadow = cast; m.receiveShadow = true; group.add(m); return m; },
    // a box with its base on the ground at (x, z) + y; solid adds an axis-aligned collider (rotY must be 0 or 90 degrees for that)
    box(w, h, d, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), o.mat || campMat(color, o.rough, o.metal, o.glow ? 'glow' : undefined)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) { const sw = o.rotY && Math.abs(Math.sin(o.rotY)) > 0.7 ? d : w, sd = o.rotY && Math.abs(Math.sin(o.rotY)) > 0.7 ? w : d; obsList.push({ x0: x - sw / 2, x1: x + sw / 2, z0: z - sd / 2, z1: z + sd / 2, y0: gy + y - 1, y1: gy + y + h }); }
      return m;
    },
    cyl(rt, rb, h, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg || 14, 1, !!o.open), o.mat || campMat(color, o.rough, o.metal, o.glow ? 'glow' : undefined)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotX) m.rotation.x = o.rotX; if (o.rotZ) m.rotation.z = o.rotZ; if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) obsList.push({ r: Math.max(rt, rb), x, z, y0: gy + y - 1, y1: gy + y + h });
      return m;
    },
    cone(r, h, color, x, z, y = 0, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const m = K.add(new THREE.Mesh(new THREE.ConeGeometry(r, h, o.seg || 4, 1), o.mat || campMat(color, o.rough)), o.cast !== false);
      m.position.set(x, gy + y + h / 2, z); if (o.rotY) m.rotation.y = o.rotY;
      if (o.solid) obsList.push({ r: r * 0.8, x, z, y0: gy + y - 1, y1: gy + y + h });
      return m;
    },
    // a flat sign or banner, its texture drawn by draw(ctx, w, h)
    sign(w, h, draw, x, z, y, rotY = 0, o = {}) {
      const c = document.createElement('canvas'); c.width = o.cw || 256; c.height = o.ch || Math.round(256 * h / w); draw(c.getContext('2d'), c.width, c.height);
      const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide, transparent: !!o.transparent }));
      m.position.set(x, (o.abs ? 0 : K.h(x, z)) + y, z); m.rotation.y = rotY; K.add(m, false); return m;
    },
    // a solid post-and-rail fence between two points
    fence(x0, z0, x1, z1, color = 0x6b4a2c) {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 6)), a = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; K.box(0.35, 2.2, 0.35, color, x, z, 0); }
      for (let i = 0; i < n; i++) {
        const xa = x0 + (x1 - x0) * i / n, za = z0 + (z1 - z0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n, zb = z0 + (z1 - z0) * (i + 1) / n;
        const ya = K.h(xa, za), yb = K.h(xb, zb);
        for (const hy of [0.9, 1.8]) { const m = K.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, L / n), campMat(color))); m.position.set((xa + xb) / 2, (ya + yb) / 2 + hy, (za + zb) / 2); m.rotation.y = a; m.rotation.x = -Math.atan2(yb - ya, L / n); }
      }
    },
    // a lamp: a glowing bulb plus a real point light (kept to a handful)
    lamp(x, z, y, color = 0xffc070, power = 1.2, dist = 60, o = {}) {
      const gy = o.abs ? 0 : K.h(x, z);
      const b = K.add(new THREE.Mesh(new THREE.SphereGeometry(o.size || 0.35, 10, 8), campMat(color, 1, 0, 'glow')), false); b.position.set(x, gy + y, z);
      if (o.noLight) return b;
      const l = new THREE.PointLight(color, power, dist, 2); l.position.set(x, gy + y, z); group.add(l); CAMP.lights.push(l); return b;
    },
  };
  return K;
}
// A burning fire (bonfire, barrel, wreck): flames and smoke puffed from step to step
function addFire(x, y, z, size = 1, light = true) {
  const f = { x, y, z, size, t: Math.random() * 10 };
  if (light && CAMP.fires.filter(q => q.light).length < 4) { f.light = new THREE.PointLight(0xff8a3a, 1.4 * size, 40 * size, 2); f.light.position.set(x, y + 1.5, z); CAMP.group.add(f.light); }
  CAMP.fires.push(f); return f;
}
function stepFires() {
  const cam = camera.position;
  for (const f of CAMP.fires) {
    f.t += FIXED_STEP;
    if (f.light) f.light.intensity = (1.2 + 0.35 * Math.sin(f.t * 17) + 0.2 * Math.sin(f.t * 41)) * f.size;
    if ((f.x - cam.x) ** 2 + (f.z - cam.z) ** 2 > 500 * 500) continue;
    if (Math.random() < 0.22 * f.size) spawnPuffs(f.x + (Math.random() - 0.5) * f.size, f.y + 0.4, f.z + (Math.random() - 0.5) * f.size, 1, 'flame');
    if (Math.random() < 0.06 * f.size) spawnPuffs(f.x, f.y + 1.5 * f.size, f.z, 1, 'bsmoke');
  }
}

// ---- Targets: anything with health a bullet can hit ----------------------------------------------
// { name, team, x, y, z (centre), hx, hy, hz (half sizes), hp, maxHp, mesh (group to hide or wreck), onDestroy, marker, solid }
function addTarget(o) {
  const t = Object.assign({ team: 'clan', hp: 10, alive: true, hx: 2, hy: 2, hz: 2, marker: true }, o);
  t.maxHp = t.maxHp || t.hp;
  CAMP.targets.push(t); CAMP_TARGETS.push(t);
  if (t.solid) { t.ob = { x0: t.x - t.hx, x1: t.x + t.hx, z0: t.z - t.hz, z1: t.z + t.hz, y0: t.y - t.hy - 1, y1: t.y + t.hy }; CAMP.obs.push(t.ob); rebuildCampObs(); }
  return t;
}
// The slab test: where along the segment (x0,y0,z0)+(dx,dy,dz)*t, 0..1, does it first enter a target the shooter may hit
function campSegmentHit(x0, y0, z0, dx, dy, dz, owner) {
  const ot = riderTeam(owner);
  let best = null, bt = 2;
  for (const T of CAMP_TARGETS) {
    if (!T.alive || T.team === ot || T.invulnerable === 'quiet') continue;
    if (ot === null && T.team === 'coop') continue;
    const lo = [T.x - T.hx, T.y - T.hy, T.z - T.hz], hi = [T.x + T.hx, T.y + T.hy, T.z + T.hz], o = [x0, y0, z0], d = [dx, dy, dz];
    let tn = 0, tf = 1, ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) ok = false; continue; }
      let t1 = (lo[a] - o[a]) / d[a], t2 = (hi[a] - o[a]) / d[a]; if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
      tn = Math.max(tn, t1); tf = Math.min(tf, t2); if (tn > tf) ok = false;
    }
    if (ok && tn < bt) { bt = tn; best = T; }
  }
  return best ? { t: bt, target: best } : null;
}
function campDamage(T, shooter, amount, hx, hy, hz) {
  spawnPuffs(hx, hy, hz, 3, 'spark');
  if (T.invulnerable) { if (shooter === player && T.onArmor) T.onArmor(); return; }
  T.hp = Math.max(0, T.hp - amount); T.hitAt = performance.now();
  if (shooter === player) playHitPing(T.hp <= 0);
  if (T.onHit) T.onHit(T, shooter);
  if (T.hp <= 0) destroyTarget(T);
}
function destroyTarget(T, quiet) {
  if (!T.alive) return;
  T.alive = false;
  if (T.ob) { const i = CAMP.obs.indexOf(T.ob); if (i >= 0) CAMP.obs.splice(i, 1); rebuildCampObs(); }
  if (!quiet) {
    const s = Math.max(1, (T.hx + T.hy + T.hz) / 4);
    spawnPuffs(T.x, T.y, T.z, Math.round(30 * s), 'blast'); spawnPuffs(T.x, T.y, T.z, Math.round(20 * s), 'flame'); spawnPuffs(T.x, T.y, T.z, 14, 'spark');
    if (s > 2) { spawnFlash(T.x, T.y + 1, T.z); spawnShockwave(T.x, T.z, 50, 70 * Math.min(2, s / 2), 3); }
    playWreckBoom(T.x, T.y, T.z);
    if (T.burn !== false) addFire(T.x, T.y - T.hy + 0.3, T.z, Math.min(2.5, s * 0.8), s > 1.5);
  }
  if (T.mesh) { if (T.wreck) T.wreck(T); else T.mesh.visible = false; }
  if (T.scrap && !quiet) dropScrap(T.x, T.z, T.scrap);
  botEvent('mission', 'target destroyed: ' + T.name);
  if (T.onDestroy) T.onDestroy(T);
}
// Darkens a destroyed prop and tips it over a little, instead of hiding it
function charWreck(T) {
  T.mesh.traverse(o => { if (o.isMesh) { o.material = campMat(0x1c1a18, 1); } });
  T.mesh.rotation.z += (Math.random() - 0.5) * 0.25; T.mesh.position.y -= T.hy * 0.25;
}

// ---- Gunners: targets that turn and fire at the nearest co-op rider in range ------------------
// A gunner is a target plus a stand-in "rider" that spawnBullet can fire from.
function addGunner(o) {
  const T = addTarget(Object.assign({ name: 'gun nest', hp: 18, hx: 1.6, hy: 1.4, hz: 1.6, scrap: 3 }, o));
  const gr = { state: { pos: new THREE.Vector3(T.x, T.y - 0.6, T.z), vel: new THREE.Vector3(), pitch: 0, yaw: 0, roll: 0, crashed: false },
    ai: { hostile: true }, team: T.team, gunCal: [o.cal || CALIBERS.w762, o.cal || CALIBERS.w762, CALIBERS.w762], gunOn: [true, false, false],
    spread: o.spread || 0.006, fireRate: o.rate || 7, flash: [0, 0, 0], gunCharge: [1, 1, 1], volley: 0, range: o.range || 260, burst: Math.floor(Math.random() * 300), isGunner: true, T };
  T.gunner = gr; CAMP.gunners.push(gr);
  return T;
}
function stepGunners() {
  for (const g of CAMP.gunners) {
    if (!g.T.alive) continue;
    const s = g.state; s.pos.set(g.T.x, g.T.y - 0.6, g.T.z);
    let foe = null, fd = g.range;
    for (const r of [player].concat(aiRiders)) {
      if (!r.state || r.state.crashed || r.dead || riderTeam(r) === g.team || riderTeam(r) === null) continue;
      const d = Math.hypot(r.state.pos.x - s.pos.x, r.state.pos.y - s.pos.y, r.state.pos.z - s.pos.z); if (d < fd) { fd = d; foe = r; }
    }
    if (g.T.head) g.T.head.rotation.y = s.yaw;
    if (!foe) continue;
    const fs = foe.state, k = bulletWorldScale, lead = fd / (GUN.muzzleSpeed * g.gunCal[0].speed);
    const ax = fs.pos.x - s.pos.x + fs.vel.x * k * lead, az = fs.pos.z - s.pos.z + fs.vel.z * k * lead;
    const ay = fs.pos.y + 0.9 - (s.pos.y + 1.1) + fs.vel.y * k * lead + 0.5 * GUN.gravity * lead * lead;
    s.yaw = Math.atan2(ax, az);
    g.burst = (g.burst + 1) % stepsFor(260);
    if (g.burst > stepsFor(110)) continue;                                        // short bursts, then a pause
    const speed = Math.hypot(fs.vel.x, fs.vel.z) * k;
    g.spread = Math.min(0.05, (g.baseSpread || (g.baseSpread = g.spread)) + 0.0001 * speed);
    g.aimDir = _hAim.set(ax, ay, az).normalize();
    if (g.gunCal[0].semi) {
      g.gunCharge[0] += g.fireRate * FIXED_STEP; if (g.gunCharge[0] >= 1) { g.gunCharge[0] = 0; spawnBullet(g, 0); playGunSoundAt(s.pos, g.gunCal[0]); }
    } else {
      g.gunCharge[0] += g.fireRate * FIXED_STEP;
      while (g.gunCharge[0] >= 1) { g.gunCharge[0] -= 1; spawnBullet(g, 0); g.sfx = ((g.sfx || 0) + 1) % 3; if (!g.sfx) playGunSoundAt(s.pos, g.gunCal[0]); }
    }
    g.flash[0] = 0;
  }
}
function playGunSoundAt(pos, cal) {
  const p = player.state.pos, level = 0.55 * (1 - Math.min(1, Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z) / 340));
  if (level > 0.03) playGunSound(level, 0, cal);
}
// A sandbag nest with a gun on a tripod and a gunner in clan colours
function buildGunNest(K, x, z, y = 0, o = {}) {
  const g = new THREE.Group(); const gy = (o.abs ? 0 : K.h(x, z)) + y;
  g.position.set(x, gy, z); K.group.add(g);
  const bag = campMat(0x8b7a55, 1);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; if (Math.abs(wrapAngle(a - (o.open || 0))) < 0.4) continue; const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 0.8), bag); m.position.set(Math.cos(a) * 2.3, 0.3 + (i % 2) * 0.04, Math.sin(a) * 2.3); m.rotation.y = -a + Math.PI / 2; m.castShadow = true; g.add(m); const m2 = m.clone(); m2.position.y += 0.55; m2.rotation.y += 0.3; g.add(m2); }
  const head = new THREE.Group(); head.position.y = 0.2; g.add(head);
  const leg = campMat(0x2b2b2b, 0.5, 0.6);
  for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), leg); const a = i * 2.1; m.position.set(Math.cos(a) * 0.35, 0.6, Math.sin(a) * 0.35); m.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); g.add(m); }
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 2.2), leg); gun.position.set(0, 1.2, 0.6); head.add(gun);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.4), campMat(0x1c1c22)); body.position.set(0, 1.0, -0.6); head.add(body);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), campMat(0x7a1010, 0.4)); helm.position.set(0, 1.62, -0.6); head.add(helm);
  const T = addGunner(Object.assign({ x, y: gy + 1.2, z, mesh: g, wreck: charWreck }, o.target || {}));
  T.head = head;
  return T;
}

// ---- Scrap: every wreck drops a crate; ride through it to collect -------------------------------
function dropScrap(x, z, n) {
  const y = getTerrainHeight(x, z);
  const g = new THREE.Group(); g.position.set(x, y + 1.1, z); CAMP.group.add(g);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 1.0), campMat(0x7a5a30, 0.9)); g.add(crate);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.18, 1.04), campMat(0xd9a521, 0.4, 0.6)); g.add(band);
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.6, 24), new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.95; g.add(glow);
  CAMP.scrap.push({ x, y: y + 1.1, z, n, g, ph: Math.random() * 6, t: 0 });
}
function stepScrap() {
  const ps = player.state; if (!ps) return;
  const t = performance.now() / 1000;
  for (let i = CAMP.scrap.length - 1; i >= 0; i--) {
    const c = CAMP.scrap[i];
    c.g.rotation.y = t * 1.4 + c.ph; c.g.position.y = c.y + Math.sin(t * 2.2 + c.ph) * 0.15;
    if (ps.crashed) continue;
    const dx = ps.pos.x - c.x, dz = ps.pos.z - c.z, dy = ps.pos.y + 0.8 - c.y;
    if (dx * dx + dz * dz + dy * dy < 4.2 * 4.2) {
      CAMP.scrap.splice(i, 1); CAMP.group.remove(c.g);
      const ms = game.mission; if (ms) { ms.scrap = (ms.scrap || 0) + c.n; }
      playScrapPickup(); flashScrap(c.n);
    }
  }
}
function campOnWreck(rider) {
  const ms = game.mission; if (!ms || ms.done) return;
  if (riderTeam(rider) !== 'clan') return;
  ms.wrecks = (ms.wrecks || 0) + 1;
  const s = rider.state;
  dropScrap(s.pos.x + (Math.random() - 0.5) * 3, s.pos.z + (Math.random() - 0.5) * 3, rider.ai && rider.ai.boss ? 12 : rider.scrapValue || 3);
}
function playScrapPickup() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  [[520, 0], [780, 0.06], [1040, 0.12]].forEach(([f, dt]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, now + dt); g.gain.linearRampToValueAtTime(0.08, now + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.14); o.connect(g); g.connect(out); o.start(now + dt); o.stop(now + dt + 0.16); });
  const len = Math.floor(ctx.sampleRate * 0.12), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 2500; g.gain.value = 0.3;
  src.connect(hp); hp.connect(g); g.connect(out); src.start(now);
}
// A short burst of CB radio static before each line someone says on the radio
function playRadioSquelch() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const len = Math.floor(ctx.sampleRate * 0.22), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (i < len * 0.15 ? i / (len * 0.15) : Math.pow(1 - (i - len * 0.15) / (len * 0.85), 1.5));
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9; g.gain.value = 0.16;
  src.connect(bp); bp.connect(g); g.connect(out); src.start(now);
  const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(1250, now + 0.2); og.gain.setValueAtTime(0.0001, now + 0.2); og.gain.linearRampToValueAtTime(0.035, now + 0.21); og.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
  o.connect(og); og.connect(out); o.start(now + 0.2); o.stop(now + 0.32);
}

// ---- Vehicles: a truck that drives along a path of points at a set speed --------------------------
// path: [[x, z], ...]; speed in world units a second; y from yf(x, z) (the road surface)
function buildTruck(kind, color) {
  const g = new THREE.Group();
  const m = c => campMat(c, 0.7, 0.2);
  const add = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(3.4, 0.5, 11), m(0x222222), 0, 1.1, 0);                                   // chassis
  add(new THREE.BoxGeometry(3.3, 2.6, 2.8), m(color), 0, 2.6, 4.0);                                   // cab
  add(new THREE.BoxGeometry(3.0, 0.9, 0.1), campMat(0x9fd3ff, 0.1, 0.3), 0, 3.2, 5.42);               // windscreen
  add(new THREE.BoxGeometry(3.4, 0.7, 0.3), m(0xbfbfbf), 0, 1.3, 5.6);                                // bumper
  for (const sx of [-1.05, 1.05]) add(new THREE.SphereGeometry(0.22, 10, 8), campMat(0xfff3c0, 1, 0, 'glow'), sx, 1.9, 5.55);
  if (kind === 'tanker') {
    const tank = add(new THREE.CylinderGeometry(1.55, 1.55, 7.2, 18), m(0xc9ccd1), 0, 2.85, -1.7); tank.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.6, 0.3, 7), m(0xb5271f), 0, 4.45, -1.7);
  } else if (kind === 'pickup') {
    add(new THREE.BoxGeometry(3.2, 1.1, 6), m(color), 0, 1.9, -2.2);
    add(new THREE.BoxGeometry(3.4, 0.25, 0.25), m(0x333333), 0, 3.3, -0.4);
  } else {
    add(new THREE.BoxGeometry(3.3, 3.2, 7.4), m(0xd8cdb5), 0, 3.0, -1.6);
  }
  const wheels = [];
  for (const z of [3.8, -0.6, -3.6]) for (const sx of [-1.5, 1.5]) { const w = add(new THREE.CylinderGeometry(0.75, 0.75, 0.5, 14), m(0x151515), sx, 0.75, z); w.rotation.z = Math.PI / 2; wheels.push(w); }
  scene.add(g); g.userData.wheels = wheels;
  return g;
}
function addVehicle(o) {
  const v = Object.assign({ s: 0, speed: 20, stopped: false, kind: 'box', color: 0x2f5d8a, team: 'coop', hp: 60, yf: (x, z) => currentLevel.height(x, z) }, o);
  v.mesh = buildTruck(v.kind, v.color); v.mesh.parent.remove(v.mesh); CAMP.group.add(v.mesh);
  const P = v.path; v.cum = [0]; for (let i = 1; i < P.length; i++) v.cum.push(v.cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  v.len = v.cum[v.cum.length - 1];
  v.T = addTarget({ name: v.name || 'truck', team: v.team, hp: v.hp, hx: 2.2, hy: 2.2, hz: 5.5, mesh: v.mesh, marker: v.marker !== false, burn: true, wreck: T => { charWreck(T); v.dead = true; }, onDestroy: v.onDestroy, invulnerable: v.invulnerable, onArmor: v.onArmor, scrap: v.scrap });
  v.ob = { r: 4.2, x: 0, z: 0, y0: 0, y1: 0, moving: true }; CAMP.obs.push(v.ob); rebuildCampObs();
  v.state = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), crashed: false, gone: () => !v.T.alive };
  CAMP.vehicles.push(v); placeVehicle(v);
  return v;
}
function vehicleAt(v, s) {
  const P = v.path; let i = 0; while (i < P.length - 2 && v.cum[i + 1] < s) i++;
  const L = v.cum[i + 1] - v.cum[i] || 1, t = clamp((s - v.cum[i]) / L, 0, 1);
  return { x: P[i][0] + (P[i + 1][0] - P[i][0]) * t, z: P[i][1] + (P[i + 1][1] - P[i][1]) * t, yaw: Math.atan2(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) };
}
function placeVehicle(v) {
  const q = vehicleAt(v, v.s), q2 = vehicleAt(v, Math.min(v.len, v.s + 6)), q0 = vehicleAt(v, Math.max(0, v.s - 6));
  const y = v.fallY !== undefined ? v.fallY : v.yf(q.x, q.z);
  const yawT = Math.atan2(q2.x - q0.x, q2.z - q0.z);
  v.yaw = v.yaw === undefined ? yawT : v.yaw + wrapAngle(yawT - v.yaw) * 0.08;
  const px = v.mesh.position.x, pz = v.mesh.position.z;
  v.mesh.position.set(q.x, y, q.z); v.mesh.rotation.y = v.yaw;
  const yf = v.yf(q2.x, q2.z), yb = v.yf(q0.x, q0.z); if (v.fallY === undefined) v.mesh.rotation.x = -Math.atan2(yf - yb, 12) * 0.9;
  v.state.vel.set((q.x - px) / bulletWorldScale / FIXED_STEP * 0, 0, 0);
  v.state.vel.x = (q.x - px) / FIXED_STEP / bulletWorldScale; v.state.vel.z = (q.z - pz) / FIXED_STEP / bulletWorldScale;
  v.state.pos.set(q.x, y + 1.6, q.z);
  Object.assign(v.T, { x: q.x, y: y + 2.4, z: q.z });
  v.ob.x = q.x; v.ob.z = q.z; v.ob.y0 = y - 1; v.ob.y1 = y + 4.5;
  if (!v.T.alive) v.ob.y1 = v.ob.y0 - 10;           // a wreck no longer blocks
}
function stepVehicles() {
  for (const v of CAMP.vehicles) {
    if (v.dead) { if (v.falling) { v.fallV = (v.fallV || 0) + 40 * FIXED_STEP; v.fallY -= v.fallV * FIXED_STEP; if (v.fallY < currentLevel.height(v.mesh.position.x, v.mesh.position.z)) { v.fallY = currentLevel.height(v.mesh.position.x, v.mesh.position.z); v.falling = false; spawnPuffs(v.mesh.position.x, v.fallY + 1, v.mesh.position.z, 60, 'blast'); playWreckBoom(v.mesh.position.x, v.fallY, v.mesh.position.z); } placeVehicle(v); } continue; }
    let sp = v.stopped ? 0 : v.speed;
    if (v.blockAt && v.blockAt()) sp = 0;
    v.curSpeed = (v.curSpeed || 0) + clamp(sp - (v.curSpeed || 0), -30 * FIXED_STEP, 8 * FIXED_STEP);
    v.s = Math.min(v.len, v.s + v.curSpeed * FIXED_STEP);
    for (const w of v.mesh.userData.wheels) w.rotation.x += v.curSpeed * FIXED_STEP / 0.75;
    placeVehicle(v);
    if (v.s >= v.len && !v.arrived) { v.arrived = true; if (v.onArrive) v.onArrive(v); }
    const ps = player.state;                                               // a truck shoves a bike out of its way
    if (ps && !ps.crashed && Math.hypot(ps.pos.x - v.ob.x, ps.pos.z - v.ob.z) < 5 && Math.abs(ps.pos.y - v.ob.y0) < 6 && v.curSpeed > 4) { ps.vel.x += Math.sin(v.yaw) * 0.5; ps.vel.z += Math.cos(v.yaw) * 0.5; }
  }
}
function rebuildCampObs() {
  CAMP_OBS.length = 0;
  for (const o of CAMP.levelObs[currentLevel.id] || []) CAMP_OBS.push(o);
  for (const o of CAMP.obs) CAMP_OBS.push(o);
  CAMP_OBS_VER++;
  CAMP_DECKS.length = 0;
  for (const d of (CAMP.levelDecks || {})[currentLevel.id] || []) CAMP_DECKS.push(d);
  for (const d of CAMP.decks) CAMP_DECKS.push(d);
}

// ---- Campaign riders: the clan and your wingmen, on the warehouse clan's AI --------------------------
const PIKE_PALETTE = { bike: 0x8a6d3b, jersey: 0x9c6b3a, pants: 0x3b3226, helmet: 0xd9c9a3, backPatch: true };
const COOP_PALETTE = { bike: 0x3f6f9e, jersey: 0x2f5d8a, pants: 0x27313d, helmet: 0xe8e1d0, backPatch: true };
const SABLE_PALETTE = { bike: 0x2a1f2f, jersey: 0x3a1636, pants: 0x161616, helmet: 0xb32d54, backPatch: 'claws' };
const LYNX_PALETTE = { bike: 0x0b0b0d, jersey: 0x0b0b0d, pants: 0x0b0b0d, helmet: 0xd4a017, backPatch: 'claws' };
// o: { x, z, yaw, team, palette, bike, hp, power, job: fn(rider) -> {x, z} or null (attack), foe: fn(rider) -> state, name, scale, boss }
function addCampRider(o) {
  const team = o.team || 'clan';
  const bike = o.bike || (Math.random() < 0.5 ? BIKES.b80 : BIKES.b125);
  const base = team === 'clan' ? (bike === BIKES.b80 ? 1.05 : 0.55) : (bike === BIKES.b80 ? 1.25 : 0.72);
  const setup = Object.assign({}, AI_CONFIG.setup, { power: AI_CONFIG.setup.power * base * (o.power || 1) });
  const rider = createRider({ palette: o.palette || (team === 'clan' ? HOSTILE_PALETTE : COOP_PALETTE), setup, onCrash: team === 'clan' ? onHostileCrash : onCoopCrash, bike });
  rider.team = team; rider.pwrBase = setup.power; rider.catchup = 1; rider.campName = o.name;
  rider.ai = { target: { x: o.x, z: o.z }, speedRoll: Math.random(), wobblePhase: Math.random() * 100, stuntTimer: 0, respawnTimer: 0, stuckSteps: 0, replanCooldown: 0,
    hostile: true, camp: true, mode: 'attack', fleeAt: 0, wreckTimer: 0, remove: false, burst: Math.floor(Math.random() * 200), breakTimer: 0, breakX: 0, breakZ: 0, circle: Math.random() < 0.5 ? 1 : -1,
    job: o.job || null, foeFn: o.foe || null, foeT: 0 };
  rider.caliber = CALIBERS.hostile; rider.spread = 0.0025; rider.fireRate = team === 'clan' ? 8 : 10;
  const n = CAMP.riderN = (CAMP.riderN || 0) + 1;
  rider.gunOn = [n % 2 === 0, n % 2 === 1]; rider.gunLink = true;
  rider.gunCal = [CALIBERS[n % 3 ? 'w762' : 'mm9'], CALIBERS[n % 2 ? 'mm9' : 'w762'], CALIBERS.w762];
  placeRider(rider, o.x, o.z, o.yaw || 0);
  rider.maxHealth = rider.health = o.hp || 12;
  if (o.scale) { rider.bossScale = o.scale; }
  if (o.aura) addBossAura(rider);
  if (o.boss) { rider.ai.boss = true; rider.ai.glideLine = o.glideLine; rider.ai.noRun = !!o.noRun; rider.ai.noGlide = !o.glide; if (!o.glide) rider.ai.glided = true; }
  if (o.scrap) rider.scrapValue = o.scrap;
  aiRiders.push(rider);
  return rider;
}
function onCoopCrash(rider) {
  rider.ai.wreckTimer = stepsFor(400);
  botEvent('mission', 'co-op rider down: ' + (rider.campName || 'rider'));
  const M = CAMP.M; if (M && M.onCoopDown) M.onCoopDown(rider);
}
// Steering for campaign riders: their job (a place to go) or, for wingmen, staying near you when nothing is close
function campAiTarget(rider) {
  const ai = rider.ai, s = rider.state;
  if (--ai.foeT <= 0) { ai.foeT = stepsFor(40); ai.foe = ai.foeFn ? ai.foeFn(rider) : rider.team === 'coop' ? nearestOf(rider, 'clan', 320) : null; }
  if (ai.job) {
    const j = ai.job(rider);
    if (j) { ai.target.x = j.x; ai.target.z = j.z; ai.jobBrake = !!j.brake; return true; }
  }
  if (rider.team === 'coop' && !(ai.foe && !ai.foe.crashed)) {          // a wingman with nobody to fight rides along beside you
    const ps = player.state, side = (rider.id % 2 ? 1 : -1) * 14, cy = Math.cos(ps.yaw), sy = Math.sin(ps.yaw);
    ai.target.x = ps.pos.x + sy * 18 + cy * side; ai.target.z = ps.pos.z + cy * 18 - sy * side;
    return true;
  }
  return false;
}
// The nearest living rider (or truck, or target with a state) of a team, as a foe state
function nearestOf(rider, team, range = 1e9) {
  const s = rider.state; let best = null, bd = range;
  const pool = team === 'coop' ? [player].concat(aiRiders) : aiRiders;
  for (const r of pool) { if (r === rider || !r.state || r.dead || r.state.crashed || riderTeam(r) !== team) continue; const d = Math.hypot(r.state.pos.x - s.pos.x, r.state.pos.z - s.pos.z); if (d < bd) { bd = d; best = r.state; } }
  return best;
}
// A static target as something a rider can aim at
function targetFoe(T) { if (!T._foe) T._foe = { pos: new THREE.Vector3(T.x, T.y - 0.9, T.z), vel: new THREE.Vector3(), get crashed() { return !T.alive; } }; T._foe.pos.set(T.x, T.y - 0.9, T.z); return T._foe; }
const liveClan = () => aiRiders.filter(r => r.team === 'clan' && !r.dead && !r.state.crashed);
const allClanDown = () => !aiRiders.some(r => r.team === 'clan' && !r.dead && !r.state.crashed);

// ---- The running mission --------------------------------------------------------------------------
// M: { m (the mission), ms (game.mission), phase, t (steps since start), data, objs: [{ text, done }], timer (seconds left or null) }
function campClear() {
  const M = CAMP.M; CAMP.M = null;
  if (M && M.m.cleanup) M.m.cleanup(M);
  for (let i = CAMP.group.children.length - 1; i >= 0; i--) {
    const o = CAMP.group.children[i]; CAMP.group.remove(o);
    o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material && c.material.map) { c.material.map.dispose(); c.material.dispose(); } });
  }
  CAMP.targets.length = 0; CAMP_TARGETS.length = 0; CAMP.gunners.length = 0; CAMP.vehicles.length = 0; CAMP.scrap.length = 0; CAMP.fires.length = 0; CAMP.lights.length = 0;
  CAMP.obs.length = 0; CAMP.decks.length = 0; CAMP_HAZ.length = 0; CAMP.riderN = 0;
  for (const k in CAMP.levelHide || {}) CAMP.levelHide[k].visible = true;
  rebuildCampObs();
  campHud.root.style.display = 'none';
  player.powerMul = 1; player.gripMul = 1; player.maxHealth = undefined; player.slowUntil = 0;
}
function campStart(m) {
  const ms = game.mission;
  const M = { m, ms, phase: 'start', t: 0, data: {}, objs: [], timer: null, marks: [] };
  CAMP.M = M; ms.camp = M; ms.scrap = 0; ms.wrecks = 0;
  const K = propKit(CAMP.group, CAMP.obs);
  M.K = K;
  if (m.setup) m.setup(M, K);
  rebuildCampObs();
  campHud.root.style.display = 'block';
  campHud.title.textContent = m.name.replace(/^Mission (\d+): /, '$1 \u00b7 ').toUpperCase();
  campRenderObjs(M);
  if (m.brief) setTimeout(() => { if (CAMP.M === M && !game.paused) campSayList(M, m.brief); }, 900);
}
// Lines said one after another over the radio: [[who, text], ...]
function campSayList(M, lines, then) {
  const go = i => {
    if (CAMP.M !== M || M.ms.done || M.failed) return;
    if (i >= lines.length) { if (then) then(); return; }
    const [who, text] = lines[i];
    speakLine(text, undefined, () => setTimeout(() => go(i + 1), 450), who);
  };
  go(0);
}
function campSay(M, who, text, then) { campSayList(M, [[who, text]], then); }
function campObjectives(M, list) { M.objs = list.map(t => typeof t === 'string' ? { text: t, done: false } : t); campRenderObjs(M); }
function campTick(M, i) { if (M.objs[i] && !M.objs[i].done) { M.objs[i].done = true; campRenderObjs(M); playObjectiveDone(); } }
function campRenderObjs(M) {
  campHud.list.innerHTML = M.objs.map(o => '<div class="co-row' + (o.done ? ' done' : '') + '"><span class="co-box">' + (o.done ? '&#10003;' : '') + '</span>' + o.text + (o.count ? ' <b>' + o.count() + '</b>' : '') + '</div>').join('');
}
function campFail(M, why) {
  if (M.failed || M.ms.done) return;
  M.failed = true; dbgLog('MISSION FAILED: ' + why);
  document.getElementById('mission-fail-why').textContent = why;
  setTimeout(() => { if (CAMP.M === M && !game.quit) { game.missionFailed = true; setPaused(true); } }, 1600);
}
function campWin(M) {
  if (M.failed || M.ms.done) return;
  dbgLog('CAMPAIGN MISSION WON');
  setTimeout(() => { if (CAMP.M === M && !M.ms.done && !game.quit) missionSuccess(); }, 1800);
  M.winning = true;
}
function playObjectiveDone() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  [[392, 0], [523, 0.09], [659, 0.18]].forEach(([f, dt]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, now + dt); g.gain.linearRampToValueAtTime(0.12, now + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.35); o.connect(g); g.connect(out); o.start(now + dt); o.stop(now + dt + 0.4); });
}
function stepCampaign() {
  stepScrap();
  const M = CAMP.M;
  if (!M) return;
  if (game.mission !== M.ms) return;
  stepFires();
  for (let i = CAMP_HAZ.length - 1; i >= 0; i--) if (CAMP_HAZ[i].until < simTime) { const h = CAMP_HAZ.splice(i, 1)[0]; if (h.mesh) CAMP.group.remove(h.mesh); }
  if (M.ms.done || M.failed) return;
  M.ms.steps++; M.t++;
  stepGunners(); stepVehicles();
  if (M.timer !== null && !M.winning) { M.timer -= FIXED_STEP; if (M.timer <= 0) { M.timer = 0; if (M.onTimeout) M.onTimeout(M); } }
  if (player.slowUntil && simTime > player.slowUntil) { player.slowUntil = 0; player.powerMul = player.basePowerMul || 1; }
  if (!M.winning && M.m.step) M.m.step(M, M.K);
}
const secs = n => stepsFor(n * 60);                    // steps in n seconds
const near = (st, x, z, d) => st && Math.hypot(st.pos.x - x, st.pos.z - z) < d;

// ---- Mission HUD: objectives, a timer, markers over what matters ---------------------------------------
const campHud = (() => {
  const root = document.createElement('div'); root.id = 'camp-hud'; root.style.display = 'none';
  root.innerHTML = '<div class="ch-title"></div><div class="ch-list"></div><div class="ch-timer"></div><div class="ch-scrap"></div>';
  document.body.appendChild(root);
  const marks = document.createElement('div'); marks.id = 'camp-marks'; document.body.appendChild(marks);
  return { root, title: root.querySelector('.ch-title'), list: root.querySelector('.ch-list'), timer: root.querySelector('.ch-timer'), scrap: root.querySelector('.ch-scrap'), marks, pool: [] };
})();
function flashScrap(n) {
  const el = campHud.scrap; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  showToast('+' + n + ' SCRAP');
}
let toastEl = null, toastT = 0;
function showToast(text) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'camp-toast'; document.body.appendChild(toastEl); }
  toastEl.textContent = text; toastEl.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.style.opacity = 0; }, 1300);
}
const _mk = new THREE.Vector3();
function campUiFrame() {
  const ms = game.mission, show = !!ms && !game.quit && !game.paused;
  const M = CAMP.M && ms === CAMP.M.ms ? CAMP.M : null;
  const marks = [];
  if (show) {
    if (M) {
      for (const T of CAMP.targets) if (T.alive && T.marker) marks.push({ x: T.x, y: T.y + T.hy + 2, z: T.z, kind: T.team === 'coop' ? 'ally' : 'goal', label: T.label || T.name, hp: T.hp / T.maxHp, hit: T.hitAt && performance.now() - T.hitAt < 400 });
      for (const k of M.marks) if (!k.off) marks.push(Object.assign({ kind: 'goal' }, typeof k.at === 'function' ? k.at() : k));
      for (const r of aiRiders) if (r.team === 'coop' && r.campName && !r.dead && !r.state.crashed) marks.push({ x: r.state.pos.x, y: r.state.pos.y + 3.5, z: r.state.pos.z, kind: 'ally', label: r.campName, hp: r.health / r.maxHealth });
      if (M.timer !== null) { const t = Math.ceil(M.timer), mm = Math.floor(t / 60), ss = t % 60; campHud.timer.textContent = mm + ':' + (ss < 10 ? '0' : '') + ss; campHud.timer.style.display = 'block'; campHud.timer.classList.toggle('low', t <= 20); }
      else campHud.timer.style.display = 'none';
    }
    if (profileHas('binoculars')) for (const r of aiRiders) if (riderTeam(r) === 'clan' && !r.dead && !r.state.crashed) marks.push({ x: r.state.pos.x, y: r.state.pos.y + 3 * (r.bossScale || 1), z: r.state.pos.z, kind: r.ai.boss ? 'boss' : 'enemy', label: r.campName || (r.ai.boss ? 'BOSS' : '') });
    const sc = (ms.scrap || 0); campHud.scrap.textContent = 'SCRAP ' + sc;
    campHud.scrap.style.display = M || sc ? 'block' : 'none';
    if (!M && sc) campHud.root.style.display = 'block', campHud.title.textContent = '', campHud.list.innerHTML = '', campHud.timer.style.display = 'none';
  } else if (!ms) campHud.root.style.display = 'none';
  const W = window.innerWidth, H = window.innerHeight, cam = camera.position;
  let used = 0;
  for (const k of marks) {
    _mk.set(k.x, k.y, k.z);
    const dist = Math.hypot(k.x - cam.x, k.y - cam.y, k.z - cam.z);
    if ((k.kind === 'enemy') && dist > 600) continue;
    _mk.project(camera);
    let x = (_mk.x * 0.5 + 0.5) * W, y = (-_mk.y * 0.5 + 0.5) * H, off = false;
    if (_mk.z > 1) { x = W - x; y = H - y; off = true; }                           // behind you: flip, then pin to the edge
    if (off || x < 24 || x > W - 24 || y < 24 || y > H - 24) {
      off = true; const cx = W / 2, cy = H / 2, dx = x - cx, dy = y - cy, s = Math.min((W / 2 - 34) / Math.abs(dx || 1e-6), (H / 2 - 34) / Math.abs(dy || 1e-6));
      x = cx + dx * s; y = cy + dy * s;
    }
    let el = campHud.pool[used];
    if (!el) { el = document.createElement('div'); el.className = 'cm'; el.innerHTML = '<i></i><span></span>'; campHud.marks.appendChild(el); campHud.pool.push(el); }
    used++;
    el.className = 'cm ' + k.kind + (off ? ' off' : '') + (k.hit ? ' hit' : '');
    el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    const txt = (k.label ? k.label + ' ' : '') + (k.kind === 'enemy' ? '' : Math.round(dist / 1.3) + ' yd');
    const sp = el.lastChild; if (sp.textContent !== txt) sp.textContent = txt;
    el.style.display = 'block';
  }
  for (let i = used; i < campHud.pool.length; i++) campHud.pool[i].style.display = 'none';
}

// ---- Story cards: a still of the place, a few typed lines, read by Rosie -----------------------------------
function campShowCard(card, onDone) {
  const el = document.getElementById('story-card');
  const lv = LEVELS.find(l => l.id === card.level) || LEVELS[1];
  const cv = document.getElementById('sc-photo'), c = cv.getContext('2d');
  c.filter = 'sepia(0.85) contrast(1.15) brightness(0.92)';
  c.drawImage(renderLevelPreview(lv), 0, 0, cv.width, cv.height);
  c.filter = 'none';
  for (let i = 0; i < 2600; i++) { c.fillStyle = 'rgba(' + (Math.random() < 0.5 ? '0,0,0' : '255,240,210') + ',' + (Math.random() * 0.12) + ')'; c.fillRect(Math.random() * cv.width, Math.random() * cv.height, 1.5, 1.5); }
  if (card.mark) { const pv = lv.preview, mx = ((card.mark[0] - pv.cx) / pv.w + 0.5) * cv.width, my = (0.5 - (card.mark[1] - pv.cz) / pv.h) * cv.height; c.strokeStyle = '#b3261e'; c.lineWidth = 4; c.beginPath(); c.ellipse(mx, my, 22, 16, -0.2, 0, 7); c.stroke(); }
  document.getElementById('sc-kicker').textContent = card.kicker || '';
  document.getElementById('sc-title').textContent = card.title || '';
  const body = document.getElementById('sc-text'); body.innerHTML = '';
  const lines = card.lines || [];
  el.style.display = 'flex'; el.classList.remove('out');
  let i = 0, ch = 0, live = true, timer = 0, voiceOn = false;
  const typeNext = () => {
    if (!live) return;
    if (i >= lines.length) { document.getElementById('sc-next').classList.add('ready'); return; }
    let p = body.children[i]; if (!p) { p = document.createElement('p'); body.appendChild(p); }
    ch++; p.textContent = lines[i].slice(0, ch);
    if (ch % 3 === 0) playTypeTick();
    if (ch >= lines[i].length) { i++; ch = 0; timer = setTimeout(typeNext, 380); } else timer = setTimeout(typeNext, 22);
  };
  typeNext();
  if (window.speechSynthesis && !audio.muted && card.read !== false) {
    try {
      const voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)), V = VOICES.rosie;
      const u = new SpeechSynthesisUtterance(lines.join(' '));
      u.voice = voices.find(v => V.pick[0].test(v.name)) || voices.find(v => /^en-US/i.test(v.lang)) || voices[0] || null;
      u.pitch = V.pitch; u.rate = 1.0; u.volume = clamp(volume.master / 100, 0, 1);
      speechSynthesis.cancel(); speechSynthesis.speak(u); voiceOn = true;
    } catch (e) {}
  }
  const finish = () => {
    if (!live) return;
    if (i < lines.length) { clearTimeout(timer); body.innerHTML = lines.map(l => '<p>' + l.replace(/</g, '&lt;') + '</p>').join(''); i = lines.length; document.getElementById('sc-next').classList.add('ready'); return; }   // first press: show it all
    live = false; clearTimeout(timer);
    if (voiceOn) try { speechSynthesis.cancel(); } catch (e) {}
    window.removeEventListener('keydown', onKey, true); el.removeEventListener('click', finish);
    document.getElementById('sc-next').classList.remove('ready');
    el.classList.add('out'); setTimeout(() => { el.style.display = 'none'; onDone && onDone(); }, 450);
  };
  const onKey = e => { if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } };
  window.addEventListener('keydown', onKey, true); el.addEventListener('click', finish);
  CAMP.cardFinish = finish;
}
function playTypeTick() {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running') return;
  const ctx = audio.ctx, now = ctx.currentTime, out = getAudioOut(ctx).sfx;
  const len = Math.floor(ctx.sampleRate * 0.025), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); src.buffer = buf; bp.type = 'bandpass'; bp.frequency.value = 2400 + Math.random() * 900; g.gain.value = 0.22;
  src.connect(bp); bp.connect(g); g.connect(out); src.start(now);
}

// ---- Music: each mission names its tune, and a boss fight always gets the Commander's Theme ----
function campMusic(ms) {
  const M = ms.camp; if (!M) return null;
  if (ms.done) return 1;
  if (aiRiders.some(r => r.ai && r.ai.boss && !r.dead && r.ai.mode === 'glide')) return 5;
  if (aiRiders.some(r => r.ai && r.ai.boss && !r.dead && !r.state.crashed && Math.hypot(r.state.pos.x - player.state.pos.x, r.state.pos.z - player.state.pos.z) < 500)) return 3;
  return M.music !== undefined ? M.music : M.m.music !== undefined ? M.m.music : 0;
}

// ---- The player's campaign profile: scrap, parts bought, things unlocked -----------------------------
const PARTS = [
  { id: 'armor', name: 'Armor plates', desc: '+20 health each', costs: [12, 22, 34], unlock: 'armor' },
  { id: 'engine', name: 'Engine tune', desc: '+6% power each', costs: [10, 20, 32] },
  { id: 'tires', name: 'Grippy tyres', desc: '+7% grip each', costs: [14, 26], unlock: 'tires' },
];
function profileHas(u) { return !!(profile.camp && profile.camp.unlocks && profile.camp.unlocks[u]); }
function campProfileDefaults() { return { scrap: 0, parts: { armor: 0, engine: 0, tires: 0 }, unlocks: {}, ammo: 'mm9', bike: 'b80' }; }
function campLoadProfile() {
  profile.camp = campProfileDefaults();
  if (!profile.name) return;
  try { const c = JSON.parse(loadSetting(profileKey(profile.name, 'camp'), 'null')); if (c) { Object.assign(profile.camp, c); profile.camp.parts = Object.assign({ armor: 0, engine: 0, tires: 0 }, c.parts || {}); profile.camp.unlocks = c.unlocks || {}; } } catch (e) {}
}
function campSaveProfile() { if (profile.name && profile.camp) saveSetting(profileKey(profile.name, 'camp'), JSON.stringify(profile.camp)); }
// What the garage fits for a mission: health, power and grip from the parts, the bike and the rounds you picked
function campApplyParts() {
  const c = profile.camp || campProfileDefaults();
  player.maxHealth = GUN.maxHealth + 20 * (c.parts.armor || 0);
  player.health = player.maxHealth;
  player.basePowerMul = player.powerMul = 1 + 0.06 * (c.parts.engine || 0);
  player.gripMul = 1 + 0.07 * (c.parts.tires || 0);
}
function campBikeChoice() { return profileHas('b125') && profile.camp.bike === 'b125' ? 'b125' : 'b80'; }
function campAmmoChoice() {
  const a = profile.camp && profile.camp.ammo;
  if (a === 'hunter' && profileHas('hunter')) return 'hunter';
  if (a === 'w762' && profileHas('w762')) return 'w762';
  return 'mm9';
}
// After a win: scrap banked, the mission's reward unlocked, and a few lines for the debrief
function campReward(ms) {
  const m = ms.m, c = profile.camp || (profile.camp = campProfileDefaults());
  const lines = [];
  const sc = ms.scrap || 0; c.scrap += sc;
  lines.push(['Wrecks', String(ms.wrecks || 0)], ['Scrap collected', String(sc)]);
  if (m.reward) for (const [key, label] of m.reward) { if (!c.unlocks[key]) { c.unlocks[key] = true; lines.push(['Reward', label]); } }
  campSaveProfile();
  return lines;
}

// ---- The levels' own buildings: built the first time a level is loaded, then kept -------------------
CAMP.levelDecks = {}; CAMP.levelHide = {}; CAMP.level = {};
function campOnLevel(level) {
  for (const id in CAMP.levelGroups) CAMP.levelGroups[id].visible = id === level.id;
  if (!CAMP.levelGroups[level.id] && LEVEL_BUILDERS[level.id]) {
    const g = new THREE.Group(); scene.add(g); CAMP.levelGroups[level.id] = g;
    CAMP.levelObs[level.id] = []; CAMP.levelDecks[level.id] = [];
    CAMP.level[level.id] = {};
    const K = propKit(g, CAMP.levelObs[level.id], (x, z) => level.height(x, z));
    K.decks = CAMP.levelDecks[level.id];
    LEVEL_BUILDERS[level.id](K, CAMP.level[level.id]);
  }
  rebuildCampObs();
}
// Weathered board-and-tin textures, drawn once
const CAMP_TEX = {};
function campTex(name) {
  if (CAMP_TEX[name]) return CAMP_TEX[name];
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  if (name === 'boards' || name === 'boardsRed' || name === 'boardsBlue' || name === 'boardsGreen') {
    const base = { boards: [140, 110, 78], boardsRed: [150, 62, 46], boardsBlue: [70, 96, 120], boardsGreen: [86, 110, 80] }[name];
    for (let x = 0; x < 128; x += 16) { const k = 0.8 + Math.random() * 0.3; g.fillStyle = 'rgb(' + base.map(v => Math.round(v * k)).join(',') + ')'; g.fillRect(x, 0, 16, 128); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, 0, 1.5, 128); }
    for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(255,240,220,' + Math.random() * 0.08 + ')'; g.fillRect(Math.random() * 128, Math.random() * 128, 1, 4 + Math.random() * 10); }
  } else if (name === 'tin') {
    for (let x = 0; x < 128; x += 8) { g.fillStyle = x % 16 ? '#8f969c' : '#a7aeb3'; g.fillRect(x, 0, 8, 128); }
    for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(140,70,30,' + (0.15 + Math.random() * 0.25) + ')'; g.beginPath(); g.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 2 + Math.random() * 18, 0, 0, 7); g.fill(); }
  } else if (name === 'container') {
    g.fillStyle = '#8a3b22'; g.fillRect(0, 0, 128, 128); for (let x = 0; x < 128; x += 10) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 3, 128); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(60,30,10,' + Math.random() * 0.4 + ')'; g.fillRect(Math.random() * 128, Math.random() * 128, 6, 6); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; CAMP_TEX[name] = t; return t;
}
function texMat(name, rx = 1, ry = 1, rough = 0.9, metal = 0) { const t = campTex(name).clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: metal }); }
// Painted signs and the clan's claw mark
function drawSign(text, bg = '#e8dcc0', fg = '#3a2a1a', font = 'bold 56px Georgia, serif') {
  return (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 3);
    for (let i = 0; i < 300; i++) { g.fillStyle = 'rgba(0,0,0,' + Math.random() * 0.08 + ')'; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); } };
}
function drawClaw(bg = null, col = '#b3261e') {
  return (g, w, h) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.strokeStyle = col; g.lineCap = 'round';
    for (let i = 0; i < 3; i++) { g.lineWidth = w * 0.07; g.beginPath(); const x = w * (0.3 + i * 0.2); g.moveTo(x - w * 0.12, h * 0.12); g.quadraticCurveTo(x + w * 0.02, h * 0.5, x + w * 0.12, h * 0.9); g.stroke(); }
  };
}
// A western shop front: a box with a tall false front and a painted sign
function shopFront(K, x, z, w, d, h, tex, sign, facing) {
  const gy = K.h(x, z), m = texMat(tex, w / 8, h / 8);
  const b = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)); b.position.set(x, gy + h / 2, z);
  K.obs.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: gy - 1, y1: gy + h });
  const roof = K.add(new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.4, d + 1), campMat(0x4b4a48, 0.9))); roof.position.set(x, gy + h + 0.2, z);
  const fz = z + facing * (d / 2 + 0.15);
  const front = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, 0.3), m)); front.position.set(x, gy + h + 1.6, fz);
  if (sign) K.sign(w * 0.75, 2.2, drawSign(sign), x, fz + facing * 0.2, h + 1.6, facing < 0 ? Math.PI : 0, { cw: 512 });
  const porch = K.add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, 3), campMat(0x6b4a2c))); porch.position.set(x, gy + h * 0.62, z + facing * (d / 2 + 1.5));
  for (const sx of [-1, 1]) K.box(0.3, h * 0.62, 0.3, 0x5a3d26, x + sx * (w / 2 - 0.4), z + facing * (d / 2 + 2.8), 0);
  const door = K.add(new THREE.Mesh(new THREE.BoxGeometry(2, 3.4, 0.1), campMat(0x2b1d12))); door.position.set(x, gy + 1.7, z + facing * (d / 2 + 0.06));
  for (const sx of [-1, 1]) { const win = K.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 0.1), campMat(0x1a2530, 0.2, 0.2)), false); win.position.set(x + sx * w * 0.28, gy + 2.6, z + facing * (d / 2 + 0.06)); }
  return b;
}
function waterTower(K, x, z, Tgt) {
  const g = new THREE.Group(), gy = K.h(x, z); g.position.set(x, gy, z); K.group.add(g);
  const wood = campMat(0x6b4a2c), add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = true; g.add(o); return o; };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { add(new THREE.BoxGeometry(0.6, 16, 0.6), wood, sx * 4, 8, sz * 4); K.obs.push({ r: 0.6, x: x + sx * 4, z: z + sz * 4, y0: gy - 1, y1: gy + 16 }); }
  for (const y of [5, 11]) { add(new THREE.BoxGeometry(8.6, 0.3, 0.3), wood, 0, y, 4); add(new THREE.BoxGeometry(8.6, 0.3, 0.3), wood, 0, y, -4); add(new THREE.BoxGeometry(0.3, 0.3, 8.6), wood, 4, y, 0); add(new THREE.BoxGeometry(0.3, 0.3, 8.6), wood, -4, y, 0); }
  add(new THREE.CylinderGeometry(5.5, 5.5, 7, 20), texMat('boards', 6, 1), 0, 19.5, 0);
  add(new THREE.ConeGeometry(6.2, 2.6, 20), campMat(0x3f3f3f), 0, 24.3, 0);
  for (const y of [17, 22]) add(new THREE.TorusGeometry(5.55, 0.12, 6, 24), campMat(0x2a2a2a, 0.5, 0.6), 0, y, 0).rotation.x = Math.PI / 2;
  return g;
}
function windmill(K, x, z) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); K.group.add(g);
  const steel = campMat(0x8a8f94, 0.5, 0.6);
  for (const a of [0, 1, 2, 3]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 18, 6), steel); const dx = (a % 2 ? 1 : -1) * 1.6, dz = (a < 2 ? 1 : -1) * 1.6; leg.position.set(dx * 0.5, 9, dz * 0.5); leg.rotation.set(-dz * 0.08, 0, dx * 0.08); g.add(leg); }
  K.obs.push({ r: 2, x, z, y0: gy - 1, y1: gy + 18 });
  const hub = new THREE.Group(); hub.position.set(0, 18.5, 0.8); g.add(hub);
  for (let i = 0; i < 14; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.4, 0.05), steel); b.position.set(Math.sin(i / 14 * 6.283) * 2.2, Math.cos(i / 14 * 6.283) * 2.2, 0); b.rotation.z = -i / 14 * 6.283; hub.add(b); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 3), campMat(0xd8d2c0)); tail.position.set(0, 18.5, -2.2); g.add(tail);
  CAMP.spinners = CAMP.spinners || []; CAMP.spinners.push(hub);
}
function fuelTank(K, x, z, rotY, color = 0xc9ccd1) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); g.rotation.y = rotY; K.group.add(g);
  const t = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 11, 20), campMat(color, 0.4, 0.5)); t.rotation.z = Math.PI / 2; t.position.y = 3.4; t.castShadow = true; g.add(t);
  for (const sx of [-4, 0, 4]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 4.4), campMat(0x444444)); s.position.set(sx, 0.7, 0); g.add(s); }
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 1, 20), campMat(0xb5271f, 0.6)); band.rotation.z = Math.PI / 2; band.position.y = 3.4; g.add(band);
  return g;
}

const LEVEL_BUILDERS = {
  // Wavy Hills: Saltwell (the co-op town), the dry creek and railway, the old gas station and the drive-in
  wavy(K, L) {
    const T = LEVEL_PADS.wavy[0], tx = T.x, tz = T.z;
    // main street runs along x; the shops face it from both sides
    const shops = [[-1, -90, 'GENERAL STORE', 'boards'], [-1, -55, 'SALOON', 'boardsRed'], [-1, -20, 'FEED & SEED', 'boards'], [-1, 25, 'POST OFFICE', 'boardsBlue'], [1, -95, 'HOTEL', 'boardsGreen'], [1, -60, 'DINER', 'boardsRed'], [1, 30, 'HARDWARE', 'boards']];
    for (const [side, dx, name, tex] of shops) shopFront(K, tx + dx, tz + side * 28, 15, 18, 6 + (Math.abs(dx) % 3), tex, name, -side);
    // Rosie's garage: a big tin shed at the end of the street
    const gx = tx + 50, gz = tz + 85;
    const shed = K.add(new THREE.Mesh(new THREE.BoxGeometry(30, 10, 22), texMat('tin', 4, 1.4, 0.6, 0.4))); shed.position.set(gx, K.h(gx, gz) + 5, gz);
    K.obs.push({ x0: gx - 15, x1: gx + 15, z0: gz - 11, z1: gz + 11, y0: K.h(gx, gz) - 1, y1: K.h(gx, gz) + 10 });
    const sroof = K.add(new THREE.Mesh(new THREE.CylinderGeometry(15.5, 15.5, 22.6, 20, 1, false, -Math.PI / 2, Math.PI), texMat('tin', 6, 2, 0.6, 0.4))); sroof.rotation.x = Math.PI / 2; sroof.rotation.z = Math.PI / 2; sroof.scale.set(1, 1, 0.3); sroof.position.set(gx, K.h(gx, gz) + 10, gz);
    K.sign(18, 3, drawSign("ROSIE'S GARAGE", '#f0e3c2', '#8a2b1a', 'bold 60px Georgia, serif'), gx, gz - 11.3, 7.5, Math.PI, { cw: 768 });
    K.lamp(gx - 6, gz - 12, 8.5, 0xffd08a, 1, 40, { noLight: true });
    L.garage = { x: gx, z: gz - 20 };
    // the water tower and the fuel depot (the town's lifeblood: the clan goes for these in Homestead)
    L.tower = { x: tx - 60, z: tz + 70 }; waterTower(K, L.tower.x, L.tower.z);
    L.depot = { x: tx + 70, z: tz - 40 };
    fuelTank(K, L.depot.x, L.depot.z - 6, 0); fuelTank(K, L.depot.x, L.depot.z + 6, 0);
    K.obs.push({ x0: L.depot.x - 6, x1: L.depot.x + 6, z0: L.depot.z - 9, z1: L.depot.z + 9, y0: K.h(L.depot.x, L.depot.z) - 1, y1: K.h(L.depot.x, L.depot.z) + 6 });
    { const px = tx + 30, pz = tz - 130, gy = K.h(px, pz);                       // pump island under a canopy at the town's gate
      for (const sx of [-6, 6]) for (const sz of [-4, 4]) K.box(0.5, 5.5, 0.5, 0xd8d2c0, px + sx, pz + sz, 0, { solid: true });
      const can = K.box(15, 0.8, 11, 0xd8d2c0, px, pz, 5.5); K.box(15.2, 0.5, 11.2, 0xb5271f, px, pz, 5.2);
      for (const sx of [-2.5, 2.5]) { K.box(1.1, 1.9, 0.8, 0xb5271f, px + sx, pz, 0.2, { solid: true }); K.box(0.9, 0.5, 0.82, 0xf0e3c2, px + sx, pz, 1.4); } }
    windmill(K, tx - 125, tz - 55);
    K.fence(tx - 130, tz - 120, tx - 80, tz - 120); K.fence(tx - 130, tz - 120, tx - 130, tz - 70); K.fence(tx - 130, tz - 70, tx - 105, tz - 70);
    K.sign(10, 2.6, drawSign('SALTWELL  pop. 212'), tx - 14, tz - 158, 3.2, 0, { cw: 512 }); K.box(0.4, 3, 0.4, 0x5a3d26, tx - 18, tz - 158, 0); K.box(0.4, 3, 0.4, 0x5a3d26, tx - 10, tz - 158, 0);
    for (const dx of [-110, -40, 10, 60]) { const lz = tz + (dx % 20 ? 10 : -10); K.lamp(tx + dx, lz, 5, 0xffc070, 1, 40, { noLight: true }); K.box(0.25, 5, 0.25, 0x333333, tx + dx, lz, 0, { solid: true }); }
    for (let i = 0; i < 6; i++) K.cyl(0.6, 0.6, 1.4, [0x2d6a4f, 0xb5271f, 0x8a8f94][i % 3], tx + 16 + (i % 3) * 1.4, tz + 50 + Math.floor(i / 3) * 1.4, 0, { solid: i === 0 });
    // the railway: rails and sleepers along the embankment, and a timber trestle where it crosses the creek
    buildRailway(K, L);
    // culvert pipes lying on the creek banks, and a few dead trees
    for (const [x, z, a] of [[-1700, 760, 0.6], [-950, 1700, 0.9], [200, 2580, 1.2]]) { const m = K.cyl(2.2, 2.2, 9, 0x8a8a86, x, z, 0, { open: true, rotZ: Math.PI / 2, rotY: a }); m.position.y += 1.2 - 4.5; K.obs.push({ r: 3, x, z, y0: K.h(x, z) - 1, y1: K.h(x, z) + 4 }); }
    // the old gas station on the flats
    { const G = LEVEL_PADS.wavy[1], x = G.x, z = G.z; L.gas = { x, z };
      for (const sx of [-9, 9]) for (const sz of [-6, 6]) K.box(0.7, 6, 0.7, 0xe8e1d0, x + sx, z + sz, 0, { solid: true });
      K.box(22, 1, 16, 0xe8e1d0, x, z, 6); K.box(22.2, 0.7, 16.2, 0x2f6f9e, x, z, 6.6);
      K.decks.push({ x0: x - 11, x1: x + 11, z0: z - 8, z1: z + 8, y: () => K.h(x, z) + 7.4 });           // you can land on the canopy roof
      for (const sx of [-4, 4]) { K.box(1.3, 2.1, 0.9, 0xe8e1d0, x + sx, z, 0, { solid: true }); K.box(1.1, 0.6, 0.92, 0xb5271f, x + sx, z, 1.4); }
      const bld = shopFront(K, x, z + 26, 18, 12, 5, 'boardsBlue', 'GAS  EATS', -1);
      K.sign(4, 7, (g, w, h) => { g.fillStyle = '#2f6f9e'; g.fillRect(0, 0, w, h); g.fillStyle = '#f0e3c2'; g.font = 'bold 60px Georgia'; g.textAlign = 'center'; g.fillText('GAS', w / 2, h * 0.35); g.fillStyle = '#ffd24a'; g.fillText('29\u00a2', w / 2, h * 0.7); }, x - 16, z - 10, 9, 0, { cw: 160, ch: 280 });
      K.box(0.5, 9, 0.5, 0x555555, x - 16, z - 10.3, 0, { solid: true });
      for (let i = 0; i < 4; i++) K.box(2.2, 0.9, 1.3, 0x1b1b1b, x + 14 + i * 0.3, z + 4 + i * 1.1, i * 0.85);     // a stack of old tyres
      K.box(5, 1.8, 3, 0x6e4a33, x - 18, z + 14, 0, { solid: true, rotY: 0 }); }                         // a rusted car body
    // the drive-in theater
    { const D = LEVEL_PADS.wavy[2], x = D.x, z = D.z; L.drivein = { x, z };
      const sx0 = x, sz0 = z + 115, gy = K.h(sx0, sz0);
      for (const px of [-24, -8, 8, 24]) K.box(1.2, 14, 1.2, 0x5a5a5a, sx0 + px, sz0 + 1.5, 0, { solid: true });
      const scr = K.box(64, 26, 1.2, 0xe9e4d8, sx0, sz0, 12, { rough: 1 }); L.screen = scr;
      K.box(66, 1, 2.5, 0x3a3a3a, sx0, sz0, 38);
      for (let row = 0; row < 6; row++) for (let i = -5; i <= 5; i++) { const px = x + i * 11, pz = z - 20 + row * 16; K.box(0.25, 1.4, 0.25, 0x3a3a3a, px, pz, 0, { solid: true }); K.box(0.6, 0.45, 0.3, 0x9a9a9a, px, pz, 1.4); }
      L.booth = { x, z: z - 75 };
      shopFront(K, x, z - 75, 20, 10, 5, 'boardsRed', 'SNACK BAR', 1);
      K.sign(16, 5, drawSign('STARLITE DRIVE-IN', '#2b1a40', '#ffcf5a', 'bold 64px Georgia'), x - 40, z - 140, 7, 0, { cw: 768 });
      K.box(0.5, 7, 0.5, 0x333333, x - 47, z - 140.3, 0, { solid: true }); K.box(0.5, 7, 0.5, 0x333333, x - 33, z - 140.3, 0, { solid: true });
      for (const [fx0, fz0, fx1, fz1] of [[x - 120, z - 125, x + 120, z - 125], [x - 120, z - 125, x - 120, z + 125], [x + 120, z - 125, x + 120, z + 125]]) K.fence(fx0, fz0, fx1, fz1, 0x5a4636); }
  },

  // Red Quarry: the crusher and workshop sheds on the pit floor, the conveyor up to the rim, floodlights and parked haul trucks
  quarry(K, L) {
    const fy = K.h(0, 0);
    L.floorY = fy;
    // the crusher: a tall steel box with a hopper on top
    K.box(14, 16, 12, 0x6a6e72, 60, 40, 0, { solid: true, metal: 0.5, rough: 0.6 });
    const hop = K.cone(9, 7, 0x7b7f84, 60, 40, 16, { seg: 4, rotY: Math.PI / 4 }); hop.rotation.x = Math.PI;
    K.box(3, 3, 18, 0x2b2b2b, 60, 58, 3);
    // the conveyor: a long inclined belt on stilts from the crusher up past the benches to the rim
    { const x0 = 60, z0 = 64, x1 = 60, z1 = 760, y0 = fy + 18, y1 = K.h(x1, z1) + 14, n = 14, L2 = Math.hypot(x1 - x0, z1 - z0);
      const belt = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.0, L2), campMat(0x34383c, 0.7, 0.4))); belt.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); belt.rotation.x = -Math.atan2(y1 - y0, L2);
      const rail = K.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.2, L2), campMat(0xd9a521, 0.5, 0.3))); rail.position.copy(belt.position); rail.position.y += 1.2; rail.rotation.x = belt.rotation.x;
      for (let i = 1; i < n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, gy = K.h(x, z), top = y0 + (y1 - y0) * t; if (top - gy < 2) continue; K.box(0.7, top - gy, 0.7, 0x5a5e62, x - 1.6, z, 0, { solid: true }); K.box(0.7, top - gy, 0.7, 0x5a5e62, x + 1.6, z, 0, { solid: true }); }
      L.gantry = { x: 60, z: 300, y: y0 + (y1 - y0) * ((300 - z0) / (z1 - z0)) + 1.6 }; }
    // the workshop yard on the pit floor: two steel sheds
    for (const [x, z] of [[-90, -30], [-90, 40]]) { const gy = K.h(x, z); const s = K.add(new THREE.Mesh(new THREE.BoxGeometry(26, 9, 20), texMat('tin', 4, 1, 0.6, 0.4))); s.position.set(x, gy + 4.5, z); K.obs.push({ x0: x - 13, x1: x + 13, z0: z - 10, z1: z + 10, y0: gy - 1, y1: gy + 9 }); K.box(27, 0.6, 21, 0x4b4f53, x, z, 9); }
    L.yard = { x: -90, z: 5 };
    // floodlight towers round the floor and the rim
    L.flood = [];
    for (const [x, z] of [[160, -120], [-170, 120], [0, 180], [-40, -170]]) { K.box(0.8, 22, 0.8, 0x555a5e, x, z, 0, { solid: true }); K.box(5, 2.4, 1, 0x2a2a2a, x, z, 22); const lp = K.lamp(x, z, 23.2, 0xfff3d0, 0, 1, { noLight: true, size: 0.9 }); L.flood.push(lp); }
    // parked haul trucks on the benches
    for (const [x, z, a] of [[-430, 230, 0.4], [380, -320, 2.1], [-260, -560, -0.6]]) { const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); g.rotation.y = a; K.group.add(g);
      const add = (w, h, d, c, px, py, pz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), campMat(c, 0.7, 0.2)); o.position.set(px, py, pz); o.castShadow = true; g.add(o); };
      add(7, 3, 9, 0xd9a521, 0, 4.5, -1); add(5, 3, 3.5, 0xd9a521, 0, 4, 5.5); for (const sx of [-3.4, 3.4]) for (const sz of [-3, 4.5]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.4, 14), campMat(0x151515)); w.rotation.z = Math.PI / 2; w.position.set(sx, 1.6, sz); g.add(w); }
      K.obs.push({ r: 6, x, z, y0: gy - 1, y1: gy + 7 }); }
    // rock piles on the floor, warning signs at the rim
    for (const [x, z, r] of [[130, -40, 9], [-20, 120, 7], [20, -110, 8]]) K.cone(r, r * 0.8, 0x8a5a3a, x, z, 0, { seg: 7, solid: true, rough: 1 });
    K.sign(8, 3, drawSign('DANGER  BLASTING', '#ffd24a', '#1a1a1a', 'bold 44px Arial'), -40, -960, 2.5, 0, { cw: 512 }); K.box(0.3, 3, 0.3, 0x333333, -43, -960.3, 0); K.box(0.3, 3, 0.3, 0x333333, -37, -960.3, 0);
  },

  // Snowline Pass: marker poles, a toll hut, an avalanche gallery over the road, and the timber bridge across the gorge
  pass(K, L) {
    const ry = z => passRoadY(z);
    for (let z = PASS.z0 + 40; z < PASS.z1; z += 45) { if (Math.abs(z - PASS.gorgeZ) < PASS.bridgeHalf + 10) continue; for (const sd of [-1, 1]) { const x = passRoadX(z) + sd * (PASS.roadHalf + 2.5); K.box(0.22, 3.2, 0.22, 0xff6b1a, x, z, 0, { solid: true }); K.box(0.24, 0.5, 0.24, 0x111111, x, z, 2.4); } }
    // the toll hut and its barrier
    { const z = -1650, x = passRoadX(z) + PASS.roadHalf + 6; shopFront(K, x, z, 6, 5, 3.4, 'boardsRed', 'TOLL', -1); K.box(0.4, 1.2, 0.4, 0x333333, x - 5, z - 4, 0); const arm = K.box(12, 0.3, 0.3, 0xffffff, x - 11, z - 4, 1.2); L.tollArm = arm; }
    // the avalanche gallery: a concrete roof on columns, open on the valley side
    { const za = -720, zb = -520;
      for (let z = za; z <= zb; z += 20) { const x = passRoadX(z); K.box(1.4, 7.5, 1.4, 0x9a9a96, x + PASS.roadHalf + 2, z, 0, { solid: true }); K.box(1.4, 7.5, 1.4, 0x9a9a96, x - PASS.roadHalf - 2, z, 0, { solid: true }); }
      for (let z = za; z < zb; z += 10) { const x = passRoadX(z + 5); const r = K.add(new THREE.Mesh(new THREE.BoxGeometry(PASS.roadHalf * 2 + 7, 1.2, 10.4), campMat(0x8c8c88, 0.95))); r.position.set(x, ry(z + 5) + 8.1, z + 5); const s = K.add(new THREE.Mesh(new THREE.BoxGeometry(PASS.roadHalf * 2 + 7, 0.6, 10.4), campMat(0xf4f7fb, 0.9))); s.position.set(x, ry(z + 5) + 9, z + 5); }
      L.gallery = { za, zb }; }
    // the bridge over the gorge: a timber deck on trestle piers
    buildPassBridge(K, L);
    // a snowed-in cabin and a fuel dump on the far side, where the convoy is headed
    shopFront(K, passRoadX(2200) - 34, 2200, 12, 9, 4, 'boards', 'PASS LODGE', 1);
    for (let i = 0; i < 5; i++) K.cyl(0.7, 0.7, 1.6, 0x2d6a4f, passRoadX(2300) + 18 + i * 1.6, 2300, 0, { solid: i === 0 });
  },
};
// ---- The railway on Wavy Hills -------------------------------------------------------------------
function buildRailway(K, L) {
  const pts = [];
  for (let i = 0; i < RAIL.length - 1; i++) { const [ax, az] = RAIL[i], [bx, bz] = RAIL[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 3); for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n, Math.atan2(bx - ax, bz - az)]); }
  // where the line crosses the creek, the embankment is cut and a trestle carries it
  let cross = null;
  for (const p of pts) { const c = creekDist(p[0], p[1]); if (!cross || c < cross.c) cross = { c, x: p[0], z: p[1], a: p[2] }; }
  const deckY = wavyHillsHeight(cross.x, cross.z) + 5.4;
  const tieGeo = new THREE.BoxGeometry(2.8, 0.25, 0.5), ties = new THREE.InstancedMesh(tieGeo, campMat(0x4a3526), pts.length);
  const railGeo = new THREE.BoxGeometry(0.14, 0.2, 3.1), rails = new THREE.InstancedMesh(railGeo, campMat(0x6f6a66, 0.4, 0.7), pts.length * 2);
  const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  pts.forEach((p, i) => {
    const onTrestle = Math.hypot(p[0] - cross.x, p[1] - cross.z) < 46;
    const y = onTrestle ? deckY : K.h(p[0], p[1]) + 0.1;
    q.setFromAxisAngle(WORLD_UP, p[2]);
    ties.setMatrixAt(i, M4.compose(v.set(p[0], y, p[1]), q, one));
    for (const sd of [-1, 1]) rails.setMatrixAt(i * 2 + (sd > 0), M4.compose(v.set(p[0] + Math.cos(p[2]) * 0.72 * sd, y + 0.2, p[1] - Math.sin(p[2]) * 0.72 * sd), q, one));
  });
  ties.castShadow = false; rails.castShadow = false; ties.receiveShadow = true; K.group.add(ties); K.group.add(rails);
  // the trestle: timber bents every 8 units under a deck you can ride across (or under)
  const ux = Math.sin(cross.a), uz = Math.cos(cross.a);
  for (let d = -44; d <= 44; d += 8) {
    const x = cross.x + ux * d, z = cross.z + uz * d, gy = wavyHillsCampaign(x, z), hgt = deckY - gy;
    if (hgt < 1) continue;
    for (const sd of [-1, 1]) { const px = x + Math.cos(cross.a) * 1.3 * sd, pz = z - Math.sin(cross.a) * 1.3 * sd; K.cyl(0.25, 0.3, hgt, 0x5a3d26, px, pz, 0, { abs: true }).position.y = gy + hgt / 2; K.obs.push({ r: 0.4, x: px, z: pz, y0: gy - 1, y1: deckY - 0.5 }); }
    const cap = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.4, 0.5), campMat(0x5a3d26))); cap.position.set(x, deckY - 0.3, z); cap.rotation.y = cross.a;
  }
  const deck = K.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 92), campMat(0x6b4a2c))); deck.position.set(cross.x, deckY - 0.1, cross.z); deck.rotation.y = cross.a;
  const half = 46, wid = 1.9;
  K.decks.push({ x0: cross.x - 50, x1: cross.x + 50, z0: cross.z - 50, z1: cross.z + 50, y: (x, z) => {
    const dx = x - cross.x, dz = z - cross.z, al = dx * ux + dz * uz, lat = dx * uz - dz * ux;
    return Math.abs(al) < half && Math.abs(lat) < wid ? deckY + 0.1 : -1e9; } });
  L.trestle = { x: cross.x, z: cross.z, y: deckY };
}
// ---- The bridge on Snowline Pass ---------------------------------------------------------------------
function buildPassBridge(K, L) {
  const zc = PASS.gorgeZ, half = PASS.bridgeHalf, x = passRoadX(zc), w = PASS.roadHalf + 1;
  const g = new THREE.Group(); K.group.add(g);
  const deckMat = campMat(0x6b4a2c), timber = campMat(0x4a3526);
  for (let z = zc - half; z < zc + half; z += 6) { const p = new THREE.Mesh(new THREE.BoxGeometry(w * 2, 0.5, 5.6), deckMat); p.position.set(x, passRoadY(z + 3) - 0.25, z + 3); p.receiveShadow = true; p.castShadow = true; g.add(p); }
  for (const sd of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.2, half * 2), timber); r.position.set(x + sd * w, passRoadY(zc) + 0.6, zc); r.rotation.x = -Math.atan(0.045); g.add(r); }
  for (let z = zc - half + 15; z < zc + half - 5; z += 30) { const top = passRoadY(z) - 0.5, bot = passHeight(x, z); const pier = new THREE.Mesh(new THREE.BoxGeometry(w * 1.6, top - bot, 2), timber); pier.position.set(x, (top + bot) / 2, z); pier.castShadow = true; g.add(pier); }
  const deck = { x0: x - w, x1: x + w, z0: zc - half, z1: zc + half, y: (px, pz) => passRoadY(pz) + 0.05 };
  K.decks.push(deck);
  L.bridge = { g, deck, x, zc, half };
  // two crates of charges strapped under the middle (Mission 9 can blow them)
  L.chargeAt = { x: x + w + 0.6, y: passRoadY(zc) - 1.4, z: zc };
}
// Drops the bridge into the gorge (and puts it back for the next visit)
function collapseBridge(on) {
  const L = CAMP.level.pass; if (!L || !L.bridge) return;
  L.bridge.deck.off = !!on;
  L.bridge.g.children.forEach((c, i) => { if (on) { c.userData.y0 = c.userData.y0 === undefined ? c.position.y : c.userData.y0; c.position.y -= 60 + (i % 5) * 25; c.rotation.z = (i % 3 - 1) * 0.6; } else if (c.userData.y0 !== undefined) { c.position.y = c.userData.y0; c.rotation.z = 0; } });
}

// ---- Mission helpers --------------------------------------------------------------------------------
const dist2 = (a, x, z) => Math.hypot(a.pos.x - x, a.pos.z - z);
function setStart(x, z, yaw) { spawnOverride = { x, z, yaw }; resetPlayer(); camBase = null; }
// A wave of clan riders round (x, z), each given the same job and foe rules
function clanWave(n, x, z, o = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + Math.random() * 0.5, d = (o.spread || 25) * (0.5 + Math.random() * 0.5);
    out.push(addCampRider(Object.assign({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, yaw: o.yaw !== undefined ? o.yaw : Math.atan2(player.state.pos.x - x, player.state.pos.z - z) }, o)));
  }
  return out;
}
// Riders who go for a target (a building, a truck) unless you come close, then turn on you
function raidJob(getT, near = 100) {
  return {
    job: r => { const T = getT(r); if (!T || !T.alive || dist2(player.state, r.state.pos.x, r.state.pos.z) < near && !player.state.crashed) return null;
      const a = simTime * 0.25 + r.id * 1.7, rr = T.ring || 36; return { x: T.x + Math.cos(a) * rr, z: T.z + Math.sin(a) * rr }; },
    foe: r => { const T = getT(r); return (!T || !T.alive || (dist2(player.state, r.state.pos.x, r.state.pos.z) < near + 20 && !player.state.crashed)) ? player.state : (T.state || targetFoe(T)); },
  };
}
function addPike(x, z, yaw, o = {}) {
  return addCampRider(Object.assign({ x, z, yaw, team: 'coop', palette: PIKE_PALETTE, bike: BIKES.b80, hp: 60, name: 'PIKE', power: 1.05 }, o));
}
function mountainPoint(S, yaw, d) { return { x: S.x + Math.sin(yaw) * d, z: S.z + Math.cos(yaw) * d }; }
function bannerAt(K, x, z, y, rotY = 0) { K.box(0.25, y + 2.5, 0.25, 0x333333, x, z, 0, { solid: true }); K.sign(2.4, 3.2, drawClaw('#1b1b1f'), x + Math.cos(rotY) * 1.3, z - Math.sin(rotY) * 1.3, y + 0.8, rotY, { cw: 128, ch: 170 }); }
function tent(K, x, z, rotY = 0, c = 0x6d6a4e) { const m = K.cone(3.2, 3.4, c, x, z, 0, { seg: 4, rotY: rotY + Math.PI / 4 }); K.obs.push({ r: 2.6, x, z, y0: K.h(x, z) - 1, y1: K.h(x, z) + 3.4 }); return m; }
function drums(K, x, z, n = 4) { for (let i = 0; i < n; i++) K.cyl(0.55, 0.55, 1.5, [0x2d6a4f, 0xb5271f, 0x31475e][i % 3], x + (i % 2) * 1.2, z + Math.floor(i / 2) * 1.2, 0, { solid: i === 0 }); }
// A destructible prop whose look is a group built by fn(K, group-local add)
function propTarget(K, x, z, o, build) {
  const gy = K.h(x, z), g = new THREE.Group(); g.position.set(x, gy, z); K.group.add(g);
  build(g, (geo, c, px, py, pz, opt = {}) => { const m = new THREE.Mesh(geo, opt.mat || campMat(c, opt.rough || 0.8, opt.metal || 0, opt.glow ? 'glow' : undefined)); m.position.set(px, py, pz); m.castShadow = !opt.glow; m.receiveShadow = true; g.add(m); return m; });
  return addTarget(Object.assign({ x, y: gy + (o.hy || 2), z, mesh: g, wreck: charWreck }, o));
}
function generator(K, x, z, name) {
  return propTarget(K, x, z, { name, hp: 100, hx: 2.4, hy: 1.6, hz: 1.6, solid: true, scrap: 4 }, (g, add) => {
    add(new THREE.BoxGeometry(4.6, 2.4, 3), 0x3f6b3a, 0, 1.2, 0); add(new THREE.BoxGeometry(1.2, 1.2, 0.2), 0xffd24a, 1.2, 1.6, 1.55, { glow: true });
    add(new THREE.CylinderGeometry(0.25, 0.25, 1.8, 8), 0x333333, -1.5, 3.0, 0); });
}
function nightLights(on) { player.lights = on; }
const ROSIE = 'rosie', PIKE = 'pike';

// ---- The ten missions ---------------------------------------------------------------------------------
// Mission 1 is the warehouse mission as it always was (its own code above); the campaign gives it a story card and a debrief.
Object.assign(MISSIONS[0], {
  act: 1, music: undefined,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'The Big Break', level: 'big', mark: [80, 372], lines: [
    'Somebody has been emptying the co-op warehouses on the Big Hills road.',
    'Fuel, tyres, spare parts. The valley runs on them, and the shelves keep coming up bare.',
    'Rosie runs the co-op garage and the radio. She pays riders who can fight in salvage, and today she is paying you.',
    'Go and see who is in the first warehouse.'] },
  reward: [['glider', 'Hang glider'], ['mg', "The Commander's machine guns"]],
});

MISSIONS.push(
// ---------------- 2. Lookout ----------------
{ name: 'Mission 2: Lookout', blurb: 'Knock out the clan radio on the summit at dawn', level: 'big', ready: true, camp: true, act: 1, time: 0.255, music: 2,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Lookout', level: 'big', mark: [-1000, 62000], lines: [
    'The Commander is ash, and in his wreck you found a map with a circle drawn on the top of the giant mountain.',
    "Rosie's guess: a lookout. From up there the clan can watch every truck on every road in the valley.",
    'Get up there before the sun does. Knock out their radio, and do not let anyone ride down to warn the others.'] },
  brief: [[ROSIE, "Morning, sugar. That mast on the summit is how they talk to the valley."], [ROSIE, 'Knock it down before they finish their call.']],
  reward: [['binoculars', "Scout's binoculars: clan riders marked on screen"]],
  setup(M, K) {
    const S = findSummit(), down = S.yaw, start = mountainPoint(S, down, 300);
    setStart(start.x, start.z, down + Math.PI);
    M.S = S;
    for (let i = 0; i < 6; i++) { const a = down + 1.2 + i * 0.75, p = mountainPoint(S, a, 26 + (i % 2) * 10); tent(K, p.x, p.z, a, i % 2 ? 0x6d6a4e : 0x4f5a3a); }
    for (let i = 0; i < 3; i++) { const p = mountainPoint(S, down + 2.4 + i * 1.3, 18); drums(K, p.x, p.z, 3); }
    { const p = mountainPoint(S, down + Math.PI, 14); K.box(0.4, 0.6, 3, 0x4a3526, p.x, p.z, 0); addFire(p.x, K.h(p.x, p.z) + 0.3, p.z, 1.6); }
    for (const a of [0.8, -0.8, Math.PI]) { const p = mountainPoint(S, down + a, 40); bannerAt(K, p.x, p.z, 4, down + a); }
    // the radio mast: a lattice tower with guy wires and a red light on top
    M.mast = propTarget(K, S.x, S.z, { name: 'Radio mast', hp: 140, hx: 1.6, hy: 13, hz: 1.6, scrap: 6 }, (g, add) => {
      const steel = campMat(0xb7bcc2, 0.5, 0.6);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(new THREE.CylinderGeometry(0.1, 0.16, 26, 6), 0, sx * 0.9, 13, sz * 0.9, { mat: steel });
      for (let y = 1; y < 26; y += 2.2) { add(new THREE.BoxGeometry(1.9, 0.08, 0.08), 0, 0, y, 0.9, { mat: steel }); add(new THREE.BoxGeometry(1.9, 0.08, 0.08), 0, 0, y, -0.9, { mat: steel }); add(new THREE.BoxGeometry(0.08, 0.08, 1.9), 0, 0.9, y, 0, { mat: steel }); add(new THREE.BoxGeometry(0.08, 0.08, 1.9), 0, -0.9, y, 0, { mat: steel }); }
      add(new THREE.SphereGeometry(0.4, 10, 8), 0xff2a1a, 0, 26.4, 0, { glow: true });
      add(new THREE.BoxGeometry(1.2, 0.8, 0.3), 0xd0d0d0, 0.9, 20, 0.9);
      add(new THREE.BoxGeometry(2.6, 2, 2), 0x4b4f53, 2.4, 1, 0);                                   // the radio hut
    });
    M.mast.wreck = T => { T.mesh.rotation.z = 1.35; T.mesh.position.y -= 1; T.mesh.traverse(o => { if (o.isMesh) o.material = campMat(0x2a2a2a, 0.9); }); };
    M.guards = clanWave(3, S.x, S.z, { spread: 30, hp: 12 });
    M.timer = 150;
    M.onTimeout = () => { if (M.mast.alive) { campSay(M, 'clan', 'Lookout to the Den. Rider on the mountain. Send everybody.'); campFail(M, 'The lookouts finished their call. The whole clan knows you are coming.'); } };
    campObjectives(M, ['Knock down the radio mast', 'Stop the scouts reaching the valley']);
    M.phase = 'mast';
  },
  step(M) {
    if (M.phase === 'mast' && !M.mast.alive) {
      campTick(M, 0); M.timer = null; M.phase = 'scouts';
      const S = M.S, end = mountainPoint(S, S.yaw + 0.5, 5200); M.end = end;
      M.marks.push({ x: end.x, y: currentLevel.height(end.x, end.z) + 30, z: end.z, label: 'Valley', kind: 'danger' });
      M.scouts = clanWave(2, S.x + Math.sin(S.yaw) * 20, S.z + Math.cos(S.yaw) * 20, { hp: 10, power: 0.95, yaw: S.yaw, name: 'SCOUT', scrap: 4, job: r => ({ x: end.x, z: end.z }) });
      M.scouts.forEach(r => { r.ai.mode = 'flee'; });
      campSayList(M, [[ROSIE, "Mast's down! Two of them are bolting down the mountain."], [ROSIE, 'Run them down, sugar. Take the glider if you have to.']]);
    }
    if (M.phase === 'scouts') {
      for (const r of M.scouts) if (!r.dead && !r.state.crashed && dist2(r.state, M.end.x, M.end.z) < 250) return campFail(M, 'A scout made it down to the valley.');
      if (allClanDown()) { campTick(M, 1); campSay(M, ROSIE, "That's the lookout gone. Come on home, sugar."); campWin(M); }
    }
  },
},
// ---------------- 3. Night Haul ----------------
{ name: 'Mission 3: Night Haul', blurb: 'Escort the fuel truck down the clan road at night', level: 'big', ready: true, camp: true, act: 1, time: 0.855, music: 0,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Night Haul', level: 'big', mark: [CLAN_ROAD.w2x, CLAN_ROAD.w2z], lines: [
    'With the lookout gone the clan is blind, for a night or two.',
    "The co-op has a tanker of fuel stuck at the far warehouse, and the town's pumps are nearly dry.",
    'Rosie wants it brought down the clan road tonight. You ride escort.'] },
  brief: [[ROSIE, "Stay with the truck, honey. If it burns, the town goes dry."], [ROSIE, "They'll try to block the road. Clear anything in its way."]],
  reward: [['armor', 'Armor plates (in the garage)']],
  setup(M, K) {
    nightLights(true);
    const path = []; for (let s = ROAD.len - 20; s >= 10; s -= 18) { const q = roadAt(s); path.push([q.x, q.z]); }
    // a timber bridge carries the road over the river gap (the truck can't jump it)
    const gap = ROAD.jumps.find(j => j.type === 'gap');
    let bridge = null;
    if (gap) {
      const s0 = gap.s - 55, s1 = gap.s + 55, half = ROAD.halfW + 1;
      for (let s = s0; s < s1; s += 5) { const q = roadAt(s + 2.5); const p = K.add(new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.45, 5.3), campMat(0x6b4a2c))); p.position.set(q.x, q.h - 0.2, q.z); p.rotation.y = Math.atan2(q.tx, q.tz); }
      for (let s = s0 + 10; s < s1; s += 22) { const q = roadAt(s); const bot = currentLevel.height(q.x, q.z); if (q.h - bot < 2) continue; for (const sd of [-1, 1]) { const px = q.x + q.tz * (half - 0.8) * sd, pz = q.z - q.tx * (half - 0.8) * sd; const m = K.cyl(0.35, 0.4, q.h - bot, 0x4a3526, px, pz, 0); } }
      bridge = { x0: -1e9, x1: 1e9, z0: -1e9, z1: 1e9, y: (x, z) => { const keep = { d: ROADQ.d, s: ROADQ.s, h: ROADQ.h, lat: ROADQ.lat, i: ROADQ.i, t: ROADQ.t }; let y = -1e9; if (roadQuery(x, z) && ROADQ.s > s0 && ROADQ.s < s1 && Math.abs(ROADQ.lat) < half) y = roadAt(ROADQ.s).h + 0.05; Object.assign(ROADQ, keep); return y; } };
      CAMP.decks.push(bridge); M.gapS = gap.s;
    }
    M.truck = addVehicle({ name: 'Fuel truck', path, speed: 34, kind: 'tanker', color: 0x2f5d8a, hp: 260, marker: true,
      yf: (x, z) => { const h = currentLevel.height(x, z); return bridge ? Math.max(h, bridge.y(x, z)) : h; } });
    M.truck.T.label = 'TRUCK';
    // two log roadblocks, burning barrels beside them
    M.blocks = [0.33, 0.66].map((f, i) => {
      const s = ROAD.len * (1 - f), q = roadAt(s), a = Math.atan2(q.tx, q.tz);
      const T = propTarget(K, q.x, q.z, { name: 'Roadblock', label: 'ROADBLOCK', hp: 70, hx: ROAD.halfW, hy: 1.2, hz: ROAD.halfW, scrap: 3 }, (g, add) => {
        for (let k = 0; k < 4; k++) { const l = add(new THREE.CylinderGeometry(0.55, 0.6, ROAD.halfW * 2.2, 10), 0x5a3d26, 0, 0.55 + (k > 1 ? 0.95 : 0), (k % 2 - 0.5) * 1.2); l.rotation.z = Math.PI / 2; l.rotation.y = a + Math.PI / 2 - a; }
        g.rotation.y = a + Math.PI / 2; });
      T.ob = { x0: q.x - ROAD.halfW * 0.7, x1: q.x + ROAD.halfW * 0.7, z0: q.z - ROAD.halfW * 0.7, z1: q.z + ROAD.halfW * 0.7, y0: T.y - 3, y1: T.y + 1.5 }; CAMP.obs.push(T.ob);
      T.s = M.truck.len * f;
      for (const sd of [-1, 1]) { const bx = q.x + q.tz * (ROAD.halfW + 3) * sd, bz = q.z - q.tx * (ROAD.halfW + 3) * sd; K.cyl(0.55, 0.55, 1.4, 0x5a5a5a, bx, bz, 0, { solid: true }); addFire(bx, K.h(bx, bz) + 1.4, bz, 0.7, sd > 0); }
      return T;
    });
    M.truck.blockAt = () => M.blocks.some(T => T.alive && T.s > M.truck.s && T.s - M.truck.s < 45);
    M.truck.onArrive = () => { M.arrived = true; };
    M.truck.T.onDestroy = () => campFail(M, 'The fuel truck burned.');
    { const q = roadAt(ROAD.len - 110); setStart(q.x, q.z, Math.atan2(-q.tx, -q.tz)); }
    M.waves = [{ f: 0.14, n: 3 }, { f: 0.45, n: 4 }, { f: 0.8, n: 4, big: true }];
    campObjectives(M, ['Keep the fuel truck alive', { text: 'Clear the roadblocks', count: () => M.blocks.filter(b => !b.alive).length + '/2' }, 'Bring the truck to the first warehouse']);
  },
  step(M) {
    const v = M.truck, f = v.s / v.len;
    for (const w of M.waves) if (!w.done && f > w.f - 0.06) {
      w.done = true;
      const ahead = vehicleAt(v, Math.min(v.len, v.s + 260)), side = (Math.random() < 0.5 ? 1 : -1);
      const job = raidJob(() => v.T, 90);
      const riders = clanWave(w.n, ahead.x + Math.cos(ahead.yaw) * 80 * side, ahead.z - Math.sin(ahead.yaw) * 80 * side, Object.assign({ hp: 12, spread: 30 }, job));
      if (w.big) addCampRider(Object.assign({ x: ahead.x, z: ahead.z, hp: 34, scale: 1.4, name: 'BRUISER', scrap: 8, bike: BIKES.b125 }, job));
      campSay(M, ROSIE, w.f < 0.2 ? "Lights in the trees! Here they come." : w.f < 0.6 ? 'More of them at the river, sugar!' : "Last stretch. They're throwing everything at that truck.");
    }
    if (M.blocks.every(b => !b.alive)) campTick(M, 1);
    if (M.blocks.some(b => b.alive && b.s > v.s && b.s - v.s < 60) && !M.warnBlock) { M.warnBlock = true; campSay(M, ROSIE, "Roadblock ahead! Shoot it apart or the truck can't pass."); setTimeout(() => { M.warnBlock = false; }, 20000); }
    if (M.arrived && liveClan().length === 0) { campTick(M, 0); campTick(M, 2); campSay(M, ROSIE, "That's my rider! The town's got fuel."); campWin(M); }
    else if (M.arrived && !M.saidArrive) { M.saidArrive = true; campSay(M, ROSIE, 'Truck is home! Clear the stragglers.'); }
  },
},
// ---------------- 4. Tree Fort ----------------
{ name: 'Mission 4: Tree Fort', blurb: 'Take the Giant Tree back from the clan', level: 'big', ready: true, camp: true, act: 1, time: 0.6, music: 4,
  card: { kicker: 'ACT ONE \u00b7 BIG HILLS', title: 'Tree Fort', level: 'big', mark: [GT.cx, GT.cz], lines: [
    'Kids from Saltwell used to ride the spiral up the Giant Tree on Sundays.',
    'Now the clan has sandbags on every branch, and guns that cover the whole road.',
    'Their lieutenant, Hatchet, has made it his. Rosie says it is time he lost it.'] },
  brief: [[ROSIE, 'Three gun nests, one on each branch exit. Climb and clear them.'], [ROSIE, 'Hatchet will be up top. He likes to fly.']],
  reward: [['w762', '7.62 rifle rounds (pick them in the garage)']],
  setup(M, K) {
    const ph = Math.PI / 2 + 0.15;
    setStart(GT.cx + 560 * Math.cos(ph), GT.cz + 560 * Math.sin(ph), Math.atan2(-Math.cos(ph), -Math.sin(ph)) + 0.9);
    M.nests = GT.exits.map((e, i) => {
      const x = GT.cx + Math.cos(e.phi) * 515, z = GT.cz + Math.sin(e.phi) * 515, y = GT.y0 + e.yb;
      const T = buildGunNest(K, x, z, y, { abs: true, open: e.phi + Math.PI, target: { name: 'Gun nest ' + (i + 1), label: 'NEST', hp: 60 } });
      T.gunner.range = 360;
      for (const sd of [-1, 1]) { const bx = GT.cx + Math.cos(e.phi + sd * 0.03) * 525, bz = GT.cz + Math.sin(e.phi + sd * 0.03) * 525; K.lamp(bx, bz, y + 3, 0xffb050, 0, 1, { abs: true, noLight: true }); }
      K.sign(3, 4, drawClaw('#1b1b1f'), x + Math.cos(e.phi) * 4, z + Math.sin(e.phi) * 4, y + 6, -e.phi + Math.PI / 2, { abs: true, cw: 128, ch: 170 });
      return T;
    });
    for (let i = 0; i < 6; i++) { const a = i * 1.05, x = GT.cx + Math.cos(a) * 640, z = GT.cz + Math.sin(a) * 640; bannerAt(K, x, z, 5, -a); }
    M.guards = clanWave(4, GT.cx + 560 * Math.cos(ph + 0.3), GT.cz + 560 * Math.sin(ph + 0.3), { hp: 12, spread: 40 });
    campObjectives(M, [{ text: 'Clear the gun nests', count: () => M.nests.filter(n => !n.alive).length + '/3' }, 'Bring down Hatchet']);
    M.phase = 'nests';
  },
  step(M) {
    if (M.phase === 'nests' && M.nests.every(n => !n.alive)) {
      campTick(M, 0); M.phase = 'hatchet';
      const e = GT.exits[2], x = GT.cx + Math.cos(e.phi) * 515, z = GT.cz + Math.sin(e.phi) * 515;
      M.boss = addCampRider({ x, z, yaw: e.phi + Math.PI / 2, hp: 40, scale: 1.8, boss: true, glide: true, name: 'HATCHET', aura: false, bike: BIKES.b125, power: 1.1, scrap: 12, glideLine: "You'll never catch me in the air!" });
      M.boss.state.pos.y = GT.y0 + e.yb + 1.3;
      clanWave(3, GT.cx + 700, GT.cz, { hp: 12 });
      campSayList(M, [['clan', 'Who let the co-op dog up my tree?'], [ROSIE, "That's Hatchet. Take him down, sugar."]]);
    }
    if (M.phase === 'hatchet' && allClanDown()) { campTick(M, 1); M.phase = 'done'; campSay(M, ROSIE, "The tree's ours again. The kids are going to love you."); campWin(M); }
  },
},
// ---------------- 5. Homestead ----------------
{ name: 'Mission 5: Homestead', blurb: 'Defend Saltwell from three waves of raiders', level: 'wavy', ready: true, camp: true, act: 2, time: 0.5, music: 0,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: 'Homestead', level: 'wavy', mark: [260, 820], lines: [
    'Saltwell is two hundred people, one water tower, one fuel depot and one garage.',
    'The clan has stopped hiding. Their scout captain, Sable, is bringing riders to burn the town.',
    'An old enduro racer named Pike rode in last night, looking for work. He may be the help you need.'] },
  brief: [[ROSIE, "This is home, sugar. They're going for the fuel depot first."], [ROSIE, "Don't let them burn the depot or the water tower."]],
  reward: [['pike', 'Pike rides with you as your wingman']],
  setup(M, K) {
    const L = CAMP.level.wavy, T0 = LEVEL_PADS.wavy[0];
    setStart(T0.x - 150, T0.z + 4, Math.PI / 2);
    M.depot = addTarget({ name: 'Fuel depot', label: 'DEPOT', team: 'coop', x: L.depot.x, y: currentLevel.height(L.depot.x, L.depot.z) + 3.5, z: L.depot.z, hx: 6, hy: 3.5, hz: 9, hp: 140, ring: 40, onDestroy: () => campFail(M, 'The clan burned the fuel depot.') });
    M.tower = addTarget({ name: 'Water tower', label: 'WATER', team: 'coop', x: L.tower.x, y: currentLevel.height(L.tower.x, L.tower.z) + 19, z: L.tower.z, hx: 5.5, hy: 4, hz: 5.5, hp: 140, ring: 38, onDestroy: () => campFail(M, 'The water tower came down.') });
    M.garage = addTarget({ name: "Rosie's garage", label: 'GARAGE', team: 'coop', x: L.garage.x, y: currentLevel.height(L.garage.x, L.garage.z) + 5, z: L.garage.z + 20, hx: 15, hy: 5, hz: 11, hp: 180, ring: 45, onDestroy: () => campFail(M, "They burned Rosie's garage.") });
    for (const T of [M.depot, M.tower, M.garage]) T.marker = true;
    M.wave = 0; M.waveT = secs(6);
    campObjectives(M, [{ text: 'Hold off the raiders', count: () => Math.min(3, M.wave) + '/3' }, 'Keep the depot, tower and garage standing']);
  },
  step(M) {
    const T0 = LEVEL_PADS.wavy[0];
    if (M.waveT > 0 && --M.waveT === 0) {
      M.wave++;
      const src = [[T0.x - 650, T0.z + 40], [T0.x + 60, T0.z + 680], [T0.x + 680, T0.z - 160]][M.wave - 1];
      const tgt = [M.depot, M.tower, M.garage][M.wave - 1];
      M.riders = clanWave(M.wave === 1 ? 4 : 5, src[0], src[1], Object.assign({ hp: 12, spread: 35 }, raidJob(() => tgt.alive ? tgt : [M.depot, M.tower, M.garage].find(t => t.alive), 90)));
      M.marks = [{ x: src[0], y: currentLevel.height(src[0], src[1]) + 12, z: src[1], label: 'RAIDERS', kind: 'danger', until: M.t + secs(12) }];
      if (M.wave === 1) campSay(M, ROSIE, 'Dust to the west. Here they come!');
      if (M.wave === 2) { const p = addPike(T0.x - 30, T0.z - 140, 0); M.pike = p; campSayList(M, [[PIKE, "Name's Pike. Looked like you could use a hand."], [ROSIE, "They're going for the water tower!"]]); }
      if (M.wave === 3) {
        M.sable = addCampRider(Object.assign({ x: src[0], z: src[1], hp: 50, scale: 1.3, palette: SABLE_PALETTE, name: 'SABLE', bike: BIKES.b125, power: 1.15, scrap: 0 }, raidJob(() => M.garage, 120)));
        M.sable.ai.noRun = true;
        campSayList(M, [['sable', 'Burn the garage. Leave the old woman her radio, so she can tell everyone.'], [ROSIE, "That's Sable, their scout captain. Watch her!"]]);
      }
    }
    for (const k of M.marks) if (k.until && M.t > k.until) k.off = true;
    if (M.sable && !M.sableGone) {
      const s = M.sable;
      if (!s.dead && !s.state.crashed && s.health < s.maxHealth * 0.35 && !s.ai.fleeing) {
        s.ai.fleeing = true; s.ai.mode = 'flee'; const far = { x: T0.x + 1800, z: T0.z + 1400 }; s.ai.job = () => far; s.ai.foeFn = () => player.state;
        campSayList(M, [['sable', "This isn't over, hunter. The Lynx will hear your name."], [PIKE, "She's running. Let her go, we have to hold the town."]]);
      }
      if (s.ai.fleeing && (dist2(player.state, s.state.pos.x, s.state.pos.z) > 700 || s.dead || s.state.crashed)) { M.sableGone = true; if (!s.dead && !s.state.crashed) s.ai.remove = true; }
      if (s.dead || s.state.crashed) M.sableGone = true;
    }
    const left = liveClan().filter(r => r !== M.sable);
    if (M.waveT === 0 && M.wave < 3 && left.length === 0) { M.waveT = secs(8); campTick(M, -1); campSay(M, ROSIE, M.wave === 1 ? "That's the first lot. More coming from the north!" : 'One more wave. Hold on, sugar.'); campRenderObjs(M); }
    if (M.wave === 3 && left.length === 0 && M.sableGone && !M.winning) { campTick(M, 0); campTick(M, 1); campSayList(M, [[PIKE, "Not bad, Hunter. Not bad at all."], [ROSIE, 'Saltwell is still standing. Thank you, both of you.']]); campWin(M); }
  },
},
// ---------------- 6. Ledger Run ----------------
{ name: 'Mission 6: Ledger Run', blurb: 'Catch the thief with the route book before he reaches the clan', level: 'wavy', ready: true, camp: true, act: 2, time: 0.755, music: 5,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: 'Ledger Run', level: 'wavy', mark: [-2900, 2700], lines: [
    "Every truck the co-op runs is written in Rosie's route book: what it carries, where, and when.",
    'This evening a clan rider walked into the garage, took it off the desk and rode away.',
    'If that book reaches the clan, every haul in the valley is theirs for the taking.'] },
  brief: [[ROSIE, "He's heading west for their smoke signal. Do not let him reach it!"], [PIKE, "He'll drop oil and spikes behind him. Watch the road."]],
  reward: [['tires', 'Grippy tyres (in the garage)']],
  setup(M, K) {
    const L = CAMP.level.wavy, T0 = LEVEL_PADS.wavy[0];
    setStart(T0.x + 20, T0.z - 30, -1.75);
    M.sig = { x: -2900, z: 2700 };
    { const gy = currentLevel.height(M.sig.x, M.sig.z); K.box(2, 1, 2, 0x4a3526, M.sig.x, M.sig.z, 0); addFire(M.sig.x, gy + 0.8, M.sig.z, 2.2); bannerAt(K, M.sig.x + 8, M.sig.z, 5, 0); }
    M.marks.push({ x: M.sig.x, y: currentLevel.height(M.sig.x, M.sig.z) + 20, z: M.sig.z, label: 'SIGNAL', kind: 'danger' });
    const route = [[T0.x - 300, T0.z + 120], [-400, 1000], [L.trestle.x + 40, L.trestle.z - 30], [L.trestle.x - 30, L.trestle.z + 30], [-1250, 1450], [L.gas.x + 20, L.gas.z], [L.gas.x - 60, L.gas.z + 40], [-2200, 2250], [M.sig.x, M.sig.z]];
    let wp = 0;
    M.thief = addCampRider({ x: T0.x - 80, z: T0.z + 20, yaw: -1.4, hp: 30, name: 'THIEF', bike: BIKES.b125, power: 1.25, scrap: 10,
      job: r => { while (wp < route.length - 1 && dist2(r.state, route[wp][0], route[wp][1]) < 45) wp++; return { x: route[wp][0], z: route[wp][1] }; } });
    M.thief.ai.mode = 'flee';
    if (profileHas('pike')) M.pike = addPike(T0.x + 10, T0.z - 50, -1.6);
    M.dropT = secs(5); M.spikeT = secs(9);
    M.escortsSent = false;
    campObjectives(M, ['Stop the thief before he reaches the signal fire']);
  },
  step(M) {
    const th = M.thief;
    if (!th.dead && !th.state.crashed) {
      if (dist2(th.state, M.sig.x, M.sig.z) < 70) return campFail(M, 'The thief reached the signal fire. The route book is gone.');
      if (--M.dropT <= 0) { M.dropT = secs(4.5 + Math.random() * 2); dropOil(th.state.pos.x - Math.sin(th.state.yaw) * 6, th.state.pos.z - Math.cos(th.state.yaw) * 6); }
      if (--M.spikeT <= 0) { M.spikeT = secs(8 + Math.random() * 3); dropSpikes(th.state.pos.x - Math.sin(th.state.yaw) * 8, th.state.pos.z - Math.cos(th.state.yaw) * 8); }
      if (!M.escortsSent && dist2(th.state, CAMP.level.wavy.gas.x, CAMP.level.wavy.gas.z) < 300) { M.escortsSent = true; clanWave(2, CAMP.level.wavy.gas.x - 120, CAMP.level.wavy.gas.z + 80, { hp: 12 }); campSay(M, PIKE, 'Two more at the gas station! Stay on the thief!'); }
      if (!M.saidSpikes && player.slowUntil) { M.saidSpikes = true; campSay(M, PIKE, 'Spikes! Ride round them next time.'); }
    } else if (!M.winning) { campTick(M, 0); campSayList(M, [[ROSIE, 'Got him! And the book is in one piece.'], [PIKE, '...Huh. That rider had a Lynx brand on his glove.']]); campWin(M); }
    // caltrops
    for (const sp of CAMP.spikes || []) if (!sp.hit && near(player.state, sp.x, sp.z, 4.5) && player.state.grounded !== false) { sp.hit = true; player.slowUntil = simTime + 3; player.powerMul = (player.basePowerMul || 1) * 0.45; showToast('CALTROPS!'); playThud(sp.x, player.state.pos.y, sp.z); }
  },
  cleanup() { CAMP.spikes = []; },
},
// ---------------- 7. Pike's Debt ----------------
{ name: "Mission 7: Pike's Debt", blurb: 'A meeting at the old drive-in. Bring guns.', level: 'wavy', ready: true, camp: true, act: 2, time: 0.87, music: 2,
  card: { kicker: 'ACT TWO \u00b7 WAVY HILLS', title: "Pike's Debt", level: 'wavy', mark: [1900, -350], lines: [
    'Pike has a contact who says he will sell out the clan: where they sleep, where the Lynx keeps the fuel.',
    'The meeting is at the old Starlite drive-in, after dark.',
    'Pike says it is safe. Rosie says nothing at all, which is worse.'] },
  brief: [[PIKE, "Hang back by the gate. I'll go talk to him at the snack bar."]],
  setup(M, K) {
    nightLights(true);
    const L = CAMP.level.wavy, D = L.drivein;
    setStart(D.x - 40, D.z - 170, 0.15);
    for (const [dx, dz] of [[-60, -60], [60, -60], [0, 40]]) { K.box(0.3, 7, 0.3, 0x333333, D.x + dx, D.z + dz, 0, { solid: true }); K.lamp(D.x + dx, D.z + dz, 7.2, 0xffd08a, 2.2, 120); }
    L.screen.userData.day = L.screen.material; L.screen.material = new THREE.MeshBasicMaterial({ color: 0x9fb4c8 });
    M.pike = addPike(D.x - 30, D.z - 160, 0.1, { hp: 400 });
    M.pike.ai.job = r => M.phase === 'meet' ? { x: L.booth.x + 6, z: L.booth.z + 12 } : null;
    M.phase = 'meet';
    M.contact = addCampRider({ x: L.booth.x - 10, z: L.booth.z + 20, yaw: 0, hp: 12, palette: { bike: 0x444444, jersey: 0x4b4b4b, pants: 0x222222, helmet: 0x777777, backPatch: true }, job: () => ({ x: L.booth.x - 10, z: L.booth.z + 20, brake: true }), foe: () => ({ pos: new THREE.Vector3(0, -1e5, 0), vel: new THREE.Vector3(), crashed: true }) });
    M.contact.team = 'neutral';
    campObjectives(M, ['Wait while Pike meets his contact']);
    M.waitT = 0;
  },
  step(M) {
    const L = CAMP.level.wavy, D = L.drivein;
    if (M.phase === 'meet') {
      if (near(M.pike.state, L.booth.x + 6, L.booth.z + 12, 25)) M.waitT++;
      if (M.waitT === secs(2)) campSayList(M, [[PIKE, "Evening. You said you had something for me."], ['clan', 'I do, Pike. The Lynx says hello.']]);
      if (M.waitT > secs(7)) {
        M.phase = 'ambush';
        M.contact.team = 'clan'; M.contact.ai.job = null; M.contact.ai.foeFn = null;
        const scr = L.screen; scr.userData.mat = scr.material; scr.material = new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; drawClaw('#0b0b0b', '#e0281e')(c.getContext('2d'), 256, 128); return new THREE.CanvasTexture(c); })() });
        M.screenOn = true;
        clanWave(5, D.x, D.z + 90, { hp: 12, spread: 50 });
        buildGunNest(K, L.booth.x + 6, L.booth.z, 5.3, { target: { name: 'Roof gun', label: 'GUN', hp: 50 } });
        campObjectives(M, ['Survive the ambush', 'Protect Pike']);
        campSayList(M, [[PIKE, "It's a setup! Hunter, they're everywhere!"], [ROSIE, 'Get out of there, both of you!']]);
        M.wave2 = secs(20);
      }
    }
    if (M.phase === 'ambush') {
      if (M.wave2 > 0 && --M.wave2 === 0) { clanWave(4, D.x + 160, D.z - 60, { hp: 12 }); campSay(M, 'clan', 'Nobody leaves the picture show, Pike!'); }
      if (M.wave2 === 0 && allClanDown() && !CAMP.gunners.some(g => g.T.alive)) {
        campTick(M, 0); M.phase = 'taken';
        const path = [[D.x - 140, D.z - 300], [D.x - 60, D.z - 120], [D.x, D.z - 40], [D.x + 60, D.z + 40], [D.x + 260, D.z + 200], [D.x + 700, D.z + 380], [D.x + 1300, D.z + 520], [D.x + 1900, D.z + 900]];
        M.truck = addVehicle({ name: 'Clan pickup', path, speed: 30, kind: 'pickup', color: 0x1b1b1f, team: 'clan', hp: 999, invulnerable: true, onArmor: () => { if (!M.saidArmor) { M.saidArmor = true; campSay(M, ROSIE, "Bullets are bouncing off it! That thing's armored."); } } });
        M.truck.T.label = 'PICKUP';
        M.truck.onArrive = () => { M.gone = true; };
        M.grabbed = false;
        clanWave(2, D.x - 160, D.z - 260, { hp: 12 });
        campSayList(M, [[ROSIE, "Truck coming in through the gate. They're after Pike!"]]);
        campObjectives(M, [{ text: 'Survive the ambush', done: true }, 'Stop them taking Pike']);
      }
    }
    if (M.phase === 'taken') {
      const v = M.truck;
      if (!M.grabbed && near(M.pike.state, v.T.x, v.T.z, 60) || !M.grabbed && v.s > v.len * 0.33) {
        M.grabbed = true; M.pike.ai.remove = true; M.pike.dead = true;
        campSayList(M, [[PIKE, "They've got me! Hunter, don't let them..."], ['clan', "The Lynx wants a word with his old friend."], [ROSIE, 'After that truck!']]);
      }
      if (M.gone) {
        campObjectives(M, [{ text: 'Survive the ambush', done: true }, { text: 'Stop them taking Pike', done: false }]);
        campSayList(M, [[ROSIE, "They're gone into the hills. Come home, sugar."], [ROSIE, "There's something you need to know about Pike."]]);
        M.phase = 'end'; campWin(M);
      }
    }
  },
  cleanup(M) { const L = CAMP.level.wavy; if (L && L.screen && L.screen.userData.day) { L.screen.material = L.screen.userData.day; L.screen.userData.day = null; } },
},
// ---------------- 8. Red Quarry ----------------
{ name: 'Mission 8: Red Quarry', blurb: 'Break into the quarry and bring Pike out', level: 'quarry', ready: true, camp: true, act: 3, time: 0.875, music: 3,
  card: { kicker: 'ACT THREE \u00b7 RED QUARRY', title: 'Red Quarry', level: 'quarry', mark: [-90, 5], lines: [
    'Rosie told you the rest. Years ago Pike rode with the Cat Slash clan. He left owing the Lynx, and the Lynx does not forget.',
    'The clan has dragged him to its workshop at the bottom of the old red quarry.',
    'Floodlights, a fence with power in it, guns on the benches, and Sable on the conveyor with her long rifle.'] },
  brief: [[ROSIE, 'Kill the two generators. That cuts the lights and the power to the gate.'], [ROSIE, "Then go get our boy. He'll be slow, his bike is wrecked."]],
  reward: [['hunter', "Sable's rifle (pick it in the garage)"]],
  setup(M, K) {
    nightLights(true);
    const L = CAMP.level.quarry, fy = L.floorY;
    setStart(0, -1120, 0);
    M.floods = [[160, -120], [-170, 120], [0, 180], [-40, -170]].map(([x, z]) => { const l = new THREE.PointLight(0xfff0d0, 2.6, 420, 1.6); l.position.set(x, L.floorY + 23, z); CAMP.group.add(l); return l; });
    M.gens = [generator(K, -55, -75, 'Generator'), generator(K, -40, 95, 'Generator')];
    M.gens.forEach(g => { g.label = 'GENERATOR'; });
    // the yard fence and its powered gate
    const yx = L.yard.x, yz = L.yard.z;
    for (const [x0, z0, x1, z1] of [[yx - 30, yz - 55, yx - 30, yz + 55], [yx - 30, yz + 55, yx + 25, yz + 55], [yx - 30, yz - 55, yx + 25, yz - 55], [yx + 25, yz - 55, yx + 25, yz - 12], [yx + 25, yz + 12, yx + 25, yz + 55]]) {
      const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 4);
      for (let i = 0; i <= n; i++) K.box(0.25, 4, 0.25, 0x777777, x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, 0);
      const w = K.add(new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.1, 3.6, Math.abs(z1 - z0) + 0.1), new THREE.MeshStandardMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.25, roughness: 0.6, metalness: 0.4 })), false);
      w.position.set((x0 + x1) / 2, fy + 2, (z0 + z1) / 2);
      K.obs.push({ x0: Math.min(x0, x1) - 0.3, x1: Math.max(x0, x1) + 0.3, z0: Math.min(z0, z1) - 0.3, z1: Math.max(z0, z1) + 0.3, y0: fy - 1, y1: fy + 4 });
    }
    M.gate = propTarget(K, yx + 25, yz, { name: 'Yard gate', label: 'GATE', hp: 80, hx: 1, hy: 2, hz: 12, solid: true, invulnerable: true, scrap: 2, onArmor: () => { if (!M.saidGate) { M.saidGate = true; campSay(M, ROSIE, "The gate's live, sugar. Kill the generators first."); } } }, (g, add) => {
      for (let i = -11; i <= 11; i += 2) add(new THREE.BoxGeometry(0.3, 4, 0.3), 0x8a8f94, 0, 2, i, { metal: 0.6 });
      add(new THREE.BoxGeometry(0.5, 0.5, 24), 0xffd24a, 0, 3.8, 0); add(new THREE.BoxGeometry(0.5, 0.5, 24), 0xffd24a, 0, 0.5, 0); });
    // Pike's cage between the sheds
    M.cageAt = { x: yx - 2, z: yz };
    M.cage = K.box(4, 4, 4, 0x777777, M.cageAt.x, M.cageAt.z, 0, { mat: new THREE.MeshStandardMaterial({ color: 0x555a5e, wireframe: true }) });
    M.pikeFig = K.box(0.7, 1.8, 0.5, 0x9c6b3a, M.cageAt.x, M.cageAt.z, 0);
    M.marks.push({ x: M.cageAt.x, y: fy + 6, z: M.cageAt.z, label: 'PIKE', kind: 'ally' });
    // Sable on the conveyor gantry, guns on the benches, riders on the floor
    M.sable = addGunner({ name: 'Sable', label: 'SABLE', x: L.gantry.x, y: L.gantry.y + 1, z: L.gantry.z, hp: 70, hx: 1, hy: 1.4, hz: 1, cal: CALIBERS.hunter, rate: 0.9, spread: 0.0015, range: 520, scrap: 10, mesh: (() => {
      const g = new THREE.Group(); g.position.set(L.gantry.x, L.gantry.y, L.gantry.z); K.group.add(g);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.4), campMat(0x3a1636)); b.position.y = 1.2; g.add(b);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), campMat(0xb32d54, 0.4)); h.position.y = 2.0; g.add(h);
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.4), campMat(0x2a2a2a, 0.4, 0.6)); r.position.set(0.2, 1.5, 0.6); g.add(r); return g; })(), wreck: T => { T.mesh.rotation.x = 1.4; } });
    M.sable.head = M.sable.mesh;
    M.sable.onDestroy = () => campSay(M, 'sable', "You... you're as bad as he is...");
    for (const [x, z] of [[300, -300], [-330, 250], [210, 380]]) buildGunNest(K, x, z, 0, { target: { name: 'Gun nest', label: 'NEST', hp: 60 } });
    clanWave(4, 40, -40, { hp: 12, spread: 60 });
    campObjectives(M, [{ text: 'Destroy the generators', count: () => M.gens.filter(g => !g.alive).length + '/2' }, 'Break the yard gate', 'Free Pike', 'Take down Sable', 'Get Pike out of the pit']);
    M.phase = 'gens';
  },
  cleanup() { const L = CAMP.level.quarry; if (L) for (const f of L.flood) f.visible = true; },
  step(M) {
    const L = CAMP.level.quarry;
    if (M.phase === 'gens' && M.gens.every(g => !g.alive)) {
      M.phase = 'gate'; campTick(M, 0); M.gate.invulnerable = false;
      for (const f of L.flood) f.visible = false; for (const l of M.floods) l.intensity = 0;
      campSayList(M, [[ROSIE, "Lights are out and the gate's dead. Knock it down!"]]);
    }
    if (M.phase === 'gate' && !M.gate.alive) { M.phase = 'free'; campTick(M, 1); }
    if (M.phase === 'free' && near(player.state, M.cageAt.x, M.cageAt.z, 14)) {
      M.phase = 'out'; campTick(M, 2); M.cage.visible = false; M.pikeFig.visible = false; M.marks.length = 0;
      M.pike = addPike(M.cageAt.x + 6, M.cageAt.z, Math.PI / 2, { hp: 70, power: 0.8 });
      const route = [[-10, -60], [0, -220], [0, -500], [0, -800], [0, -1080]]; let wp = 0;
      M.pike.ai.job = r => { if (r.ai.foe && !r.ai.foe.crashed && dist2(r.ai.foe, r.state.pos.x, r.state.pos.z) < 60) return null; while (wp < route.length - 1 && dist2(r.state, route[wp][0], route[wp][1]) < 30) wp++; return { x: route[wp][0], z: route[wp][1] }; };
      M.exit = { x: 0, z: -1080 }; M.marks.push({ x: 0, y: currentLevel.height(0, -1080) + 10, z: -1080, label: 'EXIT', kind: 'goal' });
      M.onCoopDown = r => { if (r === M.pike) campFail(M, 'Pike went down. They have him again.'); };
      clanWave(3, 0, -760, { hp: 12, spread: 40 });
      campSayList(M, [[PIKE, "Hunter! I knew you'd come. Bike's half dead, but she'll ride."], [ROSIE, 'Up the haul ramp, both of you. Riders coming down to meet you.']]);
    }
    if (!M.sable.alive) campTick(M, 3);
    if (M.phase === 'out' && near(M.pike.state, M.exit.x, M.exit.z, 50)) {
      campTick(M, 4);
      if (!M.sable.alive && !M.winning) { campSayList(M, [[PIKE, "I owe you one. More than one."], [ROSIE, "Now we finish this. The Lynx is up on the big mountain."]]); campWin(M); }
      else if (!M.saidSable) { M.saidSable = true; campSay(M, ROSIE, "Pike's out! Now take Sable off that gantry."); }
    }
  },
},
// ---------------- 9. Snowline Pass ----------------
{ name: 'Mission 9: Snowline Pass', blurb: 'Stop the fuel convoy before it crosses the gorge', level: 'pass', ready: true, camp: true, act: 3, time: 0.36, music: 0,
  card: { kicker: 'ACT THREE \u00b7 SNOWLINE PASS', title: 'Snowline Pass', level: 'pass', mark: [0, 700], lines: [
    'Every drop of fuel the clan ever stole is going up to their fortress on the summit, over Snowline Pass.',
    'Two tankers, with outriders, crossing the old timber bridge over the gorge this morning.',
    "If they get across, the Lynx can hold that mountain all winter. The road is snow. Your tyres won't like it."] },
  brief: [[ROSIE, 'Both tankers, sugar. Neither of them crosses that bridge.'], [PIKE, "There's charges under the bridge from the old days. Blow them if you have to."]],
  reward: [['b125', 'The 125cc two-stroke (pick it in the garage)']],
  setup(M, K) {
    const path = []; for (let z = -2000; z <= 2400; z += 20) path.push([passRoadX(z), z]);
    const yf = (x, z) => { const L = CAMP.level.pass, on = L && L.bridge && !L.bridge.deck.off && Math.abs(z - PASS.gorgeZ) < PASS.bridgeHalf; return on ? passRoadY(z) + 0.05 : Math.max(passRoadY(z) - 0.2, currentLevel.height(x, z)); };
    setStart(passRoadX(-2350), -2350, 0);
    M.trucks = [0, 1].map(i => addVehicle({ name: 'Tanker ' + (i + 1), path, s: 140 - i * 40, speed: 26, kind: 'tanker', color: 0x1b1b1f, team: 'clan', hp: 260, scrap: 10, yf }));
    M.trucks.forEach(v => { v.T.label = 'TANKER'; v.onArrive = () => campFail(M, 'A tanker reached the summit road. The Den has its fuel.'); });
    const bS = M.trucks[0].len * ((PASS.gorgeZ - PASS.bridgeHalf + 2000) / 4400);
    M.bridgeS = [bS, bS + PASS.bridgeHalf * 2];
    for (const v of M.trucks) v.blockAt = () => CAMP.level.pass.bridge.deck.off && v.s < M.bridgeS[0] && v.s > M.bridgeS[0] - 40;
    const C = CAMP.level.pass.chargeAt;
    M.charges = addTarget({ name: 'Bridge charges', label: 'CHARGES', x: C.x, y: C.y, z: C.z, hx: 1.2, hy: 0.8, hz: 1.6, hp: 25, burn: false, onDestroy: () => blowBridge(M) });
    M.chargeMesh = K.box(1.6, 1.2, 2.6, 0xb5271f, C.x, C.z, C.y - 0.6, { abs: true });
    M.charges.mesh = M.chargeMesh;
    M.outriders = [0, 1, 2, 3].map(i => addCampRider({ x: passRoadX(-1820 - i * 30) + (i % 2 ? 6 : -6), z: -1820 - i * 30, yaw: 0, hp: 12, bike: BIKES.b125,
      job: r => { const v = M.trucks[i % 2]; if (v.dead || dist2(player.state, r.state.pos.x, r.state.pos.z) < 160) return null; const q = vehicleAt(v, Math.min(v.len, v.s + 30 - i * 14)); return { x: q.x + (i % 2 ? 7 : -7), z: q.z }; } }));
    campObjectives(M, [{ text: 'Destroy both tankers', count: () => M.trucks.filter(v => v.dead).length + '/2' }]);
  },
  step(M) {
    if (M.trucks.every(v => v.dead) && !M.winning) { campTick(M, 0); campSayList(M, [[ROSIE, "That's all their fuel, burning in the snow."], [PIKE, "Now there's just him. Let's go see the Lynx."]]); campWin(M); }
    const lead = Math.max(...M.trucks.filter(v => !v.dead).map(v => v.s), 0);
    if (!M.warnBridge && lead > M.bridgeS[0] - 500) { M.warnBridge = true; campSay(M, PIKE, "They're nearly at the bridge! The charges, Hunter, under the deck!"); }
  },
  cleanup() { collapseBridge(false); },
},
// ---------------- 10. The Den ----------------
{ name: 'Mission 10: The Den', blurb: 'Storm the summit fortress and face the Lynx', level: 'big', ready: true, camp: true, act: 3, time: 0.715, music: 0,
  card: { kicker: 'ACT THREE \u00b7 THE SUMMIT', title: 'The Den', level: 'big', mark: [-1000, 62000], lines: [
    'Where the lookout stood, the clan has built a fortress out of everything it ever stole: shipping containers, truck parts, a gate made from a bulldozer blade.',
    "The Lynx is inside. No fuel is coming. The clan's riders are tired and scared, and so are you.",
    'Pike rides beside you, and two of the co-op boys behind. Up the mountain, one last time.'] },
  brief: [[ROSIE, "Break the gate, burn the fuel tanks, and he'll have to come out."], [PIKE, "Leave the Lynx to us, Hunter. Well. To you."]],
  setup(M, K) {
    const S = findSummit(), down = S.yaw, start = mountainPoint(S, down, 700);
    setStart(start.x, start.z, down + Math.PI);
    M.S = S;
    // square walls of containers, the gate on the side that faces down the mountain
    const half = 56, side = Math.round(((down % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 2)) % 4;     // 0 +z, 1 +x, 2 -z, 3 -x
    const cMat = texMat('container', 2, 1, 0.7, 0.3), cMat2 = cMat.clone(); cMat2.color = new THREE.Color(0x6688aa);
    const wall = (x0, z0, x1, z1, gate) => { const n = Math.round(Math.hypot(x1 - x0, z1 - z0) / 12); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (gate && Math.abs(t - 0.5) < 0.09) continue; const along = Math.abs(x1 - x0) > 1; for (let lv = 0; lv < (i % 3 === 1 ? 2 : 1); lv++) { const m = K.box(along ? 12 : 2.6, 2.6, along ? 2.6 : 12, 0, x, z, lv * 2.6, { mat: (i + lv) % 2 ? cMat : cMat2, solid: lv === 0 }); } } };
    const sx = S.x, sz = S.z, corners = [[sx - half, sz + half, sx + half, sz + half], [sx + half, sz + half, sx + half, sz - half], [sx + half, sz - half, sx - half, sz - half], [sx - half, sz - half, sx - half, sz + half]];
    corners.forEach((c, i) => wall(c[0], c[1], c[2], c[3], i === side));
    const gc = [[sx, sz + half], [sx + half, sz], [sx, sz - half], [sx - half, sz]][side], gAlong = side % 2 === 0;
    M.gate = propTarget(K, gc[0], gc[1], { name: 'Gate', label: 'GATE', hp: 160, hx: gAlong ? 7 : 1.4, hy: 3, hz: gAlong ? 1.4 : 7, solid: true, scrap: 4 }, (g, add) => {
      add(new THREE.BoxGeometry(gAlong ? 13 : 1.2, 5.5, gAlong ? 1.2 : 13), 0xd9a521, 0, 2.75, 0, { metal: 0.5, rough: 0.5 });
      for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(gAlong ? 0.4 : 1.4, 5.8, gAlong ? 1.4 : 0.4), 0x2a2a2a, gAlong ? i * 2.6 : 0, 2.9, gAlong ? 0 : i * 2.6); });
    M.tanks = [[-22, -18], [20, -24], [-4, 26]].map(([dx, dz], i) => propTarget(K, sx + dx, sz + dz, { name: 'Fuel tank', label: 'FUEL', hp: 120, hx: 3, hy: 3, hz: 3, solid: true, scrap: 5 }, (g, add) => {
      add(new THREE.CylinderGeometry(2.8, 2.8, 6, 18), 0xc9ccd1, 0, 3, 0, { metal: 0.5, rough: 0.4 }); add(new THREE.CylinderGeometry(2.85, 2.85, 0.8, 18), 0xb5271f, 0, 4.5, 0); }));
    for (const [dx, dz] of [[-half + 6, -half + 6], [half - 6, half - 6], [half - 6, -half + 6], [-half + 6, half - 6]]) {
      const x = sx + dx, z = sz + dz; for (const ox of [-1.5, 1.5]) for (const oz of [-1.5, 1.5]) K.box(0.3, 12, 0.3, 0x777777, x + ox, z + oz, 0); K.box(4, 0.4, 4, 0x4a3526, x, z, 12, { solid: false }); K.box(1.4, 1, 1.4, 0x222222, x, z, 12.4); K.lamp(x, z, 13.4, 0xfff3d0, 0, 1, { noLight: true, size: 0.6 });
    }
    for (const a of [0.5, 2, 3.6, 5]) { const p = mountainPoint(S, a, 18); addFire(p.x, K.h(p.x, p.z) + 0.3, p.z, 1.4, a < 3); }
    K.sign(30, 20, drawClaw(null, '#b3261e'), sx + 0.1, sz - half - 30, 14, Math.PI, { cw: 256, ch: 170, transparent: true });
    for (const a of [down + 0.3, down - 0.3]) { const p = mountainPoint(S, a, half + 10); bannerAt(K, p.x, p.z, 6, a); }
    M.nests = [[-12, 0], [12, 8]].map(([dx, dz]) => buildGunNest(K, sx + dx, sz + dz, 0, { target: { name: 'Gun nest', label: 'NEST', hp: 60 } }));
    clanWave(5, sx, sz, { hp: 12, spread: 30 });
    M.team = [addPike(start.x + 10, start.z, down + Math.PI, { hp: 90 })];
    for (const o of [-14, 14]) M.team.push(addCampRider({ x: start.x + o, z: start.z - 12, yaw: down + Math.PI, team: 'coop', hp: 24, power: 1.1 }));
    M.wave2 = false;
    campObjectives(M, ['Break the gate', { text: 'Burn the fuel tanks', count: () => M.tanks.filter(t => !t.alive).length + '/3' }, 'Defeat the Lynx']);
    M.phase = 'assault';
  },
  step(M) {
    const S = M.S;
    if (!M.wave2 && near(player.state, S.x, S.z, 260)) { M.wave2 = true; const p = mountainPoint(S, S.yaw + 1.6, 200); clanWave(4, p.x, p.z, { hp: 14 }); campSay(M, 'clan', 'Hold the wall! Hold the wall!'); }
    if (!M.gate.alive) campTick(M, 0);
    if (M.phase === 'assault' && !M.gate.alive && M.tanks.every(t => !t.alive)) {
      campTick(M, 1); M.phase = 'lynx';
      M.lynx = addCampRider({ x: S.x, z: S.z, yaw: S.yaw, hp: 150, scale: 3.8, aura: true, boss: true, glide: true, palette: LYNX_PALETTE, bike: BIKES.b125, power: 0.8, name: 'THE LYNX', scrap: 25, glideLine: 'This mountain is mine! Catch me if you can, hunter!' });
      campSayList(M, [['lynx', 'Pike. You brought me a hunter. How thoughtful.'], [PIKE, "It's over, Lynx. Your fuel's gone."], ['lynx', 'Then I will take it out of you.']]);
    }
    if (M.phase === 'lynx' && (M.lynx.dead || M.lynx.state.crashed) && M.lynx.ai.mode !== 'fall') {
      campTick(M, 2); M.phase = 'end';
      campSayList(M, [[ROSIE, "He's down! Sugar, he's down!"], [PIKE, 'The road over the mountain is open. Let\'s go home.']]);
      campWin(M);
    }
  },
  epilogue: { kicker: 'EPILOGUE', title: 'The Road Is Open', level: 'big', lines: [
    'The Lynx came down in the valley at sundown, and the fuel on the summit burned all night. You could see it from Saltwell.',
    'The Cat Slash clan scattered. Some went over the mountains. A few turned up at the co-op asking for work, and Rosie gave it to them.',
    'Pike paid off his debt the only way he knew how. He rides the haul trucks now, and he waves every time he passes the garage.',
    'And you? Rosie keeps your bay clear and the coffee hot. Somewhere out there, there is always another road.'] },
},
);

// ---- Hazards the thief drops ----------------------------------------------------------------------------
function dropOil(x, z) {
  const y = getTerrainHeight(x, z);
  const m = new THREE.Mesh(new THREE.CircleGeometry(6, 20), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.12, z); m.renderOrder = 2; CAMP.group.add(m);
  CAMP_HAZ.push({ x, z, r: 6, until: simTime + 25, mesh: m });
}
function dropSpikes(x, z) {
  const y = getTerrainHeight(x, z), g = new THREE.Group(); g.position.set(x, y, z); CAMP.group.add(g);
  for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.TetrahedronGeometry(0.35), campMat(0x9a9a9a, 0.4, 0.8)); c.position.set((Math.random() - 0.5) * 7, 0.2, (Math.random() - 0.5) * 7); c.rotation.set(Math.random() * 3, Math.random() * 3, 0); g.add(c); }
  (CAMP.spikes = CAMP.spikes || []).push({ x, z, hit: false, g });
}
// Mission 9: the charges go off and the bridge falls, with anything on it
function blowBridge(M) {
  const L = CAMP.level.pass; collapseBridge(true);
  spawnFlash(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ); spawnPuffs(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ, 120, 'blast'); spawnPuffs(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ, 60, 'flame');
  playWreckBoom(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ); setTimeout(() => playWreckBoom(L.bridge.x, passRoadY(PASS.gorgeZ), PASS.gorgeZ), 300);
  for (const v of M.trucks) if (!v.dead && v.s > M.bridgeS[0] - 6 && v.s < M.bridgeS[1] + 6) { v.fallY = v.mesh.position.y; v.falling = true; destroyTarget(v.T); }
  campSay(M, PIKE, 'There she goes! Now finish whatever is still on this side.');
}

// ---- Rosie's garage: the parts you can buy with scrap, the rounds you load and the bike you ride ----------
function campRefreshGarage() {
  const el = document.getElementById('ms-parts'); if (!el) return;
  const c = profile.camp || campProfileDefaults();
  document.getElementById('ms-scrap').textContent = 'SCRAP ' + (c.scrap || 0);
  let html = '';
  for (const P of PARTS) {
    const lvl = c.parts[P.id] || 0, max = P.costs.length, locked = P.unlock && !profileHas(P.unlock), cost = P.costs[lvl];
    html += '<div class="part' + (locked ? ' locked' : '') + '"><span>' + P.name + '</span><button data-part="' + P.id + '"' + (locked || lvl >= max || !profile.name || c.scrap < cost ? ' disabled' : '') + '>' +
      (locked ? 'LOCKED' : lvl >= max ? 'MAXED' : 'BUY ' + cost) + '</button><span class="pips">' + '\u25A0'.repeat(lvl) + '\u25A1'.repeat(max - lvl) + '</span><small>' + (locked ? 'Win it in the campaign' : P.desc) + '</small></div>';
  }
  const ammo = [['mm9', '9mm Full-Auto', true], ['w762', '7.62x39 Full-Auto', profileHas('w762')], ['hunter', "Sable's Rifle (gun 1)", profileHas('hunter')]].filter(a => a[2]);
  if (ammo.length > 1) html += '<div class="part"><span>Rounds</span><select id="ms-ammo">' + ammo.map(a => '<option value="' + a[0] + '"' + (campAmmoChoice() === a[0] ? ' selected' : '') + '>' + a[1] + '</option>').join('') + '</select><small>What the guns are loaded with</small></div>';
  el.innerHTML = html;
  el.querySelectorAll('button[data-part]').forEach(b => b.addEventListener('click', e => {
    e.target.blur(); const P = PARTS.find(p => p.id === b.dataset.part), lvl = c.parts[P.id] || 0, cost = P.costs[lvl];
    if (c.scrap < cost) return; c.scrap -= cost; c.parts[P.id] = lvl + 1; campSaveProfile(); playScrapPickup(); campRefreshGarage();
  }));
  const am = document.getElementById('ms-ammo'); if (am) am.addEventListener('change', e => { c.ammo = e.target.value; campSaveProfile(); e.target.blur(); applyWorkshopLook(); });
  // the bike: the 80cc to start, the 125 once Snowline Pass is won
  const has125 = profileHas('b125'), nx = document.getElementById('ms-next'), bk = campBikeChoice();
  nx.disabled = !has125; nx.title = has125 ? 'Switch bike' : 'Locked';
  document.getElementById('ms-bikename').textContent = bk === 'b125' ? '125cc 2-Stroke' : '80cc 4-Stroke';
  const a = campAmmoChoice(), mg = !!profile.mg, calName = id => CALIBERS[id].name;
  const t1 = document.getElementById('ms-gun1-text'); if (t1) t1.innerHTML = 'Gun 1 &mdash; ' + (mg || a === 'hunter' ? calName(a) : '9mm Semi-Auto');
  const b = a === 'hunter' ? (profileHas('w762') ? 'w762' : 'mm9') : a;
  [[2, 'Forward'], [3, 'Rear']].forEach(([n, nm]) => { const t = document.getElementById('ms-gun' + n + '-text'); if (t) t.innerHTML = 'Gun ' + n + ' &mdash; ' + nm + (mg ? ' ' + calName(b) : ' (locked)'); });
}
document.getElementById('ms-next').addEventListener('click', e => {
  e.target.blur(); if (!profileHas('b125')) return;
  profile.camp.bike = campBikeChoice() === 'b125' ? 'b80' : 'b125'; campSaveProfile(); campRefreshGarage();
});
campOnLevel(currentLevel);
// ==== CAMPAIGN END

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
    fire: !!c.fire, gun1: !!c.gun1, gun2: !!c.gun2, gun3: !!c.gun3 };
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
