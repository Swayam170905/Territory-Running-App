// The three signature moments: hex capture, personal best, season end. Each is a full-screen takeover whose
// sequence runs for CINEMATIC_MS, then holds its end state (so Share stays reachable and nobody is timed out)
// until it is dismissed by a tap anywhere outside the buttons, the Close button, Escape or system back.
// Reduced motion: no animation, no count-up, no sound; the end state shows at once.
// Lazy chunk: loaded only when the manager has a moment to show.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CountUp, Icon, haptic, prefersReducedMotion, useOverlay } from '../ui/index.jsx';
import { decodeRoute } from '../runs/format.js';
import { canShare, shareSummary } from '../stats/share.js';
import { placementLabel, seasonCardModel, seasonShareText } from '../seasons/model.js';
import { renderRecapPng } from '../recap/card.js';
import { shareRecap } from '../recap/share.js';
import { soundPlayer } from './sound.js';
import { project, routeCells, staggerDelays, staggerEndMs } from './geo.js';
import { hexAnnouncement, hexShareText, pbAnnouncement, pbHeadline, pbShareText } from './text.js';
import './cinematic.css';

export const CINEMATIC_MS = 3000;

function Takeover({ kind, announce, onShare, onDismiss, still, children }) {
  const panel = useRef(null), titleId = useId(), closed = useRef(false), [shareOk, setShareOk] = useState(true), [note, setNote] = useState(''), [spoken, setSpoken] = useState('');
  const dismiss = useCallback(() => { if (closed.current) return; closed.current = true; onDismiss(); }, [onDismiss]);
  useOverlay(panel, dismiss);
  useEffect(() => { let live = true; canShare().then(ok => { if (live && !ok) setShareOk(false); }).catch(() => { if (live) setShareOk(false); }); return () => { live = false; }; }, []);
  // Share is focused first; when this phone cannot share, focus moves to Close instead.
  useEffect(() => { if (!shareOk) panel.current?.querySelector('.cine-close')?.focus(); }, [shareOk]);
  // Fill the live region after mount so screen readers announce it as news, not as static page text.
  useEffect(() => { if (!announce) return undefined; const t = setTimeout(() => setSpoken(announce), 60); return () => clearTimeout(t); }, [announce]);
  const share = async () => { setNote(''); try { await onShare(); } catch { setNote('Sharing is unavailable right now.'); } };
  return createPortal(<div ref={panel} className={`cine cine--${kind}${still ? ' cine--still' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
    onClick={event => { if (!event.target.closest('button')) dismiss(); }}>
    <div className="cine-stage">{children(titleId)}</div>
    <p className="sr-only" role="status">{spoken}</p>
    <div className="cine-actions">
      {note && <p className="small cine-note" role="alert">{note}</p>}
      {shareOk && onShare && <Button block data-autofocus onClick={share}><Icon name="share" width="18" height="18"/>Share</Button>}
      <Button block variant="ghost" className="cine-close" onClick={dismiss}>Close</Button>
      <p className="small cine-hint" aria-hidden="true">Tap anywhere to close</p>
    </div>
  </div>, document.body);
}

// Hexes stagger onto the route thumbnail (120 ms apart, the first 30 animated, the rest snap in).
// Haptics: light on the first hex, medium when the last one lands.
export function HexTrail({ segments, still, onFirst, onDone }) {
  const shape = useMemo(() => { const cells = routeCells(segments); return { count: cells.length, view: project(cells, { lines: segments }) }; }, [segments]);
  const delays = useMemo(() => staggerDelays(shape.count), [shape.count]);
  const first = useRef(onFirst), done = useRef(onDone);
  useEffect(() => {
    first.current?.();
    const end = still ? 0 : staggerEndMs(shape.count), t = setTimeout(() => done.current?.(), end);
    return () => clearTimeout(t);
  }, [shape.count, still]);
  if (!shape.view) return null;
  const { width, height, hexes, lines } = shape.view;
  return <svg className="cine-trail" viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
    {hexes.map((h, i) => <polygon key={h.cell} className="cine-hex" points={h.points} style={still ? undefined : { animationDelay: `${delays[i]}ms` }}/>)}
    {lines.map(points => <polyline key={points} className="cine-route" points={points}/>)}
  </svg>;
}

function HexMoment({ event, api, still, player, onDismiss }) {
  const [route, setRoute] = useState(null), ended = useRef(false);
  useEffect(() => {
    let live = true;
    api.request(`/api/runs/${event.runId}?pointLimit=1`).then(d => { if (live) setRoute(decodeRoute(d?.run?.routeSegments)); }).catch(() => { if (live) setRoute([]); });
    return () => { live = false; };
  }, [api, event.runId]);
  useEffect(() => { player.play('whoosh'); }, [player]);
  const end = useCallback(() => { if (!ended.current) { ended.current = true; haptic('medium'); } }, []);
  // No route to draw: one light tap now, the medium one when the count settles.
  useEffect(() => {
    if (!route || route.length) return undefined;
    haptic('light'); const t = setTimeout(end, still ? 0 : CINEMATIC_MS - 400); return () => clearTimeout(t);
  }, [route, still, end]);
  const unit = event.claimed === 1 ? 'hex' : 'hexes';
  return <Takeover kind="hexes" still={still} announce={hexAnnouncement(event.claimed)} onDismiss={onDismiss} onShare={() => shareSummary(hexShareText(event.claimed))}>
    {titleId => <>
      <h2 id={titleId} className="cine-title">Territory captured</h2>
      {/* Space is held while the route loads; a run with no drawable route collapses to the number alone. */}
      {(route === null || route.length > 0) && <div className="cine-map">{route?.length > 0 && <HexTrail segments={route} still={still} onFirst={() => haptic('light')} onDone={end}/>}</div>}
      <p className="cine-figure" aria-hidden="true"><span className="cine-value">+{still ? event.claimed : <CountUp value={event.claimed} duration={1600}/>}</span><span className="cine-unit">{unit}</span></p>
      <p className="cine-label">claimed on this run</p>
    </>}
  </Takeover>;
}

function PersonalBestMoment({ event, still, player, onDismiss }) {
  const units = event.units || 'km', head = pbHeadline(event.records[0], units), rest = event.records.slice(1).map(r => pbHeadline(r, units));
  useEffect(() => { player.play('chime'); haptic('success'); }, [player]);
  return <Takeover kind="pb" still={still} announce={pbAnnouncement(event.records, units)} onDismiss={onDismiss} onShare={() => shareSummary(pbShareText(event.records, units))}>
    {titleId => <>
      <p className="cine-ribbon" aria-hidden="true"><span>New personal best</span></p>
      <h2 id={titleId} className="cine-title">{head.label}</h2>
      <p className="cine-figure" aria-hidden="true"><span className="cine-value">{head.value}</span>{head.unit && <span className="cine-unit">{head.unit}</span>}</p>
      {head.lead && <p className="cine-label">{head.lead}</p>}
      {rest.length > 0 && <ul className="cine-more">{rest.map(r => <li key={r.label}>{r.label}: {r.value}{r.unit ? ` ${r.unit}` : ''}</li>)}</ul>}
    </>}
  </Takeover>;
}

function SeasonMoment({ event, api, still, player, onDismiss }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([api.request(`/api/me/seasons/${encodeURIComponent(event.seasonId)}/result`), api.request('/api/me/profile').catch(() => null)])
      .then(([result, profile]) => { if (!live) return; if (!result?.me) onDismiss(); else setData({ result, units: profile?.profile?.preferredUnits === 'mi' ? 'mi' : 'km' }); })
      .catch(() => { if (live) onDismiss(); });
    return () => { live = false; };
  }, [api, event.seasonId, onDismiss]);
  useEffect(() => { if (data) { player.play('swell'); haptic('success'); } }, [data, player]);
  if (!data) return null;
  const { result, units } = data, model = seasonCardModel(result, units), best = result.placements?.[0], held = model.stats[0];
  const announce = `Season ended: ${result.season.name}. You finished number ${best ? `${best.rank} for ${placementLabel(best)}` : `${result.me.finalRank} of ${result.participants}`}. ${held.label}: ${held.value}.`;
  return <Takeover kind="season" still={still} announce={announce} onDismiss={onDismiss} onShare={() => renderRecapPng(model).then(base64 => shareRecap({ base64, text: seasonShareText(result, units) }))}>
    {titleId => <div className="cine-badge">
      <span className="cine-badge-icon" aria-hidden="true"><Icon name="trophy"/></span>
      <p className="cine-label">{result.season.name} · {model.title}</p>
      <h2 id={titleId} className="cine-title">Season ended</h2>
      <p className="cine-figure" aria-hidden="true"><span className="cine-value">{model.hero.value}</span></p>
      <p className="cine-label">{model.hero.label}</p>
      <p className="cine-stat"><span>{held.label}</span><strong>{held.value}</strong></p>
    </div>}
  </Takeover>;
}

const MOMENTS = { hexes: HexMoment, pb: PersonalBestMoment, season: SeasonMoment };
export default function Cinematic({ event, api, onDismiss, player = soundPlayer }) {
  const [still] = useState(prefersReducedMotion), Moment = MOMENTS[event?.kind];
  useEffect(() => { if (!Moment) onDismiss(); }, [Moment, onDismiss]);
  return Moment ? <Moment event={event} api={api} still={still} player={player} onDismiss={onDismiss}/> : null;
}
