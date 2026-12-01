import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useAuth } from '../auth/context.jsx';
import { ActionBar, Button, EmptyState, ErrorState, Hero, Icon, InlineNotice, ListRow, Section, Skeleton } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { useUnits } from '../stats/pages.jsx';
import { canShare } from '../stats/share.js';
import { RecapCard } from '../recap/pages.jsx';
import { renderRecapPng } from '../recap/card.js';
import { shareRecap } from '../recap/share.js';
import { placementLabel, seasonCardModel, seasonShareText } from './model.js';

const dateLabel = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function SeasonsPage() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/me/seasons'), [auth]), data = useResource(load), seasons = data.value?.seasons;
  return <section><Hero title="Season cards"/>
    {data.phase === 'loading' && !seasons && <Skeleton label="Loading seasons…"/>}
    {data.phase === 'error' && !seasons && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {seasons && (seasons.length === 0 ? <EmptyState art="records" title="No season has ended yet">When a season ends, runners in the top 10 get a badge card here.</EmptyState>
      : <Section>{seasons.map(s => <ListRow key={s.id} to={`/season/${s.id}`} icon="trophy" label={s.name} subtitle={`${dateLabel(s.startsAt)} – ${dateLabel(s.endsAt)}`} value={s.finalRank ? `#${s.finalRank}` : 'Did not run'}/>)}</Section>)}
  </section>;
}

function ShareSeason({ result, units }) {
  const [ok, setOk] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { let live = true; canShare().then(v => { if (live) setOk(v); }).catch(() => {}); return () => { live = false; }; }, []);
  if (!ok) return <InlineNotice className="share-unavailable">Sharing is not available on this device.</InlineNotice>;
  const share = async () => {
    setBusy(true); setError('');
    try { await shareRecap({ base64: await renderRecapPng(seasonCardModel(result, units)), text: seasonShareText(result, units) }); }
    catch { setError('Could not create the season image. Try again.'); }
    finally { setBusy(false); }
  };
  return <ActionBar note={error ? <InlineNotice error>{error}</InlineNotice> : undefined}><Button block loading={busy} onClick={share}><Icon name="share" width="18" height="18"/>Share season card</Button></ActionBar>;
}

export function SeasonResultPage() {
  const { id } = useParams(), { auth } = useAuth(), units = useUnits();
  const load = useCallback(() => auth.api.request(`/api/me/seasons/${encodeURIComponent(id)}/result`), [auth, id]), data = useResource(load), r = data.value;
  return <><section className="recap-page"><Hero title={r?.season.name || 'Season card'} tone="ember" large={false}
      lead={r?.me?.finalRank ? `#${r.me.finalRank} of ${r.participants} ${r.participants === 1 ? 'runner' : 'runners'}` : undefined}>
      {r && r.me && <RecapCard model={seasonCardModel(r, units)} tone="ember"/>}
    </Hero>
    {data.phase === 'loading' && !r && <Skeleton shape="card" label="Loading your season card…"/>}
    {data.phase === 'error' && !r && (data.status === 404 ? <EmptyState art="search" title="Season card not available" action={<Button to="/seasons">All seasons</Button>}>This season has not ended yet, or it no longer exists.</EmptyState>
      : <ErrorState onRetry={data.reload}>{data.error}</ErrorState>)}
    {r && !r.me && <EmptyState art="runs" title="You did not run this season" action={<Button to="/run">Start a run</Button>}>Valid runs and territory during a season put you on its boards.</EmptyState>}
    {r && r.me && <>
      {r.placements.length > 0 ? <Section title="Top 10 places">{r.placements.map(p => <ListRow key={`${p.metric}-${p.scope}`} chevron={false} label={placementLabel(p)} value={`#${p.rank}`}/>)}</Section>
        : <p className="small">You finished #{r.me.finalRank} of {r.participants}. Reach the top 10 on any board next season to earn a badge card.</p>}
    </>}
  </section>{r && r.me && <ShareSeason result={r} units={units}/>}</>;
}
