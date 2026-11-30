import {useCallback,useEffect,useState} from 'react';
import {useAuth} from '../auth/context.jsx';
import {ActionBar,Button,EmptyState,ErrorState,Hero,Icon,InlineNotice,ListRow,Section,SegmentedControl,Skeleton} from '../ui/index.jsx';
import {useResource} from '../pages/use-resource.js';
import {useUnits} from '../stats/pages.jsx';
import {canShare} from '../stats/share.js';
import {isEmptyRecap,recapModel,recapText} from './model.js';
import {renderRecapPng} from './card.js';
import {shareRecap} from './share.js';

const PERIODS=[{value:'week',label:'Last 7 days'},{value:'year',label:'This year'}];

// tone ember = season results (records and seasons are the only Ember moments).
export function RecapCard({model,tone}){
  return <figure className={`recap-card${tone==='ember'?' recap-card--ember':''}`} aria-label={`${model.title}, ${model.period}`}>
    <figcaption className="recap-top"><span>Territory</span><span>{model.period}</span></figcaption>
    <h2 className="recap-title">{model.title}</h2>
    <p className="recap-hero"><span className="recap-hero-value">{model.hero.value}</span><span className="recap-hero-label">{model.hero.label}</span></p>
    <dl className="recap-stats">{model.stats.map(s=><div key={s.key}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>
  </figure>;
}
function ShareRecap({recap,units}){
  const [ok,setOk]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let live=true;canShare().then(v=>{if(live)setOk(v);}).catch(()=>{});return()=>{live=false;};},[]);
  if(!ok)return <InlineNotice className="share-unavailable">Sharing is not available on this device.</InlineNotice>;
  const share=async()=>{
    setBusy(true);setError('');
    try{const base64=await renderRecapPng(recapModel(recap,units));await shareRecap({base64,text:recapText(recap,units)});}
    catch{setError('Could not create the recap image. Try again.');}
    finally{setBusy(false);}
  };
  return <ActionBar note={error?<InlineNotice error>{error}</InlineNotice>:undefined}>
    <Button block loading={busy} onClick={share}><Icon name="share" width="18" height="18"/>Share recap</Button>
  </ActionBar>;
}
export function RecapPage(){
  const {auth}=useAuth(),units=useUnits(),[period,setPeriod]=useState('week');
  const load=useCallback(()=>auth.api.request(`/api/me/stats/recap?period=${period}`),[auth,period]),data=useResource(load),v=data.value;
  const current=v&&v.period===period?v:null;
  const ready=current&&!isEmptyRecap(current);
  return <><section className="recap-page"><Hero title="Recap" large={false} lead={PERIODS.find(p=>p.value===period).label}>
    <SegmentedControl label="Recap period" options={PERIODS} value={period} onChange={setPeriod}/>
    {data.phase==='loading'&&!current&&<Skeleton shape="card" label="Loading your recap…"/>}
    {data.phase==='error'&&!current&&<ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>}
    {current&&(isEmptyRecap(current)
      ?<EmptyState art="runs" title={period==='week'?'No runs in the last 7 days':'No runs this year yet'} action={<Button to="/run">Start a run</Button>}>Your recap fills in after your first valid run: distance, active days, territory captured and your best run.</EmptyState>
      :<RecapCard model={recapModel(current,units)}/>)}
    </Hero>
    <Section><ListRow to="/seasons" icon="trophy" label="Season cards" subtitle="Badges from seasons that have ended"/></Section>
  </section>{ready&&<ShareRecap recap={current} units={units}/>}</>;
}
