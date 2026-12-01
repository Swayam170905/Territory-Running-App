export const METRES_PER_MILE=1609.344;
export function distanceLabel(metres,units='km'){return `${(Math.max(0,metres||0)/(units==='mi'?METRES_PER_MILE:1000)).toFixed(2)} ${units==='mi'?'mi':'km'}`;}
export function timeLabel(seconds){const value=Math.max(0,Math.floor(seconds||0));return value>=3600?`${Math.floor(value/3600)}:${String(Math.floor(value/60)%60).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`:`${Math.floor(value/60)}:${String(value%60).padStart(2,'0')}`;}
export function paceLabel(metres,seconds,units='km'){if(!(metres>0&&seconds>0))return '—';return `${timeLabel(Math.round(seconds*(units==='mi'?METRES_PER_MILE:1000)/metres))} /${units==='mi'?'mi':'km'}`;}
// Decode each server segment separately. A missing sample, pause or long gap
// never produces a connecting SVG line. Bound work on an untrusted response.
export function decodeRoute(encodedSegments=[]){
  let remaining=20000;
  const segments=[];
  for(const encoded of encodedSegments.slice(0,1000)){
    if(typeof encoded!=='string'||encoded.length>400000)continue;
    const points=[];let index=0,lat=0,lng=0;
    function next(){let result=0,shift=0,b;do{if(index>=encoded.length||shift>30)throw Error('Invalid route');b=encoded.charCodeAt(index++)-63;if(b<0||b>63)throw Error('Invalid route');result+=(b&31)*2**shift;shift+=5;}while(b>=32);return result&1?-(Math.floor(result/2)+1):Math.floor(result/2);}
    try{while(index<encoded.length&&remaining>0){lat+=next();lng+=next();if(Math.abs(lat)>9000000||Math.abs(lng)>18000000)throw Error('Invalid route');points.push([lng/1e5,lat/1e5]);remaining--;}}catch{continue;}
    if(points.length)segments.push(points);
    if(!remaining)break;
  }
  return segments;
}
export function routePaths(encodedSegments=[]){
  const segments=decodeRoute(encodedSegments),all=segments.flat();if(!all.length)return [];
  const lat0=all[0][1]*Math.PI/180,project=([lng,lat])=>[lng*Math.cos(lat0),-lat];
  const projected=segments.map(segment=>segment.map(project)),flat=projected.flat();
  const xs=flat.map(p=>p[0]),ys=flat.map(p=>p[1]),left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top,scale=260/Math.max(width,height,.00001);
  return projected.map(points=>points.map(([x,y],i)=>`${i?'L':'M'}${(20+(260-width*scale)/2+(x-left)*scale).toFixed(2)},${(20+(260-height*scale)/2+(y-top)*scale).toFixed(2)}`).join(' '));
}
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
export function claimTiles(claim={}){
 return [{key:'claimed',label:'Claimed',value:claim.claimed||0},{key:'captured',label:'Taken from others',value:claim.capturedFromOthers||0},
  {key:'lost',label:'Lost since',value:claim.lost||0},{key:'held',label:'Held now',value:claim.heldNow||0}];
}
export function verdictText(result){
 if(result.status==='VALID')return result.claim.claimed?`You claimed ${plural(result.claim.claimed,'hex','hexes')}`:'No new territory this time';
 if(result.status==='FLAGGED')return 'Held for review';
 if(result.status==='REJECTED')return 'Too short to claim';
 return 'Checking this run';
}
// Plain wording for every flag a runner can meet: what happened, kindly, and
// one next step. Unknown codes are ignored rather than shown raw.
export const FLAG_INFO={
 MOCK_LOCATION:{text:'We saw a mock or fake location on this phone.',next:'Turn off any mock-location app in Developer options, then run again.'},
 SPEED_LIMIT:{text:'Your pace was faster than a person can run.',next:'If you were on a bike or in a vehicle, that is fine, it just cannot claim territory. Run or walk next time.'},
 VEHICLE_PATTERN:{text:'Part of this run looked like it was in a vehicle.',next:'Run or walk the whole way next time and it can count.'},
 GPS_JUMP:{text:'The GPS trace jumped between places.',next:'Wait for a steady GPS signal before you start, and avoid tall buildings or tunnels.'},
 TOO_SHORT:{text:'Runs need about 100 m of movement to claim territory.',next:'Your run is saved. Go a little further next time and it can count.'},
 RESTRICTED_ZONE:{text:'Part of your route crossed an area where claiming is not allowed.',next:'The rest of your run still counts. Choose a route that avoids the marked areas.'},
 FUTURE_TIMESTAMP:{text:'Your phone clock looks ahead of real time.',next:'Check your phone clock: turn on automatic date and time. We will retry by ourselves.'},
 CLOCK_OUT_OF_SYNC:{text:'Your phone clock looks out of sync.',next:'Check your phone clock: turn on automatic date and time, then try again.'}
};
export function flagCodes(result={}){return [...new Set([...(result.reasons||[]),...(result.flags||[]).map(f=>f.reason)])].filter(code=>FLAG_INFO[code]);}
export function flagText(result){
 const text=flagCodes(result).map(code=>FLAG_INFO[code].text).join(' ');
 if(result.status==='FLAGGED')return `No territory was claimed. ${text}`.trim();
 return text;
}
export function nextStepText(result){
 const steps=[...new Set(flagCodes(result).map(code=>FLAG_INFO[code].next))].join(' ');
 if(result.status==='FLAGGED')return steps||'Nothing to do right now. Your run stays in history while it is checked.';
 if(result.status==='REJECTED')return steps||'Your run is saved. Go a little further next time and it can count.';
 return steps;
}
// Friendly wording for request errors a runner can meet while recording.
export function runErrorText(error){
 const code=error?.code;
 if(code==='FUTURE_TIMESTAMP'||code==='CLOCK_OUT_OF_SYNC')return `${FLAG_INFO[code].text} ${FLAG_INFO[code].next}`;
 return null;
}
export const isGoneStatus=status=>status===404||status===410;
export function statusLabel(status){return {VALID:'Validated',FLAGGED:'Held for review',REJECTED:'Not counted',PENDING_VALIDATION:'Pending validation',ACTIVE:'Active'}[status]||String(status||'').toLowerCase();}
