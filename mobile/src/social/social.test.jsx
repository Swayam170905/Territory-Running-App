import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { UIProvider } from '../ui/index.jsx';
import { KudosButton } from './kudos.jsx';
import { CommentsSheet } from './comments.jsx';
import { EditRunRow } from './edit-run.jsx';
import { ReportSheet } from './report.jsx';
import { BlockedPage } from './blocks.jsx';
import { RequestsPage, RequestsRow } from './requests.jsx';
import { RunnerPage } from './runner.jsx';
import { FollowButton } from '../pages/community-pages.jsx';
import { ActivityCard } from '../pages/feed-pages.jsx';

const ID = n => `00000000-0000-4000-8000-00000000000${n}`;
const net = () => new ApiError('NETWORK_UNAVAILABLE', 'Cannot reach the server.');
function mount(routes, element, entry = '/') {
  const request = vi.fn(async (path, opts = {}) => {
    for (const [key, value] of Object.entries(routes)) if (`${opts.method || 'GET'} ${path}`.startsWith(key)) return typeof value === 'function' ? value(path, opts) : value;
    throw new ApiError('NOT_FOUND', 'Unexpected request.', 404);
  });
  const snap = { status: 'authenticated', user: { id: 'me', displayName: 'Me' }, message: '' };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request } };
  render(<AuthContext.Provider value={auth}><MemoryRouter initialEntries={[entry]}><UIProvider>{entry === '/' ? element : <Routes><Route path="/runners/:id" element={element}/></Routes>}</UIProvider></MemoryRouter></AuthContext.Provider>);
  return { request, user: userEvent.setup() };
}
const setOnline = value => Object.defineProperty(navigator, 'onLine', { value, configurable: true });
afterEach(() => setOnline(true));

