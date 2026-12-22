// usage: node run.js script.js prefix  -- script returns {log, shots:{name:dataurl}}
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => {
  const scr = process.argv[2], pre = process.argv[3] || '/tmp/r';
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', e => errs.push('PAGEERR ' + e.message + ' ' + (e.stack||'').split('\n').slice(1,3).join(' '))); p.on('console', m => { if (m.type() === 'error') errs.push('err: ' + m.text()); });
  await p.route('**/three.min.js', r => r.fulfill({ path: '/tmp/vend/package/build/three.min.js', contentType: 'text/javascript' }));
  await p.route('http://game/**', r => { const f = path.join('/home/user/motohunter', decodeURIComponent(new URL(r.request().url()).pathname)); if (fs.existsSync(f) && fs.statSync(f).isFile()) r.fulfill({ path: f }); else r.fulfill({ status: 404, body: '' }); });
  await p.goto('http://game/index.html?bot=1'); await p.waitForTimeout(2000);
  p.setDefaultTimeout(600000);
  const res = await p.evaluate(fs.readFileSync(scr, 'utf8'));
  if (res && res.shots) for (const k in res.shots) fs.writeFileSync(pre + '_' + k + '.png', Buffer.from(res.shots[k].split(',')[1], 'base64'));
  if (res && res.page) await p.screenshot({ path: pre + '_page.png' });
  console.log(res && res.log ? res.log : JSON.stringify(res).slice(0, 3000));
  console.log(errs.slice(0, 15).join('\n'));
  await b.close();
})();
