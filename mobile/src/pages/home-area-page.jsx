import {useCallback,useRef,useState} from 'react';
import {useAuth} from '../auth/context.jsx';
import {friendlyMessage} from '../auth/errors.js';
import {Notice} from '../components/forms.jsx';
import {useResource} from './use-resource.js';
import {SettingsFrame,ResourceState} from './profile-pages.jsx';
import {Button} from '../ui/index.jsx';

export const HIDE_RADII=[100,200,500,1000];
export const radiusLabel=m=>m>=1000?`${m/1000} km`:`${m} m`;
const GEO_ERRORS={1:'Location permission is off. Allow location for this app in your phone settings and try again.',
  2:'Your phone could not find its position. Move somewhere with a clearer sky and try again.',3:'Finding your position took too long. Try again.'};
// One-shot fix. Coordinates only live inside this call and the request body; they are never stored or shown.
export function currentFix(geolocation) {
  return new Promise((resolve,reject)=>{
    if(!geolocation){reject(Object.assign(new Error('unsupported'),{geo:true,message:'This phone cannot share its location with the app.'}));return;}
    geolocation.getCurrentPosition(pos=>resolve({lat:pos.coords.latitude,lng:pos.coords.longitude}),
      err=>reject(Object.assign(new Error('geo'),{geo:true,message:GEO_ERRORS[err?.code]||GEO_ERRORS[2]})),
      {enableHighAccuracy:true,maximumAge:0,timeout:20000});
  });
}
export function HomeAreaPage({geolocation=typeof navigator!=='undefined'?navigator.geolocation:undefined}) {
  const {auth}=useAuth(),load=useCallback(()=>auth.api.request('/api/me/privacy'),[auth]),data=useResource(load);
  const [radius,setRadius]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[override,setOverride]=useState(null),working=useRef(false);
  const privacy=override||data.value?.privacy,set=Boolean(privacy?.homeSet),chosen=radius??privacy?.hideRadiusM??200;
  async function run(body,done,pre) {
    if(working.current)return;working.current=true;setBusy(true);setError('');setMessage('');
    try {const extra=pre?await pre():{};const res=await auth.api.request('/api/me/privacy',{method:'PATCH',body:{...body,...extra}});setOverride(res.privacy);setRadius(null);setMessage(done);}
    catch(failure){setError(failure?.geo?failure.message:friendlyMessage(failure));}
    finally{working.current=false;setBusy(false);}
  }
  const useHere=()=>run({hideRadiusM:chosen},'Home area saved. Your exact spot is not stored or shown.',async()=>{const f=await currentFix(geolocation);return {homeLat:f.lat,homeLng:f.lng};});
  const clear=()=>run({homeLat:null,homeLng:null},'Home area cleared. Your routes and territory near home are visible again.');
  const saveRadius=()=>run({hideRadiusM:chosen},'Radius saved.');
  return <SettingsFrame title="Hide my home area"><ResourceState data={data} label="home area"/>{data.phase==='ready'&&<>
    <p className="field-help">Other runners will not see the start or end of your routes, or territory you hold, within this distance of home. You always see everything.</p>
    <p role="status" className="small"><strong>{set?`Home area is on (${radiusLabel(privacy.hideRadiusM)})`:'Home area is off'}</strong></p>
    <fieldset className="choice-list" disabled={busy}><legend>Hide within</legend>
      {HIDE_RADII.map(m=><label key={m}><span>{radiusLabel(m)}</span><input type="radio" name="hideRadiusM" value={m} checked={chosen===m} onChange={()=>setRadius(m)}/></label>)}</fieldset>
    <div className="stack">
      <Button block loading={busy} onClick={useHere}>{set?'Move to my current location':'Use my current location'}</Button>
      {set&&chosen!==privacy.hideRadiusM&&<Button block variant="secondary" disabled={busy} onClick={saveRadius}>Save radius</Button>}
      {set&&<Button block variant="secondary" disabled={busy} onClick={clear}>Clear home area</Button>}
    </div>
    <p className="small">Stand at home, then tap the button once. Your phone gives one position, the server keeps only a rough area about 50 m wide, and the position itself is never saved or shown.</p>
    <Notice error>{error}</Notice><Notice>{message}</Notice></>}</SettingsFrame>;
}
