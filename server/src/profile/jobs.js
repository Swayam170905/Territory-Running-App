'use strict';
const {createLogger}=require('../http/logger');

// Future recording/claim workers register an AbortController here and acquire
// lockAccountWork before publishing. Deletion cancels only after its commit.
/**
 * Per-account background job registry (exports today). Deletion aborts and
 * awaits an account's jobs; drain() waits for all jobs on shutdown.
 * @param {Function|object} [logger] Line sink or structured logger.
 * @returns {{enqueue:Function,cancel:Function,drain:Function}} Registry. Job failures are logged as a fixed event only.
 */
function createAccountJobs(logger=()=>{}) {
  const log=createLogger(logger);
  const work=new Map();
  function enqueue(userId,task) {
    const controller=new AbortController();
    const entry={controller,promise:null};
    if(!work.has(userId))work.set(userId,new Set());
    work.get(userId).add(entry);
    entry.promise=Promise.resolve().then(()=>task(controller.signal)).catch(()=>{
      log.warn({event:'account_job_failed'});
    }).finally(()=>{const entries=work.get(userId);entries?.delete(entry);if(!entries?.size)work.delete(userId);});
    return entry.promise;
  }
  async function cancel(userId) {
    const entries=[...(work.get(userId)||[])];
    entries.forEach(entry=>entry.controller.abort());
    await Promise.all(entries.map(entry=>entry.promise));
  }
  async function drain() {await Promise.all([...work.values()].flatMap(entries=>[...entries].map(entry=>entry.promise)));}
  return {enqueue,cancel,drain};
}
module.exports={createAccountJobs};