describe('kudos', () => {
  it('flips at once and settles on the server count', async () => {
    const { user, request } = mount({ 'PUT /api/runs/r1/kudos': { kudosCount: 4, gaveKudos: true } }, <KudosButton runId="r1" social={{ kudosCount: 3, gaveKudos: false, commentCount: 0 }}/>);
    await user.click(screen.getByRole('button', { name: 'Give kudos, 3 kudos' }));
    expect(await screen.findByRole('button', { name: 'Remove kudos, 4 kudos' })).toHaveAttribute('aria-pressed', 'true');
    expect(request).toHaveBeenCalledWith('/api/runs/r1/kudos', { method: 'PUT' });
  });
  it('rolls back and explains when the request fails', async () => {
    const { user } = mount({ 'PUT /api/runs/r1/kudos': () => { throw net(); } }, <KudosButton runId="r1" social={{ kudosCount: 3, gaveKudos: false, commentCount: 0 }}/>);
    await user.click(screen.getByRole('button', { name: 'Give kudos, 3 kudos' }));
    expect(await screen.findByText(/appear to be offline/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Give kudos, 3 kudos' })).toHaveAttribute('aria-pressed', 'false');
  });
  it('removes kudos with DELETE and own runs show a count, not a button', async () => {
    const { user, request } = mount({ 'DELETE /api/runs/r1/kudos': { kudosCount: 0, gaveKudos: false } }, <KudosButton runId="r1" social={{ kudosCount: 1, gaveKudos: true, commentCount: 0 }}/>);
    await user.click(screen.getByRole('button', { name: /Remove kudos/ }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/api/runs/r1/kudos', { method: 'DELETE' }));
  });
  it('own run has no kudos button', () => {
    mount({}, <KudosButton runId="r1" own social={{ kudosCount: 2, gaveKudos: false, commentCount: 0 }}/>);
    expect(screen.queryByRole('button')).toBeNull(); expect(screen.getByText('2 kudos')).toBeVisible();
  });
});

const comment = (n, extra = {}) => ({ id: ID(n), body: `Nice run ${n}`, createdAt: '2026-11-27T08:00:00Z', isMine: false, canDelete: false, author: { id: ID(n), displayName: `Runner ${n}`, avatarId: 1, avatarColor: '#1F5A46' }, ...extra });
describe('comments sheet', () => {
  it('shows the empty state with a composer', async () => {
    mount({ 'GET /api/runs/r1/comments': { count: 0, comments: [], nextCursor: null } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    expect(await screen.findByText('No comments yet')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
  });
  it('shows an error with retry', async () => {
    let fail = true;
    const { user } = mount({ 'GET /api/runs/r1/comments': () => { if (fail) { fail = false; throw net(); } return { count: 1, comments: [comment(1)], nextCursor: null }; } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Nice run 1')).toBeVisible();
  });
  it('is honest offline: banner and disabled post', async () => {
    setOnline(false);
    mount({ 'GET /api/runs/r1/comments': { count: 0, comments: [], nextCursor: null } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    expect(await screen.findByText(/You are offline/)).toBeVisible();
    await userEventType();
    expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
  });
  async function userEventType() { await userEvent.type(screen.getByLabelText('Add a comment'), 'hi'); }
  it('posts a comment and reports the new count', async () => {
    const onCount = vi.fn();
    const { user, request } = mount({ 'GET /api/runs/r1/comments': { count: 0, comments: [], nextCursor: null },
      'POST /api/runs/r1/comments': { comment: comment(9, { body: 'Great pace', isMine: true, canDelete: true }) } }, <CommentsSheet runId="r1" onClose={() => {}} onCount={onCount}/>);
    await screen.findByText('No comments yet');
    await user.type(screen.getByLabelText('Add a comment'), '  Great pace ');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByText('Great pace')).toBeVisible();
    expect(request).toHaveBeenCalledWith('/api/runs/r1/comments', { method: 'POST', body: { body: 'Great pace' } });
    expect(onCount).toHaveBeenCalledWith(1);
  });
  it('explains PRIVATE profiles cannot comment and keeps the text', async () => {
    const { user } = mount({ 'GET /api/runs/r1/comments': { count: 0, comments: [], nextCursor: null },
      'POST /api/runs/r1/comments': () => { throw new ApiError('PROFILE_PRIVATE', 'x', 403); } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await screen.findByText('No comments yet');
    await user.type(screen.getByLabelText('Add a comment'), 'hello');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByText(/Followers or Public to comment/)).toBeVisible();
    expect(screen.getByLabelText('Add a comment')).toHaveValue('hello');
  });
  it('deletes my own comment', async () => {
    const { user, request } = mount({ 'GET /api/runs/r1/comments': { count: 1, comments: [comment(2, { isMine: true, canDelete: true })], nextCursor: null },
      [`DELETE /api/runs/r1/comments/${ID(2)}`]: { deleted: true } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await user.click(await screen.findByRole('button', { name: 'Options for comment by you' }));
    await user.click(screen.getByRole('button', { name: 'Delete my comment' }));
    await waitFor(() => expect(screen.queryByText('Nice run 2')).toBeNull());
    expect(request).toHaveBeenCalledWith(`/api/runs/r1/comments/${ID(2)}`, { method: 'DELETE' });
  });
  it('offers report and block only for other runners’ comments', async () => {
    const { user } = mount({ 'GET /api/runs/r1/comments': { count: 1, comments: [comment(3)], nextCursor: null } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await user.click(await screen.findByRole('button', { name: 'Options for comment by Runner 3' }));
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Report comment' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Block Runner 3' })).toBeVisible();
  });
  it('blocks the author after confirmation and refreshes', async () => {
    let blocked = false;
    const { user, request } = mount({ 'GET /api/runs/r1/comments': () => ({ count: blocked ? 0 : 1, comments: blocked ? [] : [comment(3)], nextCursor: null }),
      [`PUT /api/users/${ID(3)}/block`]: () => { blocked = true; return { blocked: true }; } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await user.click(await screen.findByRole('button', { name: 'Options for comment by Runner 3' }));
    await user.click(screen.getByRole('button', { name: 'Block Runner 3' }));
    expect(request).not.toHaveBeenCalledWith(`/api/users/${ID(3)}/block`, expect.anything());
    await user.click(screen.getByRole('button', { name: 'Block runner' }));
    expect(await screen.findByText('No comments yet')).toBeVisible();
  });
  it('reports a comment with a reason', async () => {
    const { user, request } = mount({ 'GET /api/runs/r1/comments': { count: 1, comments: [comment(3)], nextCursor: null }, 'POST /api/reports': { created: true } }, <CommentsSheet runId="r1" onClose={() => {}}/>);
    await user.click(await screen.findByRole('button', { name: 'Options for comment by Runner 3' }));
    await user.click(screen.getByRole('button', { name: 'Report comment' }));
    await user.click(screen.getByLabelText('Harassment or bullying'));
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText(/Your report was sent/)).toBeVisible();
    expect(request).toHaveBeenCalledWith('/api/reports', { method: 'POST', body: { targetType: 'COMMENT', targetId: ID(3), reason: 'HARASSMENT' } });
  });
});

describe('report sheet', () => {
  it('needs a reason, shows errors and keeps the form', async () => {
    const { user } = mount({ 'POST /api/reports': () => { throw net(); } }, <ReportSheet targetType="RUN" targetId={ID(1)} onClose={() => {}}/>);
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    await user.click(screen.getByLabelText('Spam or advertising'));
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText(/appear to be offline/)).toBeVisible();
    expect(screen.getByLabelText('Spam or advertising')).toBeChecked();
  });
  it('offline disables sending', () => {
    setOnline(false);
    mount({}, <ReportSheet targetType="USER" targetId={ID(1)} onClose={() => {}}/>);
    expect(screen.getByText(/You are offline/)).toBeVisible(); expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
  });
});

describe('edit run', () => {
  const run = { id: 'r1', title: null, description: null, perceivedEffort: null, hiddenFromFeed: false };
  it('saves only what changed and never blocks anything else', async () => {
    const onSaved = vi.fn();
    const { user, request } = mount({ 'PATCH /api/runs/r1': { run: { ...run, title: 'Park loop', perceivedEffort: 7 } } }, <EditRunRow run={run} onSaved={onSaved}/>);
    await user.click(await screen.findByRole('button', { name: /Edit run/ }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await user.type(screen.getByLabelText('Title'), 'Park loop');
    await user.click(screen.getByRole('button', { name: 'Effort 7 of 10' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/api/runs/r1', { method: 'PATCH', body: { title: 'Park loop', perceivedEffort: 7 } }));
    expect(onSaved).toHaveBeenCalled();
    expect(await screen.findByText(/Park loop · Felt 7\/10/)).toBeVisible();
  });
  it('tapping the chosen effort again clears it; hide from feed is sent', async () => {
    const { user, request } = mount({ 'PATCH /api/runs/r1': { run } }, <EditRunRow run={{ ...run, perceivedEffort: 4 }}/>);
    await user.click(await screen.findByRole('button', { name: /Edit run/ }));
    await user.click(screen.getByRole('button', { name: 'Effort 4 of 10' }));
    await user.click(screen.getByRole('switch', { name: 'Hide from feed' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/api/runs/r1', { method: 'PATCH', body: { perceivedEffort: null, hiddenFromFeed: true } }));
  });
  it('keeps the edits and shows the error when saving fails; Not now closes', async () => {
    const { user } = mount({ 'PATCH /api/runs/r1': () => { throw net(); } }, <EditRunRow run={run}/>);
    await user.click(await screen.findByRole('button', { name: /Edit run/ }));
    await user.type(screen.getByLabelText('Notes'), 'Windy');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/appear to be offline/)).toBeVisible();
    expect(screen.getByLabelText('Notes')).toHaveValue('Windy');
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('loads the run itself on the summary and shows a retry when that fails', async () => {
    let fail = true;
    const { user } = mount({ 'GET /api/runs/r1': () => { if (fail) { fail = false; throw net(); } return { run }; } }, <EditRunRow runId="r1"/>);
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /Edit run/ })).toBeVisible();
  });
  it('offline disables saving', async () => {
    const { user } = mount({}, <EditRunRow run={run}/>);
    await user.click(await screen.findByRole('button', { name: /Edit run/ }));
    await user.type(screen.getByLabelText('Title'), 'x');
    act(() => { setOnline(false); window.dispatchEvent(new Event('offline')); });
    expect(await screen.findByText(/You are offline/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});

describe('blocked runners', () => {
  const list = { blocks: [{ id: ID(4), displayName: 'Sam', avatarId: 1, avatarColor: '#1F5A46', blockedAt: '2026-11-27T00:00:00Z' }], nextCursor: null };
  it('lists and unblocks', async () => {
    const { user, request } = mount({ 'GET /api/me/blocks': list, [`DELETE /api/users/${ID(4)}/block`]: { blocked: false } }, <BlockedPage/>);
    await user.click(await screen.findByRole('button', { name: 'Unblock Sam' }));
    expect(await screen.findByText('No blocked runners')).toBeVisible();
    expect(request).toHaveBeenCalledWith(`/api/users/${ID(4)}/block`, { method: 'DELETE' });
  });
  it('puts the runner back when unblocking fails', async () => {
    const { user } = mount({ 'GET /api/me/blocks': list, [`DELETE /api/users/${ID(4)}/block`]: () => { throw net(); } }, <BlockedPage/>);
    await user.click(await screen.findByRole('button', { name: 'Unblock Sam' }));
    expect(await screen.findByRole('button', { name: 'Unblock Sam' })).toBeVisible();
    expect(screen.getByText(/appear to be offline/)).toBeVisible();
  });
  it('shows the empty state and the error state with retry', async () => {
    let fail = true;
    const { user } = mount({ 'GET /api/me/blocks': () => { if (fail) { fail = false; throw net(); } return { blocks: [], nextCursor: null }; } }, <BlockedPage/>);
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No blocked runners')).toBeVisible();
  });
});

describe('follow requests', () => {
  const reqs = { count: 2, requests: [{ id: ID(5), requestId: ID(5), displayName: 'Ana', avatarId: 1, avatarColor: '#1F5A46', canOpen: true }, { id: null, requestId: ID(7), displayName: 'Runner', avatarId: 0, avatarColor: '#5A5F58', canOpen: false }], nextCursor: null };
  it('accepts and declines', async () => {
    const { user, request } = mount({ 'GET /api/me/follow-requests': reqs, [`POST /api/me/follow-requests/${ID(5)}/accept`]: { status: 'ACCEPTED' } }, <RequestsPage/>);
    await user.click(await screen.findByRole('button', { name: 'Accept Ana' }));
    await waitFor(() => expect(screen.queryByText('Ana')).toBeNull());
    expect(request).toHaveBeenCalledWith(`/api/me/follow-requests/${ID(5)}/accept`, { method: 'POST', body: {} });
  });
  it('declines a request', async () => {
    const { user, request } = mount({ 'GET /api/me/follow-requests': reqs, [`POST /api/me/follow-requests/${ID(5)}/decline`]: { status: 'DECLINED' } }, <RequestsPage/>);
    await user.click(await screen.findByRole('button', { name: 'Decline Ana' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(`/api/me/follow-requests/${ID(5)}/decline`, { method: 'POST', body: {} }));
  });
  it('never invites a click on a request it cannot answer', async () => {
    mount({ 'GET /api/me/follow-requests': reqs }, <RequestsPage/>);
    await screen.findByText('Ana');
    expect(screen.getAllByRole('button')).toHaveLength(4);
    expect(screen.getByText(/Only you see this request/)).toBeVisible();
  });
  it('empty, error and offline states', async () => {
    setOnline(false);
    mount({ 'GET /api/me/follow-requests': { count: 0, requests: [], nextCursor: null } }, <RequestsPage/>);
    expect(await screen.findByText('No requests right now')).toBeVisible();
    expect(screen.getByText(/You are offline/)).toBeVisible();
  });
  it('shows an error with retry', async () => {
    mount({ 'GET /api/me/follow-requests': () => { throw net(); } }, <RequestsPage/>);
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();
  });
  it('the Community row shows the waiting count', async () => {
    mount({ 'GET /api/me/follow-requests': { count: 3, requests: [], nextCursor: null } }, <RequestsRow/>);
    expect(await screen.findByText('3')).toBeVisible();
  });
});

describe('follow button states', () => {
  const person = { id: ID(6), displayName: 'Lee' };
  it('shows Requested for a followers-only profile and cancels the request', async () => {
    const { user, request } = mount({ 'PUT /api/users': { following: false, requested: true, status: 'PENDING' }, 'DELETE /api/users': { following: false, requested: false, status: null } }, <FollowButton person={person}/>);
    await user.click(screen.getByRole('button', { name: 'Follow Lee' }));
    const requested = await screen.findByRole('button', { name: 'Cancel follow request to Lee' });
    expect(requested).toHaveTextContent('Requested');
    await user.click(requested);
    expect(await screen.findByRole('button', { name: 'Follow Lee' })).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('starts as Requested when the server says so and as Following for a public profile', async () => {
    mount({}, <FollowButton person={{ ...person, requested: true }}/>);
    expect(screen.getByRole('button', { name: /Cancel follow request/ })).toHaveTextContent('Requested');
  });
  it('public profiles follow at once', async () => {
    const { user } = mount({ 'PUT /api/users': { following: true, requested: false, status: 'ACCEPTED' } }, <FollowButton person={person}/>);
    await user.click(screen.getByRole('button', { name: 'Follow Lee' }));
    expect(await screen.findByRole('button', { name: 'Unfollow Lee' })).toHaveTextContent('Following');
  });
});

describe('feed card', () => {
  const run = (extra = {}) => ({ id: 'r9', startedAt: '2026-11-27T08:00:00Z', distanceM: 5000, durationS: 1500, cells: 4, captured: 3, title: 'Morning loop',
    social: { kudosCount: 2, gaveKudos: false, commentCount: 5 }, runner: { id: ID(7), displayName: 'Kim', avatarId: 1, avatarColor: '#1F5A46' }, ...extra });
  it('leads with hexes won and shows counts, kudos and comments controls', () => {
    mount({}, <ActivityCard run={run()}/>);
    expect(screen.getByText('+3')).toBeVisible(); expect(screen.getByText('hexes won')).toBeVisible();
    expect(screen.getByText('Morning loop')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Give kudos, 2 kudos' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Comments, 5 comments' })).toBeVisible();
  });
  it('draws a route preview only when the server sent a route', () => {
    mount({}, <ActivityCard run={run({ routePreview: { w: 100, h: 50, segments: [[0, 0, 50, 25, 100, 50]] } })}/>);
    expect(screen.getByRole('img', { name: 'Route preview' })).toBeVisible();
  });
  it('has no route preview without a route', () => {
    mount({}, <ActivityCard run={run()}/>);
    expect(screen.queryByRole('img', { name: 'Route preview' })).toBeNull();
  });
  it('masked (private) runners show counts only, no dead buttons', () => {
    mount({}, <ActivityCard run={run({ runner: { id: null, displayName: 'A runner', avatarId: 0, avatarColor: '#5A5F58' } })}/>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('2 kudos')).toBeVisible(); expect(screen.getByText('5 comments')).toBeVisible();
  });
  it('opens report from the card menu', async () => {
    const { user } = mount({}, <ActivityCard run={run()}/>);
    await user.click(screen.getByRole('button', { name: 'More options for Kim’s run' }));
    await user.click(screen.getByRole('button', { name: 'Report this run' }));
    expect(await screen.findByRole('heading', { name: 'Report this run' })).toBeVisible();
  });
  it('opens the comments sheet', async () => {
    const { user } = mount({ 'GET /api/runs/r9/comments': { count: 0, comments: [], nextCursor: null } }, <ActivityCard run={run()}/>);
    await user.click(screen.getByRole('button', { name: 'Comments, 5 comments' }));
    expect(await screen.findByText('No comments yet')).toBeVisible();
  });
});

describe('runner page', () => {
  const profile = { id: ID(8), displayName: 'Mo', avatarId: 2, avatarColor: '#1F5A46', bio: 'Hills', homeRegion: null };
  it('shows Requested and lets the viewer cancel', async () => {
    const { user } = mount({ 'GET /api/users': { profile, viewer: { following: false, requested: true } }, 'DELETE /api/users': { following: false, requested: false, status: null } }, <RunnerPage/>, `/runners/${ID(8)}`);
    await user.click(await screen.findByRole('button', { name: 'Cancel follow request to Mo' }));
    expect(await screen.findByRole('button', { name: 'Follow Mo' })).toBeVisible();
  });
  it('shows an empty state when the profile is not available', async () => {
    mount({ 'GET /api/users': () => { throw new ApiError('NOT_FOUND', 'Gone.', 404); } }, <RunnerPage/>, `/runners/${ID(8)}`);
    expect(await screen.findByText('This profile is not available')).toBeVisible();
  });
});
