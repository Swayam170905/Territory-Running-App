'use strict';
const {HTTP_STATUS}=require('../http/status');
const {verifyPassword}=require('../auth/passwords');
const {verifyGoogleIdToken,googleClaims}=require('../auth/google');
const {currentAccount,lockAccountWork,publicError}=require('./common');
const MS_PER_SECOND=1000;
/** A Google token used to confirm deletion must be at most 5 minutes old (30 s clock skew allowed). */
const MAX_REAUTH_TOKEN_AGE_S=300,CLOCK_SKEW_S=30;
const DELETION_TX_TIMEOUT_MS=30000;

/**
 * Account deletion with re-authentication (password, or a Google token issued in the last five minutes).
 * Runs in one transaction under the account lock; cascades delete personal rows and redacts free text elsewhere.
 * @param {object} deps prisma, config, jobs, exports, mailer, clock, verifyGoogle.
 * @returns {{remove:Function}} Service; throws 401 REAUTHENTICATION_REQUIRED on bad credentials. Idempotent for already-deleted accounts.
 */
function createDeletionService({prisma,config,jobs,exports,mailer,clock=()=>new Date(),verifyGoogle=token=>verifyGoogleIdToken(token,config)}) {
  const denied=()=>publicError(HTTP_STATUS.UNAUTHORIZED,'REAUTHENTICATION_REQUIRED','Confirm your password or sign in to Google again to delete this account.');
  async function remove(actor,input) {
    if(actor.authDeleted){await mailer?.eraseAccount?.(actor.authUser.id);return;}
    const before=await prisma.user.findUnique({where:{id:actor.authUser.id}});
    if(!before){await mailer?.eraseAccount?.(actor.authUser.id);return;}
    let googleSub=null;
    if(input.password!==undefined) {
      if(!await verifyPassword(input.password,before.passwordHash))throw denied();
    } else {
      try {
        const now=clock(),payload=await verifyGoogle(input.idToken),claims=googleClaims(payload,config.googleWebClientId,now);
        if(!Number.isInteger(payload.iat)||now.getTime()/MS_PER_SECOND-payload.iat>MAX_REAUTH_TOKEN_AGE_S||payload.iat>now.getTime()/MS_PER_SECOND+CLOCK_SKEW_S)throw Error('Fresh token required.');
        googleSub=claims.sub;
      } catch {throw denied();}
    }
    const files=await prisma.$transaction(async tx=>{
      await lockAccountWork(tx,actor.authUser.id);
      // All team deletion paths take the team lock before any member user lock.
      // Two members deleting concurrently cannot deadlock or promote a lost row.
      const membership=await tx.teamMember.findUnique({where:{userId:actor.authUser.id}});
      if(membership)await tx.$queryRaw`SELECT id FROM teams WHERE id=${membership.teamId}::uuid FOR UPDATE`;
      const user=await currentAccount(tx,actor,{allowMissing:true});if(!user)return [];
      if(input.password!==undefined&&user.passwordHash!==before.passwordHash)throw denied();
      if(googleSub&&!await tx.authIdentity.findUnique({where:{provider_providerSubject:{provider:'GOOGLE',providerSubject:googleSub}}})
        .then(identity=>identity?.userId===user.id))throw denied();
      const identities=await tx.authIdentity.findMany({where:{userId:user.id}});
      const names=await tx.displayNameHistory.findMany({where:{userId:user.id},select:{displayName:true}});
      const emails=[...new Set([user.email,...identities.map(row=>row.emailAtSignup)])];
      const identifiers=[user.id,user.username,user.email,user.displayName,...names.map(row=>row.displayName),
        ...identities.flatMap(row=>[row.emailAtSignup,row.providerSubject])].filter(Boolean);
      const context=JSON.stringify({identifiers});
      // Free-text references outside cascading rows also lose known aliases.
      await tx.$executeRaw`UPDATE run_flags SET details=NULL
        WHERE reporter_id=${user.id}::uuid OR resolver_id=${user.id}::uuid
          OR audit_note_mentions_account(details,${context}::jsonb)`;
      await tx.$executeRaw`UPDATE notifications SET title='Account activity',body=NULL
        WHERE user_id<>${user.id}::uuid AND (audit_note_mentions_account(title,${context}::jsonb)
          OR audit_note_mentions_account(body,${context}::jsonb))`;
      // Reports have no cascading foreign key to their targets: erase every report about this account, its
      // runs and its comments, and strip the free-text note from reports this account filed (the reporter id is SET NULL).
      await tx.$executeRaw`DELETE FROM content_reports WHERE
        (target_type='USER' AND target_id=${user.id}::uuid)
        OR (target_type='RUN' AND target_id IN (SELECT id FROM runs WHERE user_id=${user.id}::uuid))
        OR (target_type='COMMENT' AND target_id IN (SELECT c.id FROM run_comments c JOIN runs r ON r.id=c.run_id
          WHERE c.user_id=${user.id}::uuid OR r.user_id=${user.id}::uuid))`;
      await tx.$executeRaw`UPDATE content_reports SET note=NULL WHERE reporter_id=${user.id}::uuid`;
      await tx.runHex.updateMany({where:{prevOwnerId:user.id},data:{prevOwnerId:null}});
      await tx.loginAttempt.deleteMany({where:{email:{in:emails,mode:'insensitive'}}});
      const activeMembership=await tx.teamMember.findUnique({where:{userId:user.id}});
      if(activeMembership) {
        await tx.teamMember.delete({where:{userId:user.id}});
        const successor=await tx.teamMember.findFirst({where:{teamId:activeMembership.teamId},orderBy:[{joinedAt:'asc'},{userId:'asc'}]});
        if(!successor)await tx.team.delete({where:{id:activeMembership.teamId}});
        else if(activeMembership.role==='CAPTAIN')await tx.teamMember.update({where:{userId:successor.userId},data:{role:'CAPTAIN'}});
      }
      // Abort the live recording under the same account-work lock and transaction
      // as deletion. Concurrent ingest/finish cannot publish after this commit.
      await tx.run.updateMany({where:{userId:user.id,status:'ACTIVE',deletedAt:null},data:{deletedAt:new Date()}});
      const artifacts=await tx.dataExport.findMany({where:{userId:user.id},select:{id:true}});
      await mailer?.prepareErasure?.({userId:user.id,email:user.email});
      // Root deletion invokes the reviewed audit trigger while identity/history
      // aliases still exist; then cascades tokens, points, consents and keys.
      await tx.user.delete({where:{id:user.id}});
      return artifacts.map(row=>row.id);
    },{timeout:DELETION_TX_TIMEOUT_MS});
    await jobs.cancel(actor.authUser.id);
    // An unlink failure cannot resurrect data: the key was erased atomically.
    await exports.removeFiles(files).catch(()=>{});
    await mailer?.eraseAccount?.(actor.authUser.id);
  }
  return {remove};
}
module.exports={createDeletionService};
