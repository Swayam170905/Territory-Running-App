'use strict';
// Process-wide hand-off between notification creation (inside a request transaction) and the push sender.
// createApp installs the sender; with no sender installed (tests, push off) scheduling is a no-op.
let scheduler = null;
const setPushScheduler = (fn) => { scheduler = fn; };
const schedulePush = (notificationId) => { try { scheduler?.(notificationId); } catch { /* push must never break a request */ } };
module.exports = { setPushScheduler, schedulePush };
