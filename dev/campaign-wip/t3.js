(() => { const S = findSummit(); const out = [];
 for (const d of [0,50,100,150,200,300,400,600,900,1500]) { const x = S.x + Math.sin(S.yaw)*d, z = S.z + Math.cos(S.yaw)*d; out.push(d + ':' + bigHillsWithWarehouse(x,z).toFixed(0)); }
 return JSON.stringify(S) + ' ' + out.join(' '); })()
