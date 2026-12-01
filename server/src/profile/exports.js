'use strict';
const {HTTP_STATUS}=require('../http/status');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {currentAccount,lockAccountWork,publicError}=require('./common');
const {databaseNow}=require('../auth/session-core');
const {recordDto}=require('./consents');
const {privacyDto}=require('./privacy');

const dto=row=>({id:row.id,status:row.status,createdAt:row.createdAt,expiresAt:row.expiresAt});
const {mileageOf}=require('../gear/service');
const MS_PER_HOUR=3600000;
/** Exports are downloadable for 24 hours. */
const EXPORT_LIFETIME_MS=24*MS_PER_HOUR;
const CLEANUP_INTERVAL_MS=MS_PER_HOUR;
const EXPORT_TX_TIMEOUT_MS=30000;
/** AES-256-GCM layout: 12-byte IV then 16-byte auth tag. */
const GCM_IV_BYTES=12,GCM_TAG_BYTES=16,GCM_HEADER_BYTES=GCM_IV_BYTES+GCM_TAG_BYTES;
const EXPORT_KEY_BYTES=32;
const UUID_LENGTH=36;
const PRIVATE_FILE_MODE=0o600,PRIVATE_DIR_MODE=0o700;
const JSON_INDENT=2;
const notificationTitles={HEX_LOST:'Territory changed',RUN_VALIDATED:'Run validated',RUN_FLAGGED:'Run flagged',BADGE_EARNED:'Badge earned',SEASON_ENDED:'Season ended',SYSTEM:'System notification',KUDOS:'Kudos',COMMENT:'Comment',FOLLOWER:'Follower',FOLLOW_REQUEST:'Follow request',TEAM:'Team',CHALLENGE:'Challenge',GOAL:'Goal'};
const stringify=value=>JSON.stringify(value,(_key,item)=>typeof item==='bigint'?String(item):item,JSON_INDENT);
/**
 * AES-256-GCM encrypts a JSON value. Layout: 12-byte IV | 16-byte tag | ciphertext.
 * @param {unknown} value JSON-serialisable value (BigInt becomes string).
 * @param {Buffer|Uint8Array} key 32-byte key.
 * @returns {Buffer} Encrypted bytes.
 */
