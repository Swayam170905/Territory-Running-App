'use strict';
// Process-wide hand-off between notification creation (inside a request transaction) and the push sender.
// createApp installs the sender; with no sender installed (tests, push off) scheduling is a no-op.
let scheduler = null;
/**
 * Installs the function that sends push for a notification id (set once at startup).
 * @param {(id:string)=>void} fn Scheduler.
 * @returns {void}
 */
const setPushScheduler = (fn) => { scheduler = fn; };
/**
 * Schedules push delivery after commit; errors are swallowed so push never breaks a request.
 * @param {string} notificationId Notification id.
 * @returns {void}
 */
const schedulePush = (notificationId) => { try { scheduler?.(notificationId); } catch { /* push must never break a request */ } };
module.exports = { setPushScheduler, schedulePush };
