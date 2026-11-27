const { chromium } = require('/home/milgraph/Projects/forge/node_modules/playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('file://' + process.cwd() + '/vision.html');
  await p.waitForTimeout(1200);
  const r = await p.evaluate(() => ({ hs: document.documentElement.scrollWidth > innerWidth, tiny: [...document.querySelectorAll('body *')].filter(e => e.children.length === 0 && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 11).length, dots: (document.body.innerText.match(/·/g) || []).length }));
  console.log(JSON.stringify(r));
  for (const id of ['understand', 'whyno', 'org', 'arch', 'phone', 'flows', 'road']) {
    await p.locator('#' + id).screenshot({ path: `shots/${id}.png` });
  }
  const frames = p.locator('#desk .frame');
  const names = ['hq', 'chief', 'release', 'live', 'company'];
  for (let i = 0; i < names.length; i++) await frames.nth(i).screenshot({ path: `shots/desk-${names[i]}.png` });
  await b.close();
})();
