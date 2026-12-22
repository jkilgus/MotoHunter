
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
