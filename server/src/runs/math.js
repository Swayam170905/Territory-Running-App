'use strict';
const EARTH_M=6371008.8;
const DEGREES_PER_HALF_TURN=180;
const radians=n=>n*Math.PI/DEGREES_PER_HALF_TURN;
/** Speed checks use a 60-second sustained window unless game_settings overrides it. */
const DEFAULT_SUSTAINED_WINDOW_MS=60000;
/**
 * Great-circle distance between two points.
 * @param {{lat:number,lng:number}} a First point.
 * @param {{lat:number,lng:number}} b Second point.
 * @returns {number} Metres; clamped so rounding never yields NaN.
 */
function haversine(a,b){const lat=radians(b.lat-a.lat),lng=radians(b.lng-a.lng);const h=Math.sin(lat/2)**2+Math.cos(radians(a.lat))*Math.cos(radians(b.lat))*Math.sin(lng/2)**2;return 2*EARTH_M*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));}
/**
 * Missing ranges in an ascending list of point sequence numbers (starting at 0).
 * @param {number[]} sequences Sorted sequence numbers.
 * @returns {{from:number,to:number}[]} Gaps; empty when contiguous.
 */
function sequenceGaps(sequences){let next=0;const gaps=[];for(const seq of sequences){if(seq>next)gaps.push({from:next,to:seq-1});next=seq+1;}return gaps;}
/**
 * Google encoded-polyline (1e-5 precision) of a point list.
 * @param {{lat:number,lng:number}[]} points Points.
 * @returns {string} Encoded polyline; empty string for no points.
 */
function encodePolyline(points){let result='',lat=0,lng=0;function encode(delta){let n=delta<0?~(delta<<1):delta<<1;let text='';while(n>=32){text+=String.fromCharCode((32|(n&31))+63);n>>>=5;}return text+String.fromCharCode(n+63);}for(const p of points){const a=Math.round(p.lat*1e5),b=Math.round(p.lng*1e5);result+=encode(a-lat)+encode(b-lng);lat=a;lng=b;}return result;}
// Fastest sustained speed (m/s) over any window of at least windowMs inside one
// continuous segment. samples: [{t,d,start}] with d the cumulative accepted distance.
// The shortest window >= windowMs ending at each sample is used, and idle time
// stays inside the window, so driving mixed with standing still is still caught.
/**
 * Fastest sustained speed over any window of at least windowMs inside one continuous segment; idle time stays inside the window.
 * @param {{t:number,d:number,start:boolean}[]} samples Time (ms), cumulative accepted distance (m), segment-start flag.
 * @param {number} windowMs Minimum window length.
 * @returns {number} Peak speed in m/s; 0 when no window is long enough.
 */
function peakWindowSpeed(samples,windowMs){
  let peak=0,from=0;
  for(let i=0;i<samples.length;i++){
    if(samples[i].start){from=i;continue;}
    while(from<i-1&&samples[i].t-samples[from+1].t>=windowMs)from++;
    const span=samples[i].t-samples[from].t;
    if(span>=windowMs)peak=Math.max(peak,(samples[i].d-samples[from].d)/(span/1000));
  }
  return peak;
}
// Raw samples are never overwritten. Distance acceptance/trace simplification
// happens only here on the server, within segments and bounded time gaps.
/**
 * Builds the run summary: accepted distance, moving time, segments, polylines, outliers and speed checks.
 * @param {object[]} points Ordered raw points.
 * @param {object[]} signals Pause/resume and other control signals.
 * @param {Date} startedAt Run start.
 * @param {Date} endedAt Run end.
 * @param {{windowMs?:number}} [options] Sustained-speed window (default 60 s).
 * @returns {object} Summary; zero distance for runs without trusted fixes.
 */
function summarize(points,signals,startedAt,endedAt,{windowMs=DEFAULT_SUSTAINED_WINDOW_MS}={}){
  const metadata=signals.pointMeta||{},segments=signals.segments||[];
  const trace=[],gaps=[],outliers=[],samples=[];let anchor=null,previous=null,distance=0,accepted=0;
  for(const p of points){
    const m=metadata[p.seq]||{},stamp=+new Date(p.recordedAt),segment=m.segmentId||segments.find(s=>stamp>=+new Date(s.startedAt)&&(!s.endedAt||stamp<=+new Date(s.endedAt)))?.id||'legacy';
    const breakPath=previous&&(segment!==previous.segment||stamp-previous.stamp>30000||p.seq!==previous.seq+1);
    if(previous&&stamp-previous.stamp>2000)gaps.push({fromSeq:previous.seq,toSeq:p.seq,durationMs:stamp-previous.stamp,interpolate:!breakPath});
    if(breakPath){anchor=null;trace.push(null);}
    previous={seq:p.seq,stamp,segment};
    if(p.accuracyM>50||(stamp-+new Date(startedAt)<15000&&p.accuracyM>25))continue;
    if(anchor&&stamp-anchor.stamp>30000){gaps.push({fromSeq:anchor.seq,toSeq:p.seq,durationMs:stamp-anchor.stamp,interpolate:false,reason:'ACCURACY_GAP'});anchor=null;trace.push(null);}
    if(!anchor){anchor={...p,stamp,segment};trace.push(p);samples.push({t:stamp,d:distance,start:true});accepted++;continue;}
    const delta=haversine(anchor,p),seconds=(stamp-anchor.stamp)/1000;
    if(seconds<=0)continue;
    if(delta>100&&delta/seconds>8.5){outliers.push(p.seq);continue;}
    if(delta<Math.max(8,p.accuracyM,anchor.accuracyM))continue;
    distance+=delta;anchor={...p,stamp,segment};trace.push(p);samples.push({t:stamp,d:distance,start:false});accepted++;
  }
  const durationMs=segments.length?segments.reduce((sum,s)=>sum+Math.max(0,+new Date(s.endedAt||endedAt)-+new Date(s.startedAt)),0):+endedAt-+startedAt;
  // Each trace segment is decimated independently; gaps/pauses never get joined.
  const raw=[[]];for(const p of trace){if(p)raw.at(-1).push(p);else if(raw.at(-1).length)raw.push([]);}
  const routeSegments=raw.filter(s=>s.length).map(s=>{const stride=Math.max(1,Math.ceil(s.length/512));return s.filter((_,i)=>i%stride===0||i===s.length-1);});
  return {distanceM:Math.round(distance),durationS:Math.max(1,Math.round(durationMs/1000)),acceptedPoints:accepted,gaps,outlierSeqs:outliers,peakWindowMps:Math.round(peakWindowSpeed(samples,windowMs)*100)/100,
    routeSegments:routeSegments.map(s=>encodePolyline(s)),polyline:JSON.stringify({version:1,segments:routeSegments.map(s=>encodePolyline(s))})};
}
module.exports={peakWindowSpeed,haversine,sequenceGaps,encodePolyline,summarize};
