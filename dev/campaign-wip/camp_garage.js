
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
