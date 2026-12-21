import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FILTER_KEYS, LAYER_KEYS } from '../config/layers';

const STREAM = 'G-GKF44QEQHR';
const HOST = 'https://islamicatlas.org';
const CHOICE = 'atlas-analytics-v1';
const DISABLED = 'ga-disable-' + STREAM;
const pages = {
  landing: 'Giriş', map: 'Harita', dashboard: 'Pano', timeline: 'Zaman çizelgesi',
  links: 'Nedensellik', scholars: 'Âlimler', battles: 'Savaşlar', alam: 'el-A‘lâm',
  yaqut: 'Yâkût', dia: 'DİA', ei1: 'EI-1', darpislam: 'Darphaneler',
  rihla: 'Rihle', khitat: 'Hıtat', lestrange: 'Le Strange', salibiyyat: 'Salibiyyât',
  cityatlas: 'Şehir Atlası', evliya: 'Evliyâ', science: 'Bilim Atlası', muqaddasi: 'Makdisî',
};
const locales = ['tr', 'en', 'ar'];
const entities = ['dynasty', 'battle', 'event', 'scholar', 'monument', 'city', 'ruler', 'madrasa', 'alam'];
const tours = ['silk-road', 'mongol-storm', 'golden-age', 'ottoman-rise', 'architecture',
  'andalusia-golden', 'mongol-storm-extended', 'india-islam', 'africa-islam', 'science-philosophy'];

// Only fixed categories can leave the browser. Never forward an input, ID, URL or dataset object.
const allowed = {
  atlas_search_select: entities,
  atlas_random_select: entities,
  atlas_card_open: [...entities, 'biography', 'place', 'article', 'stop', 'mint',
    'building', 'institution', 'route', 'castle', 'record'],
  atlas_tour_start: tours, atlas_tour_complete: tours,
  atlas_language_change: locales,
  atlas_layer_change: [...LAYER_KEYS, 'all'],
  atlas_filter_change: [...FILTER_KEYS, 'reset'],
  atlas_year_change: ['slider', 'step', 'entry'],
  atlas_timeline: ['play', 'pause'],
  atlas_explore: ['landing'],
};

function eligible() {
  return import.meta.env.PROD && window.location.origin === HOST &&
    window.navigator.globalPrivacyControl !== true && window.navigator.doNotTrack !== '1';
}
function preference() {
  try {
    const value = localStorage.getItem(CHOICE);
    return ['granted', 'denied'].includes(value) ? value : null;
  } catch { return null; }
}
function referrerOrigin() {
  try {
    const u = new URL(document.referrer);
    return ['https:', 'http:'].includes(u.protocol) ? u.origin + '/' : '';
  } catch { return ''; }
}
// Enhanced measurement reads site-search parameters from location independently
// of page_location. Atlas routes and their own search state live in the hash.
function omitSearchTerms() {
  const url = new URL(window.location.href);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(q|s|search|query|keyword)$/i.test(key)) url.searchParams.delete(key);
  }
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
}
function eraseCookies() {
  // Clear this property's first-party identifiers, including pre-upgrade domain cookies.
  for (const name of ['_ga', '_ga_' + STREAM.slice(2)]) {
    for (const domain of ['', '; Domain=islamicatlas.org']) {
      document.cookie = name + '=; Max-Age=0; Path=/; Secure; SameSite=Lax' + domain;
    }
  }
}
let initialized = false;
let lastPage;
let context;
function gtag() { window.dataLayer.push(arguments); }

function stop(forget) {
  context = undefined;
  lastPage = undefined;
  if (initialized) window[DISABLED] = true;
  if (forget && eligible()) {
    try { eraseCookies(); } catch { /* storage may be disabled */ }
  }
}
function showPage(section, lang) {
  if (!eligible() || !Object.hasOwn(pages, section) || !locales.includes(lang)) {
    stop(false);
    return;
  }
  const changed = lastPage !== section;
  const previous = context;
  const params = {
    page_location: HOST + '/' + (section === 'landing' ? '' : '#' + section),
    page_title: 'Islamic Atlas · ' + pages[section],
    page_referrer: changed ? (previous?.page_location || referrerOrigin()) : previous.page_referrer,
    atlas_section: section, atlas_language: lang,
  };
  window[DISABLED] = false;
  if (!initialized) {
    omitSearchTerms();
    window.dataLayer = window.dataLayer || [];
    gtag('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied',
      ad_personalization: 'denied', ad_user_data: 'denied',
    });
    gtag('js', new Date());
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'origin';
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + STREAM;
    document.head.appendChild(script);
    initialized = true;
  }
  context = params;
  lastPage = section;
  gtag('config', STREAM, {
    ...params, send_page_view: false, allow_google_signals: false,
    allow_ad_personalization_signals: false, cookie_domain: 'none',
    cookie_expires: 60 * 60 * 24 * 180,
  });
  if (changed) gtag('event', 'page_view', { ...params, send_to: STREAM });
  if (previous && previous.atlas_language !== lang) measure('atlas_language_change', lang);
}

export function measure(event, detail) {
  if (!context || window[DISABLED] || !eligible() || !Object.hasOwn(allowed, event)
      || !allowed[event].includes(detail)) return;
  try {
    gtag('event', event, { ...context, send_to: STREAM, atlas_detail: detail });
  } catch { /* Third-party blocking must never block the atlas. */ }
}

export function useAtlasAnalytics(section, lang) {
  const [value, setValue] = useState(preference);
  useEffect(() => {
    const sync = e => {
      if (e.key === CHOICE || e.key === null) setValue(preference());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useLayoutEffect(() => {
    if (value !== 'granted' || !eligible()) {
      stop(value === 'denied');
      return;
    }
    try { showPage(section, lang); } catch { stop(false); }
  }, [section, lang, value]);
  function onChoice(next) {
    if (next !== 'granted' && next !== 'denied') return;
    if (next === 'denied') stop(true);
    try { localStorage.setItem(CHOICE, next); } catch { /* session-only choice */ }
    setValue(next);
  }
  return eligible() ? { lang, value, onChoice } : null;
}

// The selected value is used only for local change detection, never as event data.
export function useCardOpen(selection, category) {
  const prev = useRef(null);
  useEffect(() => {
    if (selection != null && selection !== prev.current) measure('atlas_card_open', category);
    prev.current = selection;
  }, [selection, category]);
}
