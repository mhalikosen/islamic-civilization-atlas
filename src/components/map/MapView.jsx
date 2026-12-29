import { measure } from '../../hooks/useAtlasAnalytics';
import { addBasemap } from '../../config/basemap';
import { useState, useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import { MAP_CONFIG, LAYER_KEYS } from '../../config/layers';
import { eraName } from '../../config/eras';
import { useAnalyticsMap, useFilterUniques } from '../../hooks/useEntityLookup';
import { useCausalIndex } from '../../hooks/useCausalLinks';
import { useLayers, useMapFilters, useYearRange } from '../../hooks/useFilters';
import FilterPanel from './FilterPanel';
import { renderLayers } from './LayerManager';
import TourMode from '../shared/TourMode';
import MapLegend from '../shared/MapLegend';
import YearInfoPanel from './YearInfoPanel';
import HeatmapLayer from './HeatmapLayer';
import YearExplorer from './YearExplorer';
import ScholarMigrationMap from './ScholarMigrationMap';
import BottomSheet from '../shared/BottomSheet';
import DB from '../../data/db.json';

/* Map from singular entity type → db.json collection key */
const ENTITY_COLLECTION = {
  dynasty: 'dynasties', battle: 'battles', scholar: 'scholars',
  monument: 'monuments', city: 'cities', waqf: 'waqfs',
  event: 'events', ruler: 'rulers', madrasa: 'madrasas',
};

export default function MapView({ lang, t, sidebarOpen, mapRef, onPopupOpen, onTourComplete, onCloseSidebar, entityRoute, onEntityRouteConsumed }) {
  const mapEl = useRef(null);
  const yearSlider = useRef(null);
  const mapObj = useRef(null);
  const lgRef = useRef({});
  const [year, setYear] = useState(750);
  const [playing, setPlaying] = useState(false);
  const [yearDraft, setYearDraft] = useState(null);
  const [activeCount, setActiveCount] = useState(0);
  const [tourActive, setTourActive] = useState(false);
  const [heatmapVisible, setHeatmapVisible] = useState(false);
  const [yearExplorerOpen, setYearExplorerOpen] = useState(false);
  const [migrationVisible, setMigrationVisible] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [mapReady, setMapReady] = useState(false);

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;

  const { layers, toggleLayer, soloLayer, showAllLayers, isSolo } = useLayers();
  const { filters, setFilter, resetFilters } = useMapFilters();
  const { yearRange, setMin, setMax, resetRange } = useYearRange();
  const analyticsMap = useAnalyticsMap();
  const causalIdx = useCausalIndex();
  const uniques = useFilterUniques();

  /* Tour navigation callback — ref-based for guaranteed fresh mapObj */
  const handleTourNavigate = useCallback(({ lat, lon, zoom, year: yr }) => {
    const map = mapObj.current;
    if (map) {
      try {
        map.flyTo([lat, lon], zoom || 6, { duration: 1.5 });
      } catch (e) {
        // fallback if flyTo fails
        try { map.setView([lat, lon], zoom || 6); } catch (_) {}
      }
    }
    if (yr) { setPlaying(false); setYear(yr); }
  }, []);

  /* ── Init Leaflet ── */
  useEffect(() => {
    if (mapObj.current) return;
    const map = L.map(mapEl.current, {
      center: MAP_CONFIG.center, zoom: MAP_CONFIG.zoom,
      minZoom: MAP_CONFIG.minZoom, maxZoom: MAP_CONFIG.maxZoom,
      zoomControl: false, attributionControl: false
    });
    L.control.zoom({ position: 'topright' }).addTo(map);

    addBasemap(map, 19);

    mapObj.current = map;
    if (mapRef) mapRef.current = map;
    LAYER_KEYS.forEach(k => { lgRef.current[k] = L.layerGroup().addTo(map); });
    setMapReady(true);

    /* ═══ Bug 6: Cancel TTS when any popup closes ═══ */
    map.on('popupclose', () => {
      try { window.speechSynthesis?.cancel(); } catch {}
    });

    // The consent notice and the mobile panel can change the available height.
    const resize = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }));
    resize.observe(mapEl.current);
    return () => { resize.disconnect(); map.remove(); mapObj.current = null; };
  }, []);

  /* ── Listen for layer solo events from SearchBar category chips (H3) ── */
  useEffect(() => {
    const handler = (e) => {
      const { layer } = e.detail || {};
      measure('atlas_layer_change', layer || 'all');
      if (layer) soloLayer(layer);
      else showAllLayers();
    };
    window.addEventListener('atlas:layersolo', handler);
    return () => window.removeEventListener('atlas:layersolo', handler);
  }, [soloLayer, showAllLayers]);

  /* ── Play ── */
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setYear(y => Math.min(1924, y + 2)), 80);
    return () => clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    if (year === 1924) setPlaying(false);
  }, [year]);

  // Native change fires at the end of a drag. React onChange fires on every input.
  useEffect(() => {
    const slider = yearSlider.current;
    const committed = () => measure('atlas_year_change', 'slider');
    slider.addEventListener('change', committed);
    return () => slider.removeEventListener('change', committed);
  }, []);

  const changeYear = next => {
    if (typeof next === 'function') measure('atlas_year_change', 'step');
    setPlaying(false);
    setYear(next);
  };

  /* ── Render layers ── */
  useEffect(() => {
    if (!mapObj.current) return;
    const cnt = renderLayers({
      lg: lgRef.current, layers, filters, year, yearRange, lang, t, analyticsMap, causalIdx, onPopupOpen
    });
    setActiveCount(cnt);
  }, [year, layers, filters, yearRange, lang, t, analyticsMap, causalIdx, onPopupOpen]);

  /* ── Entity deep link handler ── */
  useEffect(() => {
    if (!entityRoute || !mapObj.current) return;
    const { type, id } = entityRoute;

    // Year deep link → open YearExplorer
    if (type === 'year') {
      const yr = typeof id === 'number' ? id : parseInt(id, 10);
      if (!isNaN(yr) && yr >= 622 && yr <= 1924) {
        setPlaying(false);
        setYear(yr);
        setYearExplorerOpen(true);
      }
      onEntityRouteConsumed?.();
      return;
    }

    // Entity deep link → fly to entity location
    const colKey = ENTITY_COLLECTION[type];
    if (!colKey || !DB[colKey]) { onEntityRouteConsumed?.(); return; }
    const numId = typeof id === 'number' ? id : parseInt(id, 10);
    const entity = DB[colKey].find(e => e.id === numId);
    if (entity && entity.lat != null && entity.lon != null) {
      const map = mapObj.current;
      try { map.flyTo([entity.lat, entity.lon], 8, { duration: 1.5 }); } catch {}
      // Open a popup with entity name
      const name = entity.tr || entity.n || entity.en || `#${entity.id}`;
      setTimeout(() => {
        try {
          L.popup({ closeOnClick: true, autoPan: true })
            .setLatLng([entity.lat, entity.lon])
            .setContent(`<div style="font-size:14px;font-weight:600">${name}</div><div style="font-size:11px;color:#a89b8c">${type} #${numId}</div>`)
            .openOn(map);
        } catch {}
      }, 1600);
    }
    onEntityRouteConsumed?.();
  }, [entityRoute, onEntityRouteConsumed]);

  /* ── Effective year: midpoint when range active, else slider year ── */
  const FULL_RANGE_MIN = 622, FULL_RANGE_MAX = 1924;
  const rangeActive = yearRange && (yearRange[0] !== FULL_RANGE_MIN || yearRange[1] !== FULL_RANGE_MAX);
  const effectiveYear = rangeActive ? Math.round((yearRange[0] + yearRange[1]) / 2) : year;

  /* ── Shared FilterPanel props ── */
  const filterProps = {
    lang, t,
    layers, isSolo, filters,
    toggleLayer: key => { measure('atlas_layer_change', key); toggleLayer(key); },
    soloLayer: key => { measure('atlas_layer_change', key); soloLayer(key); },
    showAllLayers: () => { measure('atlas_layer_change', 'all'); showAllLayers(); },
    setFilter: (key, value) => { measure('atlas_filter_change', key); setFilter(key, value); },
    resetFilters: () => { measure('atlas_filter_change', 'reset'); resetFilters(); },
    uniques, activeCount, year: effectiveYear,
    yearRange, setMin, setMax, resetRange,
    rangeActive,
  };

  return (
    <div className="map-layout">
      {/* Desktop: sidebar filter panel */}
      {!isMobile && (
        <FilterPanel
          {...filterProps}
          sidebarOpen={sidebarOpen}
          onCloseMobile={onCloseSidebar}
        />
      )}

      {/* Mobile: FAB + BottomSheet filter */}
      {isMobile && (
        <>
          <button
            className="map-filter-fab"
            onClick={() => setFilterSheetOpen(true)}
            aria-label={{ tr: 'Filtreler', en: 'Filters', ar: 'المرشحات' }[lang]}
          >
            ☰
          </button>
          <BottomSheet
            open={filterSheetOpen}
            onClose={() => setFilterSheetOpen(false)}
            title={{ tr: 'Harita Kontrolleri', en: 'Map Controls', ar: 'أدوات التحكم' }[lang]}
            className="map-filter-sheet"
          >
            <FilterPanel
              {...filterProps}
              sidebarOpen={true}
              onCloseMobile={() => setFilterSheetOpen(false)}
              inBottomSheet
            />
          </BottomSheet>
        </>
      )}
      <div className="map-area">
        <div ref={mapEl} className="map-canvas" />

        <div className="atlas-map-tools">
          {/* Tour button */}
          <button className="tour-trigger" onClick={() => setTourActive(true)}
            aria-label={t.map.tourLabel}>
            🗺 {t.map.tours}
          </button>
          {/* ── Heatmap toggle ── */}
          <button
            className="heatmap-toggle" aria-pressed={heatmapVisible}
            onClick={() => setHeatmapVisible(p => !p)}
            style={{
              background: heatmapVisible ? 'rgba(201,168,76,0.25)' : 'rgba(18,18,24,0.85)',
              border: `1px solid ${heatmapVisible ? 'rgba(201,168,76,0.5)' : 'rgba(255,255,255,0.1)'}`,
              color: heatmapVisible ? '#c9a84c' : '#a89b8c',
              padding: '6px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
              backdropFilter: 'blur(6px)', transition: 'all 0.2s',
            }}
          >
            🔥 {lang === 'ar' ? 'خريطة الكثافة' : lang === 'en' ? 'Heatmap' : 'Yoğunluk'}
          </button>

          {/* ── Year Explorer trigger ── */}
          <button
            className="year-explorer-trigger"
            onClick={() => { setPlaying(false); setYearExplorerOpen(true); }}
            style={{
              background: 'rgba(18,18,24,0.85)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: '#a89b8c', padding: '6px 10px', borderRadius: 8,
              cursor: 'pointer', fontSize: 12,
              backdropFilter: 'blur(6px)', transition: 'all 0.2s',
            }}
          >
            📅 {lang === 'ar' ? 'ماذا حدث؟' : lang === 'en' ? 'This Year' : 'Bu Yıl'}
          </button>

          {/* ── Scholar Migration toggle ── */}
          <button
            className="migration-toggle" aria-pressed={migrationVisible}
            onClick={() => setMigrationVisible(p => !p)}
            style={{
              background: migrationVisible ? 'rgba(74,222,128,0.2)' : 'rgba(18,18,24,0.85)',
              border: `1px solid ${migrationVisible ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
              color: migrationVisible ? '#4ade80' : '#a89b8c',
              padding: '6px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
              backdropFilter: 'blur(6px)', transition: 'all 0.2s',
            }}
          >
            🧭 {lang === 'ar' ? 'هجرة العلماء' : lang === 'en' ? 'Migration' : 'Göç'}
          </button>
        </div>

        {/* ── Heatmap canvas layer ── */}
        {heatmapVisible && (
          <HeatmapLayer map={mapObj.current} lang={lang} visible={heatmapVisible} />
        )}

        {/* ── Scholar Migration layer ── */}
        {migrationVisible && (
          <ScholarMigrationMap map={mapObj.current} lang={lang} visible={migrationVisible} />
        )}

        {/* ── Year Explorer modal ── */}
        {yearExplorerOpen && (
          <YearExplorer
            lang={lang} initialYear={year}
            onFlyTo={({ lat, lon, zoom }) => {
              setYearExplorerOpen(false);
              if (mapObj.current) mapObj.current.flyTo([lat, lon], zoom || 6, { duration: 1.2 });
            }}
            onClose={() => setYearExplorerOpen(false)}
          />
        )}

        {/* Tour overlay */}
        {tourActive && (
          <TourMode lang={lang} onNavigate={handleTourNavigate} onClose={() => setTourActive(false)} onTourComplete={onTourComplete} />
        )}
        {/* Legend */}
        <MapLegend lang={lang} />
        {/* Year Info Panel — hide when tour is active */}
        {!tourActive && (
          <YearInfoPanel year={year} lang={lang} onFlyTo={({ lat, lon, zoom }) => {
            if (mapObj.current) mapObj.current.flyTo([lat, lon], zoom || 6, { duration: 1.2 });
          }} />
        )}
        <div className="tbar">
          <div className="tbar-controls">
            <button className="tbar-step" onClick={() => changeYear(y => Math.max(622, y - 10))} aria-label={t.map.back10}>◀</button>
            <input
              type="number"
              className="tbar-year-input"
              min={622} max={1924}
              value={yearDraft ?? year}
              onChange={e => {
                const value = e.target.valueAsNumber;
                setPlaying(false);
                setYearDraft(e.target.value);
                if (Number.isInteger(value) && value >= 622 && value <= 1924) setYear(value);
              }}
              onBlur={e => {
                if (yearDraft && e.currentTarget.validity.valid) measure('atlas_year_change', 'entry');
                setYearDraft(null);
              }}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              aria-label={t.map.enterYear}
            />
            <button className="tbar-step" onClick={() => changeYear(y => Math.min(1924, y + 10))} aria-label={t.map.fwd10}>▶</button>
            <button className="tbar-play" aria-label={playing ? t.pause : t.play}
              aria-pressed={playing} onClick={() => {
                if (!playing && year === 1924) setYear(622);
                measure('atlas_timeline', playing ? 'pause' : 'play');
                setPlaying(p => !p);
              }}>
              {playing ? '⏸' : '▶'}
            </button>
          </div>
          <div className="tbar-era">{eraName(year, lang)}</div>
          <input ref={yearSlider} type="range" className="tbar-range" min={622} max={1924} value={year} step={1}
            onChange={e => changeYear(+e.target.value)}
            aria-label={t.map.slider}
            aria-valuemin={622} aria-valuemax={1924} aria-valuenow={year} />
          <div className="tbar-ticks">
            {[622, 750, 900, 1055, 1258, 1453, 1600, 1800, 1924].map(y => (
              <span key={y} style={{ insetInlineStart: ((y - 622) / (1924 - 622)) * 100 + '%' }}>{y}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
