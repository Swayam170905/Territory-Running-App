'use strict';
const {haversine}=require('../runs/math');
const MAX_GAP_MS=30000;
const MS_PER_SECOND=1000;
/** A jump over 100 m faster than 8.5 m/s is ignored; a final partial split needs 50 m. */
const JUMP_CHECK_M=100,MAX_SPEED_MPS=8.5,MIN_PARTIAL_SPLIT_M=50;
// Splits are derived from stored points; paused or gapped stretches add neither
// distance nor time, so pace reflects moving time only.
/**
 * Per-kilometre (or mile) splits from points, skipping gaps over 30 s and implausible jumps.
 * @param {object[]} points Ordered points.
 * @param {number} unitM Split length in metres.
 * @returns {{splits:object[],movingDistanceM:number,movingDurationS:number}} Splits; a final partial split needs at least 50 m.
 */
function computeSplits(points,unitM){
  const splits=[];let acc=0,accMs=0,prev=null,total=0,totalMs=0;
  for(const p of points){
    if(p.accuracyM>50)continue;
    const stamp=+new Date(p.recordedAt);
    if(!prev){prev={...p,stamp};continue;}
    const dt=stamp-prev.stamp,d=haversine(prev,p);
    if(dt<=0||dt>MAX_GAP_MS||(d>JUMP_CHECK_M&&d/(dt/MS_PER_SECOND)>MAX_SPEED_MPS)){prev={...p,stamp};continue;}
    if(d<Math.max(8,p.accuracyM,prev.accuracyM)){continue;}
    let remainD=d,remainMs=dt;
    while(acc+remainD>=unitM){
      const need=unitM-acc,share=remainMs*(need/remainD);
      splits.push({index:splits.length+1,distanceM:unitM,durationS:Math.round((accMs+share)/MS_PER_SECOND)});
      remainD-=need;remainMs-=share;acc=0;accMs=0;
    }
    acc+=remainD;accMs+=remainMs;total+=d;totalMs+=dt;prev={...p,stamp};
  }
  if(acc>=MIN_PARTIAL_SPLIT_M&&accMs>0)splits.push({index:splits.length+1,distanceM:Math.round(acc),durationS:Math.round(accMs/MS_PER_SECOND),partial:true});
  return {splits,movingDistanceM:Math.round(total),movingDurationS:Math.round(totalMs/MS_PER_SECOND)};
}
module.exports={computeSplits};
