(async () => {
  const out = [];
  for (let i = 0; i < MISSIONS.length; i++) {
    try {
      bot.setup({ mission: i, god: true });
      bot.step(144 * 2);
      const st = bot.state();
      out.push(i + ' ' + MISSIONS[i].name + ' lvl=' + st.level + ' p=' + st.player.x + ',' + st.player.y + ',' + st.player.z + ' targets=' + CAMP.targets.length + ' riders=' + aiRiders.length + ' failed=' + st.mission.failed + ' hp=' + player.health + ' objs=' + (CAMP.M ? CAMP.M.objs.map(o=>o.text).join('|') : ''));
    } catch (e) { out.push(i + ' ERR ' + e.message + ' ' + e.stack.split('\n').slice(0,3).join(' / ')); }
  }
  return out.join('\n');
})()
