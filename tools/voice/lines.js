// Lists every line the game speaks as JSON: [{ who, text, say }], one entry per recording.
//   node tools/voice/lines.js            the list, for render.py
//   node tools/voice/lines.js --check    only says which lines have no recording yet, and which recordings nobody speaks any more
// The game's scripts are searched as text for ['who', 'line'], say('who', 'line'), bark('who', pick([...])) and speakLine('line').
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const main = fs.readdirSync(root).find(f => /^Dirtbike3D_v[\d.]+\.js$/.test(f));
const sources = [main, 'campaign/engine.js', 'campaign/missions.js', 'campaign/ui.js'];

const WHO = '(rosie|pike|fuse|sable|lynx|commander|clan|dell|mayor)';
const STR = `'(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*"`;
const unquote = s => s.slice(1, -1).replace(/\\(.)/g, '$1');
const strings = s => (s.match(new RegExp(STR, 'g')) || []).map(unquote);

const out = new Map();
const add = (who, text, say) => { if (!out.has(who + '|' + text)) out.set(who + '|' + text, { who, text, say: say || text }); };
// The parts of a line that depend on the player's keys, buttons or screen are recorded below, not found in the scripts
const hasKey = text => /\{\w+\}/.test(text);

for (const f of sources) {
  const src = read(f);
  for (const m of src.matchAll(new RegExp(`['"]${WHO}['"]\\s*,\\s*(${STR})`, 'g'))) if (!hasKey(m[2])) add(m[1], unquote(m[2]));
  for (const m of src.matchAll(new RegExp(`['"]${WHO}['"]\\s*,\\s*pick\\(\\[((?:\\s*(?:${STR})\\s*,?)+)\\]`, 'g'))) for (const s of strings(m[2])) add(m[1], s);
  // speakLine(text, spoken, then, who): Rosie, unless the call ends with a name. Lines put together with + are the key lines below.
  for (const m of src.matchAll(new RegExp(`speakLine\\((${STR})\\s*(\\)|,\\s*(${STR}|undefined)\\s*(?:,\\s*undefined\\s*,\\s*'(\\w+)')?)`, 'g'))) {
    if (/^\s*\+/.test(src.slice(m.index + m[0].length))) continue;
    add(m[4] || 'rosie', unquote(m[1]), m[3] && m[3] !== 'undefined' ? unquote(m[3]) : undefined);
  }
}

// Lines that name a key or button. The standard keys and Xbox buttons are recorded by name. For any other key the game plays the general
// version (its text has * where the key goes), and the caption still shows the right key.
const spoken = { Enter: 'enter', Space: 'space', Tab: 'tab', Shift: 'shift', 'L-Stick': 'the left stick', 'R-Stick': 'the right stick', LB: 'the left bumper', RB: 'the right bumper', 'D-Left': 'left on the D-pad' };
const n = k => spoken[k] || k;
const key = (text, say) => add('rosie', text, say);
for (const k of ['Enter', 'X']) key(`Press ${k} to shoot now`, `Press ${n(k)} to shoot now.`);
key('Press * to shoot now', 'Press your fire button to shoot now.');
for (const k of ['Space', 'L-Stick']) key(`Press ${k} to glide`, `Press ${n(k)} to glide.`);
key('Press * to glide', 'Press your glider button to glide.');
for (const [a, b] of [['C', 'V'], ['D-Left', 'Y']]) key(`Press ${a} for first person, and ${b} for third`, `Press ${n(a)} for first person, and ${n(b)} for third.`);
key('Press * for first person, and * for third', 'You can switch between first person and third person with your camera buttons.');
for (const verb of ['Press', 'Hold']) {
  for (const k of ['Tab', 'R-Stick']) key(`${verb} ${k} to look behind you sugar.`, `${verb} ${n(k)} to look behind you, sugar.`);
  key(`${verb} * to look behind you sugar.`, `${verb} your look back button to look behind you, sugar.`);
}
for (const [a, b] of [['Q', 'E'], ['LB', 'RB']]) key(`You can melee with ${a} and ${b} buttons`, `You can melee with ${a === 'Q' ? 'the Q and E buttons' : 'the left and right bumpers'}.`);
key('You can melee with * and * buttons', 'You can melee with your left and right punch buttons.');
key('You can melee with the RB button', 'You can melee with the right bumper.'); key('You can melee with the * button', 'You can melee with your punch button.');
const turbine = k => `Turbine is on. That is the ${k} button. Do not hold it past the red. The tape is structural.`;
add('fuse', turbine('Shift'), turbine('shift')); add('fuse', turbine('*'), turbine('jet'));

const lines = [...out.values()];
if (process.argv.includes('--check')) {
  const have = new Set(Object.keys(JSON.parse(read('sound/voice/lines.js').replace(/^[^{]*/, '').replace(/;\s*$/, ''))));
  const missing = lines.filter(l => !have.has(l.who + '|' + l.text)), stale = [...have].filter(k => !out.has(k));
  for (const l of missing) console.log('NOT RECORDED  ' + l.who + ': ' + l.text);
  for (const k of stale) console.log('NOT USED      ' + k);
  console.log(`${lines.length} lines, ${missing.length} not recorded, ${stale.length} recordings not used`);
  process.exitCode = missing.length ? 1 : 0;
} else console.log(JSON.stringify(lines, null, 1));
