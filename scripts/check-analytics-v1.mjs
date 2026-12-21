// Run after npm run build: node scripts/check-analytics-v1.mjs
// Every origin below is simulated. No HTTP request reaches a site or a real GA property.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import puppeteer from 'puppeteer';

const dist = resolve(process.env.ATLAS_TEST_DIST || 'dist');
const host = 'https://islamicatlas.org';
const stream = 'G-GKF44QEQHR';
const loader = 'https://www.googletagmanager.com/gtag/js?id=' + stream;
const choice = 'atlas-analytics-v1';
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const browser = await puppeteer.launch({ headless: true,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'] });
const errors = [];

async function fixture({ origin = host, path = '/', granted, signal, mobile, returning } = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.setViewport(mobile
    ? { width: 390, height: 844, isMobile: true, hasTouch: true }
    : { width: 1440, height: 960 });
  const requests = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on('request', async r => {
    const u = new URL(r.url());
    if (['data:', 'blob:'].includes(u.protocol)) return r.continue();
    if (u.origin !== origin) {
      if (/google(tagmanager|-analytics)|analytics\.google/.test(u.hostname)) requests.push(r.url());
      if (u.href === loader) return r.respond({ contentType: types['.js'], body: '/* offline stub */' });
      return r.abort();
    }
    const file = resolve(dist, '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(dist + sep)) return r.abort();
    const body = await readFile(file).catch(() => null);
    if (!body) return r.respond({ status: 404 });
    return r.respond({ contentType: types[extname(file)] || 'application/octet-stream', body });
  });
  await page.evaluateOnNewDocument((key, grant, privacy, visited) => {
    delete Navigator.prototype.serviceWorker;
    localStorage.setItem('atlas-onboarded', '1');
    if (visited) localStorage.setItem('atlas-visited', '1');
    if (grant) localStorage.setItem(key, 'granted');
    if (privacy) Object.defineProperty(navigator, privacy, { value: privacy === 'doNotTrack' ? '1' : true });
  }, choice, granted, signal, returning);
  const visible = selector => page.waitForSelector(selector, { visible: true });
  const commands = () => page.evaluate(() => (window.dataLayer || []).map(x => Array.from(x)));
  const events = async name => (await commands()).filter(([cmd, type]) => cmd === 'event' && type === name)
    .map(([, , data]) => data);
  const checkOff = async () => {
    assert.deepEqual(requests, [], origin + ' ' + (signal || path));
    assert.deepEqual(await commands(), []);
    assert.equal(await page.$('script[src*="googletagmanager"]'), null);
  };
  await page.goto(origin + path);
  await visible(path.endsWith('#admin') ? '.admin-login-wrap' : returning ? '.search-input' : '.landing-explore');
  return { page, visible, commands, requests, events, checkOff, close: () => context.close() };
}

async function visibleChoice(page) {
  const failures = await page.evaluate(() => {
    const misses = [];
    for (const value of ['granted', 'denied']) {
      const button = document.querySelector('.analytics-choice--notice [data-consent=' + value + ']');
      if (!button) { misses.push('missing ' + value); continue; }
      const b = button.getBoundingClientRect();
      if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight ||
          !button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) misses.push(value);
    }
    if (document.documentElement.scrollWidth > innerWidth) misses.push('overflow');
    return misses;
  });
  assert.deepEqual(failures, [], JSON.stringify(page.viewport()));
}

try {
  for (const options of [
    { origin: 'http://localhost:3000' }, { origin: 'https://nuratlas.org' },
    { origin: 'https://www.islamicatlas.org' }, { origin: host + ':8443' },
    { origin: 'https://islamicatlas.vercel.app' },
    { signal: 'globalPrivacyControl' }, { signal: 'doNotTrack' }, { path: '/#admin' },
  ]) {
    const test = await fixture({ ...options, granted: true });
    await test.checkOff();
    assert.equal(await test.page.$('.analytics-choice--notice'), null);
    await test.close();
  }
  console.log('OK noncanonical origins, privacy signals and admin even with stored consent');

  {
    const { page, visible, checkOff, close } = await fixture({ mobile: true });
    for (const [width, height] of [[320, 568], [844, 390], [390, 844]]) {
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      await visibleChoice(page);
    }
    await page.tap('.landing-explore');
    await visible('.search-input');
    await visibleChoice(page);
    await checkOff();
    await page.tap('[data-consent=denied]');
    await page.waitForSelector('.analytics-choice--notice', { hidden: true });
    await page.reload();
    await visible('.search-input');
    assert.equal(await page.$('.analytics-choice--notice'), null);
    await checkOff();
    await close();
    console.log('OK mobile portrait and landscape, pending consent, persisted rejection');
  }
  {
    const { page, visible, requests, commands, events, checkOff, close } =
      await fixture({ path: '/?q=private@example.test&s=private&query=private&search=private&keyword=private&keep=1' });
    await visibleChoice(page);
    await checkOff();
    await page.click('[data-consent=granted]');
    await page.waitForSelector('script[src*="googletagmanager"]');
    assert.equal(new URL(page.url()).search, '?keep=1');
    await page.click('.landing-explore');
    await visible('.search-input');
    await page.type('.search-input', 'Bursa');
    await visible('.search-result');
    await page.click('.search-result');
    assert.equal((await events('atlas_search_select')).length, 1);
    await page.click('.lang-dropdown-trigger');
    await visible('.lang-dropdown-option:nth-child(2)');
    await page.$eval('.lang-dropdown-option:nth-child(2)', el => el.click());
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.deepEqual((await events('atlas_language_change')).map(e => e.atlas_detail), ['en']);
    await page.click('.header-nav-grouped > .tab:nth-child(2)');
    await page.waitForSelector('.header-nav-grouped > .tab:nth-child(2).active');
    await page.click('.header-nav-grouped > .tab:nth-child(2)');
    await page.evaluate(() => { location.hash = '#alam?search=Khaldun'; });
    await visible('.alam-list-item');
    await page.click('.alam-list-item');
    await page.waitForFunction(() => window.dataLayer.some(x => x[1] === 'atlas_card_open'));
    assert((await events('atlas_card_open')).some(e => e.atlas_section === 'alam' && e.atlas_detail === 'biography'));
    assert.deepEqual(requests, [loader]);
    assert.deepEqual((await events('page_view')).map(e => e.atlas_section), ['landing', 'map', 'dashboard', 'alam']);
    const log = await commands();
    assert.doesNotMatch(JSON.stringify(log), /private|example\.test|Bursa|Khald[uū]n|search=|\?q=/i);
    for (const [cmd, name, args] of log) {
      if (cmd === 'config') {
        assert.equal(name, stream);
        assert.equal(args.send_page_view, false);
      }
      if (cmd === 'event') {
        assert.equal(args.send_to, stream);
        assert.equal(new URL(args.page_location).origin, host);
      }
    }
    await page.evaluate(() => {
      document.cookie = '_ga=sample; path=/; secure';
      document.cookie = '_ga_GKF44QEQHR=sample; domain=islamicatlas.org; path=/; secure';
    });
    assert.match(await page.evaluate(() => document.cookie), /_ga=/);
    await page.click('.about-btn');
    await visible('dialog[open] [data-consent=denied]');
    await page.click('dialog[open] [data-consent=denied]');
    await page.waitForFunction(key => window[key] === true, {}, 'ga-disable-' + stream);
    assert.doesNotMatch(await page.evaluate(() => document.cookie), /_ga/);
    const count = (await events('page_view')).length;
    await page.keyboard.press('Escape');
    await page.click('.header-nav-grouped > .tab:first-child');
    await visible('.map-canvas');
    assert.equal((await events('page_view')).length, count);
    await page.reload();
    await visible('.search-input');
    assert.deepEqual(await commands(), []);
    assert.deepEqual(requests, [loader]);
    await close();
    console.log('OK single loader, SPA page counts, language, search and card events, redaction, withdrawal');
  }
  {
    const { page, events, requests, close } =
      await fixture({ path: '/#map?search=private', granted: true, returning: true });
    assert.equal(await page.$('.analytics-choice--notice'), null);
    assert.deepEqual(requests, [loader]);
    assert.deepEqual((await events('page_view')).map(e => e.page_location), [host + '/#map']);
    await close();
    console.log('OK returning visitor with consent, redacted deep link');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
