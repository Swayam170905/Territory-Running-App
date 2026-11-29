import {useCallback,useEffect,useState} from 'react';
import {useAuth} from '../auth/context.jsx';
import {Button,EmptyState,ErrorState,Icon,InlineNotice,ListRow,Section,Segmented,Skeleton} from '../ui/index.jsx';
import {useResource} from '../pages/use-resource.js';
import {useUnits} from '../stats/pages.jsx';
import {canShare} from '../stats/share.js';
import {isEmptyRecap,recapModel,recapText} from './model.js';
import {renderRecapPng} from './card.js';
import {shareRecap} from './share.js';

const PERIODS=[{value:'week',label:'Last 7 days'},{value:'year',label:'This year'}];

export function RecapCard({model}){
  return <figure className="recap-card" aria-label={`${model.title}, ${model.period}`}>
    <figcaption className="recap-top"><span>Territory</span><span>{model.period}</span></figcaption>
    <h2 className="recap-title">{model.title}</h2>
    <p className="recap-hero"><span className="recap-hero-value">{model.hero.value}</span><span className="recap-hero-label">{model.hero.label}</span></p>
    <dl className="recap-stats">{model.stats.map(s=><div key={s.key}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>
  </figure>;
}
function ShareRecap({recap,units}){
  const [ok,setOk]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let live=true;canShare().then(v=>{if(live)setOk(v);}).catch(()=>{});return()=>{live=false;};},[]);
  if(!ok)return <InlineNotice>Sharing is not available on this device.</InlineNotice>;
  const share=async()=>{
    setBusy(true);setError('');
    try{const base64=await renderRecapPng(recapModel(recap,units));await shareRecap({base64,text:recapText(recap,units)});}
    catch{setError('Could not create the recap image. Try again.');}
    finally{setBusy(false);}
  };
  return <>
    <Button block loading={busy} onClick={share}><Icon name="share" width="18" height="18"/>Share recap</Button>
    {error&&<InlineNotice error>{error}</InlineNotice>}
  </>;
}
export function RecapPage(){
  const {auth}=useAuth(),units=useUnits(),[period,setPeriod]=useState('week');
  const load=useCallback(()=>auth.api.request(`/api/me/stats/recap?period=${period}`),[auth,period]),data=useResource(load),v=data.value;
  const current=v&&v.period===period?v:null;
  return <section className="recap-page"><h1>Recap</h1>
    <Segmented label="Recap period" options={PERIODS} value={period} onChange={setPeriod}/>
    {data.phase==='loading'&&!current&&<Skeleton shape="card" label="Loading your recap…"/>}
    {data.phase==='error'&&!current&&<ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>}
    {current&&(isEmptyRecap(current)
      ?<EmptyState title={period==='week'?'No runs in the last 7 days':'No runs this year yet'} action={<Button to="/run">Start a run</Button>}>Your recap fills in after your first valid run: distance, active days, territory captured and your best run.</EmptyState>
      :<><RecapCard model={recapModel(current,units)}/><ShareRecap recap={current} units={units}/></>)}
    <Section><ListRow to="/seasons" icon="trophy" label="Season cards" subtitle="Badges from seasons that have ended"/></Section>
  </section>;
}
