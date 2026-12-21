import { useRef, useEffect, useState, useCallback, useMemo, memo } from 'react';
import { useCardOpen } from '../../hooks/useAtlasAnalytics';

const LANE_HEIGHT = 50;
const LANE_GAP = 8;
const HEADER_HEIGHT = 40;
const PADDING_X = 60;
const PADDING_Y = 20;
const DOT_RADIUS = 4;

const SOURCE_ORDER = ['IA', 'AS', 'MQ', 'US', 'IS', 'ID'];

// Normalize field access
const getYear = (e) => e.year !== undefined ? e.year : e.y;
const getSrc = (e) => e.source_short || e.s;
const getType = (e) => e.type || e.t;
const getTitle = (e, lang) => e[`title_${lang}`] || e.title || e.n;
const getLoc = (e) => e.location || e.l;
const getCluster = (e) => e.cluster_id || e.c;

const LABELS = {
  tr: { point: 'Çizelgedeki nokta', pick: 'Bir noktaya dokunun veya listeden seçin', event: 'Bu noktadaki olaylar', count: n => n + ' olay' },
  en: { point: 'Timeline point', pick: 'Tap a point or select one from the list', event: 'Events at this point', count: n => n + (n === 1 ? ' event' : ' events') },
  ar: { point: 'نقطة على الخط الزمني', pick: 'اضغط على نقطة أو اختر من القائمة', event: 'الأحداث عند هذه النقطة', count: n => 'عدد الأحداث ' + n },
};

// Group only exact matches in the original drawing coordinates. Adjacent years
// stay separate even when the canvas is very narrow or zoomed out.
function groupPoints(events) {
  const groups = new Map();
  for (const event of events) {
    const year = getYear(event);
    const source = getSrc(event);
    const seed = (getLoc(event) || '').charCodeAt(0) || 0;
    const row = (year * 31 + seed) % 100;
    const key = JSON.stringify([year, source, row]);
    if (!groups.has(key)) groups.set(key, { key, year, source,
      jitter: (row / 100 - 0.5) * (LANE_HEIGHT - 16), events: [] });
    groups.get(key).events.push(event);
  }
  return [...groups.values()].sort((a, b) => a.year - b.year);
}

// Native selects keep each filtered record reachable without aiming at a dot.
const PointPicker = memo(function PointPicker({
  points, selection, setSelection, lang, srcNames, eventTypeLabels,
}) {
  const labels = LABELS[lang] || LABELS.tr;
  const point = selection && points[selection.point];
  const event = point?.events[selection.event];
  useCardOpen(event?.id ?? event, 'event');
  return (
    <div className="sal-point-picker">
      <label>{labels.point}
        <select value={selection?.point ?? ''} onChange={e =>
          setSelection(e.target.value === '' ? null : { point: +e.target.value, event: 0 })}>
          <option value="">{labels.pick}</option>
          {points.map((p, i) => <option key={p.key} value={i}>
            {p.year} · {srcNames[p.source] || p.source} · {[...new Set(p.events.map(getLoc))].join(' / ')} · {labels.count(p.events.length)}
          </option>)}
        </select>
      </label>
      {point && <label>{labels.event}
        <select value={selection.event} onChange={e =>
          setSelection({ point: selection.point, event: +e.target.value })}>
          {point.events.map((item, i) => <option key={item.id ?? i} value={i}>
            {i + 1}/{point.events.length} · {getTitle(item, lang)}
          </option>)}
        </select>
      </label>}
      <div className="sal-point-detail" role="status" aria-atomic="true">
        {event && <>
          <strong>{getTitle(event, lang)}</strong>
          <bdi>{point.year}</bdi> · {srcNames[point.source] || point.source} · <bdi>{getLoc(event)}</bdi>
          {' · '}{eventTypeLabels[getType(event)] || getType(event)}
          {event.id && <> · <bdi>{event.id}</bdi></>}
        </>}
      </div>
    </div>
  );
});

