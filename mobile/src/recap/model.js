import {distanceLabel,timeLabel,paceLabel} from '../runs/format.js';
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
const dateText=v=>new Date(v).toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
export const isEmptyRecap=r=>!r||!(r.runs>0);
export function periodLabel(r){
  if(!r)return '';
  if(r.period==='year')return String(new Date(r.from).getUTCFullYear());
  return `${dateText(r.from)} – ${dateText(new Date(Date.parse(r.to)-1))}`;
}
// One model feeds both the on-screen card and the exported PNG, so they can never disagree.
export function recapModel(r,units='km'){
  const hero=r.hexesCaptured>0?{value:String(r.hexesCaptured),label:r.hexesCaptured===1?'hex captured':'hexes captured'}:{value:(r.distanceM/(units==='mi'?1609.344:1000)).toFixed(1),label:`${units} run`};
  const stats=[
    {key:'distance',label:'Distance',value:distanceLabel(r.distanceM,units)},
    {key:'runs',label:'Runs',value:String(r.runs)},
    {key:'days',label:'Active days',value:String(r.activeDays)},
    {key:'streak',label:'Best streak',value:plural(r.bestStreakDays,'day','days')},
    {key:'best',label:'Best run',value:r.bestRun?distanceLabel(r.bestRun.distanceM,units):'—'},
    {key:'pace',label:'Average pace',value:paceLabel(r.distanceM,r.durationS,units)},
  ];
  if(r.hexesCaptured>0)stats.unshift({key:'time',label:'Time',value:timeLabel(r.durationS)});
  return {title:r.period==='year'?'My year in territory':'My week in territory',period:periodLabel(r),hero,stats:stats.slice(0,6)};
}
export function recapText(r,units='km'){
  const m=recapModel(r,units);
  return `${m.title} (${m.period}): ${plural(r.hexesCaptured,'hex','hexes')} captured, ${distanceLabel(r.distanceM,units)} over ${plural(r.runs,'run','runs')}, ${plural(r.activeDays,'active day','active days')}.`;
}
