(async () => {
  const log = [];
  const kill = () => { for (const r of aiRiders.slice()) if (riderTeam(r) === 'clan' && !r.dead && !r.state.crashed) { if (r.ai.boss && r.ai.mode === 'glide') { damageRider(r, player, 999, r.state.pos.x, r.state.pos.y, r.state.pos.z); } else damageRider(r, player, 999, r.state.pos.x, r.state.pos.y, r.state.pos.z); } };
  const hitTargets = () => { for (const T of CAMP_TARGETS.slice()) if (T.alive && T.team === 'clan' && !T.invulnerable && !(CAMP.M.m.name.includes('Snowline') && T.name === 'Bridge charges')) destroyTarget(T); };
  for (let i = 1; i < MISSIONS.length; i++) {
    bot.setup({ mission: i, god: true });
    const M = CAMP.M; let n = 0, phases = [];
    for (n = 0; n < 400; n++) {
      bot.step(144);
      if (M.phase && phases[phases.length - 1] !== M.phase) phases.push(M.phase);
      if (n % 3 === 0) { kill(); hitTargets(); }
      // move the player to whatever the mission needs
      if (M.cageAt && M.phase === 'free') placeRider(player, M.cageAt.x + 5, M.cageAt.z, 0);
      if (M.pike && M.exit && M.phase === 'out' && n % 5 === 0) placeRider(M.pike, M.exit.x, M.exit.z + 10, 0);
      if (M.truck && M.truck.team === 'coop') M.truck.s = Math.min(M.truck.len, M.truck.s + 200);
      if (M.wave !== undefined) {}
      if (game.missionDone || M.ms.done || M.failed) break;
    }
    log.push((i + 1) + ' ' + MISSIONS[i].name + ': ' + (M.ms.done ? 'WON' : M.failed ? 'FAILED ' + document.getElementById('mission-fail-why').textContent : 'STUCK') + ' after ' + n + 's phases=' + phases.join('>') + ' objs=' + M.objs.map(o => (o.done ? '[x]' : '[ ]') + o.text).join(' | ') + (M.timer !== null ? ' timer=' + M.timer.toFixed(0) : ''));
    game.missionDone = false; setPaused(false);
  }
  return { log: log.join('\n') };
})()
