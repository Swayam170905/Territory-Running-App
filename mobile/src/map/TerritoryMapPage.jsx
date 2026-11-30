import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './map.css';
import { useAuth } from '../auth/context.jsx';
import { friendlyMessage } from '../auth/errors.js';
import { Button, Icon, InlineNotice, Sheet, useToast } from '../ui/index.jsx';
import { MIN_ZOOM, boundary, boxQuery, boxTooLarge, createHexCache, describeHex, hexStyle, mapColor, snapBounds } from './hexes.js';
import { TILE_CONFIG, TILE_OPTIONS, watchTiles } from './tiles.js';
import { RunContext } from '../runs/context.jsx';
import { planStore } from '../runs/plan-store.js';
import { RoutePlanPanel, SaveRouteSheet } from '../routes/RoutePlanPanel.jsx';
import { addWaypoint, cellRing } from '../routes/plan.js';
import { saveRoute } from '../routes/store.js';

const noRun = { subscribe: () => () => {}, getSnapshot: () => null };
const PLAN_STYLE = { mine: 'mine', other: 'other', restricted: 'restricted', free: 'route' };

export function Legend() {
  return <ul className="map-legend" id="map-legend" aria-label="Map legend">
    <li><span className="swatch mine"/>Yours</li><li><span className="swatch other"/>Other runners</li>
    <li><span className="swatch restricted"/>Restricted</li><li><span className="swatch cooling"/>In cooldown</li>
  </ul>;
}
export function HexSheet({ hex, now = Date.now(), onClose }) {
  const d = describeHex(hex, now);
  return <Sheet title={d.kind === 'restricted' ? 'Restricted area' : d.kind === 'mine' ? 'Your territory' : 'Runner territory'} onClose={onClose}>
    <p className={`hex-status ${d.kind === 'restricted' ? 'restricted' : d.cooldown ? 'cooling' : 'open'}`}>{d.kind === 'restricted' ? 'Restricted' : d.cooldown ? `In cooldown · ${d.cooldown}` : d.kind === 'mine' ? 'Yours' : 'Can be captured'}</p>
    {d.note && <p>{d.note}</p>}
    {!d.note && <dl className="hex-detail">
      <div><dt>Owner</dt><dd>{d.owner ?? 'A runner who keeps their profile private'}</dd></div>
      {d.claimed && <div><dt>Claimed</dt><dd>{d.claimed.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</dd></div>}
      <div><dt>Cooldown</dt><dd>{d.cooldown ? `${d.cooldown} remaining` : d.kind === 'mine' ? 'Ready: run through it again to refresh' : 'Over: it can be captured now'}</dd></div>
    </dl>}
    <div className="editor-actions"><Button onClick={onClose}>Close</Button></div>
  </Sheet>;
}

export function TerritoryMapPage({ geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : undefined, debounceMs = 400, plans = planStore }) {
  const { auth } = useAuth(), box = useRef(null), refs = useRef({}), cache = useRef(createHexCache());
  const [zoomedOut, setZoomedOut] = useState(true), [loading, setLoading] = useState(false), [error, setError] = useState(''), [selected, setSelected] = useState(null);
  const [location, setLocation] = useState(geolocation ? 'waiting' : 'unsupported'), [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false), [truncated, setTruncated] = useState(false), [legendOpen, setLegendOpen] = useState(false), [tilesFailed, setTilesFailed] = useState(false);
  const request = auth.api.request.bind(auth.api);
  // Plan a route mode (?plan=1): taps add waypoints; the server returns the cell chain between them.
  const [params, setParams] = useSearchParams(), planning = params.get('plan') === '1';
  const [waypoints, setWaypoints] = useState([]), [plan, setPlan] = useState(null), [planBusy, setPlanBusy] = useState(false), [planError, setPlanError] = useState(''), [saving, setSaving] = useState(false);
  const show = useToast();
  refs.current.planning = planning;
  // The route chosen for the run being recorded is drawn faintly (ghosted) under the territory.
  const recorder = useContext(RunContext) || noRun, run = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot);
  const bound = useSyncExternalStore(plans.subscribe, plans.getSnapshot);
  const ghost = run && (run.state === 'ACTIVE' || run.state === 'PAUSED') && bound.runId === run.runId ? bound.route : null;

  const draw = useCallback(data => {
    const { map, layer } = refs.current; if (!map) return;
    layer.clearLayers(); const now = Date.now();
    const add = (hex, cell) => { const ring = boundary(cell); if (!ring) return; L.polygon(ring, { ...hexStyle(hex, now), renderer: refs.current.renderer }).on('click', () => { if (!refs.current.planning) setSelected(hex); }).addTo(layer); };
    for (const hex of data.hexes || []) add(hex, hex.h3);
    for (const cell of data.restricted || []) add({ h3: cell, restricted: true }, cell);
    setTruncated(Boolean(data.truncated));
  }, []);

  const refresh = useCallback(async (force = false) => {
    const { map } = refs.current; if (!map) return;
    if (map.getZoom() < MIN_ZOOM) { setZoomedOut(true); refs.current.layer.clearLayers(); setError(''); return; }
    const b = map.getBounds(), query = snapBounds({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    if (boxTooLarge(query)) { setZoomedOut(true); return; }
    setZoomedOut(false);
    const key = boxQuery(query), hit = !force && cache.current.get(key);
    if (hit) { setError(''); draw(hit); return; }
    const ticket = refs.current.ticket = (refs.current.ticket || 0) + 1;
    setLoading(true);
    try {
      const data = await request(`/api/territory/hexes?${key}`);
      if (ticket !== refs.current.ticket) return;
      cache.current.set(key, data); setError(''); draw(data);
    } catch (failure) {
      if (ticket === refs.current.ticket) setError(navigator.onLine === false ? 'You are offline. The map will refresh when you reconnect.' : friendlyMessage(failure));
    } finally { if (ticket === refs.current.ticket) setLoading(false); }
  }, [request, draw]);
  refs.current.refresh = refresh;

  useEffect(() => {
    const map = L.map(box.current, { zoomControl: false, attributionControl: true, minZoom: 3, maxZoom: 19 }).setView([20, 0], 2);
    const tiles = L.tileLayer(TILE_CONFIG.url, { ...TILE_OPTIONS, attribution: TILE_CONFIG.attribution }).addTo(map);
    const unwatch = watchTiles(tiles, setTilesFailed);
    const renderer = L.canvas({ padding: .5 }), ghostLayer = L.layerGroup().addTo(map), layer = L.layerGroup().addTo(map), planLayer = L.layerGroup().addTo(map);
    refs.current = { ...refs.current, map, layer, renderer, ghostLayer, planLayer };
    map.on('click', e => { if (refs.current.planning) refs.current.addPoint?.(e.latlng); });
    let timer; const schedule = () => { clearTimeout(timer); timer = setTimeout(() => refs.current.refresh(), debounceMs); };
    map.on('moveend', schedule);
    const onNet = () => { setOnline(navigator.onLine !== false); if (navigator.onLine !== false) refs.current.refresh(true); };
    window.addEventListener('online', onNet); window.addEventListener('offline', onNet);
    // Leaflet measures its box once. Re-measure after layout, the screen transition, rotation, keyboard and theme changes.
    const fit = () => { if (refs.current.map === map) map.invalidateSize({ pan: false }); };
    const fitTimers = [requestAnimationFrame(fit), setTimeout(fit, 120), setTimeout(fit, 450)];
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    watcher?.observe(box.current);
    window.addEventListener('resize', fit); window.addEventListener('orientationchange', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => {
      clearTimeout(timer); window.removeEventListener('online', onNet); window.removeEventListener('offline', onNet);
      window.removeEventListener('resize', fit); window.removeEventListener('orientationchange', fit); window.visualViewport?.removeEventListener('resize', fit);
      watcher?.disconnect(); cancelAnimationFrame(fitTimers[0]); fitTimers.slice(1).forEach(clearTimeout);
      unwatch(); refs.current = {}; map.remove();
    };
  }, [debounceMs]);

  const watchId = useRef(null), centred = useRef(false);
  const startLocation = useCallback(() => {
    if (!geolocation) return;
    setLocation('waiting'); if (watchId.current != null) geolocation.clearWatch(watchId.current);
    watchId.current = geolocation.watchPosition(pos => {
      const { map } = refs.current; if (!map) return;
      const at = [pos.coords.latitude, pos.coords.longitude]; setLocation('ready'); refs.current.here = at;
      if (!refs.current.dot) refs.current.dot = L.circleMarker(at, { radius: 8, color: mapColor('route'), weight: 3, fillColor: mapColor('meDot'), fillOpacity: 1, interactive: false }).addTo(map); else refs.current.dot.setLatLng(at);
      if (!centred.current) { centred.current = true; map.setView(at, 17); }
    }, err => setLocation(err.code === 1 ? 'denied' : 'unavailable'), { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }, [geolocation]);
  useEffect(() => { startLocation(); return () => { if (watchId.current != null) geolocation?.clearWatch(watchId.current); }; }, [startLocation, geolocation]);

  refs.current.addPoint = latlng => { setWaypoints(w => addWaypoint(w, latlng)); setPlan(null); setPlanError(''); };
  // Waypoints, the straight legs, and the previewed cells (coloured by who holds them).
  useEffect(() => {
    const { planLayer, renderer } = refs.current; if (!planLayer) return;
    planLayer.clearLayers();
    if (!planning) return;
    for (const c of plan?.cells || []) { const ring = cellRing(c.h3), color = mapColor(PLAN_STYLE[c.status] || 'route'); if (ring) L.polygon(ring, { color, fillColor: color, fillOpacity: .3, weight: 1, renderer, interactive: false }).addTo(planLayer); }
    if (waypoints.length > 1) L.polyline(waypoints.map(p => [p.lat, p.lng]), { color: mapColor('route'), weight: 3, dashArray: '6 6', interactive: false }).addTo(planLayer);
    waypoints.forEach(p => L.circleMarker([p.lat, p.lng], { radius: 7, color: mapColor('route'), weight: 3, fillColor: mapColor('meDot'), fillOpacity: 1, interactive: false }).addTo(planLayer));
  }, [planning, waypoints, plan]);
  useEffect(() => {
    const { ghostLayer, renderer } = refs.current; if (!ghostLayer) return;
    ghostLayer.clearLayers();
    if (!ghost || planning) return;
    const color = mapColor('route');
    for (const cell of ghost.cells) { const ring = cellRing(cell); if (ring) L.polygon(ring, { color, weight: 1, opacity: .45, fillColor: color, fillOpacity: .08, dashArray: '3 4', renderer, interactive: false }).addTo(ghostLayer); }
  }, [ghost, planning]);
  const leavePlan = () => { setWaypoints([]); setPlan(null); setPlanError(''); setParams(p => { const n = new URLSearchParams(p); n.delete('plan'); return n; }, { replace: true }); };
  const preview = async () => {
    setPlanBusy(true); setPlanError('');
    try { setPlan(await request('/api/territory/route-plan', { method: 'POST', body: { waypoints } })); }
    catch (failure) { setPlanError(navigator.onLine === false ? 'You are offline. Preview needs a connection.' : failure?.code === 'LEG_TOO_LONG' ? 'Each leg must be 10 km or shorter. Add a point in between.' : failure?.code === 'ROUTE_TOO_LONG' ? 'Routes can be up to 50 km. Remove some points.' : friendlyMessage(failure)); }
    finally { setPlanBusy(false); }
  };
  const save = name => {
    const result = saveRoute(auth.getSnapshot?.()?.user?.id, { name, waypoints, plan });
    if (result.error) return result;
    setSaving(false); show?.('Route saved. Choose it on the Run start sheet.'); leavePlan();
    return result;
  };

  const recenter = () => {
    const { map, here } = refs.current;
    if (here) map.setView(here, Math.max(map.getZoom(), 17)); else if (location !== 'waiting') { centred.current = false; startLocation(); }
  };

  return <section className={`map-page${planning ? ' map-planning' : ''}`}>
    <h1 className="sr-only">Territory map</h1>
    <div className="map-canvas" ref={box} role="region" aria-label="Territory map"/>
    <div className="map-overlay">
      {!online && <InlineNotice error>You are offline. Territory and map tiles may be out of date.</InlineNotice>}
      {tilesFailed && online && <InlineNotice>Map tiles unavailable, your territory still shows.</InlineNotice>}
      {error && online && <InlineNotice error action="Retry" onAction={() => refresh(true)}>{error}</InlineNotice>}
      {location === 'denied' && <InlineNotice action="Try again" onAction={startLocation}>Location is off for Territory Run, so your position is hidden. Allow it in Android settings, or pan the map yourself.</InlineNotice>}
      {location === 'unavailable' && <InlineNotice action="Try again" onAction={startLocation}>Your location is not available right now.</InlineNotice>}
      {location === 'unsupported' && <InlineNotice>This device cannot share its location with the map.</InlineNotice>}
      {truncated && <InlineNotice>Showing part of this area. Zoom in to see every cell.</InlineNotice>}
      {zoomedOut && <p className="map-hint" role="status">Zoom in to see territory</p>}
      {loading && <p className="small map-status" role="status">Loading territory…</p>}
    </div>
    <div className="map-fabs">
      {!planning && <button type="button" className="map-fab" aria-label="Plan a route" onClick={() => setParams(p => { const n = new URLSearchParams(p); n.set('plan', '1'); return n; })}><Icon name="route"/></button>}
      <button type="button" className="map-fab" aria-label="Map legend" aria-expanded={legendOpen} aria-controls="map-legend" onClick={() => setLegendOpen(v => !v)}><Icon name="layers"/></button>
      <button type="button" className="map-fab primary" aria-label="Centre on my location" disabled={location === 'unsupported'} onClick={recenter}><Icon name="target"/></button>
    </div>
    {legendOpen && <Legend/>}
    {selected && !planning && <HexSheet hex={selected} onClose={() => setSelected(null)}/>}
    {planning && <RoutePlanPanel waypoints={waypoints} plan={plan} busy={planBusy} error={planError} online={online}
      onUndo={() => { setWaypoints(w => w.slice(0, -1)); setPlan(null); setPlanError(''); }} onClear={() => { setWaypoints([]); setPlan(null); setPlanError(''); }}
      onPreview={preview} onSave={() => setSaving(true)} onClose={leavePlan}/>}
    {saving && <SaveRouteSheet onSave={save} onClose={() => setSaving(false)}/>}
  </section>;
}
