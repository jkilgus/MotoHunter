(async () => {
  const shots = {}, log = [];
  const which = [1,2,3,4,5,6,7,8,9];
  for (const i of which) {
    bot.setup({ mission: i, god: true }); bot.step(144 * 3);
    shots['m' + (i + 1)] = bot.shot({ labels: true, w: 960, h: 540 });
  }
  return { shots, log: 'ok' };
})()
