import pkg from '/opt/node-tools/node_modules/playwright/index.js';
const { chromium } = pkg;
const B = 'http://localhost:5056';
const DIR = '/tmp/claude-0/s/307798307894/scratchpad';
const nav = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
for (const [w, h, n] of [[390, 844, 'telefono'], [360, 740, 'telefono-chico'], [768, 1024, 'tableta'], [1200, 900, 'escritorio']]) {
  const ctx = await nav.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const out = {};
  for (const [u, etq] of [['/', 'portada'], ['/c/laptops', 'categoria']]) {
    await page.goto(B + u, { waitUntil: 'networkidle' });
    await page.waitForSelector('.card', { timeout: 10000 });
    out[etq] = await page.evaluate(() => {
      const t = document.querySelector('.brand .tagline');
      const h1 = document.querySelector('h1.brand-name');
      const hero = document.querySelector('header.hero');
      const docW = document.documentElement.clientWidth;
      const r = t && t.getBoundingClientRect();
      return {
        h1: h1 && h1.textContent,
        renglon: t ? t.textContent : null,
        visible: !!(r && r.width > 0 && r.height > 0),
        cortado: t ? t.scrollWidth > t.clientWidth + 1 : false,
        altoCabecera: hero ? Math.round(hero.getBoundingClientRect().height) : 0,
        desbordaPagina: document.documentElement.scrollWidth > docW + 1,
      };
    });
  }
  // Y lo mismo sin JavaScript, que es lo que sirve el servidor
  const ctx2 = await nav.newContext({ viewport: { width: w, height: h }, javaScriptEnabled: false, serviceWorkers: 'block' });
  const p2 = await ctx2.newPage();
  await p2.goto(`${B}/c/laptops`, { waitUntil: 'load' });
  out.sinJs = await p2.evaluate(() => {
    const t = document.querySelector('.brand .tagline');
    const r = t && t.getBoundingClientRect();
    return { renglon: t ? t.textContent : null, visible: !!(r && r.width > 0 && r.height > 0) };
  });
  if (n === 'telefono') await p2.screenshot({ path: `${DIR}/nombre-sinjs-telefono.png` });
  await page.goto(`${B}/c/laptops`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.card');
  if (n === 'telefono') await page.screenshot({ path: `${DIR}/nombre-telefono.png` });
  console.log(n, JSON.stringify(out));
  await ctx.close(); await ctx2.close();
}
await nav.close();
