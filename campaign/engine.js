// MOTO HUNTER - story campaign, part 2 of 6: the mission engine (loaded after kit.js)
/* ============================================================================
   What lives here
     1. Radio: every spoken line in the whole game goes through CAMP.radio(who, text). Lines are recorded (sound/voice, made by
        tools/voice/render.py); one without a recording is read by the browser's own voice instead.
     2. Sounds made for the campaign (squelch, chimes, turbine, truck motors)
     3. Targets that are not riders (tanks, towers, trucks, gun nests), explosions, loot
     4. Riders with a plan: clan squads, wingman Pike, flyers under wings and jets
     5. Trucks that follow a road
     6. Targeting and the radar
     7. The mission director: missions are generator functions that yield until something happens
   Units: "wu" = world units; the bikes top out near 115 wu/s. state.vel x bulletWorldScale = wu/s.
   ========================================================================== */
(() => {
  const DT = FIXED_STEP, K = bulletWorldScale, rnd = Math.random, V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const $ = id => document.getElementById(id);
  const TAU = Math.PI * 2, pick = a => a[Math.floor(rnd() * a.length)];
  const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const run = () => CAMP.run;                                         // the mission being played, or null

  // ================================================================ 1. RADIO ================================================================
  // voice: names to look for first, then any voice of that sex; pitch / rate give each one their own sound even when only one voice is installed
  const CAST = CAMP.CAST = {
    rosie: { name: 'ROSIE', color: '#ffb648', want: /aria|jenny|zira|samantha|google us english$|allison|ava/i, sex: 'f', pitch: 1.02, rate: 0.98 },
    pike: { name: 'PIKE', color: '#7fc4e8', want: /guy|mark|alex|tom|google us english male/i, sex: 'm', pitch: 0.92, rate: 1.04 },
    fuse: { name: 'FUSE', color: '#9fe06a', want: /fred|ryan|eric|christopher|mark/i, sex: 'm', pitch: 1.38, rate: 1.16 },
    sable: { name: 'SABLE', color: '#ff6f5e', want: /hazel|sonia|libby|kate|serena|google uk english female|moira/i, sex: 'f', pitch: 0.74, rate: 0.94 },
    lynx: { name: 'THE LYNX', color: '#ff3b30', want: /george|daniel|google uk english male|ryan/i, sex: 'm', pitch: 0.45, rate: 0.82 },
    commander: { name: 'THE COMMANDER', color: '#ff5a3c', want: /david|daniel/i, sex: 'm', pitch: 0.6, rate: 0.95 },
    clan: { name: 'CLAN RADIO', color: '#ff7a5c', want: /david|mark/i, sex: 'm', pitch: 0.68, rate: 1.1 },
    dell: { name: 'BIG DELL', color: '#e8d27f', want: /david|roger|guy/i, sex: 'm', pitch: 0.76, rate: 0.9 },
    mayor: { name: 'SALTWELL', color: '#d9c9a0', want: /george|david/i, sex: 'm', pitch: 1.1, rate: 0.92 },
  };
  const voiceCache = {};
  function voiceFor(who) {
    const c = CAST[who]; if (!window.speechSynthesis) return null;
    const all = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); if (!all.length) return null;
    if (voiceCache[who] && all.includes(voiceCache[who])) return voiceCache[who];
    const fem = v => /female|zira|aria|jenny|samantha|hazel|sonia|libby|kate|serena|moira|susan|karen|tessa|victoria|allison|ava|fiona|google us english$/i.test(v.name);
    return (voiceCache[who] = all.find(v => c.want.test(v.name)) || all.find(v => fem(v) === (c.sex === 'f')) || all[0]);
  }
  // The recording of a line, or null. "Press X to shoot now" is recorded for the standard keys and buttons; for any other key the list has a
  // general version, "Press * to shoot now", whose recording names the job instead of the key.
  const VOICE_DIR = 'sound/voice/', VOICE_ANY = Object.keys(window.VOICE_LINES || {}).filter(k => k.includes('*')).map(k => [new RegExp('^' + k.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+') + '$'), VOICE_LINES[k]]);
  const recordingOf = CAMP.recordingOf = (who, text) => {
    if (!window.VOICE_LINES) return null; const k = who + '|' + text, any = VOICE_LINES[k] ? null : VOICE_ANY.find(a => a[0].test(k)), f = VOICE_LINES[k] || any && any[1];
    return f ? VOICE_DIR + f + '.mp3' : null;
  };
  const tape = { el: null, on: false, held: false };                  // the one <audio> element all recordings play through (iPhones only allow elements unlocked by a tap, so it is kept)
  const tapeVol = () => audio.muted ? 0 : clamp(volGain(volume.master), 0, 1);
  function playRecording(src, onEnd, onFail) {
    let over = false; const once = f => () => { if (!over) { over = true; tape.on = false; f(); } }, fail = once(onFail);
    if (tape.el) tape.el.src = src; else tape.el = newMediaEl(src);
    const el = tape.el; tape.on = true; tape.held = false; tape.stop = () => { over = true; }; setMediaVol(el, tapeVol()); el.onended = once(onEnd); el.onerror = fail;
    const p = el.play(); if (p && p.catch) p.catch(e => { if (!e || e.name !== 'AbortError') fail(); });      // (AbortError: only cut off by the next line, or by a pause)
  }
  function speakAloud(line, onEnd) {
    if (audio.muted || BOT.on) return false; hush();
    const src = audio.ctx && recordingOf(line.who, line.text); if (!src) return synthesize(line, onEnd);
    playRecording(src, onEnd, () => { if (radio.cur === line) line.spoke = synthesize(line, onEnd); }); return true;
  }
  function synthesize(line, onEnd) {
    if (!window.speechSynthesis) return false;
    try {
      const u = new SpeechSynthesisUtterance(line.spoken || line.text), c = CAST[line.who];
      u.voice = voiceFor(line.who); u.pitch = c.pitch; u.rate = c.rate; u.volume = clamp(volume.master / 100, 0, 1); u.onend = onEnd; u.onerror = onEnd;
      speechSynthesis.cancel(); speechSynthesis.speak(u); return true;
    } catch (e) { return false; }
  }
  function hush() { if (tape.on) { tape.stop(); tape.on = false; tape.el.pause(); } try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} }
  // Every frame: a recording follows the volume and the mute key, and waits while the game is paused
  function updateTape() {
    if (!tape.on) return; setMediaVol(tape.el, tapeVol()); const hold = game.paused && !game.workshop && !CAMP.scene;
    if (hold !== tape.held) { tape.held = hold; if (hold) tape.el.pause(); else { const p = tape.el.play(); if (p && p.catch) p.catch(() => {}); } }
  }
  // A line that has to wait its turn is fetched meanwhile, so it starts without a gap
  const fetchAhead = l => { const src = !audio.muted && !BOT.on && KICK_POSSIBLE && recordingOf(l.who, l.text); if (src) fetch(src).catch(() => {}); };
  const radio = CAMP.R = { q: [], cur: null, gap: 0, lastBark: {} };
  const readTime = t => 1.1 + t.length * 0.052;
  CAMP.radio = (who, text, o = {}) => {                               // o.now (default): cuts in. M.say() queues instead
    const l = { who: CAST[who] ? who : 'rosie', text, spoken: o.spoken, then: o.then, t: 0, dur: readTime(text), ended: false };
    if (o.queue) { radio.q.push(l); fetchAhead(l); return l; }
    if (radio.cur) finishLine(false); radio.q.length = 0; radio.gap = 0; startLine(l); return l;
  };
  CAMP.bark = (who, text, key = who, cool = 14) => { if (radio.cur || radio.q.length || (radio.lastBark[key] || -99) > simTime - cool) return false; radio.lastBark[key] = simTime; CAMP.radio(who, text, { queue: true }); return true; };
  function startLine(l) {
    radio.cur = l; botEvent('say', CAST[l.who].name + ': ' + l.text); squelch(false);
    const el = $('c-radio'), c = CAST[l.who]; if (el) { $('c-radio-name').textContent = c.name; $('c-radio-name').style.color = c.color; $('c-radio-text').textContent = ''; const p = $('c-radio-face'); if (CAMP.drawFace) CAMP.drawFace(p, l.who); el.classList.add('on'); }
    l.spoke = speakAloud(l, () => { l.ended = true; });
  }
  function finishLine(callThen) { const l = radio.cur; radio.cur = null; radio.gap = 0.28; squelch(true); if (callThen && l.then) l.then(); if (!radio.cur && !radio.q.length) { const el = $('c-radio'); if (el) el.classList.remove('on'); } }
  CAMP.quiet = () => !radio.cur && !radio.q.length;
  CAMP.shutUp = () => { radio.q.length = 0; radio.cur = null; hush(); const el = $('c-radio'); if (el) el.classList.remove('on'); };
  CAMP.radioTick = dt => {
    const l = radio.cur;
    if (!l) { if (radio.gap > 0) radio.gap -= dt; else if (radio.q.length) startLine(radio.q.shift()); return; }
    l.t += dt; const n = Math.min(l.text.length, Math.floor(l.t * 46)); const el = $('c-radio-text'); if (el && l.shown !== n) { l.shown = n; el.textContent = l.text.slice(0, n); }
    if (l.t > l.dur && (!l.spoke || l.ended || l.t > l.dur + 5)) finishLine(true);
  };

  // ================================================================ 2. SOUND ================================================================
  const ok = () => audio.ctx && !audio.muted && audio.ctx.state === 'running';
  const S = CAMP.sfx = {
    noise(dur, o = {}) { if (!ok()) return; const c = audio.ctx, t = c.currentTime + (o.at || 0), n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = o.type || 'bandpass'; f.Q.value = o.q || 0.8; f.frequency.setValueAtTime(o.f || 1500, t); if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + dur); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.v || 0.2, t + (o.a || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(o.ui ? getAudioOut(c).master : getAudioOut(c).sfx); s.start(t); },
    tone(f, dur, o = {}) { if (!ok()) return; const c = audio.ctx, t = c.currentTime + (o.at || 0), s = c.createOscillator(), g = c.createGain(); s.type = o.type || 'sine'; s.frequency.setValueAtTime(f, t); if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.v || 0.12, t + (o.a || 0.005)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(g); g.connect(o.ui ? getAudioOut(c).master : getAudioOut(c).sfx); s.start(t); s.stop(t + dur + 0.02); },
    chime() { S.tone(880, 0.1, { v: 0.08, type: 'triangle' }); S.tone(1318, 0.18, { v: 0.09, type: 'triangle', at: 0.07 }); S.noise(0.05, { f: 5200, v: 0.05 }); },
    tape() { for (let i = 0; i < 5; i++) S.noise(0.025, { f: 2600 + i * 120, v: 0.07, at: i * 0.045, q: 3 }); },
    lock() { S.tone(1250, 0.05, { type: 'square', v: 0.035 }); S.tone(1250, 0.05, { type: 'square', v: 0.035, at: 0.09 }); },
    ratchet() { for (let i = 0; i < 9; i++) S.noise(0.018, { f: 3400, v: 0.16, at: i * 0.038 + (i > 4 ? 0.12 : 0), q: 5, ui: 1 }); },
    drawer() { S.noise(0.12, { f: 700, v: 0.2, ui: 1 }); S.tone(2093, 0.5, { v: 0.09, type: 'triangle', at: 0.1, ui: 1 }); S.tone(2637, 0.6, { v: 0.07, type: 'triangle', at: 0.13, ui: 1 }); for (let i = 0; i < 4; i++) S.noise(0.03, { f: 6000 + i * 500, v: 0.05, at: 0.16 + i * 0.05, ui: 1 }); },
    paper() { S.noise(0.16, { f: 3800, f2: 1800, v: 0.1, q: 0.5, ui: 1 }); },
    needle() { S.noise(0.03, { f: 2400, v: 0.09, q: 4, ui: 1 }); S.tone(150, 0.05, { v: 0.06, ui: 1 }); },
    stamp() { S.noise(0.09, { type: 'lowpass', f: 600, v: 0.5, ui: 1 }); S.tone(90, 0.12, { v: 0.3, f2: 50, ui: 1 }); },
    clang(v = 0.3) { S.tone(420, 0.4, { v: v * 0.5, type: 'triangle' }); S.tone(633, 0.3, { v: v * 0.35, type: 'triangle' }); S.noise(0.08, { f: 2500, v }); },
    ignite() { S.noise(0.5, { type: 'lowpass', f: 400, f2: 3500, v: 0.4, a: 0.05 }); S.tone(90, 0.5, { f2: 240, v: 0.15, type: 'sawtooth' }); },
    cough() { for (let i = 0; i < 4; i++) S.noise(0.12, { type: 'lowpass', f: 900 - i * 150, v: 0.5 - i * 0.08, at: i * 0.17 }); },
    glass() { for (let i = 0; i < 7; i++) S.tone(2200 + rnd() * 3500, 0.12, { v: 0.05, at: rnd() * 0.18 }); S.noise(0.2, { type: 'highpass', f: 3500, v: 0.2 }); },
    horn() { S.tone(277, 0.7, { type: 'sawtooth', v: 0.1, a: 0.03 }); S.tone(349, 0.7, { type: 'sawtooth', v: 0.09, a: 0.03 }); },
    rifle(v = 1) { S.noise(0.5, { type: 'lowpass', f: 5000, f2: 200, v: 0.8 * v }); S.tone(150, 0.3, { f2: 40, v: 0.5 * v }); S.noise(0.9, { type: 'lowpass', f: 900, f2: 120, v: 0.2 * v, at: 0.12 }); },
  };
  function squelch(end) { S.noise(end ? 0.09 : 0.06, { f: end ? 2400 : 1900, v: 0.12, q: 0.6, ui: 1 }); if (!end) S.tone(1500, 0.03, { type: 'square', v: 0.02, ui: 1 }); }
  // looping sounds: the turbine whine and truck motors
  const loops = {};
  function loop(name, make) { if (!ok()) return null; if (!loops[name]) loops[name] = make(audio.ctx); return loops[name]; }
  const noiseLoop = c => { const n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; s.loop = true; return s; };
  function updateLoops() {
    const near = [player, ...aiRiders].reduce((m, r) => { const f = r.jet ? r.jet.fire : 0; if (f < 0.02) return m; const d = r === player ? 0 : r.state.pos.distanceTo(player.state.pos); return Math.max(m, f * Math.max(0, 1 - d / 420) * (r === player ? 1 : 0.8)); }, 0);
    const J = near > 0 || loops.jet ? loop('jet', c => { const g = c.createGain(); g.gain.value = 0; g.connect(getAudioOut(c).sfx); const n = noiseLoop(c), f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.5; n.connect(f); f.connect(g); n.start(); const o = c.createOscillator(), og = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 900; og.gain.value = 0.05; o.connect(og); og.connect(g); o.start(); return { g, f, o }; }) : null;
    if (J) { const t = audio.ctx.currentTime, on = game.paused ? 0 : near; J.g.gain.setTargetAtTime(on * 0.34, t, 0.06); J.f.frequency.setTargetAtTime(500 + on * 1500, t, 0.1); J.o.frequency.setTargetAtTime(700 + on * 2100, t, 0.15); }
    let tv = 0, tr = 0; for (const v of CAMP.trucks) { if (v.dead) continue; const d = v.pos.distanceTo(player.state.pos), l = Math.max(0, 1 - d / 260); if (l > tv) { tv = l; tr = v.speed; } }
    const T = tv > 0 || loops.truck ? loop('truck', c => { const g = c.createGain(); g.gain.value = 0; g.connect(getAudioOut(c).sfx); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.connect(g); const os = [1, 1.5, 2.02].map((m, i) => { const o = c.createOscillator(); o.type = i ? 'square' : 'sawtooth'; const og = c.createGain(); og.gain.value = 0.35 / (i + 1); o.connect(og); og.connect(f); o.start(); return [o, m]; }); return { g, os, f }; }) : null;
    if (T) { const t = audio.ctx.currentTime; T.g.gain.setTargetAtTime(game.paused ? 0 : tv * tv * 0.22, t, 0.1); T.os.forEach(([o, m]) => o.frequency.setTargetAtTime((34 + tr * 0.55) * m, t, 0.2)); T.f.frequency.setTargetAtTime(260 + tr * 5, t, 0.2); }
  }

  // ================================================================ 3. THINGS, BANGS, LOOT ==================================================
  const things = CAMP.things = [], trucks = CAMP.trucks = [];
  const teamOf = r => r === player || (r.ai && r.ai.ally) || r.team === 'us' ? 'us' : 'them';
  CAMP.sameTeam = (a, b) => { const x = teamOf(a), y = teamOf(b); if (x === 'us' && y === 'us') return true; return !!run() && x === y; };
  // { x, y, z, r | solid, hp, team, name, onHit(amount, by), onDeath(by), aimY, label, quietTo: bullets pass }
  CAMP.thing = o => { const t = Object.assign({ hp: 20, team: 'them', r: 2, vel: V3(0, 0, 0), alive: true, isThing: true }, o); t.max = t.hp; if (!t.pos) t.pos = V3(o.x, o.y, o.z); things.push(t); return t; };
  const hurtThing = CAMP.hurtThing = (t, amount, by, hx, hy, hz) => {
    if (!t.alive) return; if (t.guard && t.guard(by, amount)) return; if (t.team === 'us' && by && teamOf(by) === 'them') amount *= t.soft || 1;
    t.hp -= amount; t.lastHit = simTime; if (by === player) { t.barUntil = simTime + 5; playHitPing(t.hp <= 0); }
    if (hx !== undefined) spawnPuffs(hx, hy, hz, 3, 'spark'); if (t.onHit) t.onHit(amount, by, t);
    if (t.hp <= 0) { t.hp = 0; t.alive = false; botEvent('thing-down', t.name || 'thing'); if (t.solid && !t.keepSolid) { t.solid.gone = true; CAMP.gridRemove(t.solid); } if (t.onDeath) t.onDeath(by, t); }
  };
  // the first thing of the other side that the line from (x0, y0, z0) along (dx, dy, dz) runs into: { hit, k }, k = how far along (0..1)
  const sweep = { hit: null, k: 2 };
  CAMP.sweepThings = (team, x0, y0, z0, dx, dy, dz) => {
    const L2 = dx * dx + dy * dy + dz * dz; let best = 2, hit = null;
    for (const t of things) {
      if (!t.alive || t.team === team || t.ghost) continue; const p = t.pos, bound = (t.bound || t.r) + 6; if (Math.abs(p.x - x0) > bound || Math.abs(p.z - z0) > bound) continue; let k = 2;
      if (t.solid) k = CAMP.segSolid(t.solid, x0, y0, z0, x0 + dx, y0 + dy, z0 + dz);
      else { const cx = p.x - x0, cy = p.y - y0, cz = p.z - z0; let u = (cx * dx + cy * dy + cz * dz) / L2; u = u < 0 ? 0 : u > 1 ? 1 : u; const ex = cx - dx * u, ey = cy - dy * u, ez = cz - dz * u; if (ex * ex + ey * ey + ez * ez < t.r * t.r) k = u; }
      if (k < best) { best = k; hit = t; }
    }
    sweep.hit = hit; sweep.k = best; return sweep;
  };
  CAMP.bulletHit = (i, x0, y0, z0, dx, dy, dz, lim) => {
    if (!things.length) return 2; const owner = bullets.owner[i], { hit, k } = CAMP.sweepThings(teamOf(owner), x0, y0, z0, dx, dy, dz);
    if (hit && k <= lim + (hit.solid ? 0.02 : 0)) { const x = x0 + dx * k, y = y0 + dy * k, z = z0 + dz * k, dmg = bullets.caliber[i].damage, tire = owner === player && hit.isTruckThing && CAMP.truckTire && CAMP.truckTire(hit.isTruckThing, x, y, z, dmg); hurtThing(hit, tire ? dmg * CAMP.TIRE.toBody : dmg, owner, x, y, z); return k; } return 2;
  };
  const shake = CAMP.shakeState = { a: 0 };
  CAMP.shake = (x, y, z, size) => { const d = camera.position.distanceTo(_t.set(x, y, z)); shake.a = Math.min(1.6, shake.a + size * Math.max(0, 1 - d / 420)); };
  const _t = V3(0, 0, 0);
  CAMP.boom = (x, y, z, size = 1, by = null, dmg = 0) => {             // size 1 = a fuel drum, 3 = a tanker
    const n = GFX_PHONE ? 0.5 : 1; spawnPuffs(x, y + 2, z, Math.round(26 * size * n), 'plume'); spawnPuffs(x, y, z, Math.round(26 * n), 'dirt'); spawnPuffs(x, y + 1, z, Math.round(40 * size * n), 'blast'); spawnPuffs(x, y + 1.5, z, Math.round(46 * size * n), 'fireball');   // smoke first: later puffs are drawn over earlier ones
    spawnPuffs(x, y + 1, z, 24, 'spark');
    spawnFlash(x, y + 2, z); spawnShockwave(x, z, 46 + 12 * size, 34 + 40 * size, 2.5 + size); if (size > 2) spawnShockwave(x, z, 40, 120, 4, 0.2);
    playWreckBoom(x, y, z); if (size > 1.5) setTimeout(() => playWreckBoom(x, y, z), 180); CAMP.shake(x, y, z, 0.35 * size + 0.2);
    if (dmg) { const R = 9 + 7 * size; for (const r of [player, ...aiRiders]) { if (r.state.crashed || r.health <= 0) continue; const d = r.state.pos.distanceTo(_t.set(x, y, z)); if (d < R) { const f = 1 - d / R; const a = Math.atan2(r.state.pos.x - x, r.state.pos.z - z); r.state.vel.x += Math.sin(a) * 9 * f; r.state.vel.z += Math.cos(a) * 9 * f; r.state.vel.y += 6 * f; damageRider(r, by || { boom: 1 }, dmg * f, r.state.pos.x, r.state.pos.y + 1, r.state.pos.z); } }
      for (const t of things.slice()) if (t.alive && t.team !== 'us' && t.pos.distanceTo(_t.set(x, y, z)) < R) hurtThing(t, dmg * 0.7, by); }
  };
  // loot: crates of scrap, first-aid tins and story items lying on the ground
  const loot = CAMP.loot = []; let lootGeo = null;
  const lootMats = {};
  function lootMesh(kind) {
    if (!lootGeo) { lootGeo = {}; const mk = f => { const k = new CAMP.Kit(); f(k); return k.geometry(); }, M = CAMP.MAT;
      lootGeo.scrap = mk(k => { k.box(0, 0, 0, 1.5, 0.8, 1.0, 0x8f6a3a, M.plank, { ao: 1 }); k.box(0, 0.3, 0, 1.58, 0.14, 1.08, 0x3a3d42, M.paint, { ao: 1 }); k.cyl(0.3, 0.8, 0.1, 0.26, 0.26, 0.18, 10, 0xb9bec7, M.paint); k.rod([-0.6, 0.85, -0.2], [0.1, 1.05, 0.3], 0.07, 0xc9ced6); k.box(-0.35, 0.78, 0.2, 0.4, 0.25, 0.3, 0xa3432b, M.paint); });
      lootGeo.med = mk(k => { k.box(0, 0, 0, 1.3, 0.8, 0.8, 0xe8e2d2, M.paint, { ao: 1 }); k.glow = 0.5; k.box(0, 0.2, 0.41, 0.5, 0.16, 0.03, 0xd0281e, 0, { ao: 1 }); k.box(0, 0.03, 0.41, 0.16, 0.5, 0.03, 0xd0281e, 0, { ao: 1 }); k.box(0, 0.2, -0.41, 0.5, 0.16, 0.03, 0xd0281e, 0, { ao: 1 }); k.box(0, 0.03, -0.41, 0.16, 0.5, 0.03, 0xd0281e, 0, { ao: 1 }); k.glow = 0; k.rod([-0.3, 0.8, 0], [0.3, 0.8, 0], 0.07, 0x333333); });
      lootGeo.jet = mk(k => CAMP.jetPod(k)); lootGeo.item = mk(k => { k.box(0, 0, 0, 1.0, 0.24, 1.3, 0x6b2a20, M.cloth, { ao: 1 }); k.box(0, 0.05, 0.02, 1.02, 0.14, 1.26, 0xe6dcc0, 0, { ao: 1 }); }); }
    return new THREE.Mesh(lootGeo[kind], CAMP.propMat);
  }
  CAMP.drop = (kind, x, z, o = {}) => {
    const g = new THREE.Group(), m = lootMesh(kind); m.castShadow = true; g.add(m); if (o.scale) m.scale.setScalar(o.scale);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: { scrap: 0xffb648, med: 0xff5a48, jet: 0x6fd0ff, item: 0xffe07a }[kind], transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.set(5, 5, 1); halo.position.y = 0.7; g.add(halo);
    groundRefY = o.y === undefined ? -1e9 : o.y + 1; const y = getTerrainHeight(x, z); groundRefY = -1e9; const l = { kind, n: o.n || 10, x, y, z, g, halo, t: rnd() * 6, on: o.on, keep: o.keep, vy: o.pop ? 9 : 0, h: o.pop ? 1 : 0, r: o.r || (kind === 'scrap' ? 7 : 6) }; g.position.set(x, y, z); scene.add(g); loot.push(l); return l;
  };
  let _gt = null; const glowTex = CAMP.glowTex = () => _gt || (_gt = new THREE.CanvasTexture(CAMP.canvas(64, 64, c => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); })));
  const dropLoot = l => { scene.remove(l.g); l.halo.material.dispose(); const i = loot.indexOf(l); if (i >= 0) loot.splice(i, 1); };
  function stepLoot() {
    const p = player.state.pos;
    for (let i = loot.length - 1; i >= 0; i--) {
      const l = loot[i]; l.t += DT; if (l.h > 0 || l.vy > 0) { l.vy -= 26 * DT; l.h = Math.max(0, l.h + l.vy * DT); }
      const d = Math.hypot(p.x - l.x, p.z - l.z), up = p.y - l.y; if (d < 13 && Math.abs(up) < 9 && !player.state.crashed && !l.keep) { const k = 1 - Math.pow(0.03, DT); l.x += (p.x - l.x) * k; l.z += (p.z - l.z) * k; }
      l.g.position.set(l.x, l.y + l.h + 0.25 + 0.2 * Math.sin(l.t * 2.4), l.z); l.g.rotation.y = l.t * 1.1; l.halo.material.opacity = 0.35 + 0.2 * Math.sin(l.t * 4);
      if (d < (l.keep ? l.r : 4.2) && Math.abs(up) < 9 && !player.state.crashed && !(l.kind === 'med' && player.health >= GUN.maxHealth)) {
        if (l.kind === 'scrap') { S.chime(); if (run()) run().scrap += l.n; CAMP.toast('+' + l.n + ' scrap', '#ffc45e'); }
        else if (l.kind === 'med') { S.chime(); player.health = Math.min(GUN.maxHealth, player.health + (l.n || 35)); CAMP.toast('Patched up', '#ff8a78'); }
        else { S.chime(); CAMP.toast(l.kind === 'jet' ? 'Turbine salvaged' : 'Got it', '#9fe0ff'); }
        botEvent('loot', l.kind); if (l.on) l.on(l); dropLoot(l);
      }
    }
  }
  // '{glider}', '{jet}', '{target}' in any line become the key it is really on, or the button on a phone
  CAMP.keys = t => t.replace(/\{(glider|jet|target)\}/g, (m, id) => document.body.classList.contains('touch-on') ? { glider: 'GLIDER', jet: 'JET', target: 'LOCK' }[id] : keyLabel(bindings[id]).replace(/^[LR]-/, ''));
  CAMP.toast = (text, color = '#fff') => { const box = $('c-toasts'); if (!box) return; const e = document.createElement('div'); e.textContent = text; e.style.color = color; box.appendChild(e); setTimeout(() => e.classList.add('out'), 1700); setTimeout(() => e.remove(), 2300); while (box.children.length > 4) box.firstChild.remove(); };

  // ================================================================ 4. RIDERS WITH A PLAN ===================================================
  // Fuse's turbine: a model-plane jet, hose clamps and duct tape. Drawn pointing along +z
  CAMP.jetPod = k => {
    const M = CAMP.MAT; k.cyl(0, 0, 0, 0.3, 0.3, 1.5, 14, 0xb8bec6, M.paint, { axis: 'z', ao: 1, open: true, profile: [[0.17, 0], [0.24, 0.12], [0.24, 0.5], [0.3, 0.62], [0.3, 1.25], [0.34, 1.38], [0.26, 1.5]] });
    k.cyl(0, 0, 0.62, 0.05, 0.22, 0.3, 12, 0x2a2d32, 0, { axis: 'z', ao: 1 }); for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; k.quad([Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.6], [Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.62], [Math.cos(a + 0.35) * 0.25, Math.sin(a + 0.35) * 0.25, 0.55], [Math.cos(a + 0.35) * 0.06, Math.sin(a + 0.35) * 0.06, 0.55], 0x8b9199, 0); }
    k.cyl(0, 0, 0.18, 0.315, 0.315, 0.12, 14, 0xe0c22c, M.cloth, { axis: 'z', ao: 1, open: true }); k.cyl(0, 0, -0.18, 0.262, 0.262, 0.07, 14, 0x555b63, 0, { axis: 'z', ao: 1, open: true }); k.cyl(0, 0, 0.42, 0.32, 0.32, 0.05, 14, 0xc8372a, M.paint, { axis: 'z', ao: 1, open: true });
    k.box(0, 0.28, 0.1, 0.16, 0.14, 0.34, 0x2c5a34, 0, { ao: 1 }); k.rod([0.05, 0.42, 0.2], [0.2, 0.2, 0.55], 0.025, 0xc8372a); k.rod([-0.05, 0.42, 0.15], [-0.24, 0.1, -0.1], 0.02, 0x222222);
  };
  let jetGeo = null; const flameGeo = (() => { const g = new THREE.ConeGeometry(0.2, 1, 14, 6, true); g.translate(0, 0.5, 0); g.rotateX(-Math.PI / 2); return g; })();       // base at the nozzle, tip along -z
  const flameMat = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uF: { value: 0 }, uClock: CAMP.CLOCK, uHot: { value: 0 } },
    vertexShader: 'varying float vA; varying vec3 vN; varying vec3 vV; void main() { vA = -position.z; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uF; uniform float uClock; uniform float uHot; varying float vA; varying vec3 vN; varying vec3 vV; void main() { float d = 0.6 + 0.4 * sin(vA * 24.0 - uClock * 60.0); float e = pow(abs(dot(normalize(vN), normalize(vV))), 1.3); vec3 c = mix(vec3(0.75, 0.9, 1.0), vec3(0.25, 0.42, 1.0), smoothstep(0.0, 0.4, vA)); c = mix(c, vec3(1.0, 0.45, 0.12), smoothstep(0.35, 0.95, vA)); c = mix(c, vec3(1.0, 0.3, 0.08), uHot * 0.7); float a = (1.0 - vA) * (1.0 - vA) * e * uF * (0.75 + 0.5 * d); gl_FragColor = vec4(c * a * 2.4, 1.0); }' });
  CAMP.fitJets = (rider, n = 2) => {                                   // n = 0 takes them off again
    rider.jets = n; if (!rider.jet) rider.jet = { heat: 0, fire: 0, out: 0, power: 1 };
    if (!rider.jetGroup && n) {
      if (!jetGeo) { const k = new CAMP.Kit(); CAMP.jetPod(k); jetGeo = k.geometry(); }
      const g = rider.jetGroup = new THREE.Group(); rider.jetFlames = [];
      for (const s of [-1, 1]) { const pod = new THREE.Group(); pod.position.set(s * 0.5, 0.78, -0.95); const m = new THREE.Mesh(jetGeo.clone(), CAMP.propMat.clone()); m.material.onBeforeCompile = CAMP.propMat.onBeforeCompile; m.material.customProgramCacheKey = CAMP.propMat.customProgramCacheKey; m.scale.setScalar(0.72); m.castShadow = true; pod.add(m); const st = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.4), new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.7 })); st.position.set(-s * 0.2, -0.02, 0.1); pod.add(st);
        const f = new THREE.Mesh(flameGeo.clone(), flameMat()); f.position.z = -0.52; f.renderOrder = 6; f.frustumCulled = false; pod.add(f); const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0x7fb6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); h.position.z = -0.75; pod.add(h); rider.jetFlames.push({ f, h }); g.add(pod); }
      rider.model.chassis.add(g);
    }
    if (rider.jetGroup) { rider.jetGroup.visible = n > 0; rider.jetGroup.children[0].visible = n > 1; }
  };
  CAMP.onFlameout = r => { if (r === player) { S.cough(); CAMP.toast('FLAMEOUT', '#ff8a4a'); CAMP.bark('fuse', pick(["That's normal! That's a normal noise!", 'Let it breathe! Not too much! Some!', "If the tape's meltin', that's a feature."]), 'flameout', 40); } const p = r.state.pos; spawnPuffs(p.x, p.y + 0.8, p.z, 14, 'bsmoke'); };
  function drawJets() { for (const r of [player, ...aiRiders]) { if (!r.jetFlames || !r.jets) continue; const f = r.jet.fire, dark = CAMP.NIGHT.value; for (const o of r.jetFlames) { const on = f > 0.02; o.f.visible = o.h.visible = on; if (!on) continue; const fl = 0.86 + 0.14 * Math.sin(sky.clock * 71 + r.id); o.f.scale.set(1, 1, (1.2 + 2.4 * f) * fl); o.f.material.uniforms.uF.value = f * (0.75 + 0.6 * dark); o.f.material.uniforms.uHot.value = r.jet.heat; o.h.material.opacity = f * (0.35 + 0.65 * dark); o.h.material.color.setHSL(0.6 - 0.53 * smoothStepJS(0.5, 1, r.jet.heat), 1, 0.68); o.h.scale.setScalar((1.6 + 3.2 * f * (0.5 + dark)) * fl); } } }

  const CLAN = (o = {}) => Object.assign({ bike: 0x1b1b1f, jersey: 0x1c1c22, pants: 0x111111, helmet: 0x7a1010, backPatch: 'claws', wing: [0x1d1c22, 0xb3201c, 0x1d1c22] }, o);
  const KINDS = CAMP.KINDS = {
    scout: { hp: 8, bike: 'b80', top: 104, cal: 'mm9', skill: 0.7, scrap: 6, look: CLAN({ jersey: 0x5b4a34, pants: 0x3a3128, helmet: 0x8a7448, bike: 0x4b4034 }) },
    grunt: { hp: 12, bike: 'b125', top: 100, cal: 'mm9', skill: 0.85, scrap: 8, look: CLAN() },
    gunner: { hp: 16, bike: 'b125', top: 96, cal: 'w762', skill: 1, scrap: 10, look: CLAN({ helmet: 0x26262b, jersey: 0x5a1512, bike: 0x701a14 }) },
    heavy: { hp: 34, bike: 'b125', top: 92, cal: 'w762', skill: 1, both: true, scale: 1.25, scrap: 18, look: CLAN({ bike: 0x3b3e44, jersey: 0x2b2d33, helmet: 0xb8301f, pants: 0x3b3e44 }) },
    raider: { hp: 14, bike: 'b80', top: 98, cal: 'mm9', skill: 0.8, scrap: 8, look: CLAN({ jersey: 0x8a3a1a, helmet: 0x1a1a1c, bike: 0x8a3a1a }) },
    flyer: { hp: 12, bike: 'b80', top: 100, cal: 'mm9', skill: 0.8, scrap: 12, fly: true, look: CLAN({ jersey: 0x3a2a4a, helmet: 0xc9a227, wing: [0x2a2430, 0xc4641e, 0x2a2430] }) },
    jetter: { hp: 18, bike: 'b125', top: 108, cal: 'w762', skill: 1, scrap: 20, fly: true, jets: 1, look: CLAN({ jersey: 0x1c1c22, helmet: 0xd8d3c4, wing: [0x15151a, 0xd13a1c, 0xd8d3c4] }) },
    sable: { hp: 90, bike: 'b125', top: 122, cal: 'w762', skill: 1.15, both: true, boss: true, name: 'SABLE', scrap: 0, look: CLAN({ bike: 0x24304a, jersey: 0x20283c, pants: 0x12161f, helmet: 0xcfd6e2, wing: [0x20283c, 0xcfd6e2, 0xb3201c] }) },
    lynx: { hp: 220, bike: 'b125', top: 120, cal: 'w762', skill: 1.1, both: true, boss: true, scale: 1.7, name: 'THE LYNX', jets: 2, scrap: 0, look: CLAN({ bike: 0xb08a3c, jersey: 0x3a2417, pants: 0x1a120c, helmet: 0xd9a441, wing: [0xb0752a, 0x1a120c, 0xd9a441] }) },
    thief: { hp: 60, bike: 'b125', top: 112, cal: 'mm9', skill: 0.6, boss: true, name: 'THE COURIER', scrap: 0, look: CLAN({ jersey: 0x7a6a3a, helmet: 0xe9e2cc, bike: 0xc9a227 }) },
    pike: { hp: 60, bike: 'b125', top: 118, cal: 'mm9', skill: 1.3, both: true, ally: true, name: 'PIKE', look: { bike: 0x3f86b5, jersey: 0x365a78, pants: 0x2b2f36, helmet: 0xd9d2bd, backPatch: 'wildcat', wing: [0x3f86b5, 0xf4f1e8, 0x3f86b5] } },
    dawg: { hp: 40, bike: 'b125', top: 114, cal: 'mm9', skill: 1, ally: true, name: 'DAWG', look: { bike: 0xb5892f, jersey: 0x77502a, pants: 0x2b2f36, helmet: 0x3b6b4a, backPatch: 'wildcat', wing: [0xb5892f, 0xf4f1e8, 0x77502a] } },
  };
  CAMP.spawn = (kind, o = {}) => {
    const T = KINDS[kind], bike = BIKES[T.bike], setup = Object.assign({}, AI_CONFIG.setup, { power: AI_CONFIG.setup.power * (T.bike === 'b80' ? 1.7 : 1) });
    const r = createRider({ palette: Object.assign({}, T.look, o.look || {}), setup, onCrash: onDown, bike });
    r.kind = kind; r.bossScale = o.scale || T.scale || 1; if (r.bossScale !== 1) r.model.group.scale.setScalar(1);
    r.ai = { camp: true, hostile: !T.ally, ally: !!T.ally, boss: !!T.boss, target: { x: 0, z: 0 }, speedRoll: rnd(), brain: o.brain || (T.ally ? 'wing' : 'fight'), tac: { n: 'approach', t: 0, side: rnd() < 0.5 ? 1 : -1 }, skill: (o.skill || T.skill), top: o.top || T.top, wreckTimer: 0, burst: Math.floor(rnd() * 200), stuck: 0, hurtT: 0, name: o.name || T.name, scrap: o.scrap === undefined ? T.scrap : o.scrap, press: false, rest: 0, losT: 0, los: true, slot: o.slot || 0, foe: o.foe || null, goal: o.goal || null, route: o.route || null, tag: o.tag || null, stuntTimer: 0 };
    r.fireRate = T.both ? 11 : 9; const c = CALIBERS[o.cal || T.cal]; r.gunCal = [c, c, c]; r.gunOn = T.both ? [true, true, false] : [rnd() < 0.5, false, false]; if (!r.gunOn[0] && !T.both) r.gunOn[1] = true; r.gunLink = true; r.spread = 0.01;
    placeRider(r, o.x, o.z, o.yaw || 0); if (o.y !== undefined) { r.state.pos.y = o.y + 1.3; resetRiderTracks(r); }
    r.maxHealth = r.health = o.hp || T.hp; if (T.jets || o.jets) CAMP.fitJets(r, o.jets || T.jets); r.ai.canFly = !!T.fly || !!o.fly || T.boss || T.ally;
    if (o.speed) { r.state.vel.x = Math.sin(o.yaw || 0) * o.speed / K; r.state.vel.z = Math.cos(o.yaw || 0) * o.speed / K; }
    if (o.fly) takeOff(r, o.alt || 60, o.fly); aiRiders.push(r); if (run()) run().crew.push(r); return r;
  };
  const alive = CAMP.alive = r => !!r && !r.dead && r.state && !r.state.crashed && r.health > 0;
  const takeOff = CAMP.takeOff = (r, alt = 60, mode = 'attack') => { const s = r.state, g = r.glider; g.on = true; g.speed = 80; g.gamma = 0; g.alpha = 0; g.vy = 0; g.assist = 0; g.bank = 0; g.sweep = 0; s.grounded = false; s.pos.y = Math.max(s.pos.y, getTerrainHeight(s.pos.x, s.pos.z) + alt); r.ai.fly = { mode: typeof mode === 'string' ? mode : 'attack', t: 0, side: 1 }; };
  function onDown(r) {
    const s = r.state, ai = r.ai; botEvent('down', (ai.name || r.kind) + ' at ' + s.pos.x.toFixed(0) + ',' + s.pos.z.toFixed(0)); ai.wreckTimer = stepsFor(420); r.jetGroup && r.jet && (r.jet.fire = 0);
    if (ai.hostile && ai.scrap && run()) CAMP.drop(rnd() < 0.16 && player.health < 60 ? 'med' : 'scrap', s.pos.x + 2, s.pos.z, { n: ai.scrap, pop: true });
    if (ai.onDeath) ai.onDeath(r); if (run()) run().onKill(r);
  }
  // How hard shots land on YOU, tuned with the check-up so that no part of a mission hurts more than its riders alone would (everyone else takes full damage)
  const HURT = CAMP.HURT = { boss: 0.4, rifle: 0.6, nest: 0.3, spread: 0.028 };   // spread: how far a gun nest's shots scatter, so it is deadly up close and wild from afar
  CAMP.damage = (r, by, amount) => {
    const R = run();
    if (r === player) { if (CAMP.cut || (R && R.over)) return 0; if (by && by.ai && by.ai.camp) amount *= by.ai.nest ? HURT.nest : by.ai.boss ? HURT.boss : by.ai.hostile && by.gunCal && by.gunCal[0] === CALIBERS.w762 ? HURT.rifle : 1; if (by && by.state) hurtDirs.push({ x: by.state.pos.x, z: by.state.pos.z, t: 1.1 }); shake.a = Math.min(0.8, shake.a + 0.05 + amount * 0.012); hud.hurt = Math.min(1, hud.hurt + 0.1 + amount * 0.03); return R ? amount * [1, 0.8, 0.66, 0.54][CAMP.up('armor')] * 0.85 : amount; }
    const ai = r.ai; if (!ai || !ai.camp) return amount;
    if (ai.shield) { spawnPuffs(r.state.pos.x, r.state.pos.y + 1, r.state.pos.z, 2, 'spark'); return 0; }
    if (ai.ally) { amount *= ai.frail || 0.3; if (r.health - amount <= 0 && !ai.mortal) { if (!(ai.downT > 0)) { ai.downT = 9; spawnPuffs(r.state.pos.x, r.state.pos.y, r.state.pos.z, 20, 'bsmoke'); if (r.kind === 'pike') CAMP.bark('pike', pick(["I'm hit! Gimme a second!", "Choke's flooded! Cover me!", 'Agh. Walking it off.']), 'pikedown', 10); } return Math.max(0, r.health - 4); } return amount; }
    if (by === player || (by && by.ai && by.ai.ally)) { ai.hurtT = 1.5 + rnd(); if (by.state) { ai.hurtBy = by; if (ai.brain === 'raid' && by === player && rnd() < 0.3) { ai.foe = player; ai.angry = 7; } } }
    if (ai.floor && r.health - amount <= ai.floor) { const a = Math.max(0, r.health - ai.floor); if (ai.onFloor) { const f = ai.onFloor; ai.onFloor = null; setTimeout(() => {}, 0); CAMP.later(() => f(r)); } return a; }
    return amount;
  };
  const laterQ = []; CAMP.later = f => laterQ.push(f);
  const pseudo = s => ({ x: s.x, y: s.y, z: s.z });
  const foePos = f => f.isThing || f.isTruck ? f.pos : f.state.pos, foeVel = f => f.isThing || f.isTruck ? f.vel : f.state.vel;
  const foeOk = f => !!f && (f.isThing || f.isTruck ? f.alive : alive(f));

  // ---- guns: lead the target, fire in bursts, hold fire through walls
  const _aim = V3(0, 0, 0);
  function aimAt(r, f, muzzle, out) {
    const s = r.state, tire = r === player && CAMP.aimLow ? CAMP.tirePoint(f) : null, p = tire || foePos(f), v = foeVel(f), hy = tire ? 0 : f.isThing || f.isTruck ? (f.aimY || 0) : 0.9 * (f.bossScale || 1); let dx = p.x - s.pos.x, dy = p.y + hy - s.pos.y - 1.1, dz = p.z - s.pos.z; const d = Math.hypot(dx, dy, dz), t = d / muzzle;
    out.set(dx + (v.x - s.vel.x) * K * t, dy + (v.y - s.vel.y) * K * t * 0.7 + 0.5 * GUN.gravity * t * t, dz + (v.z - s.vel.z) * K * t); return d;
  }
  function shoot(r, f, o = {}) {
    const s = r.state, ai = r.ai; r.aimDir = null; r.rearShot = false; let fire = false;
    if (foeOk(f) && !(f === player && (CAMP.cut || (run() && run().over)))) {
      const gi = r.gunOn[0] ? 0 : 1, d = aimAt(r, f, GUN.muzzleSpeed * r.gunCal[gi].speed, _aim), range = o.range || 210;
      if (d < range && d > 5) {
        const err = Math.abs(wrapAngle(Math.atan2(_aim.x, _aim.z) - s.yaw)), side = o.side && err < 2.1, back = o.back && err > 2.2; if (--ai.losT <= 0) { ai.losT = 14; const p = foePos(f); ai.los = warehouseSegmentHit(s.pos.x, s.pos.y + 1.2, s.pos.z, p.x, p.y + 1.2, p.z) > (f.isThing || f.isTruck ? 0.93 : 1); }
        ai.burst = (ai.burst + 1) % stepsFor(o.cycle || 170); const on = ai.burst < stepsFor(o.burst || (ai.press === false && !o.free ? 22 : 62));
        fire = ai.los && on && (err < 0.42 || side || back);
        if (fire) { r.rearShot = back || (side && err > 0.9); const sp = Math.hypot(foeVel(f).x, foeVel(f).z) * K, sweep = Math.abs((foeVel(f).x - s.vel.x) * _aim.z - (foeVel(f).z - s.vel.z) * _aim.x) * K / Math.max(100, d * d); r.spread = Math.min(0.06, (0.011 + 0.00013 * sp + 0.03 * sweep) / ai.skill * (side ? 1.5 : 1)); r.aimDir = _hAim2(r).copy(_aim).normalize(); }
      }
    }
    stepGun(r, [fire, fire], true); return fire;
  }
  const _hAim2 = r => r._aimV || (r._aimV = V3(0, 0, 0));
  function punch(r) {                                                   // alongside: swing (the same punch the clan throws in mission 1)
    const ai = r.ai, f = ai.foe; if (ai.meleeCool > 0) { ai.meleeCool--; if (r.melee.t > 0) r.melee.t--; return; } if (r.melee.t > 0) r.melee.t--; if (!f || !f.state || !alive(f)) return;
    const s = r.state, t = f.state, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, lat = dx * cy - dz * sy, fw = dx * sy + dz * cy, bs = r.bossScale || 1;
    if (Math.abs(lat) < 0.3 || Math.abs(lat) > MELEE.reach + bs - 1 || Math.abs(fw) > MELEE.along + bs - 1 || Math.abs(t.pos.y - s.pos.y) > 2.5) return;
    ai.meleeCool = stepsFor(50 + rnd() * 30); r.melee.side = lat > 0 ? 1 : -1; r.melee.total = r.melee.t = Math.round(MELEE.duration / DT); r.melee.hit = true; const d = Math.hypot(dx, dz) || 1; t.vel.x += dx / d * 3; t.vel.z += dz / d * 3; damageRider(f, r, ai.hostile ? 2 + bs : 2, t.pos.x, t.pos.y + 1.2, t.pos.z); playThud(t.pos.x, t.pos.y, t.pos.z);
  }

  // ---- steering: head for a point at a speed, round obstacles, away from cliffs
  const LOOK = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6];
  function drive(r, tx, tz, want, o = {}) {
    const s = r.state, ai = r.ai, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), sp = (s.vel.x * sy + s.vel.z * cy); let brg = Math.atan2(tx - s.pos.x, tz - s.pos.z); const L = 14 + Math.max(0, sp * K) * 0.5;
    if (!o.rail) {
      if (--ai.slopeT > 0 && ai.slopeOff !== undefined) brg += ai.slopeOff; else {
        ai.slopeT = 7; ai.slopeOff = 0; const h0 = getTerrainHeight(s.pos.x, s.pos.z), g = a => { let m = 0, ph = h0; for (const k of [0.4, 1]) { const h = getTerrainHeight(s.pos.x + Math.sin(a) * L * k, s.pos.z + Math.cos(a) * L * k), gr = (h - ph) / (L * (k === 1 ? 0.6 : 0.4)); m = Math.max(m, gr < 0 ? -gr * 0.9 : gr); ph = h; } return m; };
        if (g(brg) > 0.62) { let bs = 1e9; for (const a of LOOK) { const v = g(brg + a) + Math.abs(a) * 0.22; if (v < bs) { bs = v; ai.slopeOff = a; } } ai.slopeT = 20; brg += ai.slopeOff; }
      }
    }
    CAMP.syncObstacles(); const h = o.rail ? brg : avoidObstacles(r, brg, sp), err = wrapAngle(h - s.yaw), boxed = !o.rail && !!ai.avoidBoxed, room = boxed ? Math.max(6, (ai.avoidFree || 0) * 1.1) : 1e9;      // short of room: only as fast as it can still stop
    const w = Math.min(want, room, ai.top * (ai.over || 1) * (r.limp || 1)) * (1 - Math.min(1, Math.abs(err) / 1.3) * 0.5) / K, n = getTerrainNormal(s.pos.x, s.pos.z), slope = Math.atan2(n.x * sy + n.z * cy, n.y), pe = s.pitch - slope, gas = sp < w;
    if (gas && s.grounded && w - sp > 1) { const a = perStep(ai.push || 0.05); s.vel.x += sy * a; s.vel.z += cy * a; }        // a hidden helping hand, so a chase stays a chase
    return { gas, brake: sp > w * 1.2 + (boxed ? 0.5 : 2), steer: clamp(err * (boxed ? 3.2 : 2.5), -1, 1), pitchUp: pe > 0.14, pitchDown: pe < -0.14 };
  }

  CAMP.drive = drive;
  // ---- squad manager: only a couple press the attack at once; the rest hold a wide ring and take their turn
  let squadT = 0;
  function squad() {
    if (--squadT > 0) return; squadT = 36; const by = new Map();
    for (const r of aiRiders) { const ai = r.ai; if (!ai.camp || !ai.hostile || !alive(r) || ai.brain !== 'fight' || !foeOk(ai.foe)) continue; let a = by.get(ai.foe); if (!a) by.set(ai.foe, a = []); a.push(r); }
    // under wings the same, where a mission asks for it (run().airPack): that many go for the player, the others circle wide with their guns quiet
    const R = run(), up = aiRiders.filter(r => r.ai.camp && r.ai.hostile && alive(r) && r.glider.on && r.ai.fly && ['attack', 'break'].includes(r.ai.fly.mode)); up.sort((p, q) => ((p.ai.fly.tired || 0) - (q.ai.fly.tired || 0)) * 60 + (p.ai.fly.wait ? 90 : 0) - (q.ai.fly.wait ? 90 : 0) + dist2(p.state.pos, player.state.pos) - dist2(q.state.pos, player.state.pos));
    up.forEach((r, i) => { const F = r.ai.fly; F.wait = !!R && !!R.airPack && !F.foe && i >= R.airPack; F.slot = i; F.alone = up.length === 1; F.tired = F.wait ? 0 : (F.tired || 0) + 36 * DT / 9; });
    for (const [f, a] of by) { const max = f === player ? 2 + Math.floor(a.length / 5) : 2, fp = foePos(f); a.sort((p, q) => (p.ai.rest - q.ai.rest) * 40 + dist2(p.state.pos, fp) - dist2(q.state.pos, fp)); a.forEach((r, i) => { r.ai.press = i < max || r.ai.boss; r.ai.ring = i; }); }
  }
  function pickFoe(r) {
    const ai = r.ai, s = r.state; if (ai.lockFoe && foeOk(ai.foe)) return ai.foe;
    if (--ai.foeT > 0 && foeOk(ai.foe)) return ai.foe; ai.foeT = 200 + Math.floor(rnd() * 160); let best = null, bs = 1e9;
    if (ai.hostile) { for (const f of [player, ...aiRiders]) if ((f === player || f.ai.ally) && alive(f) && !(f.ai && f.ai.downT > 0)) { const d = dist2(f.state.pos, s.pos) * (f === player ? 0.8 : 1.15 + rnd() * 0.5); if (d < bs) { bs = d; best = f; } } }
    else { if (foeOk(CAMP.target) && dist2(foePos(CAMP.target), player.state.pos) < 380 && teamOf(CAMP.target) === 'them') return (ai.foe = CAMP.target); for (const f of aiRiders) if (f.ai.hostile && alive(f)) { const d = dist2(f.state.pos, player.state.pos) + 0.5 * dist2(f.state.pos, s.pos); if (d < bs && d < 420) { bs = d; best = f; } } if (!best) for (const f of things) if (f.alive && f.team === 'them' && f.guns) { const d = dist2(f.pos, player.state.pos); if (d < 200 && d < bs) { bs = d; best = f; } } }
    return (ai.foe = best);
  }
  const go = (x, z, v, o) => ({ x, z, v, o });
  const BRAINS = CAMP.BRAINS = {
    // fight: come in, pick one move out of several, then break away in a straight line. Nobody rides rings round you: a rider that has swept more than
    // about 140 degrees round its target leaves, and a rider waiting its turn picks a spot and sits there.
    fight(r) {
      const ai = r.ai, s = r.state, f = pickFoe(r), T = ai.tac; if (!f) return go(s.pos.x + Math.sin(s.yaw) * 60, s.pos.z + Math.cos(s.yaw) * 60, 30);
      const p = foePos(f), v = foeVel(f), fs = Math.hypot(v.x, v.z) * K, d = dist2(p, s.pos), set = (n, t) => { T.n = n; T.t = t; T.side = rnd() < 0.5 ? 1 : -1; T.sweep = 0; };
      const away = Math.atan2(s.pos.x - p.x, s.pos.z - p.z), fy = fs > 12 ? Math.atan2(v.x, v.z) : wrapAngle(away + Math.PI), fx = Math.sin(fy), fz = Math.cos(fy), top = ai.top; T.t -= DT; if (ai.rest > 0) ai.rest -= DT;
      const leave = (t = 1.8 + rnd() * 1.4) => { set('extend', t); T.a = s.yaw + (rnd() - 0.5) * 0.5; ai.rest = 3 + rnd() * 4; }, heading = (a, w = 80) => [s.pos.x + Math.sin(a) * w, s.pos.z + Math.cos(a) * w];
      if (f.isThing || f.isTruck) { if (T.n !== 'extend' && d < 24) set('extend', 2.6 + rnd() * 1.5); if (T.n === 'extend') { if (T.t <= 0 || d > 150) set('approach', 0); return go(...heading(away + T.side * 0.5), top); } return go(p.x + v.x * K * 0.6, p.z + v.z * K * 0.6, d > 90 ? top : Math.max(46, fs + 14)); }
      // how far round the target it has gone while close; out it goes before that turns into a circle
      if (T.brg !== undefined && d < 125) T.sweep = (T.sweep || 0) * (1 - DT * 0.12) + wrapAngle(away - T.brg); T.brg = away;
      if (Math.abs(T.sweep || 0) > 2.4 && T.n !== 'extend' && T.n !== 'flee') { leave(2.4 + rnd()); T.a = away + (rnd() - 0.5) * 0.5; }
      if (ai.hurtT > 0) {                                                // hit: some duck and carry on, some swerve, and a badly hurt one runs for it
        if (!ai.jink) ai.jink = 1 + Math.floor(rnd() * 3); ai.hurtT -= DT; if (ai.hurtT <= 0) ai.jink = 0; if (r.health < r.maxHealth * 0.4 && !ai.fled) { ai.fled = true; ai.rest = 7; set('flee', 5 + rnd() * 2); }
        if (ai.jink > 1 && T.n !== 'extend' && T.n !== 'flee') return go(...heading(s.yaw + Math.sin(simTime * (ai.jink === 2 ? 5 : 3) + r.id) * 0.7, 40), top);
      } else ai.jink = 0;
      if (T.n === 'extend') { if (T.t <= 0 || d > 190) set('approach', 0); else return go(...heading(T.a === undefined ? s.yaw : T.a), top); }
      if (T.n === 'flee') {                                              // runs from you with a gentle weave, shooting backwards: chase it
        if (T.t <= 0 || d > 200) set('approach', 0); else { if (T.a === undefined || T.fresh !== T.n) { T.fresh = T.n; T.a = away; } T.a += wrapAngle(away - T.a) * Math.min(1, DT * 0.5); return go(...heading(T.a + Math.sin(simTime * 1.3 + r.id) * 0.3), clamp(fs * 0.9 + 8, 52, top), { back: 1 }); } }
      if (T.n !== 'flee') T.fresh = null;
      if (d > 150) { if (T.n !== 'approach') set('approach', 0); const l = Math.min(1.8, d / 110); return go(p.x + v.x * K * l + T.side * fz * 20, p.z + v.z * K * l - T.side * fx * 20, Math.max(top, fs + 14)); }
      if (!ai.press && !ai.ally) {                                       // not its turn: keep pace out on one side of a moving target, or park on a spot and take a shot now and then
        if (T.n !== 'hold' || T.t <= 0) { set('hold', 4 + rnd() * 4); T.a = away + (rnd() - 0.5) * 0.9; T.R = 78 + rnd() * 40; T.there = false; }
        const x = p.x + Math.sin(T.a) * T.R, z = p.z + Math.cos(T.a) * T.R; if (fs > 25) return go(x + v.x * K, z + v.z * K, clamp(fs + ((x - s.pos.x) * fx + (z - s.pos.z) * fz) * 0.6, 24, top));
        if (!T.there && Math.hypot(x - s.pos.x, z - s.pos.z) > 16) return go(x, z, 58); T.there = true; return go(p.x, p.z, Math.abs(wrapAngle(away + Math.PI - s.yaw)) > 0.3 ? 14 : 0);
      }
      if (T.n === 'approach' || T.n === 'hold') {                        // choose a move that fits how fast the target is going, never the same one twice running
        const list = fs > 38 ? ['tail', 3, 'flank', 2.5, 'cut', 2, 'charge', 1, 'flee', 1] : ['charge', 4, 'stand', ai.boss ? 1 : 3, 'pass', 2, 'flee', 1.2]; let n, k = 0;
        do { let q = 0; for (let i = 1; i < list.length; i += 2) q += list[i]; q *= rnd(); for (let i = 0; i < list.length; i += 2) if ((q -= list[i + 1]) <= 0) { n = list[i]; break; } } while (n === T.last && k++ < 6); T.last = n; set(n, n === 'stand' ? 5 + rnd() * 2 : n === 'flee' ? 4 + rnd() * 2 : 5 + rnd() * 3); T.a = undefined;
      }
      const along = (x, z) => (x - s.pos.x) * fx + (z - s.pos.z) * fz, facing = f.state ? Math.abs(wrapAngle(away - f.state.yaw)) : 3;      // facing: 0 = right in front of the target's bike
      if (T.t <= 0 || (T.n === 'tail' || T.n === 'flank' || T.n === 'cut') && fs < 22) leave();
      else if (T.n === 'tail') { if (d < 60 && facing < 1) leave(); const x = p.x - fx * 30 + fz * T.side * 7, z = p.z - fz * 30 - fx * T.side * 7; return go(x + v.x * K * 0.5 + fx * 12, z + v.z * K * 0.5 + fz * 12, clamp(fs + along(x, z) * 0.8, 24, top * 1.06)); }
      else if (T.n === 'flank') { const w = T.t < 2 ? 2.4 : 13, x = p.x + fx * 5 + fz * T.side * w, z = p.z + fz * 5 - fx * T.side * w; return go(x + v.x * K * 0.45 + fx * 8, z + v.z * K * 0.45 + fz * 8, clamp(fs + along(x, z) * 1.1, 20, top * 1.08), { side: 1 }); }
      else if (T.n === 'cut') { const x = p.x + fx * 42 + fz * T.side * 5, z = p.z + fz * 42 - fx * T.side * 5; return go(x + fx * 20, z + fz * 20, clamp(fs + along(x, z), 20, top * 1.1), { back: 1 }); }
      else if (T.n === 'stand') { if (d < 26 || facing < 0.5 && T.t < 2) { leave(); return go(...heading(T.a), top); } return d > 78 ? go(p.x, p.z, 66) : go(p.x, p.z, Math.abs(wrapAngle(away + Math.PI - s.yaw)) > 0.3 ? 14 : 0); }      // skids to a stop and shoots from there
      else { const w = T.n === 'pass' ? 24 : 7; if (d < w + 12) leave(); const a = away + Math.PI; return go(p.x + v.x * K * d / 130 + Math.cos(a) * T.side * w, p.z + v.z * K * d / 130 - Math.sin(a) * T.side * w, T.n === 'pass' ? 96 : 84, T.n === 'pass' ? { side: 1 } : undefined); }
      return go(...heading(T.a), top);
    },
    // raid: wreck a thing (a truck, a tank). Turns on you if you make them angry
    raid(r) { const ai = r.ai; if (ai.angry > 0) { ai.angry -= DT; if (ai.angry <= 0) ai.foe = null; return BRAINS.fight(r); } if (!foeOk(ai.goal)) { ai.brain = 'fight'; ai.foe = null; return BRAINS.fight(r); } ai.foe = ai.goal; ai.foeT = 99; ai.press = true; if (ai.goal.isTruck) return BRAINS.escortRun(r, ai.goal); return BRAINS.fight(r); },
    // alongside a moving truck, weaving in and out
    escortRun(r, t) { const s = r.state, ai = r.ai, T = ai.tac, fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), along0 = (s.pos.x - t.pos.x) * fx + (s.pos.z - t.pos.z) * fz, far = dist2(t.pos, s.pos); T.t -= DT; if (T.t <= 0) { T.t = 3.5 + rnd() * 4; T.side = rnd() < 0.5 ? 1 : -1; T.w = 9 + rnd() * 9; T.f = -26 + rnd() * 34; } if (far > 120) return go(t.pos.x + fx * 25 + fz * T.side * 14, t.pos.z + fz * 25 - fx * T.side * 14, ai.top); const x = t.pos.x + fx * T.f + fz * T.side * T.w, z = t.pos.z + fz * T.f - fx * T.side * T.w; return go(x + fx * 16, z + fz * 16, clamp(t.speed + (T.f - along0) * 1.0, 16, ai.top), { side: 1, back: 1 }); },
    // run: follow a route (or head for a point) and shoot back over the shoulder
    run(r) {
      const ai = r.ai, s = r.state, R = ai.route; let v = ai.wantV ? ai.wantV(r) : ai.top; ai.foe = player; ai.press = false;
      if (R) { const q = R.near(s.pos.x, s.pos.z, ai.rs); ai.rs = q.s; const L = R.at(Math.min(R.len, q.s + 26 + v * 0.35)); if (q.s > R.len - 14 && ai.onEnd) { const f = ai.onEnd; ai.onEnd = null; f(r); } const w = (ai.weave || 0) * Math.sin(simTime * 1.7 + r.id); return go(L.x + L.tz * w, L.z - L.tx * w, v, { back: 1, off: q.d > 45 }); }
      return go(ai.goal.x, ai.goal.z, v, { back: 1 });
    },
    hold(r) { const ai = r.ai, s = r.state; if (dist2(player.state.pos, s.pos) < (ai.wake || 120) || ai.hurtT > 0) { ai.brain = 'fight'; if (ai.onWake) ai.onWake(r); } return go(s.pos.x + Math.sin(s.yaw) * 9, s.pos.z + Math.cos(s.yaw) * 9, 0); },
    patrol(r) { const ai = r.ai, s = r.state; if (dist2(player.state.pos, s.pos) < (ai.wake || 140) || ai.hurtT > 0) { ai.brain = 'fight'; if (ai.onWake) ai.onWake(r); } const R = ai.route; ai.rs = ((ai.rs || 0) + DT * 26) % R.len; const L = R.at(ai.rs); return go(L.x, L.z, dist2(L, s.pos) > 30 ? 50 : 24); },
    // Pike and the gang: hold your wing, break off for whatever threatens you, come back
    wing(r) {
      const ai = r.ai, s = r.state, ps = player.state, f = pickFoe(r), pv = Math.hypot(ps.vel.x, ps.vel.z) * K, side = ai.slot % 2 ? -1 : 1, back = 9 + Math.floor(ai.slot / 2) * 9, dp = dist2(ps.pos, s.pos);
      if (ai.route && !f) { const q = ai.route.near(s.pos.x, s.pos.z); if (dp > 60 && q.d > 20) return go(q.x, q.z, ai.top); }
      if (f && dp < 230) return BRAINS.fight(r);
      const yaw = ps.yaw, x = ps.pos.x - Math.sin(yaw) * back + Math.cos(yaw) * side * (11 + 3 * ai.slot), z = ps.pos.z - Math.cos(yaw) * back - Math.sin(yaw) * side * (11 + 3 * ai.slot), a = (x - s.pos.x) * Math.sin(yaw) + (z - s.pos.z) * Math.cos(yaw), d = Math.hypot(x - s.pos.x, z - s.pos.z);
      if (d < 7 && pv < 8) return go(s.pos.x + Math.sin(yaw) * 20, s.pos.z + Math.cos(yaw) * 20, 0); return go(x + ps.vel.x * K * 0.5 + Math.sin(yaw) * 10, z + ps.vel.z * K * 0.5 + Math.cos(yaw) * 10, d > 40 ? ai.top * 1.15 : clamp(pv + a * 1.2, 8, ai.top * 1.1));
    },
    // follow: stay close to a leader / along a route at an easy pace (hurt or guarded people)
    follow(r) { const ai = r.ai, s = r.state, L = ai.lead || player, p = foePos(L), d = dist2(p, s.pos); if (ai.route) { const q = ai.route.near(s.pos.x, s.pos.z, ai.rs), o = ai.route.at(ai.rs || 0); ai.off = q.d > 26 || s.pos.y < getTerrainHeight(o.x, o.z) - 14 ? (ai.off || 0) + DT : 0; if (ai.off > 3) { ai.off = 0; hop(r, o.x, o.z, Math.atan2(o.tx, o.tz)); } else if (!ai.off) ai.rs = q.s; const me = q.s, him = ai.route.near(p.x, p.z).s, t = ai.route.at(Math.min(ai.route.len, q.s + 22)); return go(t.x, t.z, me > him + 90 ? 0 : d > 130 && me > him ? 22 : ai.easy || 52); } return go(p.x, p.z, d < 13 ? 0 : Math.min(ai.easy || 60, 20 + d)); },
    still(r) { const s = r.state; return go(s.pos.x + Math.sin(s.yaw) * 9, s.pos.z + Math.cos(s.yaw) * 9, 0); },
  };
  CAMP.stepRider = r => {
    const s = r.state, ai = r.ai;
    if (s.crashed) { if (--ai.wreckTimer <= 0) ai.remove = true; const g = getTerrainHeight(s.pos.x, s.pos.z); if (s.pos.y > g + 2.2) { if (ai.wreckTimer % 3 === 0) { spawnPuffs(s.pos.x, s.pos.y + 0.6, s.pos.z, 2, 'flame'); spawnPuffs(s.pos.x, s.pos.y + 0.6, s.pos.z, 1, 'bsmoke'); } ai.fell = true; } else if (ai.fell) { ai.fell = false; r.glider.on = false; CAMP.boom(s.pos.x, g, s.pos.z, 0.9); } return; }
    groundRefY = s.pos.y;
    try {
      if (ai.downT > 0) { ai.downT -= DT; r.health = Math.max(r.health, 4); if (ai.downT <= 0) { r.health = r.maxHealth; } if (ai.wreckTimer++ % 8 === 0) spawnPuffs(s.pos.x, s.pos.y + 0.7, s.pos.z, 1, 'bsmoke'); stepGun(r, [false, false], true); groundRefY = -1e9; stepRider(r, { gas: false, brake: true, steer: 0 }); return; }
      if (ai.ally && r.health < r.maxHealth) r.health = Math.min(r.maxHealth, r.health + DT * 1.5);
      if (ai.fly) { if (r.glider.on) { stepFlyer(r); return; } if (ai.fly.mode !== 'land' && s.grounded !== false) { ai.fly.land = (ai.fly.land || 0) + DT; if (ai.fly.land > 2.5 && ai.fly.again !== false) { ai.fly.land = 0; toggleGlider(r); r.glider.assist = 46; r.glider.speed = 95; return; } } }
      const g = (BRAINS[ai.brain] || BRAINS.fight)(r); r.goal = g;
      if (ai.act) ai.act(r); if (s.crashed) return;
      if (!ai.mute) { shoot(r, ai.foe, g.o || {}); punch(r); } else stepGun(r, [false, false], true);
      if (!isFinite(g.x + g.z + g.v)) { g.x = s.pos.x + Math.sin(s.yaw) * 40; g.z = s.pos.z + Math.cos(s.yaw) * 40; g.v = 30; if (BOT.on) botEvent('bad-goal', r.kind + ' ' + ai.brain + ' ' + ai.tac.n); } const c = drive(r, g.x, g.z, g.v, g.o); if (g.v <= 0) { c.gas = false; c.brake = Math.hypot(s.vel.x, s.vel.z) > 0.5; c.steer *= 0.3; }
      // pinned against something: look all the way round for the way out, swing the bike to it and ride clear before going on
      const sp = Math.hypot(s.vel.x, s.vel.z), slow = g.v > 8 && sp < 1.3; ai.pin = slow ? (ai.pin || 0) + 1 : Math.max(0, (ai.pin || 0) - 2);
      if (!ai.out && ai.pin > stepsFor(16)) {
        if (!ai.pinAt || Math.hypot(ai.pinAt.x - s.pos.x, ai.pinAt.z - s.pos.z) > 45) { ai.pinAt = { x: s.pos.x, z: s.pos.z }; ai.pinN = 0; ai.tried = []; }
        ai.pin = 0; ai.pinN++; if (ai.pinN > (inView(r) ? 9 : 4)) { ai.pinAt = null; hop(r); return; } ai.out = wayOut(r, g);
      }
      if (ai.out) rideOut(r, c, sp);
      ai.stuck = slow ? ai.stuck + 1 : Math.max(0, ai.stuck - 2); if (ai.stuck > stepsFor(100)) { ai.stuck = 0; botEvent('stuck', r.kind + ' at ' + s.pos.x.toFixed(0) + ',' + s.pos.z.toFixed(0)); }
      if (ai.ally && !ai.stay) { const d = dist2(player.state.pos, s.pos); if (d > (ai.leash || 330)) hop(r); }
      r.gas = c.gas; groundRefY = -1e9; stepRider(r, c);
    } finally { groundRefY = -1e9; }
  };
  // the best way out of a tight spot: every direction is tried a bike length at a time, against walls and steep ground; open ones win, then the ones toward the goal
  function wayOut(r, g) {
    const s = r.state, ai = r.ai, goal = Math.atan2(g.x - s.pos.x, g.z - s.pos.z), pull = 6 / ai.pinN, y0 = getTerrainHeight(s.pos.x, s.pos.z); let best = s.yaw + Math.PI, bs = -1e9, len = 0;
    for (let i = 0; i < 24; i++) {
      const a = goal + i / 24 * TAU, sx = Math.sin(a), sz = Math.cos(a); let y = y0, k = 1;
      for (; k <= 18; k++) { const x = s.pos.x + sx * k, z = s.pos.z + sz * k, h = getTerrainHeight(x, z); if (h - y > 0.45 || y - h > 1.1 || bumps(x, h + 1, z)) break; y = h; }
      const v = k + pull * Math.cos(a - goal) + rnd() * 2 - (ai.tried.some(t => Math.abs(wrapAngle(t - a)) < 0.4) ? 9 : 0); if (v > bs) { bs = v; best = a; len = k; }
    }
    ai.tried.push(best); return { a: best, len: Math.max(3, len - 3), x: s.pos.x, z: s.pos.z, t: 2.2, idle: 0 };
  }
  const probe = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }, bumps = (x, y, z) => { const p = probe.pos; p.x = x; p.y = y; p.z = z; CAMP.collide(probe); return Math.hypot(p.x - x, p.z - z) > 0.01 || obstacleAt(x, y, z, 0.8); };      // would a bike be pushed away here?
  function rideOut(r, c, sp) {
    const s = r.state, o = r.ai.out, err = wrapAngle(o.a - s.yaw); o.t -= DT; if (o.t <= 0 || Math.hypot(s.pos.x - o.x, s.pos.z - o.z) > o.len) { r.ai.out = null; r.ai.avoidT = 0; return; }
    if (sp < 4 && Math.abs(err) > 0.12) s.yaw += clamp(err, -3.6 * DT, 3.6 * DT);                                   // a foot down and the bike swung round on the spot
    c.gas = Math.abs(err) < 0.5 && sp * K < 34; c.brake = Math.abs(err) >= 0.5 && sp > 1; c.steer = clamp(err * 2.5, -1, 1);
    o.idle = c.gas && sp < 0.8 ? o.idle + DT : 0; if (o.idle > 0.6) { r.ai.out = null; r.ai.pin = stepsFor(16); }                                // that way is shut after all: try another
  }
  const inView = r => { const p = r.state.pos, q = camera.position, d = Math.hypot(p.x - q.x, p.z - q.z), f = camera.getWorldDirection(_view); return d < 160 && ((p.x - q.x) * f.x + (p.z - q.z) * f.z) > 0.6 * d; }, _view = new THREE.Vector3();
  // quietly move a rider to open ground: behind the camera for friends, along its route for runners
  function hop(r) {
    const ai = r.ai, ps = player.state, hp = r.health, own = ai.foe; let x, z, yaw = ps.yaw, y;
    if (ai.route && !ai.ally) { const q = ai.route.at(Math.min(ai.route.len, ai.route.near(r.state.pos.x, r.state.pos.z).s + 6)); x = q.x; z = q.z; yaw = Math.atan2(q.tx, q.tz); y = q.y; }
    else { let bs = 1e9; for (let i = 0; i < 14; i++) { const a = ps.yaw + Math.PI + (rnd() - 0.5) * 1.5, d = ai.ally ? 34 + rnd() * 26 : 120 + rnd() * 60, X = ps.pos.x + Math.sin(a) * d, Z = ps.pos.z + Math.cos(a) * d, q = (1 - getTerrainNormal(X, Z).y) * 60 + Math.abs(getTerrainHeight(X, Z) - ps.pos.y) * 0.4 + (CAMP.solidAt(X, getTerrainHeight(X, Z) + 1, Z, 2) ? 50 : 0); if (q < bs) { bs = q; x = X; z = Z; } } if (ai.ally && player.glider.on) return; }
    const sp = Math.hypot(ps.vel.x, ps.vel.z); placeRider(r, x, z, yaw); if (y !== undefined && y > r.state.pos.y) r.state.pos.y = y + 1.3; if (ai.ally) { r.state.vel.x = Math.sin(yaw) * sp; r.state.vel.z = Math.cos(yaw) * sp; } r.health = hp; ai.foe = own; ai.fly = ai.ally ? null : ai.fly;
  }
  CAMP.hop = hop;

  // ---- in the air: chase, break off, jink when you get on their tail; jets light when they need them
  function stepFlyer(r) {
    const s = r.state, ai = r.ai, F = ai.fly, g = r.glider, p = s.pos; F.t -= DT; let hd = s.yaw, wantY = p.y, jet = 0, swing = 1; const f = F.foe || pickFoe(r);
    const fp = f && foePos(f), fv = f && foeVel(f), d = f ? p.distanceTo(fp) : 1e9;
    if (F.mode === 'route') { const R = F.route, q = R.near(p.x, p.z, F.s); F.s = q.s; const L = R.at(Math.min(R.len, q.s + 90)); hd = Math.atan2(L.x - p.x, L.z - p.z); wantY = (L.y !== undefined ? L.y : getTerrainHeight(p.x, p.z)) + (F.alt || 60); jet = F.jet || 0; if (q.s > R.len - 60 && F.onEnd) { const e = F.onEnd; F.onEnd = null; e(r); } }
    else if (F.mode === 'patrol') { const a = Math.atan2(p.x - F.x, p.z - F.z) + 0.5; hd = Math.atan2(F.x + Math.sin(a) * F.r - p.x, F.z + Math.cos(a) * F.r - p.z); wantY = F.y; if (F.wake && d < F.wake) F.mode = 'attack'; }
    else if (F.mode === 'land') { if (f) hd = Math.atan2(fp.x - p.x, fp.z - p.z); }
    else if (f) {
      const ps = f.state || null, behind = ps && f === player ? wrapAngle(Math.atan2(p.x - fp.x, p.z - fp.z) - ps.yaw) : 9, chased = ps && d < 190 && Math.abs(behind) < 0.4 && Math.abs(wrapAngle(s.yaw - ps.yaw)) < 1.3;
      // two wings can circle each other for ever, neither able to point at the other: after a few seconds of that he flies straight on, then turns back in for a new pass
      const off = Math.abs(wrapAngle(Math.atan2(fp.x - p.x, fp.z - p.z) - s.yaw)); F.round = off > 0.9 && d < 260 ? (F.round || 0) + DT : 0; if (off > 0.5 && d > 260) swing = 1.8;      // far off he comes round quickly for his next pass; close in he turns wide, and you can get behind him
      if (F.wait) { const a = Math.atan2(p.x - fp.x, p.z - fp.z) + 0.55 * (F.slot % 2 ? 1 : -1), q = 300 + 30 * F.slot; hd = Math.atan2(fp.x + Math.sin(a) * q - p.x, fp.z + Math.cos(a) * q - p.z); wantY = fp.y + 30 + 14 * F.slot; F.round = 0; }
      else if (F.round > 5 && F.mode !== 'break') { F.round = 0; F.mode = 'break'; F.t = 2.6 + rnd(); F.a = s.yaw; F.y = fp.y + 20; F.calm = true; }
      else if (F.mode === 'break') { hd = F.a; wantY = F.y; jet = F.calm ? 0.3 : 0.9; if (F.t <= 0) { F.mode = 'attack'; F.calm = false; } }
      else if ((chased || ai.hurtT > 0) && !(F.puff > 0)) {
        ai.hurtT = Math.max(0, ai.hurtT - DT); if (run() && run().airPack) { F.jink = (F.jink || 0) + DT; if (F.jink > (F.alone ? 1.7 : 3.2)) { F.jink = 0; F.puff = F.alone ? 3.4 : 2.6; } }      // in the first air fight nobody can dodge for ever: he runs out of breath and flies straight for a moment (the last one left sooner). That is your shot
        if (F.t <= 0) { F.t = 0.9 + rnd() * 0.8; F.side = -F.side; F.vy = (rnd() - 0.4) * 70; } hd = s.yaw + F.side * 1.1; wantY = fp.y + F.vy; jet = r.jets ? 0.8 : 0; }
      else if (F.puff > 0) { F.puff -= DT; wantY = p.y - 4; }
      else { const l = Math.min(1.5, d / 260); hd = Math.atan2(fp.x + fv.x * K * l - p.x, fp.z + fv.z * K * l - p.z); wantY = fp.y + (f.isThing || f === player && !player.glider.on ? 34 : 6) + (d > 220 ? 25 : 0); jet = off > 0.9 ? 0 : d > 170 ? 1 : d > 90 ? 0.4 : 0; if (d < 42) { F.mode = 'break'; F.t = 2.2 + rnd(); F.a = s.yaw + (rnd() < 0.5 ? 1 : -1) * (0.7 + rnd() * 0.6); F.y = p.y + 25 + rnd() * 30; } }
      if (d > 700 && ai.leashAir) { F.far = (F.far || 0) + DT; if (F.far > 4) { F.far = 0; const a = player.state.yaw + (rnd() - 0.5) * 1.6; p.set(player.state.pos.x + Math.sin(a) * 420, player.state.pos.y + 60, player.state.pos.z + Math.cos(a) * 420); s.yaw = a + Math.PI; } }
    }
    // round the giant tree, not into it
    if (WAREHOUSE.active) { const tx = p.x - GT.cx, tz = p.z - GT.cz, q = Math.hypot(tx, tz), top = GT.y0 + GT.exits[2].yb + 900; if (q < 1000 && p.y < top) { const out = Math.atan2(tx, tz), t = wrapAngle(hd - out), lim = q < 720 ? 1.2 : 1.75; if (Math.abs(t) > lim) { hd = out + (Math.abs(wrapAngle(s.yaw - out)) > 0.2 ? Math.sign(wrapAngle(s.yaw - out)) : Math.sign(t)) * lim; swing = 1.8; } } }
    // never into the ground: look ahead along the heading and climb early
    let floor = -1e9, roof = 1e9; for (const k of [0, 70, 160, 280]) { const X = p.x + Math.sin(s.yaw) * k, Z = p.z + Math.cos(s.yaw) * k; floor = Math.max(floor, getTerrainHeight(X, Z)); if (WAREHOUSE.active) { const road = giantSurface(X, Z, 1e9); if (p.y > road - 5) floor = Math.max(floor, road); else roof = Math.min(roof, road - 20); } }      // (the tree's exit roads: over them, or well under them)
    if (CAMP.airFloor) floor = Math.max(floor, CAMP.airFloor); wantY = F.mode === 'land' ? getTerrainHeight(p.x, p.z) - 4 : Math.min(roof, Math.max(wantY, floor + (F.min || 26)));
    const dy = wantY - p.y, err = wrapAngle(hd - s.yaw); g.assist = dy > 0 ? Math.min(30, 7 + dy * 0.6) : 0; r.glideScale = (ai.airK || 1.05) * (d > 260 ? 1.15 : 1); r.glideTurn = (ai.airTurn || 1.25) * swing;
    stepJets(r, r.jets ? jet : 0); if (!ai.mute && f && !F.wait) shoot(r, f, { range: 230, burst: 52, free: 1, cycle: 150 }); else stepGun(r, [false, false], true);
    r.gas = false; groundRefY = -1e9; stepRider(r, { gas: false, brake: false, steer: clamp(err * 1.7, -1, 1), analog: true, glideTilt: dy < -14 ? clamp(-dy / 70, 0, 0.8) : 0 });
  }

  // ---- people who stand and shoot: gun nests, a gunner on a truck bed
  const gunners = CAMP.gunners = [];
  CAMP.gunner = o => {                                                  // { x, y, z, yaw, arc, range, hp, team, mesh, name, burst, cal, skill, fixed }
    const g = Object.assign({ yaw: 0, arc: Math.PI, range: 190, hp: 14, team: 'them', skill: 1, cal: 'w762', rate: 11, r: 1.7, aimY: 0 }, o), rider = { state: { pos: V3(o.x, o.y - 1.0, o.z), vel: V3(0, 0, 0), yaw: g.yaw, pitch: 0, roll: 0, crashed: false }, ai: { hostile: g.team === 'them', ally: g.team === 'us', camp: true, nest: true }, gunCal: [CALIBERS[g.cal], CALIBERS[g.cal], CALIBERS[g.cal]], gunOn: [true, false, false], gunLink: true, flash: [0, 0, 0], gunCharge: [1, 1, 1], volley: 0, fireRate: g.rate, spread: 0.01, model: null, id: 9000 + gunners.length };
    g.rider = rider; g.t = rnd() * 3; g.thing = CAMP.thing({ x: o.x, y: o.y, z: o.z, r: g.r, hp: g.hp, team: g.team, name: g.name || 'gun nest', guns: true, aimY: 0, onHit: g.onHit, onDeath: (by, t) => { if (g.mesh) { g.mesh.rotation.x = -1.35; g.mesh.position.y -= 0.5; } spawnPuffs(o.x, o.y, o.z, 16, 'blast'); if (g.scrap !== 0 && run()) CAMP.drop('scrap', o.x + 1.5, o.z, { n: g.scrap || 10, y: o.y, pop: true }); if (g.onDeath) g.onDeath(by, t); } });
    gunners.push(g); return g;
  };
  function stepGunner(g) {
    if (!g.thing.alive || g.off) return; const s = g.rider.state; if (g.follow) { g.follow(g); g.thing.pos.set(s.pos.x, s.pos.y + 1, s.pos.z); }
    let f = null, bd = g.range; for (const c of g.team === 'them' ? [player, ...aiRiders.filter(r => r.ai.ally)] : aiRiders.filter(r => r.ai.hostile)) if (alive(c)) { const d = c.state.pos.distanceTo(s.pos); if (d < bd) { bd = d; f = c; } }
    g.t += DT; const cyc = g.t % 3.1, r = g.rider; r.aimDir = null; let fire = false;
    if (f && !(CAMP.cut || (run() && run().over))) { const d = aimAt(r, f, GUN.muzzleSpeed * r.gunCal[0].speed, _aim), a = Math.atan2(_aim.x, _aim.z), base = g.baseYaw ? g.baseYaw() : g.yaw; if (Math.abs(wrapAngle(a - base)) < g.arc) { s.yaw += clamp(wrapAngle(a - s.yaw), -1.6 * DT, 1.6 * DT); s.pitch = -Math.atan2(_aim.y, Math.hypot(_aim.x, _aim.z)); if (--g.losT > 0) {} else { g.losT = 16; g.los = CAMP.segHit(s.pos.x + Math.sin(a) * 3.4, s.pos.y + 1.8, s.pos.z + Math.cos(a) * 3.4, f.state.pos.x, f.state.pos.y + 1.2, f.state.pos.z) > 1 && !groundBlocks(s.pos, f.state.pos); } fire = cyc < (g.burst || 1.3) && g.los && Math.abs(wrapAngle(a - s.yaw)) < 0.12; if (fire) { const cr = Math.hypot(f.state.vel.x, f.state.vel.z) * K; r.spread = (HURT.spread + 0.0003 * cr) / g.skill; r.aimDir = _hAim2(r).copy(_aim).normalize(); } } }
    if (g.mesh) { g.mesh.rotation.y = s.yaw - (g.meshBase || 0); } stepGun(r, [fire, false], true); if (fire) enemyGunSound(r);
  }
  const groundBlocks = CAMP.groundBlocks = (a, b) => { for (let i = 1; i < 8; i++) { const t = i / 8, y = a.y + 1.5 + (b.y + 1.2 - a.y - 1.5) * t; if (currentLevel.height(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > y) return true; } return false; };
  // a marksman: a red line finds you, holds, then one heavy shot at where you WERE going. Swerve
  CAMP.sniper = o => { const n = Object.assign({ t: 2, range: 480, dmg: 17, every: 3.4, on: true, aimT: 1.15 }, o); n.line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)), new THREE.LineBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); n.line.frustumCulled = false; n.line.visible = false; scene.add(n.line); n.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xff6a50, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false })); n.glint.visible = false; scene.add(n.glint); n.end = () => { n.dead = true; scene.remove(n.line); scene.remove(n.glint); }; (CAMP.snipers = CAMP.snipers || []).push(n); return n; };
  function stepSniper(n) {
    if (n.dead) return; const at = n.pos(), f = player, p = f.state.pos, d = at.distanceTo(p); n.t -= DT; const clear = n.on && alive(f) && d < n.range && !(CAMP.cut || (run() && run().over)) && CAMP.segHit(at.x, at.y, at.z, p.x, p.y + 1.2, p.z) > 0.97 && !groundBlocks({ x: at.x, y: at.y - 1.5, z: at.z }, p);
    if (!n.lock) { n.line.visible = n.glint.visible = false; if (n.t <= 0 && clear) { n.lock = { t: n.aimT }; S.tone(1900, 0.25, { v: 0.06 }); if (n.onAim) n.onAim(); } return; }
    n.lock.t -= DT; const k = n.lock.t / n.aimT; if (k > 0.28) { const fl = d / 900; n.lock.p = p.clone().add(_t.copy(f.state.vel).multiplyScalar(K * fl)); n.lock.p.y += 1; } const a = n.line.geometry.attributes.position.array; a[0] = at.x; a[1] = at.y; a[2] = at.z; a[3] = n.lock.p.x; a[4] = n.lock.p.y; a[5] = n.lock.p.z; n.line.geometry.attributes.position.needsUpdate = true; n.line.visible = n.glint.visible = true; n.line.material.opacity = k < 0.28 ? 1 : 0.25 + 0.35 * (1 - k); n.glint.position.copy(at); n.glint.scale.setScalar(4 + d * 0.03 * (1.4 - k)); hud.sniper = at; hud.sniperT = 0.1;
    if (n.lock.t <= 0) { const q = n.lock.p, miss = p.clone().setY(p.y + 1).distanceTo(q); S.rifle(Math.max(0.25, 1 - d / 700)); spawnFlashSmall(at); if (miss < 3.4 && clear) damageRider(player, { state: { pos: at } }, n.dmg, p.x, p.y + 1, p.z); else { const h = getTerrainHeight(q.x, q.z); spawnPuffs(q.x, h + 0.2, q.z, 16, 'dirt'); } tracer(at, q); n.lock = null; n.t = n.every * (0.8 + rnd() * 0.5); n.line.visible = n.glint.visible = false; if (n.onShot) n.onShot(miss < 3.4); }
  }
  const spawnFlashSmall = p => spawnPuffs(p.x, p.y, p.z, 6, 'spark'), beams = [];
  function tracer(a, b) { const g = new THREE.BufferGeometry().setFromPoints([a.clone(), b.clone()]), m = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, fog: false })); m.frustumCulled = false; scene.add(m); beams.push({ m, t: 0.22 }); }

  // ================================================================ 5. ROADS AND TRUCKS =====================================================
  // a smooth line through a list of [x, z] or [x, z, y] points
  // height part way between two road points: a curve through both that keeps the slope (m) going, so there is no kink at the joints
  CAMP.roadY = (a, b, L, t) => { if (a.m === undefined) return a.y + (b.y - a.y) * t; const u = t * t, v = u * t; return (2 * v - 3 * u + 1) * a.y + (v - 2 * u + t) * L * a.m + (3 * u - 2 * v) * b.y + (v - u) * L * b.m; };
  CAMP.Route = class {
    constructor(pts, step = 8) {
      const P = i => pts[clamp(i, 0, pts.length - 1)]; this.p = []; this.len = 0; const has = pts[0].length > 2;
      for (let i = 0; i < pts.length - 1; i++) { const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2), n = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step)); for (let k = 0; k < n; k++) { const t = k / n, f = j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t); this.p.push({ x: f(0), z: f(1), y: has ? b[2] + (c[2] - b[2]) * t : undefined }); } }
      const L = pts[pts.length - 1]; this.p.push({ x: L[0], z: L[1], y: L[2] }); this.p.forEach((q, i) => { q.s = i ? this.p[i - 1].s + Math.hypot(q.x - this.p[i - 1].x, q.z - this.p[i - 1].z) : 0; }); this.len = this.p[this.p.length - 1].s;
    }
    at(s) { const p = this.p; let a = 0, b = p.length - 2; s = clamp(s, 0, this.len); while (a < b) { const m = (a + b + 1) >> 1; if (p[m].s <= s) a = m; else b = m - 1; } const q = p[a], r = p[a + 1], l = r.s - q.s || 1, t = (s - q.s) / l; return { x: q.x + (r.x - q.x) * t, z: q.z + (r.z - q.z) * t, y: q.y === undefined ? undefined : CAMP.roadY(q, r, l, t), tx: (r.x - q.x) / l, tz: (r.z - q.z) / l, s }; }
    near(x, z, hint) { const p = this.p; let bi = 0, bd = 1e18, a = 0, b = p.length; if (hint !== undefined) { const i = p.findIndex(q => q.s >= hint - 40); a = Math.max(0, i); b = Math.min(p.length, a + Math.ceil(260 / Math.max(2, this.len / p.length))); } for (let i = a; i < b; i++) { const d = (p[i].x - x) ** 2 + (p[i].z - z) ** 2; if (d < bd) { bd = d; bi = i; } } let best = { s: p[bi].s, d: Math.sqrt(bd), x: p[bi].x, z: p[bi].z }; for (const i of [bi - 1, bi]) { if (i < 0 || i >= p.length - 1) continue; const q = p[i], r = p[i + 1], dx = r.x - q.x, dz = r.z - q.z, l2 = dx * dx + dz * dz || 1, t = clamp(((x - q.x) * dx + (z - q.z) * dz) / l2, 0, 1), X = q.x + dx * t, Z = q.z + dz * t, d = Math.hypot(X - x, Z - z); if (d <= best.d) best = { s: q.s + Math.sqrt(l2) * t, d, x: X, z: Z }; } return best; }
  };
  // { route, s, speed, hp, team, kind: 'fuel' | 'flat' | 'pickup', len, name, onDeath } : drives the route, stops for roadblocks, can be shot to pieces
  CAMP.Truck = class {
    constructor(o) {
      Object.assign(this, { speed: 0, want: o.speed || 40, s: o.s || 0, hp: 120, team: 'us', name: 'truck', kind: 'fuel', isTruck: true, alive: true, lat: 0, yaw: 0, pitch: 0, roll: 0, off: 0 }, o); this.max = this.hp; this.speed = o.rolling ? this.want : 0; this.pos = V3(0, 0, 0); this.vel = V3(0, 0, 0); this.group = new THREE.Group(); scene.add(this.group);
      const M = CAMP.truckModel(this.kind, o.look || {}); this.group.add(M.body); this.wheels = M.wheels; this.wheels.forEach(w => this.group.add(w)); this.M = M; this.L = M.L; this.W = M.W; this.aimY = 1.6; if (M.extra) this.group.add(M.extra);
      this.solid = { x: 0, z: 0, y0: 0, y1: 0, hx: M.W / 2, hz: M.L / 2, ry: 0, c: 1, s: 0, top: false }; CAMP.dynSolids.push(this.solid);
      this.thing = CAMP.thing({ x: 0, y: 0, z: 0, solid: this.solid, bound: M.L, hp: this.hp, team: this.team, name: this.name, keepSolid: true, isTruckThing: this, onHit: (a, by) => { this.hp = this.thing.hp; if (this.onHit) this.onHit(a, by); }, onDeath: by => this.die(by), soft: o.soft, guard: o.guard }); trucks.push(this); this.place();
    }
    place() { const q = this.route.at(this.s), b = this.route.at(Math.max(0, this.s - this.L * 0.6)), yaw = Math.atan2(q.x - b.x || q.tx, q.z - b.z || q.tz); this.yaw = yaw; const x = (q.x + b.x) / 2 + Math.cos(yaw) * this.lat, z = (q.z + b.z) / 2 - Math.sin(yaw) * this.lat, sn = Math.sin(yaw), cs = Math.cos(yaw), h = (u, v) => { groundRefY = (this.pos.y || (q.y !== undefined ? q.y : -1e9)) + 2.2; if (q.y !== undefined) groundRefY = q.y + 1.5; const y = getTerrainHeight(x + sn * v + cs * u, z + cs * v - sn * u); groundRefY = -1e9; return y; }, F = this.L * 0.36, W = this.W * 0.4, a = h(W, F), b2 = h(-W, F), c = h(W, -F), d = h(-W, -F), y = (a + b2 + c + d) / 4; this.pos.set(x, y, z); const bounce = this.speed > 3 ? Math.sin(this.s * 0.55) * 0.05 + Math.sin(this.s * 1.31) * 0.03 : 0; this.pitch = -Math.atan2((a + b2 - c - d) / 2, 2 * F); this.roll = Math.atan2((a + c - b2 - d) / 2, 2 * W); this.group.position.set(x, y + bounce, z); this.group.rotation.set(this.pitch + (this.sagP || 0), yaw, this.roll + (this.sagR || 0), 'YXZ'); const S = this.solid; S.x = x; S.z = z; S.y0 = y - 0.5; S.y1 = y + this.M.H; S.ry = yaw; S.c = cs; S.s = sn; this.thing.pos.set(x, y, z); this.vel.set(sn * this.speed / K, 0, cs * this.speed / K); S.vx = this.vel.x; S.vz = this.vel.z; this.thing.vel.copy(this.vel); this.wheels.forEach(w => { w.rotation.x = this.s / (w.userData.r || 0.9); }); }
    step() {
      if (this.dead) { if (this.burn > 0) { this.burn -= DT; if (rnd() < 0.2) { spawnPuffs(this.pos.x + (rnd() - 0.5) * 4, this.pos.y + 1.5, this.pos.z + (rnd() - 0.5) * 4, 1, 'flame'); spawnPuffs(this.pos.x, this.pos.y + 3, this.pos.z, 1, 'bsmoke'); } } return; }
      let w = this.halt ? 0 : typeof this.want === 'function' ? this.want(this) : this.want; w *= this.limp || 1; if (this.blocked && this.blocked(this)) w = 0; const a = w > this.speed ? 9 : 26; this.speed += clamp(w - this.speed, -a * DT, a * DT); this.s += this.speed * DT; if (this.s >= this.route.len - 1) { this.s = this.route.len - 1; if (this.onEnd) { const f = this.onEnd; this.onEnd = null; f(this); } this.speed = 0; } this.place();
      if (this.hp < this.max * 0.45 && rnd() < 0.05 + 0.1 * (1 - this.hp / this.max)) spawnPuffs(this.pos.x + Math.sin(this.yaw) * this.L * 0.4, this.pos.y + 2.4, this.pos.z + Math.cos(this.yaw) * this.L * 0.4, 1, this.hp < this.max * 0.2 ? 'flame' : 'bsmoke');
    }
    die(by) { this.alive = false; this.dead = true; this.burn = 14; this.hp = 0; const big = this.kind === 'fuel'; CAMP.boom(this.pos.x, this.pos.y + 1, this.pos.z, big ? 3 : 1.7, by, big ? 40 : 16); this.group.traverse(o => { if (o.isMesh && o.material === CAMP.propMat) { o.material = burntMat(); } }); this.group.rotation.z += 0.12; this.vel.set(0, 0, 0); this.speed = 0; this.solid.vx = this.solid.vz = 0; if (this.onDeath) this.onDeath(by, this); }
    remove() { scene.remove(this.group); this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); const i = CAMP.dynSolids.indexOf(this.solid); if (i >= 0) CAMP.dynSolids.splice(i, 1); const j = trucks.indexOf(this); if (j >= 0) trucks.splice(j, 1); this.thing.alive = false; this.alive = false; }
  };
  let _bm = null; const burntMat = () => _bm || (_bm = CAMP.makePropMaterial({ color: 0x2a2320 })); CAMP.burntMat = burntMat;

  // ================================================================ 6. TARGETING, RADAR, THE GLASS ==========================================
  CAMP.target = null; let manual = false, autoT = 0;
  const targetsAll = () => { const l = []; for (const r of aiRiders) if (alive(r) && !r.ai.ally && (r.ai.hostile || !run())) l.push(r); for (const t of things) if (t.alive && t.team === 'them' && !t.hidden && !t.noLock) l.push(t); return l; };
  const viewAng = f => { const p = foePos(f), s = player.state; return wrapAngle(Math.atan2(p.x - s.pos.x, p.z - s.pos.z) - s.yaw - (look.amt > 0.5 ? Math.PI : 0)); };
  CAMP.nextTarget = () => { const s = player.state.pos, l = targetsAll().map(f => ({ f, d: foePos(f).distanceTo(s), a: Math.abs(viewAng(f)) })).filter(o => o.d < 900).sort((p, q) => (p.a * 260 + p.d) - (q.a * 260 + q.d)); if (!l.length) { CAMP.target = null; return; } const i = l.findIndex(o => o.f === CAMP.target); CAMP.target = l[manual && i >= 0 ? (i + 1) % l.length : i === 0 && l.length > 1 && manual ? 1 : 0].f; manual = true; S.lock(); };
  function stepTarget() {
    if (CAMP.target && (!foeOk(CAMP.target) || foePos(CAMP.target).distanceTo(player.state.pos) > 1300)) { CAMP.target = null; manual = false; }
    if (--autoT <= 0 && !manual && run()) { autoT = 24; let b = null, bs = 1e9; for (const f of targetsAll()) { const d = foePos(f).distanceTo(player.state.pos), a = Math.abs(viewAng(f)); if (d < 420 && a < 0.75) { const q = a * 200 + d; if (q < bs) { bs = q; b = f; } } } if (b !== CAMP.target) CAMP.target = b; }
    const behind = look.amt > 0.5, f = CAMP.target; player.lockDir = null;
    if (f && player.gunOn[0] && !behind) { const on = inSights(f, 0, false); leadMark(); if (on) player.lockDir = _hAim2(player).copy(_aim).normalize(); }
    // the rear gun (or a pistol fired back over the shoulder) gets the same help. It takes the locked target if that is behind you, and in a mission any enemy
    // near its sights: whoever chases you is seldom the one you have locked, and the 3 key fires it without looking
    player.rearLock = null; const gi = player.gunOn[2] ? 2 : behind ? [0, 1].findIndex(i => player.gunOn[i] && isSemi(player, i)) : -1; if (gi < 0) { rearFoe = null; return; }
    if (--rearT <= 0) { rearT = 12; rearFoe = f && inSights(f, gi, true) ? f : null; if (!rearFoe && run()) { let bs = 1e9; for (const o of targetsAll()) if (inSights(o, gi, true)) { const q = _aim.length() * (0.3 + Math.abs(offSights(true))); if (q < bs) { bs = q; rearFoe = o; } } } }
    if (behind && f && !rearFoe) { inSights(f, gi, true); leadMark(); }
    if (rearFoe && foeOk(rearFoe) && inSights(rearFoe, gi, true)) { if (behind) leadMark(); player.rearLock = (player._rearV || (player._rearV = V3(0, 0, 0))).copy(_aim).normalize(); }
  }
  // Aim assist. offSights: how far to the side of the gun's line _aim is. inSights: works out the lead to `f` for gun `gi` (into _aim) and says if the shots may converge on it
  let rearFoe = null, rearT = 0;
  const offSights = back => wrapAngle(Math.atan2(_aim.x, _aim.z) - player.state.yaw - (back ? Math.PI : 0));
  const inSights = (f, gi, back) => { const d = aimAt(player, f, GUN.muzzleSpeed * player.gunCal[gi].speed, _aim), up = Math.atan2(_aim.y, Math.hypot(_aim.x, _aim.z)), pitch = player.state.pitch; return d < 360 && Math.abs(offSights(back)) < (player.glider.on ? 0.2 : 0.13) && Math.abs(up + (back ? -pitch : pitch)) < 0.55; };
  const leadMark = () => { const p = player.state.pos; (hud.lead = hud.lead || V3(0, 0, 0)).set(p.x + _aim.x, p.y + 1.1 + _aim.y, p.z + _aim.z); };
  const hud = CAMP.hud = { hurt: 0, sweep: 0, sniperT: 0, lead: null }, hurtDirs = [];
  let gl = null, gx = null, rad = null, rx = null;
  const AMBER = 'rgba(255,186,84,';
  function screenOf(p, out) { _t.copy(p).project(camera); out.x = (_t.x * 0.5 + 0.5) * window.innerWidth; out.y = (-_t.y * 0.5 + 0.5) * window.innerHeight; out.on = _t.z < 1 && Math.abs(_t.x) < 1 && Math.abs(_t.y) < 1; out.behind = _t.z >= 1; return out; }
  const sc = {};
  function drawGlass(dt) {
    if (!gl) { gl = $('c-glass'); if (!gl) return; gx = gl.getContext('2d'); rad = $('c-radar'); rx = rad.getContext('2d'); }
    const W = window.innerWidth, H = window.innerHeight, dpr = Math.min(1.5, window.devicePixelRatio || 1), show = !game.paused && !game.quit && !CAMP.cut && !document.body.classList.contains('ui-hidden'); gl.style.display = show ? 'block' : 'none'; const onRadar = show && (!!run() || (game.mission && game.mission.m.clan)); rad.style.display = onRadar ? 'block' : 'none'; if (!show) return;
    if (gl.width !== Math.round(W * dpr)) { gl.width = Math.round(W * dpr); } if (gl.height !== Math.round(H * dpr)) gl.height = Math.round(H * dpr); gx.setTransform(dpr, 0, 0, dpr, 0, 0); gx.clearRect(0, 0, W, H); const s = player.state, up = CAMP.up('glass'), R = run();
    // where the objective is
    const clear = (x, y) => mirror.shown && y < mirror.room + 34 && Math.abs(x - W / 2) < mirror.wide / 2 + 30 ? mirror.room + 34 : y;      // markers stay out of the mirror
    const tags = []; if (R && R.marks.length) for (const m of R.marks) { const p = m.pos(); if (!p) continue; _t.set(p.x, p.y + (m.up || 4), p.z); const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z); screenOf(_t, sc); let { x, y } = sc; const pad = 46; if (sc.on) y = clear(x, y); else { let a = Math.atan2(y - H / 2, x - W / 2); if (sc.behind) a += Math.PI; const k = Math.min((W / 2 - pad) / Math.max(1e-4, Math.abs(Math.cos(a))), (H / 2 - pad - 30) / Math.max(1e-4, Math.abs(Math.sin(a)))); x = W / 2 + Math.cos(a) * k; y = Math.min(H - 104, H / 2 + Math.sin(a) * k); if (x > W - 250 && y > H - 250) y = H - 250; else if (x > W - 220 && y < 210) y = 210; y = clear(x, y); gx.save(); gx.translate(x, y); gx.rotate(a); gx.fillStyle = m.color || '#ffc45e'; gx.beginPath(); gx.moveTo(18, 0); gx.lineTo(6, -9); gx.lineTo(6, 9); gx.fill(); gx.restore(); } gx.save(); gx.translate(x, y); gx.rotate(Math.PI / 4); gx.lineWidth = 2.5; gx.strokeStyle = 'rgba(20,12,4,0.8)'; gx.strokeRect(-8, -8, 16, 16); gx.fillStyle = m.color || '#ffc45e'; gx.globalAlpha = 0.9; gx.fillRect(-6.5, -6.5, 13, 13); gx.restore(); gx.font = '700 13px "Courier New", monospace'; gx.textAlign = 'center'; const t = (m.label ? m.label + '  ' : '') + Math.round(d * 0.7) + ' m'; gx.lineWidth = 3; gx.strokeStyle = 'rgba(10,6,2,0.85)'; let ty = y + (y > H - 110 ? -18 : 28); const tx = clamp(x, 70, W - 70), tw = gx.measureText(t).width; for (let i = 0; i < 4; i++) { const o = tags.find(o => Math.abs(o.x - tx) < (o.w + tw) / 2 + 8 && Math.abs(o.y - ty) < 15); if (!o) break; ty = o.y + (y > H - 110 ? -16 : 16); } tags.push({ x: tx, y: ty, w: tw }); gx.strokeText(t, clamp(x, 70, W - 70), ty); gx.fillStyle = '#ffe9c4'; gx.fillText(t, clamp(x, 70, W - 70), ty); }
    // bars over trucks, tanks and towers
    for (const t of things) { if (!t.alive || t.noBar || !(t.team === 'us' || t.barUntil > simTime || t === CAMP.target)) continue; const d = t.pos.distanceTo(s.pos); if (d > 520) continue; _t.set(t.pos.x, t.pos.y + (t.barY || (t.isTruckThing ? 6 : 4)), t.pos.z); screenOf(_t, sc); if (!sc.on) continue; const w = 64; gx.fillStyle = 'rgba(12,8,4,0.75)'; gx.fillRect(sc.x - w / 2 - 1, sc.y - 1, w + 2, 7); gx.fillStyle = t.team === 'us' ? '#8fd17a' : '#e0563c'; gx.fillRect(sc.x - w / 2, sc.y, w * t.hp / t.max, 5); if (t.label) { gx.font = '700 11px "Courier New", monospace'; gx.textAlign = 'center'; gx.fillStyle = '#ffe9c4'; gx.fillText(t.label, sc.x, sc.y - 5); } }
    // the locked target: painted brackets, range, and the lead mark once you own the binoculars
    const lock = look.amt > 0.5 ? player.rearLock : player.lockDir, f = lock && lock === player.rearLock ? rearFoe : CAMP.target; if (f && foeOk(f)) { const p = foePos(f); _t.set(p.x, p.y + (f.isThing ? (f.aimY || 0) : 1), p.z); const d = _t.distanceTo(s.pos); screenOf(_t, sc); if (!sc.behind) { const q = clamp(900 / d * (f.bossScale || 1) * (f.isThing ? Math.max(1, (f.r || 2) * 0.55) : 1), 15, 70), c = lock ? '#ff5a36' : '#ffc45e'; gx.strokeStyle = 'rgba(15,8,3,0.6)'; for (const pass of [4.5, 2.2]) { gx.lineWidth = pass; if (pass < 3) gx.strokeStyle = c; gx.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { gx.moveTo(sc.x + a * q, sc.y + b * q * 0.5); gx.lineTo(sc.x + a * q, sc.y + b * q); gx.lineTo(sc.x + a * q * 0.5, sc.y + b * q); } gx.stroke(); } gx.font = '700 12px "Courier New", monospace'; gx.textAlign = 'left'; gx.fillStyle = c; gx.lineWidth = 3; gx.strokeStyle = 'rgba(10,6,2,0.8)'; const nm = (f.isThing ? f.name : f.ai && f.ai.name) || (f.ai && f.ai.fly ? 'flyer' : 'clan rider'), tx = (up ? nm + ' ' : '') + Math.round(d * 0.7) + ' m'; gx.strokeText(tx, sc.x + q + 6, sc.y - q + 9); gx.fillText(tx, sc.x + q + 6, sc.y - q + 9); if (up && hud.lead && d < 420 && !lock) { screenOf(hud.lead, sc); if (sc.on) { gx.strokeStyle = '#ffe9a8'; gx.lineWidth = 1.8; gx.beginPath(); gx.arc(sc.x, sc.y, 7, 0, 7); gx.moveTo(sc.x + 1.5, sc.y); gx.arc(sc.x, sc.y, 1.5, 0, 7); gx.stroke(); } } } }
    if (CAMP.aimLow && f && foeOk(f)) CAMP.tireMark(gx, f, lock, screenOf, sc); if (CAMP.rocketHud) CAMP.rocketHud(gx, W, H);
    // a marksman has you
    if (hud.sniperT > 0) { hud.sniperT -= dt; gx.font = '800 20px "Courier New", monospace'; gx.textAlign = 'center'; gx.fillStyle = Math.sin(sky.clock * 26) > 0 ? '#ff3b26' : '#ffb09a'; gx.lineWidth = 4; gx.strokeStyle = 'rgba(0,0,0,0.7)'; gx.strokeText('SWERVE', W / 2, H * 0.3); gx.fillText('SWERVE', W / 2, H * 0.3); }
    // where it hurt from
    for (let i = hurtDirs.length - 1; i >= 0; i--) { const h = hurtDirs[i]; h.t -= dt; if (h.t <= 0) { hurtDirs.splice(i, 1); continue; } const a = -wrapAngle(Math.atan2(h.x - s.pos.x, h.z - s.pos.z) - s.yaw) - Math.PI / 2, r = Math.min(W, H) * 0.27; gx.strokeStyle = 'rgba(255,60,34,' + (0.75 * Math.min(1, h.t)).toFixed(2) + ')'; gx.lineWidth = 7; gx.beginPath(); gx.arc(W / 2, H / 2, r, a - 0.16, a + 0.16); gx.stroke(); } if (hurtDirs.length > 12) hurtDirs.splice(0, hurtDirs.length - 12);
    hud.hurt = Math.max(0, hud.hurt - dt * 0.9); const low = player.health < 30 ? 0.16 + 0.07 * Math.sin(sky.clock * 5) : 0, v = Math.max(low, hud.hurt * 0.5); if (v > 0.01) { const g = gx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.hypot(W, H) * 0.56); g.addColorStop(0, 'rgba(120,10,0,0)'); g.addColorStop(1, 'rgba(120,10,0,' + v.toFixed(3) + ')'); gx.fillStyle = g; gx.fillRect(0, 0, W, H); }
    // jets: a hand-lettered heat gauge above the health bar
    const j = player.jet; if (player.jets && j && (player.glider.on || j.heat > 0.02 || j.fire > 0.02)) { const w = Math.min(230, W * 0.26), x = W / 2 - w / 2, y = H - (document.body.classList.contains('touch-on') ? 62 : 66), out = j.out > 0; gx.fillStyle = 'rgba(14,9,5,0.72)'; gx.fillRect(x - 3, y - 3, w + 6, 13); const g = gx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#6fb8e8'); g.addColorStop(0.6, '#ffb648'); g.addColorStop(1, '#ff3b20'); gx.fillStyle = g; gx.fillRect(x, y, w * j.heat, 7); gx.font = '700 11px "Courier New", monospace'; gx.textAlign = 'left'; gx.fillStyle = out ? '#ff6a48' : '#ffe9c4'; gx.lineWidth = 3; gx.strokeStyle = 'rgba(0,0,0,0.7)'; const t = out ? 'FLAMEOUT' : 'JET HEAT'; gx.strokeText(t, x, y - 7); gx.fillText(t, x, y - 7); if (player.glider.on) { const q = Math.round(player.glider.speed * 0.8) + ' mph'; gx.textAlign = 'right'; gx.strokeText(q, x + w, y - 7); gx.fillText(q, x + w, y - 7); } }
    if (onRadar) drawRadar(dt);
  }
  function drawRadar(dt) {                                               // an amber scope out of an old fishing boat. Heading up
    const c = rx, w = rad.width, h = w / 2, R = h - 12, s = player.state, yaw = s.yaw, range = CAMP.up('glass') ? 420 : 300; hud.sweep = (hud.sweep + dt * 2.4) % TAU;
    c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, w); c.fillStyle = '#2b2a28'; c.beginPath(); c.arc(h, h, h - 1, 0, 7); c.fill(); c.strokeStyle = '#5c574e'; c.lineWidth = 2; c.beginPath(); c.arc(h, h, h - 3, 0, 7); c.stroke(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; c.fillStyle = '#8a8375'; c.beginPath(); c.arc(h + Math.cos(a) * (h - 6), h + Math.sin(a) * (h - 6), 2.6, 0, 7); c.fill(); }
    c.save(); c.beginPath(); c.arc(h, h, R, 0, 7); c.clip(); const g = c.createRadialGradient(h, h, 2, h, h, R); g.addColorStop(0, '#3a2408'); g.addColorStop(1, '#170d03'); c.fillStyle = g; c.fillRect(0, 0, w, w); c.strokeStyle = AMBER + '0.28)'; c.lineWidth = 1; for (const k of [0.33, 0.66, 0.985]) { c.beginPath(); c.arc(h, h, R * k, 0, 7); c.stroke(); } c.beginPath(); c.moveTo(h, 0); c.lineTo(h, w); c.moveTo(0, h); c.lineTo(w, h); c.stroke();
    for (let i = 0; i < 22; i++) { c.strokeStyle = AMBER + (0.32 * (1 - i / 22)).toFixed(3) + ')'; c.lineWidth = 3; c.beginPath(); c.moveTo(h, h); const a = hud.sweep - i * 0.035; c.lineTo(h + Math.cos(a) * R, h + Math.sin(a) * R); c.stroke(); }
    const blip = (p, col, kind, sz = 4) => { const dx = p.x - s.pos.x, dz = p.z - s.pos.z; let rgt = -(dx * Math.cos(yaw) - dz * Math.sin(yaw)), fwd = dx * Math.sin(yaw) + dz * Math.cos(yaw), d = Math.hypot(rgt, fwd) / range; const edge = d > 0.96; if (edge) { if (kind !== 'goal' && kind !== 'ally') return; rgt *= 0.93 / d; fwd *= 0.93 / d; } const x = h + rgt / range * R, y = h - fwd / range * R; c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 5; const up = p.y - s.pos.y; c.beginPath(); if (kind === 'goal') { c.moveTo(x, y - 6); c.lineTo(x + 6, y); c.lineTo(x, y + 6); c.lineTo(x - 6, y); } else if (kind === 'thing') c.rect(x - sz, y - sz, sz * 2, sz * 2); else if (up > 22) { c.moveTo(x, y - sz * 1.4); c.lineTo(x + sz * 1.2, y + sz); c.lineTo(x - sz * 1.2, y + sz); } else if (up < -22) { c.moveTo(x, y + sz * 1.4); c.lineTo(x + sz * 1.2, y - sz); c.lineTo(x - sz * 1.2, y - sz); } else c.arc(x, y, sz, 0, 7); c.fill(); c.shadowBlur = 0; };
    for (const l of loot) blip({ x: l.x, y: s.pos.y, z: l.z }, '#f4e3bd', 'dot', 2); for (const t of things) if (t.alive && !t.hidden) blip(t.pos, t.team === 'us' ? '#8fe07a' : '#ff6a3c', t.team === 'us' ? 'ally' : 'thing', t.guns ? 3 : 4); for (const r of aiRiders) if (alive(r) && (r.ai.hostile || r.ai.ally)) blip(r.state.pos, r.ai.ally ? '#7fd0ff' : r.ai.boss ? '#ff2a1a' : '#ff6a3c', r.ai.ally ? 'ally' : 'dot', r.ai.boss ? 6 : 4); if (run()) for (const m of run().marks) { const p = m.pos(); if (p) blip({ x: p.x, y: s.pos.y, z: p.z }, m.color || '#ffd98a', 'goal'); }
    c.fillStyle = '#ffe9b8'; c.beginPath(); c.moveTo(h, h - 7); c.lineTo(h + 4.5, h + 5); c.lineTo(h - 4.5, h + 5); c.fill(); c.globalAlpha = 0.12; c.fillStyle = '#fff'; c.beginPath(); c.ellipse(h - R * 0.25, h - R * 0.45, R * 0.5, R * 0.28, -0.5, 0, 7); c.fill(); c.restore();
  }

  // ================================================================ 7. THE DIRECTOR =========================================================
  // A mission is { id, name, level, time, build(M), stages: [{ name, at(M), *run(M), skip(M) }], win: {...} }
  // Inside a stage: yield 2 (seconds) | yield () => done | yield* M.cutscene(...). Restarting from a checkpoint calls skip() on the stages before it, then at() on that one.
  class Run {
    constructor(ms, stage) {
      this.ms = ms; this.m = ms.m; this.world = new CAMP.World('mission'); this.crew = []; this.marks = []; this.scrap = 0; this.stage = stage || 0; this.t = 0; this.over = null; this.kills = 0; this.gen = null; this.flags = {}; this.bg = []; this.bonus = []; this.allies = {}; CAMP.run = this;
    }
    // --- words
    say(who, text, then) { return CAMP.radio(who, CAMP.keys(text), { queue: true, then }); }
    bark(...a) { return CAMP.bark(...a); }
    objective(text, sub) { sub = sub && CAMP.keys(sub); const e = $('c-obj'); if (!e) return; this.objText = text; $('c-obj-main').textContent = text || ''; $('c-obj-sub').textContent = sub || ''; e.classList.toggle('on', !!text); e.classList.remove('new'); void e.offsetWidth; e.classList.add('new'); if (text) { S.tape(); botEvent('objective', text); } }
    note(sub) { const e = $('c-obj-sub'); if (e && e.textContent !== sub) e.textContent = sub; }
    mark(p, label, o = {}) { if (Array.isArray(p)) p = { x: p[0], y: p[1], z: p[2] }; const m = Object.assign({ pos: typeof p === 'function' ? p : p && p.state ? () => (alive(p) ? p.state.pos : null) : p && p.pos ? () => (p.alive === false ? null : p.pos) : () => p, label }, o); this.marks.push(m); return m; }
    unmark(m) { if (!m) this.marks.length = 0; else { const i = this.marks.indexOf(m); if (i >= 0) this.marks.splice(i, 1); } }
    // --- people and places
    spawn(kind, o) { return CAMP.spawn(kind, o); }
    ground(x, z, y) { groundRefY = y === undefined ? -1e9 : y + 1; const h = getTerrainHeight(x, z); groundRefY = -1e9; return h; }
    put(x, z, yaw, o = {}) { placeRider(player, x, z, yaw); if (o.y !== undefined) player.state.pos.y = o.y + 1.3; player.health = this.hp; if (o.speed) { player.state.vel.x = Math.sin(yaw) * o.speed / K; player.state.vel.z = Math.cos(yaw) * o.speed / K; } camBase = null; const p = player.state.pos; camPos.set(p.x - Math.sin(yaw) * 9, p.y + 4, p.z - Math.cos(yaw) * 9); camLook.copy(p); camSnap = true; crashBanner.style.display = 'none'; resetRiderTracks(player); this.lastPut = { x, z, yaw }; }
    // a ring of spawn points ahead / behind / round a place, on ground a bike can stand on
    spot(x, z, r0, r1, a0 = 0, a1 = TAU) { let best = null, bs = 1e9; for (let i = 0; i < 18; i++) { const a = a0 + rnd() * (a1 - a0), d = r0 + rnd() * (r1 - r0), X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d, n = getTerrainNormal(X, Z).y, y = getTerrainHeight(X, Z), q = (1 - n) * 40 + (CAMP.solidAt(X, y + 1, Z, 3) ? 60 : 0) + Math.abs(y - player.state.pos.y) * 0.05; if (q < bs) { bs = q; best = { x: X, z: Z, yaw: Math.atan2(x - X, z - Z) }; } } return best; }
    wave(kinds, at, o = {}) { return kinds.map((k, i) => { const p = typeof at === 'function' ? at(i) : at; return this.spawn(k, Object.assign({ x: p.x + (typeof at === 'function' ? 0 : ((i % 3) - 1) * 6), z: p.z + (typeof at === 'function' ? 0 : -Math.floor(i / 3) * 6), yaw: p.yaw, y: p.y }, o)); }); }
    left(list) { let n = 0; for (const r of list) if (r.isThing ? r.alive : alive(r)) n++; return n; }
    near(p, d) { const q = p.state ? p.state.pos : p.pos || p; return Math.hypot(q.x - player.state.pos.x, q.z - player.state.pos.z) < d; }
    pike(o = {}) { const s = player.state, yaw = s.yaw; const r = this.spawn('pike', Object.assign({ x: s.pos.x + Math.cos(yaw) * 9 - Math.sin(yaw) * 7, z: s.pos.z - Math.sin(yaw) * 9 - Math.cos(yaw) * 7, yaw, slot: 0 }, o)); this.allies.pike = r; return r; }
    boss(r, name) { this.bossR = r; const e = $('c-boss'); e.classList.toggle('on', !!r); if (r) $('c-boss-name').textContent = name || (r.ai && r.ai.name) || r.name; }
    onKill(r) { if (!r.ai.hostile) return; this.kills++; const by = r.ai.hurtBy; if (by && by.kind === 'pike') CAMP.bark('pike', pick(['Got one!', 'Splash one, for the Dawgz!', "He's eating dirt!", 'Scratch that guy.']), 'pikekill', 26); else if (this.allies.pike && alive(this.allies.pike) && rnd() < 0.3) CAMP.bark('pike', pick(['Nice shootin!', 'Oh, that was pretty.', 'Remind me to stay on your good side.', 'He never saw it.']), 'pikenice', 34); }
    timer(sec, label, onEnd) { this.clock = { t: sec, label, onEnd }; }
    background(gen) { this.bg.push({ g: gen, w: null }); }
    // --- cameras. shots: [{ t, from: V|fn, to: V|fn, look: V|fn, look2, fov, say: [who, text] }]
    *cutscene(shots, o = {}) { CAMP.cut = { shots, i: 0, t: 0, o, sim: o.sim !== false }; document.body.classList.add('c-cut'); if (o.title) CAMP.showTitle(o.title, o.sub); shots.forEach(s => { s.t = s.t || 4; }); if (shots[0].say) this.sayAll(shots[0].say); yield () => !CAMP.cut; }
    sayAll(l) { (Array.isArray(l[0]) ? l : [l]).forEach(a => this.say(a[0], a[1])); }
    checkpoint() { CAMP.toast('Checkpoint', '#cfe8b0'); S.stamp(); botEvent('checkpoint', String(this.stage)); }
    fail(why) { if (this.over || this.ms.done || game.debug && BOT.god) return; this.over = 'fail'; this.why = why; botEvent('mission', 'FAILED: ' + why); dbgLog('MISSION FAILED: ' + why); playCrashSound(); this.overT = 1.8; crashBanner.querySelector('h2').textContent = 'MISSION FAILED'; crashBanner.querySelector('p').textContent = why; crashBanner.style.display = 'block'; }
    win() { if (this.over) return; this.over = 'win'; this.overT = 0.4; }
    // --- the clockwork
    start() { const m = this.m; if (m.build) m.build(this); for (let i = 0; i < this.stage; i++) if (m.stages[i].skip) m.stages[i].skip(this); this.world.finishLights(); this.enter(this.stage); }
    // roads with a long drop beside them (a stage's `tow`): fall off, land, and Rosie's winch puts the bike back on the road where it left it
    winch(R) {
      this.wt = (this.wt || 0) + DT; if (this.wt < 0.25) return; const dt = this.wt, s = player.state, p = s.pos; this.wt = 0; if (CAMP.cut || player.glider.on || s.crashed) return; const T = this.tw || (this.tw = { off: 0 });
      let bd = 1e9, bi = 0; for (let i = 0; i < R.p.length; i++) { const q = R.p[i], d = Math.hypot(q.x - p.x, q.z - p.z, q.y === undefined ? 0 : (q.y - p.y)); if (d < bd) { bd = d; bi = i; } }
      if (bd < 26 && s.grounded && (!T.good || p.y > T.good.y - 45 || R.p[bi].s > T.good.s)) { if (T.told && !T.off) T.told = 0; T.off = 0; T.good = { s: R.p[bi].s, y: p.y }; return; }
      if (!T.good || p.y > T.good.y - 45) { T.off = 0; return; } if (!s.grounded) return; T.off += dt; if (!T.told) { T.told = 1; CAMP.toast("Rosie's winch is hooking you up", '#ffd27a'); S.tape(); this.bark('rosie', pick(["Hold still, sugar. The winch has got you.", 'Nobody saw that. Winching you up.', "And that's why we stay off the edge."]), 'winch', 5); }
      if (T.off > 2.6) { const hp = this.hp, q = R.at(Math.max(0, T.good.s - 60)); T.off = 0; T.told = 0; this.hp = player.health; this.put(q.x, q.z, Math.atan2(q.tx, q.tz), { y: q.y, speed: 12 }); this.hp = hp; T.good.y = player.state.pos.y; botEvent('winch', String(Math.round(q.s))); }
    }
    enter(i) { this.stage = i; this.tw = null; const st = this.m.stages[i]; if (!st) { this.win(); return; } botEvent('stage', i + ' ' + st.name); if (i === 0 || this.fresh !== false) { if (st.at) st.at(this); } this.fresh = false; this.gen = { g: st.run(this), w: null }; }
    pump(c) {
      for (let n = 0; n < 40; n++) { if (typeof c.w === 'number') { c.w -= DT; if (c.w > 0) return false; } else if (typeof c.w === 'function') { if (!c.w()) return false; } c.w = null; const r = c.g.next(); if (r.done) return true; c.w = r.value === undefined ? 0 : r.value; if (typeof c.w === 'number' && c.w <= 0) return false; } return false;
    }
    step() {
      this.t += DT; if (!this.ms.done && !CAMP.cut) this.ms.steps++;
      if (this.over) { this.overT -= DT; if (this.overT <= 0 && this.over === 'win') { this.over = 'won'; missionSuccess(); } else if (this.overT <= 0 && this.over === 'fail') { this.over = 'failed'; crashBanner.style.display = 'none'; game.missionFailed = true; CAMP.showFail && CAMP.showFail(this); setPaused(true); } return; }
      if (this.clock && !CAMP.cut) { const k = this.clock; k.t -= DT; if (k.t <= 0) { this.clock = null; if (k.onEnd) k.onEnd(); } }
      if (this.m.tick) this.m.tick(this);
      const tow = !this.over && this.m.stages[this.stage] && this.m.stages[this.stage].tow, road = tow && tow(this); if (road) this.winch(road);
      for (let i = this.bg.length - 1; i >= 0; i--) if (this.pump(this.bg[i])) this.bg.splice(i, 1);
      if (this.over) return; if (this.gen && this.pump(this.gen)) { if (this.over) return; if (this.stage + 1 >= this.m.stages.length) this.win(); else { this.enter(this.stage + 1); if (this.stage > 0 && this.m.stages[this.stage].save !== false) { this.saved = this.stage; this.hp = Math.max(45, player.health); this.scrapAt = this.scrap; this.checkpoint(); } } }
    }
    end() { this.marks.length = 0; this.world.dispose(); this.objective(''); this.boss(null); this.clock = null; }
  }
  // cameras: glide between two points while looking at a third
  const V = f => { const p = typeof f === 'function' ? f() : f; return p.isVector3 ? p : V3(p[0], p[1], p[2]); };
  function runCut(dt) {
    const C = CAMP.cut; if (!C) return; const s = C.shots[C.i]; C.t += dt; const u = Math.min(1, C.t / s.t), e = s.lin ? u : u * u * (3 - 2 * u), a = V(s.from), b = s.to ? V(s.to) : a, l0 = V(s.look), l1 = s.look2 ? V(s.look2) : l0; camera.position.lerpVectors(a, b, e); const g = currentLevel.height(camera.position.x, camera.position.z) + 1.2; if (!s.free && camera.position.y < g) camera.position.y = g; camera.lookAt(_t.lerpVectors(l0, l1, e)); const fov = s.fov || 38; if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (C.t >= s.t && (!s.hold || CAMP.quiet())) { if (s.done) s.done(); C.i++; C.t = 0; if (C.i >= C.shots.length) endCut(); else if (C.shots[C.i].say && run()) run().sayAll(C.shots[C.i].say); }
  }
  function endCut() { const C = CAMP.cut; if (!C) return; for (let i = C.i; i < C.shots.length; i++) if (C.shots[i].done && !C.shots[i].ran) { C.shots[i].ran = true; if (i > C.i || C.t < C.shots[i].t) C.shots[i].done(); } CAMP.cut = null; document.body.classList.remove('c-cut'); applyFov(); camSnap = true; camBase = null; if (C.o.done) C.o.done(); }
  CAMP.skipCut = () => { if (!CAMP.cut || CAMP.cut.o.noSkip) return; CAMP.shutUp(); endCut(); };
  CAMP.action = a => { if (!CAMP.cut) return false; if (a === 'fire' || a === 'glider' || a === 'reset') CAMP.skipCut(); return a !== 'mute'; };
  CAMP.beforePlayer = c => { if (CAMP.cut || (run() && run().over)) { const sp = Math.hypot(player.state.vel.x, player.state.vel.z); if (!(CAMP.cut && CAMP.cut.o.roll)) { const s = player.state, fwd = s.vel.x * Math.sin(s.yaw) + s.vel.z * Math.cos(s.yaw); c.gas = false; c.gasAmt = 0; c.brake = fwd > 1; c.brakeAmt = 0.5; c.steer = 0; c.kGas = c.kBrake = 0; if (fwd <= 1 && sp < 4 && s.grounded && !s.crashed && !player.glider.on) s.vel.x = s.vel.z = 0; }      // a foot on the ground: on a hill the bike must not roll away while a scene plays
      c.fire = false; c.jet = 0; } };

  // looped out against a wall: get back on facing the way that is easiest to ride, so the next twist of the throttle is not the same crash again
  const bailDone = endBail;
  endBail = (r, silent) => {
    bailDone(r, silent); if (silent || r !== player || !run()) return; const s = r.state, p = s.pos, h = a => getTerrainHeight(p.x + Math.sin(a) * 5, p.z + Math.cos(a) * 5) - getTerrainHeight(p.x, p.z); if (h(s.yaw) < 3) return;
    let best = s.yaw, bs = 1e9; for (let i = 1; i < 16; i++) { const o = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 8, q = Math.max(0, h(s.yaw + o)) * 2 + Math.abs(h(s.yaw + o)) + Math.abs(o) * 0.8; if (q < bs) { bs = q; best = s.yaw + o; } } s.yaw = best;
  };

  // ---- hooks called by the main file
  CAMP.up = k => (profile.camp && profile.camp.up && profile.camp.up[k]) || 0;
  CAMP.step = () => {
    while (laterQ.length) laterQ.shift()(); squad(); for (const t of trucks) t.step(); for (const g of gunners) stepGunner(g); if (CAMP.snipers) for (const n of CAMP.snipers) stepSniper(n); stepLoot(); if (CAMP.stepAimLow) CAMP.stepAimLow(); stepTarget(); if (CAMP.stepRockets) CAMP.stepRockets(); CAMP.radioTick(DT); if (run()) run().step();
    for (let i = beams.length - 1; i >= 0; i--) { const b = beams[i]; b.t -= DT; b.m.material.opacity = b.t / 0.22; if (b.t <= 0) { scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); beams.splice(i, 1); } }
  };
  let lights = null, lightT = 0;
  function updateHotLights(dt) {                                          // two real lights shared by whichever lamps and fires are nearest
    if (GFX_PHONE) return; if (!lights) { lights = [0, 1].map(() => { const l = new THREE.PointLight(0xffa050, 0, 60, 2); scene.add(l); return l; }); lights.forEach(l => { l.position.set(0, -500, 0); }); }
    if ((lightT -= dt) > 0 && !lights.fresh) { } else { lightT = 0.25; const all = []; for (const w of CAMP.worlds()) for (const h of w.hotspots) { const d = h.p.distanceToSquared(player.state.pos); if (d < 130 * 130) all.push([d, h]); } all.sort((a, b) => a[0] - b[0]); lights.forEach((l, i) => { l.userData.h = all[i] ? all[i][1] : null; }); }
    lights.forEach((l, i) => { const h = l.userData.h; if (!h) { l.intensity *= 0.9; return; } const fl = h.flick ? 0.82 + 0.18 * Math.sin(sky.clock * 12 + i * 2) * Math.sin(sky.clock * 7.7) : 1; if (l.position.distanceToSquared(h.p) > 1) { l.position.copy(h.p); l.position.y += 0.8; } l.color.copy(h.c); l.distance = 26 + h.r * 4; l.intensity = 1.9 * CAMP.NIGHT.value * fl; });
  }
  CAMP.worlds = () => { const l = []; if (run()) l.push(run().world); if (CAMP.levelWorld) l.push(CAMP.levelWorld); for (const id in CAMP.stands) l.push(CAMP.stands[id]); return l; };
  CAMP.frame = dt => {
    CAMP.updateKit(); CAMP.syncObstacles(); if (CAMP.cut && !game.paused) runCut(dt); updateHotLights(dt); drawJets(); if (CAMP.drawRockets) CAMP.drawRockets(); updateLoops(); updateTape(); if (game.paused && (game.workshop || CAMP.scene)) CAMP.radioTick(dt);
    if (shake.a > 0.003 && !game.paused) { shake.a *= Math.pow(0.02, dt); const k = shake.a * 0.9, t = sky.clock; camera.position.x += Math.sin(t * 61) * k * 0.5; camera.position.y += Math.sin(t * 73 + 1) * k * 0.6; camera.position.z += Math.cos(t * 57) * k * 0.5; }
    drawGlass(dt); const R = run(); if (R) { const c = $('c-clock'); if (R.clock) { const t = Math.max(0, R.clock.t), s = Math.floor(t % 60); c.classList.add('on'); c.classList.toggle('hot', t < 15); c.textContent = (R.clock.label ? R.clock.label + '  ' : '') + Math.floor(t / 60) + ':' + (s < 10 ? '0' : '') + s; } else c.classList.remove('on'); const b = R.bossR; if (b) { const h = b.isThing || b.isTruck ? b.hp / b.max : b.health / b.maxHealth; $('c-boss-fill').style.width = Math.max(0, h * 100) + '%'; if (h <= 0) R.boss(null); } }
    if (CAMP.uiFrame) CAMP.uiFrame(dt);
  };
  CAMP.begin = ms => { if (!ms.m.stages) return; const st = ms.m.retry ? ms.m.retry.stage : 0; const R = new Run(ms, st); R.hp = ms.m.retry ? ms.m.retry.hp : CAMP.startHp ? CAMP.startHp() : 100; R.scrap = ms.m.retry ? ms.m.retry.scrap : 0; R.scrapAt = R.scrap; ms.steps = ms.m.retry ? ms.m.retry.steps : 0; R.saved = st; if (CAMP.dressPlayer) CAMP.dressPlayer(ms); if (ms.m.cloud) skyUniforms.uCloudH.value = ms.m.cloud; R.start(); ms.m.retry = null; };
  CAMP.leave = quitting => {
    CAMP.cut = null; document.body.classList.remove('c-cut'); CAMP.shutUp(); if (CAMP.hideTitle) CAMP.hideTitle(); const R = run(); if (R) { R.end(); } CAMP.run = null; for (let i = aiRiders.length - 1; i >= 0; i--) if (aiRiders[i].ai.camp) removeRiderAt(i); for (const t of trucks.slice()) t.remove(); things.length = 0; gunners.length = 0; if (CAMP.snipers) { CAMP.snipers.forEach(n => n.end()); CAMP.snipers.length = 0; } for (const l of loot.slice()) dropLoot(l); CAMP.target = null; manual = false; player.lockDir = null; hurtDirs.length = 0; hud.hurt = 0; hud.sniperT = 0; shake.a = 0; CAMP.airFloor = 0; laterQ.length = 0; CAMP.slicks.length = 0; skyUniforms.uCloudH.value = currentLevel.cloudHeight || CLOUD_HEIGHT; if (CAMP.undress) CAMP.undress();
  };
  CAMP.onPlayerDown = () => { const R = run(); if (!R) return false; if (R.m.onPlayerDown && R.m.onPlayerDown(R)) return true; if (!R.over) R.fail(player.dead ? 'Your bike is scrap.' : 'You wrecked.'); return true; };
  CAMP.sky = () => { const R = run(); if (!R) return false; if (R.m.drift) setDayTime(sky.dayT + R.m.drift * DT / 24 / 60); return true; };
  CAMP.track = () => { const R = run(); if (!R) return undefined; if (R.over === 'won') return 1; const t = R.music !== undefined ? R.music : R.m.music; return t === undefined ? null : t; };
  Object.assign(CAMP, { Run, foePos, foeOk, teamOf, shoot, drive, endCut, burnt: burntMat, V3 });
})();
