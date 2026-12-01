'use strict';
const {lockAccountWork}=require('../profile/common');
const MS_PER_DAY=86400000,CLEANUP_INTERVAL_MS=3600000;
/** Runs purged per query page. */
const RETENTION_BATCH_SIZE=50;
/**
 * Hourly job that deletes raw GPS points older than POINT_RETENTION_DAYS, keeping the run summary and simplified route.
 * @param {{prisma:object,config:object,clock?:()=>Date}} deps Dependencies.
 * @returns {{cleanup:Function,start:Function}} cleanup() runs once; start() runs now and then hourly, returning a stop function.
 */
function createRunRetention({prisma,config,clock=()=>new Date()}){
  async function cleanup(){const now=clock(),cutoff=new Date(+now-config.pointRetentionDays*MS_PER_DAY);let cursor;
    // Runs already purged are skipped in SQL so the hourly scan stays proportional to new work.
    for(;;){const candidates=(await prisma.$queryRaw`SELECT id,user_id FROM runs WHERE (ended_at<=${cutoff} OR deleted_at<=${cutoff}) AND NOT (run_signals ? 'rawPointsPurgedAt') AND (${cursor??null}::uuid IS NULL OR id>${cursor??null}::uuid) ORDER BY id ASC LIMIT ${RETENTION_BATCH_SIZE}`).map(r=>({id:r.id,userId:r.user_id}));
      if(!candidates.length)break;
      for(const candidate of candidates)await prisma.$transaction(async tx=>{
        await lockAccountWork(tx,candidate.userId);await tx.$queryRaw`SELECT id FROM runs WHERE id=${candidate.id}::uuid FOR UPDATE`;
        const row=await tx.run.findUnique({where:{id:candidate.id}});if(!row||!((row.endedAt&&row.endedAt<=cutoff)||(row.deletedAt&&row.deletedAt<=cutoff)))return;
        if(row.runSignals.rawPointsPurgedAt)return;
        await tx.runPoint.deleteMany({where:{runId:row.id}});
        const signals={...row.runSignals,pointMeta:{},batches:{},rawPointsPurgedAt:now.toISOString(),segments:(row.runSignals.segments||[]).map(({pausePosition:_pause,resumePosition:_resume,...segment})=>segment)};
        await tx.run.update({where:{id:row.id},data:{runSignals:signals}});
      });cursor=candidates.at(-1).id;
    }
  }
  async function start(){await cleanup();let running=false;const timer=setInterval(()=>{if(running)return;running=true;cleanup().catch(()=>{}).finally(()=>{running=false;});},CLEANUP_INTERVAL_MS);timer.unref();return()=>clearInterval(timer);}
  return {cleanup,start};
}
module.exports={createRunRetention};
