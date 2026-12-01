import { useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Banner, Button, InlineNotice, Sheet } from '../ui/index.jsx';
import { errText, useOnline } from './shared.js';
import './social.css';

export const REASONS = [['SPAM', 'Spam or advertising'], ['HARASSMENT', 'Harassment or bullying'], ['INAPPROPRIATE', 'Inappropriate content'],
  ['CHEATING', 'Cheating or a fake run'], ['OTHER', 'Something else']];
const TITLES = { RUN: 'Report this run', COMMENT: 'Report this comment', USER: 'Report this runner' };

// Report flow: pick a reason, optional note, one tap to send. Repeat reports are a harmless no-op on the server.
export function ReportSheet({ targetType, targetId, onClose }) {
  const { auth } = useAuth(), online = useOnline(), [reason, setReason] = useState(''), [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(false);
  const send = async event => {
    event.preventDefault(); if (busy || !reason) return;
    setBusy(true); setError('');
    try { await auth.api.request('/api/reports', { method: 'POST', body: { targetType, targetId, reason, ...(note.trim() ? { note: note.trim() } : {}) } }); setDone(true); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return <Sheet title={TITLES[targetType] || 'Report'} onClose={onClose}>
    {done ? <div className="stack"><p role="status">Thanks. Your report was sent and will be reviewed. The runner is not told who reported them.</p><Button block onClick={onClose}>Done</Button></div>
      : <form className="stack" onSubmit={send}>
        {!online && <Banner tone="error">You are offline. Reconnect to send this report.</Banner>}
        <fieldset className="choice-list"><legend className="small">Why are you reporting this?</legend>
          {REASONS.map(([value, label]) => <label key={value} className="choice-row"><input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)}/><span>{label}</span></label>)}</fieldset>
        <div className="ui-field field"><label htmlFor="report-note">Details (optional)</label>
          <textarea id="report-note" rows={3} maxLength={300} value={note} onChange={e => setNote(e.target.value)}/></div>
        {error && <InlineNotice error>{error}</InlineNotice>}
        <Button type="submit" block loading={busy} disabled={!reason || !online} reason={!reason ? 'Choose a reason to continue.' : !online ? 'Reconnect to send.' : undefined}>Send report</Button>
        <Button type="button" variant="secondary" block onClick={onClose}>Cancel</Button></form>}
  </Sheet>;
}
