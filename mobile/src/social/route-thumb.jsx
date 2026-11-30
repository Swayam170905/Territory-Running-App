import './social.css';

// Flat SVG route shape from the server's `routePreview` ({ w, h, segments: [[x,y,x,y,...]] } on a 0..100 grid).
// No map tiles, no network, no coordinates. Renders nothing when the server sent no preview (route hidden,
// too short, or nothing safe to show), so the card falls back to text only.
const PAD = 8;
export function previewPaths(preview) {
  if (!preview || !Array.isArray(preview.segments)) return [];
  const ok = v => Number.isFinite(v) && v >= 0 && v <= 100;
  return preview.segments.filter(s => Array.isArray(s) && s.length >= 4 && s.length % 2 === 0 && s.every(ok))
    .map(s => s.reduce((d, v, i) => i % 2 ? d : `${d}${i ? 'L' : 'M'}${(v + PAD).toFixed(1)} ${(s[i + 1] + PAD).toFixed(1)}`, ''));
}
export function RouteThumb({ preview }) {
  const paths = previewPaths(preview);
  if (!paths.length) return null;
  const w = Math.min(100, Math.max(1, preview.w || 100)) + PAD * 2, h = Math.min(100, Math.max(1, preview.h || 100)) + PAD * 2, side = Math.max(w, h);
  return <svg className="route-thumb" viewBox={`${(w - side) / 2} ${(h - side) / 2} ${side} ${side}`} role="img" aria-label="Route preview" preserveAspectRatio="xMidYMid meet">
    {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}</svg>;
}
// Shaped like the card lead (thumb + hero) so the feed does not jump when data arrives.
export function FeedSkeleton({ count = 2 }) {
  return <div role="status" className="feed-skeleton"><span className="sr-only">Loading your feed…</span>
    {Array.from({ length: count }, (_, i) => <div key={i} className="feed-post feed-skeleton-card" aria-hidden="true"><div className="feed-lead"><span className="route-thumb feed-skeleton-thumb"/><span className="feed-skeleton-bar"/></div><span className="feed-skeleton-bar feed-skeleton-bar--wide"/></div>)}</div>;
}
