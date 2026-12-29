import L from 'leaflet';
import { MAP_CONFIG } from './layers';

// Interactive use only. Respect the browser HTTP cache and OSM attribution.
// https://operations.osmfoundation.org/policies/tiles/
export function addBasemap(map, maxZoom = 18) {
  const credits = map.attributionControl || L.control.attribution().addTo(map);
  credits.setPrefix(false);
  const tiles = L.tileLayer(MAP_CONFIG.tileUrl, {
    maxZoom,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
    className: 'atlas-basemap',
    updateWhenIdle: true,
    referrerPolicy: 'strict-origin-when-cross-origin',
  });

  // Report only failures on the current map, including offline use.
  const failed = new Set();
  const status = L.DomUtil.create('div', 'atlas-map-warning', map.getContainer());
  status.setAttribute('role', 'status');
  status.hidden = true;
  const updateStatus = () => {
    status.hidden = failed.size === 0;
    status.textContent = status.hidden ? '' : ({
      tr: 'Harita zemini yüklenemedi. İnternet bağlantınızı kontrol edin.',
      en: 'The basemap could not load. Check your internet connection.',
      ar: 'تعذّر تحميل خريطة الأساس. تحقّق من اتصالك بالإنترنت.',
    }[document.documentElement.lang] || 'Basemap unavailable');
  };
  tiles.on('tileerror', ({ tile }) => { failed.add(tile); updateStatus(); });
  tiles.on('tileunload tileload', ({ tile }) => { if (failed.delete(tile)) updateStatus(); });
  const language = new MutationObserver(updateStatus);
  language.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const size = new ResizeObserver(() => map.invalidateSize({ pan: false }));
  size.observe(map.getContainer());
  map.once('unload', () => {
    // Leaflet 1.9 schedules a 250 ms zoom-end callback that remove() does
    // not cancel. Once unloaded there is no map pane left for it to move.
    if (map._animatingZoom) map._animatingZoom = false;
    language.disconnect();
    size.disconnect();
    status.remove();
  });
  return tiles.addTo(map);
}
