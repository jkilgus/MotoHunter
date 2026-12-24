// MOTO HUNTER - diagnostics, part 1: the problem list (loaded before the game, so nothing that goes wrong while loading is missed)
/* ============================================================================
   Collects everything that goes wrong: script errors, files that didn't load, and errors or warnings that three.js and the browser
   print to the console (shader errors come out there). The same problem seen again is counted, not listed twice.

     DIAG.problem(kind, text, extra)    add one yourself, from anywhere in the game
     DIAG.problems                      the list: { kind, text, extra, count, first, last, where }, times in seconds since the page opened

   Part 2 (diagnostics.js) does the rest: timing, checks, the controller test, reports and the benchmark.
   ========================================================================== */
window.DIAG = (() => {
  const KEEP = 60, STORE = 'dirtbike.diag.problems';
  const D = { problems: [], where: () => 'loading', onProblem: null, earlier: [] };
  try { D.earlier = JSON.parse(localStorage.getItem(STORE) || '[]') || []; localStorage.removeItem(STORE); } catch (e) {}      // what went wrong last time (a crash or a reload would lose it otherwise)
  const secs = () => Math.round(performance.now() / 100) / 10;
  let busy = false;                                        // (a problem while noting a problem must not go round in circles)
  D.problem = (kind, text, extra) => {
    if (busy) return;
    busy = true;
    try {
      text = String(text).slice(0, 600);
      let p = D.problems.find(q => q.kind === kind && q.text === text);
      if (p) { p.count++; p.last = secs(); }
      else if (D.problems.length < KEEP) {
        let where = ''; try { where = D.where(); } catch (e) {}
        p = { kind, text, extra: extra ? String(extra).slice(0, 900) : '', count: 1, first: secs(), last: secs(), where };
        D.problems.push(p);
        try { localStorage.setItem(STORE, JSON.stringify(D.problems.slice(-20))); } catch (e) {}
      }
      if (p && D.onProblem) D.onProblem(p);
    } catch (e) {}
    busy = false;
  };
  const short = url => String(url || '').split('?')[0].split('/').slice(-2).join('/');
  window.addEventListener('error', e => {
    const t = e.target;
    if (t && t !== window && t.tagName) D.problem('file', t.tagName.toLowerCase() + ' did not load: ' + short(t.src || t.href));
    else D.problem('error', (e.message || 'error') + ' @ ' + short(e.filename) + ':' + (e.lineno || '?'), e.error && e.error.stack);
  }, true);
  window.addEventListener('unhandledrejection', e => { const r = e.reason; D.problem('error', 'Promise: ' + (r && r.message || r), r && r.stack); });
  for (const level of ['error', 'warn']) {
    const real = console[level];
    console[level] = function (...a) { D.problem(level === 'warn' ? 'warning' : 'console', a.map(x => x && x.message || String(x)).join(' ')); return real.apply(console, a); };
  }
  // A benchmark run (from its button, or ?benchmark=1) needs the same dice every time, and the campaign keeps its own copy of Math.random as it loads
  D.autoBench = /[?&]benchmark/.test(location.search);
  try { const b = sessionStorage.getItem('mh.bench'); if (b) { sessionStorage.removeItem('mh.bench'); D.autoBench = true; if (b !== '1') D.benchOnly = b; } } catch (e) {}      // (benchOnly: which part of it to run)
  if (D.autoBench) {
    let seed = 7;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    D.seed = n => { seed = n; };
  }
  return D;
})();