/**
 * SalibiyyatCanvasTimeline — Canvas bee-swarm timeline
 * Ported from standalone CanvasTimeline.jsx
 *
 * Props:
 *   events   — dated events matching the selected source and type
 *   minYear, maxYear — bounds of these events
 *   srcColors — { shortCode: '#hex' }
 *   srcNames  — { shortCode: 'name' }
 *   eventTypeLabels — { typeCode: 'label' }
 */
export default function SalibiyyatCanvasTimeline({
  lang = 'tr', events: filteredEvents, minYear, maxYear,
  srcColors = {}, srcNames = {}, eventTypeLabels = {}
}) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const stateRef = useRef({
    offsetX: 0, offsetY: 0, scale: 1,
    dragging: false, dragStartX: 0, dragStartY: 0, dragOffsetX: 0, dragOffsetY: 0,
    hoveredPoint: null, didDrag: false,
  });
  const [tooltip, setTooltip] = useState(null);
  const [dimensions, setDimensions] = useState({ w: 800, h: 400 });
  const rafRef = useRef(null);

  const [selection, setSelection] = useState(null);
  const pickerRef = useRef(null);
  const points = useMemo(() => groupPoints(filteredEvents), [filteredEvents]);
  const labels = LABELS[lang] || LABELS.tr;
  const selected = selection && points[selection.point];

  const span = Math.max(1, maxYear - minYear);
  const activeSources = useMemo(() => [...new Set(filteredEvents.map(getSrc))].sort((a, b) =>
    SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b)
  ), [filteredEvents]);

  const totalHeight = HEADER_HEIGHT + PADDING_Y + activeSources.length * (LANE_HEIGHT + LANE_GAP);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(entries => {
      const { width } = entries[0].contentRect;
      setDimensions({ w: width, h: Math.max(totalHeight + 60, 350) });
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [totalHeight]);

  const yearToX = useCallback((year) => {
    const st = stateRef.current;
    const contentWidth = Math.max(1, dimensions.w - PADDING_X * 2);
    return PADDING_X + (minYear === maxYear ? 0.5 : (year - minYear) / span) * contentWidth * st.scale + st.offsetX;
  }, [dimensions.w, minYear, maxYear, span]);

  const xToYear = useCallback((x) => {
    const st = stateRef.current;
    const contentWidth = Math.max(1, dimensions.w - PADDING_X * 2);
    if (minYear === maxYear) return minYear;
    return Math.round(minYear + ((x - PADDING_X - st.offsetX) / (contentWidth * st.scale)) * span);
  }, [dimensions.w, minYear, maxYear, span]);

  const laneY = useCallback((srcShort) => {
    const idx = activeSources.indexOf(srcShort);
    if (idx === -1) return -100;
    return HEADER_HEIGHT + PADDING_Y + idx * (LANE_HEIGHT + LANE_GAP) + LANE_HEIGHT / 2;
  }, [activeSources]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = dimensions;

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = 'rgba(15,13,10,0.01)';
    ctx.fillRect(0, 0, w, h);

    const st = stateRef.current;
    const visMinYear = xToYear(0);
    const visMaxYear = xToYear(w);
    const yearSpan = visMaxYear - visMinYear;

    let gridStep = 100;
    if (yearSpan < 80) gridStep = 5;
    else if (yearSpan < 200) gridStep = 10;
    else if (yearSpan < 400) gridStep = 25;
    else if (yearSpan < 600) gridStep = 50;

    ctx.strokeStyle = 'rgba(212,168,72,0.06)';
    ctx.lineWidth = 0.5;
    ctx.font = '10px "Crimson Pro", serif';
    ctx.fillStyle = 'rgba(138,126,108,0.7)';
    ctx.textAlign = 'center';

    const gridStart = minYear === maxYear ? minYear : Math.ceil(minYear / gridStep) * gridStep;
    for (let y = gridStart; y <= maxYear; y += gridStep) {
      const x = yearToX(y);
      if (x < 20 || x > w - 20) continue;
      ctx.beginPath();
      ctx.moveTo(x, HEADER_HEIGHT);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillText(y.toString(), x, HEADER_HEIGHT - 8);
    }

    activeSources.forEach((src, i) => {
      const y = HEADER_HEIGHT + PADDING_Y + i * (LANE_HEIGHT + LANE_GAP);
      ctx.fillStyle = 'rgba(42,33,24,0.3)';
      ctx.beginPath();
      ctx.roundRect(4, y, w - 8, LANE_HEIGHT, 6);
      ctx.fill();

      ctx.fillStyle = srcColors[src] || '#888';
      ctx.font = 'bold 11px "Crimson Pro", serif';
      ctx.textAlign = 'left';
      ctx.fillText(srcNames[src] || src, 8, y + LANE_HEIGHT / 2 + 4, PADDING_X - 16);
    });

    const highlight = st.hoveredPoint || selected;
    for (const point of points) {
      const x = yearToX(point.year);
      if (x < -10 || x > w + 10) continue;
      const y = laneY(point.source) + point.jitter;
      const active = point === highlight;
      const cluster = point.events.some(getCluster);
      const multiple = point.events.length > 1;
      ctx.beginPath();
      ctx.arc(x, y, active ? DOT_RADIUS * 2 : DOT_RADIUS + Number(cluster || multiple), 0, Math.PI * 2);
      ctx.fillStyle = active ? '#d4a848' : srcColors[point.source] || '#888';
      ctx.globalAlpha = active || multiple ? 1 : (cluster ? 0.9 : 0.6);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (cluster || multiple) {
        ctx.strokeStyle = cluster ? '#d4a848' : '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Mini-map
    const mmW = 120, mmH = 20, mmX = w - mmW - 10, mmY = 8;
    ctx.fillStyle = 'rgba(26,22,18,0.8)';
    ctx.strokeStyle = 'rgba(212,168,72,0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mmX, mmY, mmW, mmH, 4);
    ctx.fill();
    ctx.stroke();

    const vStart = Math.max(0, ((visMinYear - minYear) / span) * mmW);
    const vEnd = minYear === maxYear ? mmW : Math.min(mmW, ((visMaxYear - minYear) / span) * mmW);
    ctx.fillStyle = 'rgba(212,168,72,0.3)';
    ctx.beginPath();
    ctx.roundRect(mmX + vStart, mmY + 2, Math.max(8, vEnd - vStart), mmH - 4, 2);
    ctx.fill();
  }, [dimensions, points, selected, activeSources, yearToX, xToYear, laneY, srcColors, srcNames, minYear, maxYear, span]);

  useEffect(() => {
    const loop = () => { draw(); rafRef.current = requestAnimationFrame(loop); };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [draw]);

  const handleWheel = useCallback((e) => {
    e.preventDefault();
    const st = stateRef.current;
    const rect = canvasRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const yearAtMouse = xToYear(mouseX);
    const delta = e.deltaY > 0 ? 0.85 : 1.18;
    const newScale = Math.max(0.5, Math.min(20, st.scale * delta));
    const contentWidth = Math.max(1, dimensions.w - PADDING_X * 2);
    st.scale = newScale;
    st.offsetX = mouseX - PADDING_X - (minYear === maxYear ? 0.5 : (yearAtMouse - minYear) / span) * contentWidth * newScale;
  }, [dimensions.w, xToYear, minYear, maxYear, span]);

  const handleMouseDown = useCallback((e) => {
    const st = stateRef.current;
    st.dragging = true;
    st.didDrag = false;
    st.dragStartX = e.clientX;
    st.dragOffsetX = st.offsetX;
    canvasRef.current.style.cursor = 'grabbing';
  }, []);

  const nearestPoint = (x, y, radius) => {
    let best = null;
    let distance = radius;
    for (const point of points) {
      const dx = yearToX(point.year) - x;
      const dy = laneY(point.source) + point.jitter - y;
      const d = Math.hypot(dx, dy);
      if (d < distance) { best = point; distance = d; }
    }
    return best;
  };

  const handleMouseMove = e => {
    const st = stateRef.current;
    const canvas = canvasRef.current;
    if (st.dragging) {
      const dx = e.clientX - st.dragStartX;
      if (Math.abs(dx) > 4) st.didDrag = true;
      if (st.didDrag) st.offsetX = st.dragOffsetX + dx;
      st.hoveredPoint = null;
      setTooltip(null);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const point = nearestPoint(x, y, 9);
    st.hoveredPoint = point;
    canvas.style.cursor = point ? 'pointer' : 'grab';
    setTooltip(point ? { x, y, point } : null);
  };

  const selectPoint = e => {
    if (stateRef.current.didDrag) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const point = nearestPoint(e.clientX - rect.left, e.clientY - rect.top,
      e.nativeEvent.pointerType === 'touch' ? 20 : 9);
    if (!point) return;
    setTooltip(null);
    setSelection({ point: points.indexOf(point), event: 0 });
    requestAnimationFrame(() => pickerRef.current?.scrollIntoView({ block: 'nearest' }));
  };

  const handleMouseUp = useCallback(() => {
    stateRef.current.dragging = false;
    if (canvasRef.current) canvasRef.current.style.cursor = 'grab';
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  useEffect(() => {
    function handleKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target?.isContentEditable ||
          /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target?.tagName || '')) return;
      const st = stateRef.current;
      if (e.key === 'ArrowLeft') { st.offsetX += 60; e.preventDefault(); }
      else if (e.key === 'ArrowRight') { st.offsetX -= 60; e.preventDefault(); }
      else if (e.key === '+' || e.key === '=') { st.scale = Math.min(20, st.scale * 1.2); e.preventDefault(); }
      else if (e.key === '-') { st.scale = Math.max(0.5, st.scale * 0.83); e.preventDefault(); }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const exportPNG = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = 'salibiyyat-timeline.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }, []);

  return (
    <div ref={containerRef} className="sal-glass-card sal-canvas-timeline-wrap">
      <button onClick={exportPNG} className="sal-canvas-export-btn" title="Export as PNG">
        📷 PNG
      </button>
      <canvas
        ref={canvasRef}
        style={{ cursor: 'grab' }}
        onClick={selectPoint}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => { stateRef.current.dragging = false; stateRef.current.hoveredPoint = null; setTooltip(null); }}
      />
      {tooltip && (
        <div
          className="sal-canvas-tooltip"
          style={{ left: Math.min(tooltip.x + 14, (containerRef.current?.clientWidth || 800) - 240), top: Math.max(tooltip.y - 60, 8) }}
        >
          <div className="sal-canvas-tooltip__title">{tooltip.point.events.length > 1
            ? labels.count(tooltip.point.events.length) : getTitle(tooltip.point.events[0], lang)}</div>
          <div className="sal-canvas-tooltip__source">
            <div className="sal-canvas-tooltip__dot" style={{ background: srcColors[tooltip.point.source] }} />
            <span>{srcNames[tooltip.point.source] || tooltip.point.source}</span>
          </div>
          <div className="sal-canvas-tooltip__meta">{tooltip.point.year}
            {tooltip.point.events.length === 1 && <> · {getLoc(tooltip.point.events[0])} · {eventTypeLabels[getType(tooltip.point.events[0])] || getType(tooltip.point.events[0])}</>}
          </div>
        </div>
      )}
      <div ref={pickerRef}>
        <PointPicker points={points} selection={selection} setSelection={setSelection}
          lang={lang} srcNames={srcNames} eventTypeLabels={eventTypeLabels} />
      </div>
    </div>
  );
}
