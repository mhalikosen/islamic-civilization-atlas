// Run after npm run build. Serve only the local production bundle, never the public site.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';
import puppeteer from 'puppeteer';

const server = await preview({
  configFile: false,
  build: { outDir: process.env.ATLAS_TEST_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 43271, open: false },
});
const url = server.resolvedUrls.local[0];
const errors = [];
let browser;
try {
  browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on('request', r => r.url().startsWith(url) || /^(data|blob):/.test(r.url()) ? r.continue() : r.abort());
  page.on('pageerror', e => errors.push([page.url(), e.stack]));
  const visible = selector => page.waitForSelector(selector, { visible: true });
  const go = async (tab, selector) => {
    await page.goto(url + '#' + tab);
    await visible(selector);
  };
  const text = selector => page.$eval(selector, e => e.innerText);
  const setInput = (selector, value) => page.$eval(selector, (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  const clickText = async (sel, label) => {
    const found = await page.$$eval(sel, (els, s) => {
      const el = els.find(x => x.textContent.includes(s));
      el?.click();
      return !!el;
    }, label);
    assert(found, label);
  };
  async function checkMap() {
    await visible('.atlas-map-warning:not([hidden])');
    await visible('.leaflet-control-attribution a[href*="openstreetmap.org/copyright"]');
    assert(await page.$('img.leaflet-tile[src^="https://tile.openstreetmap.org/"]'));
  }
  await page.setViewport({ width: 390, height: 844, hasTouch: true });
  await page.goto(url);
  await visible('.landing-explore');
  await wait(450);
  await page.tap('.landing-explore');
  await visible('.onboarding-skip');
  await wait(550);
  await page.tap('.onboarding-skip');
  await checkMap();
  await page.waitForSelector('.onboarding-overlay', {hidden: true});
  await wait(1200);
  await page.click('.btb-more');
  await visible('.btb-more-action');
  await clickText('.btb-more-action', 'Hakkında');
  await visible('dialog[open] .about-close');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.classList.contains('btb-more'));
  await page.click('.search-input');
  await page.keyboard.type('Bursa');
  await visible('.search-dropdown');
  await setInput('.search-input', '');
  await page.keyboard.press('Escape');
  for (const [width, height] of [[390,844], [844,390], [1024,768], [1366,768], [1440,960]]) {
    await page.setViewport({ width, height, hasTouch: true });
    await wait(400);
    const fails = await page.evaluate(() => {
      const selectors = ['.tour-trigger', '.migration-toggle', '.tbar-year-input', '.tbar-play',
        '.tbar-range', '.search-input', '.leaflet-control-attribution a',
        innerWidth <= 768 ? '.btb-more' : '.lang-dropdown-trigger'];
      const misses = selectors.filter(s => {
        const e = document.querySelector(s);
        if (!e) return true;
        const b = e.getBoundingClientRect();
        return !e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      });
      if (document.documentElement.scrollWidth > innerWidth) misses.push('overflow');
      return misses;
    });
    assert.deepEqual(fails, [], width + 'px ' + fails.join(', '));
  }
  await setInput('.tbar-year-input', '1453');
  await page.focus('.tbar-range');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('.tbar-range').value === '1454');
  await page.click('.tbar-play');
  await page.waitForFunction(() => Number(document.querySelector('.tbar-range').value) > 1454);
  await page.click('.tbar-play');
  assert.equal(await page.$eval('.tbar-play', e => e.getAttribute('aria-pressed')), 'false');
  for (const [name, lang, dir] of [['العربية','ar','rtl'], ['English','en','ltr'], ['Türkçe','tr','ltr']]) {
    await page.click('.lang-dropdown-trigger');
    await wait(250);
    await visible('.lang-dropdown-option');
    await clickText('.lang-dropdown-option', name);
    await page.waitForFunction((l,d) => document.documentElement.lang === l && document.documentElement.dir === d, {}, lang, dir);
    await wait(220);
  }
  console.log('OK navigation, mobile dialog, search, year controls, language and map fallback');
  await go('alam', '.alam-list-item');
  assert.equal(await page.$eval('.alam-stat strong', el => Number(el.textContent.replace(/\D/g, ''))), 13940);
  await go('khitat', '.khitat-filter-count');
  assert.match(await text('.khitat-filter-count'), /801/);
  const ranges = await page.$$('.khitat-filters input[type=range]');
  if (!ranges.length || !await ranges[0].isVisible()) await page.click('.khitat-filters-toggle');
  const filter = '.khitat-filters input[type=range]';
  for (const [idx, el] of (await page.$$(filter)).entries()) {
    await el.focus();
    await page.keyboard.press('End');
    for (let i = 0; i < (idx === 0 ? 8 : 4); i++) await page.keyboard.press('ArrowLeft');
  }
  assert.deepEqual(await page.$$eval(filter, es => es.map(e => e.value)), ['700','800']);
  assert.match(await text('.khitat-filter-count'), /128/);
  await go('yaqut', '.yaqut-search-input');
  await setInput('.yaqut-search-input', 'Akrîtuş');
  await page.waitForFunction(() => document.querySelector('.yaqut-list-item')?.innerText.includes('Akrîtuş'));
  await page.click('.yaqut-list-item');
  await visible('.yaqut-section-toggle');
  await page.waitForFunction(() => document.querySelector('.yaqut-event-item') || document.body.innerText.includes('Tarihî Olaylar'));
  if (!await page.$('.yaqut-event-item')) await clickText('.yaqut-section-toggle', 'Tarihî Olaylar');
  await visible('.yaqut-event-item');
  assert.equal(await page.$$eval('.yaqut-event-item', els => els.filter(e => e.innerText.length > 20).length), 5);
  console.log('OK Hıtat 128/801 and five Yâkût event descriptions');
  await go('science', '.sci-search');
  await checkMap();
  assert.match(await text('.sci-source'), /156\/182/);
  for (const [label, count] of [['Klasik sonrası',4], ['Osmanlı dönemi',2], ['Altın Çağ',1]]) {
    await clickText('.sci-period', label);
    await page.waitForFunction(n => +document.querySelector('.sci-stat strong').textContent === n, {}, count);
    await clickText('.sci-period', label);
  }
  await page.goto(url + '#science?period=post_classical');
  await page.waitForFunction(() => document.querySelector('.sci-stat strong').textContent === '4');
  await clickText('.sci-period', 'Klasik sonrası');
  await page.waitForFunction(() => location.hash === '#science');
  await setInput('.sci-search', 'zzzzzz');
  await page.waitForFunction(() => document.querySelector('.sci-stat strong').textContent === '0');
  assert.deepEqual(await page.$$eval('.sci-stat strong', a => a.map(x => x.textContent)), ['0','0','0']);
  await setInput('.sci-search','Cündişâpûr');
  await visible('.sci-result-card');
  await clickText('.sci-result-card', 'Cündişâpûr');
  await visible('.sl-popup__inst-meta');
  const institution = await text('.sl-popup__inst-meta');
  assert.match(institution, /271 MS/);
  assert.doesNotMatch(institution, /[-−]362/);
  console.log('OK Science source counts, periods, empty search and dates');
  await go('salibiyyat', '.sal-slider-input');
  await checkMap();
  await page.focus('.sal-slider-input');
  await page.keyboard.press('ArrowRight');
  assert.match(await text('.sal-slider-label'), /1192/);
  await clickText('.sal-tab-btn', 'Zaman');
  await visible('.sal-distbar');
  assert.match(await text('.sal-subtab-desc'), /1096–1438.*754.*36/);
  const sources = '.sal-timeline-filter-group:first-child button';
  assert.equal(await page.$$eval(sources, els => els.filter(x => x.innerText.trim()).length), 7);
  assert.equal(await page.$$eval('.sal-distbar__bar', els => els.filter(e => e.getBoundingClientRect().height > 0).length), 35);
  await clickText(sources, 'İbn el-Esîr');
  await page.waitForFunction(() => document.querySelector('.sal-subtab-desc').textContent.includes('158'));
  assert.equal(await page.$$eval('.sal-distbar__cnt', els => els.reduce((s,e) => s + Number(e.innerText), 0)), 158);
  // Closing a zooming Leaflet map must also cancel its deferred zoom end.
  await go('map', '.map-canvas .leaflet-control-zoom-in');
  await page.click('.map-canvas .leaflet-control-zoom-in');
  await wait(65);
  await go('khitat', '.khitat-filter-count');
  await wait(320);
  assert.deepEqual(errors, []);
  console.log('OK Salibiyyât borders, dated events, 6 sources, 35 bars and filtered totals');
} finally {
  await browser?.close();
  server.httpServer.close();
}
