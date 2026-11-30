import { useCallback, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Avatar, Banner, Button, Dialog, EmptyState, ErrorState, InlineNotice, Sheet, Skeleton, useToast } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { ReportSheet } from './report.jsx';
import { errText, useOnline } from './shared.js';
import './social.css';

const when = iso => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function CommentActions({ comment, onClose, onDelete, onReport, onBlock }) {
  return <Sheet title="Comment options" onClose={onClose}><div className="stack">
    {comment.canDelete && <Button variant="secondary" block onClick={onDelete}>{comment.isMine ? 'Delete my comment' : 'Delete this comment'}</Button>}
    {!comment.isMine && <Button variant="secondary" block onClick={onReport}>Report comment</Button>}
    {!comment.isMine && comment.author.id && <Button variant="danger" block onClick={onBlock}>Block {comment.author.displayName}</Button>}
    <Button variant="ghost" block onClick={onClose}>Cancel</Button></div></Sheet>;
}

export function CommentsSheet({ runId, onClose, onCount }) {
  const { auth } = useAuth(), show = useToast(), online = useOnline();
  const load = useCallback(() => auth.api.request(`/api/runs/${runId}/comments?limit=20`), [auth, runId]), data = useResource(load);
  const [extra, setExtra] = useState({ items: [], cursor: undefined, busy: false, error: '' }), [text, setText] = useState('');
  const [posting, setPosting] = useState(false), [postError, setPostError] = useState(''), [menu, setMenu] = useState(null), [dialog, setDialog] = useState(null), [removed, setRemoved] = useState([]), [delta, setDelta] = useState(0);
  const v = data.value, items = v ? [...v.comments, ...extra.items].filter(c => !removed.includes(c.id)) : [];
  const cursor = extra.cursor === undefined ? v?.nextCursor : extra.cursor;
  const refresh = async () => { setExtra({ items: [], cursor: undefined, busy: false, error: '' }); setRemoved([]); setDelta(0); await data.reload(); };
  const more = async () => {
    setExtra(e => ({ ...e, busy: true, error: '' }));
    try { const r = await auth.api.request(`/api/runs/${runId}/comments?limit=20&cursor=${encodeURIComponent(cursor)}`); setExtra(e => ({ items: [...e.items, ...r.comments], cursor: r.nextCursor, busy: false, error: '' })); }
    catch (e) { setExtra(x => ({ ...x, busy: false, error: errText(e) })); }
  };
  const post = async event => {
    event.preventDefault(); if (posting || !text.trim()) return;
    setPosting(true); setPostError('');
    try { const r = await auth.api.request(`/api/runs/${runId}/comments`, { method: 'POST', body: { body: text.trim() } }); setText(''); setExtra(e => ({ ...e, items: [...e.items, r.comment] })); setDelta(d => d + 1); onCount?.((v?.count || 0) + delta + 1); }
    catch (e) { setPostError(e?.code === 'PROFILE_PRIVATE' ? 'Set your profile to Followers or Public to comment. Open Privacy to change it.' : errText(e)); }
    finally { setPosting(false); }
  };
  const remove = async comment => {
    setMenu(null);
    try { await auth.api.request(`/api/runs/${runId}/comments/${comment.id}`, { method: 'DELETE' }); setRemoved(r => [...r, comment.id]); setDelta(d => d - 1); show?.('Comment deleted.'); onCount?.(Math.max(0, (v?.count || 0) + delta - 1)); }
    catch (e) { show?.(errText(e)); }
  };
  const block = async comment => {
    setDialog(null);
    try { await auth.api.request(`/api/users/${comment.author.id}/block`, { method: 'PUT' }); show?.(`${comment.author.displayName} is blocked. Manage blocks in Privacy.`); await refresh(); }
    catch (e) { show?.(errText(e)); }
  };
  return <Sheet title="Comments" onClose={onClose}>
    {!online && <Banner tone="error">You are offline. Comments will load and send when you reconnect.</Banner>}
    {data.phase === 'loading' && !v && <Skeleton shape="row" lines={3} label="Loading comments…"/>}
    {data.phase === 'error' && !v && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {v && (items.length === 0 ? <EmptyState art="friends" compact title="No comments yet">Be the first to say something kind about this run.</EmptyState>
      : <ul className="comment-list" aria-label="Comments">{items.map(c => <li key={c.id} className="comment-row">
        <Avatar id={c.author.avatarId || 0} color={c.author.avatarColor} size={36}/>
        <div className="comment-body"><p className="comment-head"><strong dir="auto">{c.isMine ? 'You' : c.author.displayName}</strong><span>{when(c.createdAt)}</span></p><p className="comment-text" dir="auto">{c.body}</p></div>
        {(c.canDelete || !c.isMine) && <button type="button" className="ui-icon-button comment-more" aria-label={`Options for comment by ${c.isMine ? 'you' : c.author.displayName}`} onClick={() => setMenu(c)}><span aria-hidden="true">⋯</span></button>}
      </li>)}</ul>)}
    {extra.error && <InlineNotice error>{extra.error}</InlineNotice>}
    {cursor && <Button variant="secondary" block loading={extra.busy} onClick={more}>Load more comments</Button>}
    <form className="comment-form" onSubmit={post}>
      <div className="ui-field field"><label htmlFor="comment-text">Add a comment</label>
        <textarea id="comment-text" rows={2} maxLength={500} value={text} onChange={e => setText(e.target.value)} disabled={posting}/>
        <p className="field-help">{text.length}/500</p></div>
      {postError && <InlineNotice error>{postError}</InlineNotice>}
      <Button type="submit" block loading={posting} disabled={!text.trim() || !online} reason={!online ? 'Reconnect to send.' : undefined}>Post comment</Button>
    </form>
    {menu && <CommentActions comment={menu} onClose={() => setMenu(null)} onDelete={() => remove(menu)} onReport={() => { setDialog({ kind: 'report', comment: menu }); setMenu(null); }} onBlock={() => { setDialog({ kind: 'block', comment: menu }); setMenu(null); }}/>}
    {dialog?.kind === 'report' && <ReportSheet targetType="COMMENT" targetId={dialog.comment.id} onClose={() => setDialog(null)}/>}
    {dialog?.kind === 'block' && <Dialog title={`Block ${dialog.comment.author.displayName}?`} onClose={() => setDialog(null)}>
      <p>You will no longer see each other’s runs, kudos or comments. Any follow between you ends. You can unblock in Privacy.</p>
      <Button variant="danger" block onClick={() => block(dialog.comment)}>Block runner</Button><Button variant="secondary" block onClick={() => setDialog(null)}>Cancel</Button></Dialog>}
  </Sheet>;
}