function encrypt(value,key) {
  const iv=randomBytes(GCM_IV_BYTES),cipher=createCipheriv('aes-256-gcm',Buffer.from(key),iv);
  const ciphertext=Buffer.concat([cipher.update(stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]);
}
/**
 * Reverses encrypt().
 * @param {Buffer} buffer Encrypted bytes.
 * @param {Buffer|Uint8Array} key 32-byte key.
 * @returns {unknown} Parsed JSON. Throws when the tag does not verify.
 */
function decrypt(buffer,key) {
  const cipher=createDecipheriv('aes-256-gcm',Buffer.from(key),buffer.subarray(0,GCM_IV_BYTES));
  cipher.setAuthTag(buffer.subarray(GCM_IV_BYTES,GCM_HEADER_BYTES));
  return JSON.parse(Buffer.concat([cipher.update(buffer.subarray(GCM_HEADER_BYTES)),cipher.final()]).toString('utf8'));
}

/**
 * Collects the account's own data for export with explicit projections (no secrets, other people anonymised).
 * @param {object} tx Prisma transaction.
 * @param {string} userId User id.
 * @returns {Promise<object>} Export document (formatVersion 1).
 */
async function ownData(tx,userId) {
  // Explicit projections exclude passwords, hashes, session tokens, export keys,
  // push tokens, team invite codes and other people's coordinates/identities.
  const profile=await tx.user.findUnique({where:{id:userId},select:{id:true,username:true,email:true,displayName:true,
    avatarId:true,avatarColor:true,preferredUnits:true,bio:true,homeRegionId:true,createdAt:true,verifiedAt:true}});
  const privacy=await tx.userPrivacySetting.findUnique({where:{userId}});
  const consents=await tx.userConsent.findMany({where:{userId},orderBy:{id:'asc'},select:{id:true,type:true,version:true,accepted:true,createdAt:true}});
  const runs=await tx.run.findMany({where:{userId},orderBy:{startedAt:'asc'},select:{id:true,clientRunId:true,startedAt:true,endedAt:true,
    distanceM:true,durationS:true,routePolyline:true,h3Resolution:true,status:true,mockGps:true,appVersion:true,createdAt:true,runSignals:true,deletedAt:true,title:true,description:true,perceivedEffort:true,hiddenFromFeed:true,
    _count:{select:{kudos:true}},
    points:{orderBy:{seq:'asc'},select:{seq:true,lat:true,lng:true,recordedAt:true,accuracyM:true,speedMps:true,provider:true,isMock:true}},
    hexes:{select:{h3Index:true,outcome:true,prevOwnerId:true,createdAt:true}}}});
  runs.forEach(run=>{run.kudosReceived=run._count.kudos;delete run._count;run.hexes=run.hexes.map(({prevOwnerId,...hex})=>({...hex,previousOwner:prevOwnerId===null?null:prevOwnerId===userId?'You':'Runner'}));});
  const flags=await tx.runFlag.findMany({where:{OR:[{run:{userId}},{reporterId:userId},{resolverId:userId}]},
    select:{id:true,runId:true,run:{select:{userId:true}},reason:true,status:true,createdAt:true,resolvedAt:true,reporterId:true,resolverId:true}});
  const membership=await tx.teamMember.findUnique({where:{userId},select:{role:true,joinedAt:true,team:{select:{id:true,name:true,colorHex:true,createdAt:true}}}});
  // Own social data. Other runners are never named and their free text (comments on my runs) is omitted; only counts remain.
  const kudosGiven=await tx.runKudos.findMany({where:{userId},orderBy:[{createdAt:'asc'},{runId:'asc'}],select:{runId:true,createdAt:true}});
  const commentsWritten=await tx.runComment.findMany({where:{userId},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{id:true,runId:true,body:true,createdAt:true,deletedAt:true}});
  const commentsOnMyRuns=await tx.runComment.count({where:{run:{userId},userId:{not:userId},deletedAt:null}});
  const blocks=await tx.userBlock.findMany({where:{blockerId:userId},orderBy:[{createdAt:'asc'},{blockedId:'asc'}],select:{blockedId:true,createdAt:true}});
  const following=await tx.follow.findMany({where:{followerId:userId},orderBy:[{createdAt:'asc'},{followeeId:'asc'}],select:{followeeId:true,status:true,createdAt:true}});
  const followerCounts=await tx.follow.groupBy({by:['status'],where:{followeeId:userId},_count:{_all:true}});
  const reports=await tx.contentReport.findMany({where:{reporterId:userId},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{id:true,targetType:true,targetId:true,reason:true,note:true,status:true,createdAt:true}});
  const notifications=await tx.notification.findMany({where:{userId},orderBy:{createdAt:'asc'},select:{id:true,type:true,title:true,body:true,createdAt:true,readAt:true}});
  const notificationSettings=await tx.notificationPreference.findUnique({where:{userId},select:{pushEnabled:true,hexLost:true,kudos:true,comment:true,follower:true,team:true,challenge:true,goal:true,season:true,quietStartMin:true,quietEndMin:true,utcOffsetMin:true}});
  const devices=await tx.device.findMany({where:{userId},orderBy:{createdAt:'asc'},select:{platform:true,appVersion:true,lastSeenAt:true,createdAt:true}});
  const goalRows=await tx.goal.findMany({where:{userId},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{metric:true,period:true,targetValue:true,archivedAt:true,createdAt:true}});
  const gearRows=await tx.gear.findMany({where:{userId},orderBy:[{createdAt:'asc'},{id:'asc'}],select:{id:true,name:true,brand:true,kind:true,startDistanceM:true,retireAtM:true,retiredAt:true,createdAt:true}});
  const gearStats=await mileageOf(tx,userId,gearRows.map(g=>g.id));
  const seasonRows=await tx.seasonScore.findMany({where:{userId},orderBy:{seasonId:'asc'},select:{hexesHeld:true,distanceM:true,finalRank:true,season:{select:{name:true,startsAt:true,endsAt:true}}}});
  const challengeRows=await tx.challengeParticipant.findMany({where:{userId},orderBy:[{joinedAt:'asc'},{challengeId:'asc'}],select:{joinedAt:true,completedAt:true,challenge:{select:{title:true,metric:true,targetValue:true,startsAt:true,endsAt:true,teamId:true}}}});
  return {formatVersion:1,profile,privacy:privacy?{...privacyDto(privacy),homeHex:privacy.homeHex,hideRadiusM:privacy.hideRadiusM}:{profileVisibility:'PRIVATE',appearOnLeaderboards:false,shareRouteShapes:false},
    consents:consents.map(recordDto),runs,
    flags:flags.map(({run,runId,reporterId,resolverId,...flag})=>({...flag,runId:run.userId===userId?runId:null,
      runner:run.userId===userId?'You':'Runner',reporter:reporterId===null?null:reporterId===userId?'You':'Runner',
      resolver:resolverId===null?null:resolverId===userId?'You':'Runner'})),
    social:{kudosGiven,commentsWritten:commentsWritten.map(({deletedAt,...c})=>({...c,removed:deletedAt!==null,removedAt:deletedAt})),commentsOnMyRuns,
      blockedRunners:blocks.map(b=>({userId:b.blockedId,createdAt:b.createdAt})),
      following:following.map(f=>({userId:f.followeeId,status:f.status,createdAt:f.createdAt})),
      followers:{accepted:followerCounts.find(r=>r.status==='ACCEPTED')?._count._all||0,pendingRequests:followerCounts.find(r=>r.status==='PENDING')?._count._all||0},
      reportsFiled:reports},
    goals:goalRows,
    gear:gearRows.map(({id,...g})=>({...g,distanceM:g.startDistanceM+(gearStats.get(id)?.m??0),runCount:gearStats.get(id)?.n??0})),
    challenges:challengeRows.map(({challenge:{teamId,...c},...p})=>({...c,teamOnly:teamId!==null,...p})),
    seasonResults:seasonRows.map(({season,distanceM,...r})=>({season:season.name,startsAt:season.startsAt,endsAt:season.endsAt,...r,distanceM:Number(distanceM)})),
    notificationSettings:notificationSettings||null,pushDevices:devices,
    teams:membership?[membership]:[],notifications:notifications.map(row=>({...row,title:notificationTitles[row.type],body:row.type==='HEX_LOST'?'Runner captured territory you held.':null})),
    redactions:'Other runners are labelled Runner. Flag and notification free text is omitted because it can identify other people. Comments written by other runners are counted, not quoted. Team member lists, invite codes and authentication secrets are excluded.'};
}

/**
 * Data export: request, background build, encrypted storage for 24 h, download, and cleanup.
 * The only key lives in the database row, so deleting the row makes the file unreadable.
 * @param {object} deps prisma, jobs, directory, clock, cleanupAdditional.
 * @returns {{create:Function,get:Function,cleanup:Function,start:Function,removeFiles:Function,directory:string}} Service.
 */
function createExportService({prisma,jobs,directory=path.resolve(__dirname,'../../storage/exports'),clock=()=>new Date(),cleanupAdditional=async()=>{}}) {
  const file=id=>path.join(directory,`${id}.enc`);
  async function prepare(){await fs.mkdir(directory,{recursive:true,mode:PRIVATE_DIR_MODE});await fs.chmod(directory,PRIVATE_DIR_MODE);}
  const unlink=async id=>fs.rm(file(id),{force:true});
  async function build(userId,id,signal) {
    await prepare();
    try {
      await prisma.$transaction(async tx=>{
        await lockAccountWork(tx,userId);
        const user=await tx.user.findUnique({where:{id:userId},select:{id:true}});
        const row=await tx.dataExport.findFirst({where:{id,userId,status:'PENDING',expiresAt:{gt:clock()}}});
        if(!user||!row||signal.aborted)return;
        const payload=await ownData(tx,userId);
        if(signal.aborted)return;
        // Atomic publication is serialized with deletion. A crash can leave only
        // ciphertext; deleting metadata destroys its sole persisted key.
        const temp=path.join(directory,`${id}.tmp`);
        try {await fs.writeFile(temp,encrypt(payload,row.encryptionKey),{mode:PRIVATE_FILE_MODE,flag:'wx'});await fs.rename(temp,file(id));}
        finally {await fs.rm(temp,{force:true});}
        await tx.dataExport.update({where:{id},data:{status:'READY',completedAt:await databaseNow(tx)}});
      },{timeout:EXPORT_TX_TIMEOUT_MS});
    } catch {
      await unlink(id);
      await prisma.dataExport.updateMany({where:{id,userId,status:'PENDING'},data:{status:'FAILED',completedAt:clock()}});
      throw Error('Export could not be prepared.');
    }
  }
  async function create(actor) {
    const row=await prisma.$transaction(async tx=>{
      await lockAccountWork(tx,actor.authUser.id);const user=await currentAccount(tx,actor);const now=await databaseNow(tx);
      const expired=await tx.dataExport.findMany({where:{userId:user.id,expiresAt:{lte:now}},select:{id:true}});
      await tx.dataExport.deleteMany({where:{userId:user.id,expiresAt:{lte:now}}});
      for(const item of expired)await unlink(item.id);
      const existing=await tx.dataExport.findFirst({where:{userId:user.id,status:{in:['PENDING','READY']}}});
      if(existing)return existing;
      return tx.dataExport.create({data:{userId:user.id,encryptionKey:randomBytes(EXPORT_KEY_BYTES),createdAt:now,expiresAt:new Date(now.getTime()+EXPORT_LIFETIME_MS)}});
    });
    if(row.status==='PENDING')jobs.enqueue(actor.authUser.id,signal=>build(actor.authUser.id,row.id,signal));
    return {export:dto(row)};
  }
  async function get(actor,id) {
    if(actor.authDeleted)throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','The requested export was not found.');
    const result=await prisma.$transaction(async tx=>{
      await lockAccountWork(tx,actor.authUser.id);await currentAccount(tx,actor);
      const row=await tx.dataExport.findFirst({where:{id,userId:actor.authUser.id,expiresAt:{gt:clock()}}});
      if(!row)throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','The requested export was not found or has expired.');
      if(row.status==='PENDING')return {pending:true,export:dto(row)};
      if(row.status==='FAILED')throw publicError(HTTP_STATUS.CONFLICT,'EXPORT_FAILED','The export could not be prepared. Request a new one.');
      try {return {data:decrypt(await fs.readFile(file(row.id)),row.encryptionKey)};}
      catch {
        await tx.dataExport.update({where:{id},data:{status:'FAILED',completedAt:await databaseNow(tx)}});
        return {unavailable:true};
      }
    });
    if(result.unavailable)throw publicError(HTTP_STATUS.NOT_FOUND,'NOT_FOUND','This export is no longer available. Request a new one.');
    return result;
  }
  async function removeFiles(ids){for(const id of ids)await unlink(id);}
  async function cleanup() {
    await prepare();
    const expired=await prisma.dataExport.findMany({where:{expiresAt:{lte:clock()}},select:{id:true,userId:true}});
    for(const row of expired)await prisma.$transaction(async tx=>{
      await lockAccountWork(tx,row.userId);
      const removed=await tx.dataExport.deleteMany({where:{id:row.id,expiresAt:{lte:clock()}}});
      if(removed.count)await unlink(row.id);
    });
      // Only UUID filenames created by this service; never recurse into a user path.
    for(const name of await fs.readdir(directory))if(/^[0-9a-f-]{36}\.(enc|tmp)$/.test(name)) {
      // Recheck each ID after listing: a stale catalog snapshot must not unlink
      // a newly published export from another process. IDs are server UUIDs.
      if(!await prisma.dataExport.findUnique({where:{id:name.slice(0,UUID_LENGTH)},select:{id:true}}))
        await fs.rm(path.join(directory,name),{force:true});
    }
    await cleanupAdditional();
  }
  async function start() {
    await cleanup();
    for(const row of await prisma.dataExport.findMany({where:{status:'PENDING'},select:{id:true,userId:true}}))
      jobs.enqueue(row.userId,signal=>build(row.userId,row.id,signal));
    let running=false;const timer=setInterval(()=>{if(running)return;running=true;cleanup().catch(()=>{}).finally(()=>{running=false;});},CLEANUP_INTERVAL_MS);timer.unref();return ()=>clearInterval(timer);
  }
  return {create,get,cleanup,start,removeFiles,directory};
}
module.exports={createExportService,ownData,encrypt,decrypt};
