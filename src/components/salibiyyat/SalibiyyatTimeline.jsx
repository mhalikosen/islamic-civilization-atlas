import { useState, useMemo } from 'react';
import SalibiyyatCanvasTimeline from './SalibiyyatCanvasTimeline';

// All counts, bounds and points refer to the same source/type selection.
// A missing year must never become zero, even if a legacy short key is present.
function timelineData(events, source, type) {
  const filtered = [];
  const counts = new Map();
  let undated = 0, minYear = null, maxYear = null;
  for (const e of events) {
    if (source !== 'all' && (e.source_short || e.s) !== source) continue;
    const year = e.year !== undefined ? e.year : e.y;
    const kind = e.type || e.t;
    const matches = type === 'all' || kind === type;
    if (!Number.isInteger(year)) {
      if (matches) undated++;
      continue;
    }
    if (kind) counts.set(kind, (counts.get(kind) || 0) + 1);
    if (!matches) continue;
    filtered.push(e);
    if (minYear === null || year < minYear) minYear = year;
    if (maxYear === null || year > maxYear) maxYear = year;
  }
  const allTypes = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10);
  // A source change must leave the active filter visible, even at zero matches.
  if (type !== 'all' && !allTypes.some(([key]) => key === type)) {
    allTypes.push([type, counts.get(type) || 0]);
  }
  return { filtered, allTypes, minYear, maxYear, undated };
}

/**
 * SalibiyyatTimeline — Ported from standalone TimelinePage.jsx
 * Source/type filters + decade distribution bar + Canvas bee-swarm chart.
 *
 * Props:
 *   events         — events[] array
 *   sources        — sources[] array (full objects)
 *   srcColors      — { shortCode: '#hex' }
 *   srcNames       — { shortCode: 'name' }
 *   eventTypeLabels — { typeCode: 'label' }
 *   tr             — i18n object (SAL_T)
 */
export default function SalibiyyatTimeline({
  lang = 'tr', events = [], sources = [], srcColors = {}, srcNames = {},
  eventTypeLabels = {}, tr = {}
}) {
  const [srcFilter, setSrcFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const { filtered, allTypes, minYear, maxYear, undated } = useMemo(
    () => timelineData(events, srcFilter, typeFilter), [events, srcFilter, typeFilter]
  );

  const decades = useMemo(() => {
    const d = {};
    filtered.forEach(e => {
      const dec = Math.floor((e.year ?? e.y) / 10) * 10;
      d[dec] = (d[dec] || 0) + 1;
    });
    return Object.entries(d).sort((a, b) => +a[0] - +b[0]);
  }, [filtered]);
  const maxDecCount = decades.length ? Math.max(...decades.map(([, c]) => c)) : 1;

  const tl = tr.timeline || {};

  return (
    <div className="sal-subtab-container">
      {/* Header */}
      <div className="sal-subtab-header sal-fade-in">
        <h2 className="sal-subtab-title">{tl.title || 'Zaman Çizelgesi'}</h2>
        <p className="sal-subtab-title-ar">{tl.title_ar || 'الجدول الزمني'}</p>
        <p className="sal-subtab-desc" aria-live="polite">
          {filtered.length > 0 ? (
            <><bdi dir="ltr">{minYear === maxYear ? minYear : `${minYear}–${maxYear}`}</bdi>
              {' · '}{tl.subtitle.replace('{{count}}', filtered.length)}</>
          ) : tl.empty}
          {undated > 0 && <> · {tl.undated.replace('{{count}}', undated)}</>}
        </p>
        <div className="sal-gold-line" style={{ width: 80 }} />
      </div>

      {/* Filters */}
      <div className="sal-glass-card sal-timeline-filters sal-fade-in">
        <div className="sal-timeline-filter-group">
          <label className="sal-filter-label">{tl.source_filter || 'Kaynak'}</label>
          <div className="sal-filter-tags">
            <button aria-pressed={srcFilter === 'all'} onClick={() => setSrcFilter('all')}
              className={`sal-tag sal-tag--btn ${srcFilter === 'all' ? 'sal-tag--active' : ''}`}>
              {tl.all || 'Tümü'}
            </button>
            {sources.map(s => (
              <button key={s.short} aria-pressed={srcFilter === s.short} onClick={() => setSrcFilter(s.short)}
                className={`sal-tag sal-tag--btn ${srcFilter === s.short ? 'sal-tag--active' : ''}`}
                style={srcFilter === s.short ? { borderColor: s.color, color: s.color } : {}}>
                {srcNames[s.short] || s.short}
              </button>
            ))}
          </div>
        </div>

        <div className="sal-timeline-filter-group">
          <label className="sal-filter-label">{tl.type_filter || 'Olay Türü'}</label>
          <div className="sal-filter-tags">
            <button aria-pressed={typeFilter === 'all'} onClick={() => setTypeFilter('all')}
              className={`sal-tag sal-tag--btn ${typeFilter === 'all' ? 'sal-tag--active' : ''}`}>
              {tl.all || 'Tümü'}
            </button>
            {allTypes.map(([tp, cnt]) => (
              <button key={tp} aria-pressed={typeFilter === tp} onClick={() => setTypeFilter(tp)}
                className={`sal-tag sal-tag--btn ${typeFilter === tp ? 'sal-tag--active' : ''}`}>
                {eventTypeLabels[tp] || tp} ({cnt})
              </button>
            ))}
          </div>
        </div>

        <div className="sal-timeline-count">
          {(tl.showing || '{{count}} olay gösteriliyor').replace('{{count}}', filtered.length)}
        </div>
      </div>

      {/* Distribution bar */}
      {filtered.length > 0 && (<>
        <div className="sal-glass-card sal-timeline-distbar sal-fade-in">
          <h3 className="sal-filter-label">{tl.distribution || 'Dağılım'}</h3>
          <div className="sal-distbar" dir="ltr">
            {decades.map(([dec, cnt]) => (
              <div key={dec} className="sal-distbar__col" title={`${dec}–${+dec + 9} · ${cnt}`}>
                <span className="sal-distbar__cnt">{cnt}</span>
                <div className="sal-distbar__bar"
                  style={{
                    height: `${Math.max(4, (cnt / maxDecCount) * 100)}%`,
                    background: srcFilter !== 'all'
                      ? srcColors[srcFilter]
                      : 'linear-gradient(to top, rgba(212,168,72,0.4), rgba(212,168,72,0.7))',
                    opacity: 0.6,
                  }} />
              </div>
            ))}
          </div>
          {decades.length > 0 && (
            <div className="sal-distbar__labels" dir="ltr">
              <span>{decades[0][0]}–{+decades[0][0] + 9}</span>
              {decades.length > 1 && <span>{decades.at(-1)[0]}–{+decades.at(-1)[0] + 9}</span>}
            </div>
          )}
        </div>

        {/* Canvas Timeline */}
        <div className="sal-fade-in">
          <SalibiyyatCanvasTimeline
            key={JSON.stringify([srcFilter, typeFilter])}
            lang={lang} events={filtered} minYear={minYear} maxYear={maxYear}
            srcColors={srcColors} srcNames={srcNames}
            eventTypeLabels={eventTypeLabels}
          />
          <p className="sal-timeline-hint">{tl.zoom_hint || 'Fare tekerleği ile yakınlaştır / uzaklaştır, sürükleyerek kaydır'}</p>
        </div>
      </>)}
    </div>
  );
}
