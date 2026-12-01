import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiClient, REQUEST_TIMEOUT_MS, MAX_RETRIES, RETRY_DELAYS_MS, JITTER_MS, jitterMs } from './api-client.js';
import { createVault } from './vault.js';
import { session, memoryStorage, response } from './test-helpers.js';
const denied = () => response(401, { error: { code: 'UNAUTHORIZED', message: 'Please sign in again.' } });
async function fixture(fetchImpl, extras = {}) {
  const storage = memoryStorage(), vault = createVault(storage);
  await vault.set(session());
  const onSessionLost = vi.fn(), onAccountBlocked = vi.fn();
  const api = createApiClient({ origin: 'http://localhost:4000', vault, fetchImpl, onSessionLost, onAccountBlocked, ...extras });
  return { api, vault, storage, onSessionLost, onAccountBlocked };
}

it('PRIV-02 consent revision survives the single refresh and replay without weakening authorization',async()=>{
  const fetchImpl=vi.fn(async(url,options)=>{
    if(url.endsWith('/refresh'))return response(200,session('new'));
    expect(options.headers['If-Match']).toBe('"LOCATION:12"');
    return options.headers.Authorization.includes('.old.')?denied():response(200,{accepted:true});
  });
  const f=await fixture(fetchImpl);
  expect(await f.api.request('/api/me/consents',{method:'POST',ifMatch:'"LOCATION:12"',body:{type:'LOCATION',version:'v1',accepted:true}})).toEqual({accepted:true});
  expect(fetchImpl).toHaveBeenCalledTimes(3);expect(f.onSessionLost).not.toHaveBeenCalled();
});
it('deletion reauthentication errors do not rotate or discard a valid existing session',async()=>{
  const fetchImpl=vi.fn(async()=>response(401,{error:{code:'REAUTHENTICATION_REQUIRED',message:'Confirm your password.'}}));
  const f=await fixture(fetchImpl);
  await expect(f.api.request('/api/me',{method:'DELETE',body:{confirmation:'DELETE',password:'wrong'}})).rejects.toMatchObject({code:'REAUTHENTICATION_REQUIRED'});
  expect(fetchImpl).toHaveBeenCalledOnce();expect(f.vault.snapshot().session.accessToken).toBe(session().accessToken);
  expect(f.onSessionLost).not.toHaveBeenCalled();
});

it('error envelope: accepts both { error: { code, message } } and legacy { error: "msg" }',async()=>{
  const f1=await fixture(async()=>response(409,{error:{code:'CONFLICT',message:'Already exists.'}}));
  await expect(f1.api.request('/api/x',{method:'POST',body:{}})).rejects.toMatchObject({code:'CONFLICT',message:'Already exists.',status:409});
  const f2=await fixture(async()=>response(400,{error:'Bad input.'}));
  await expect(f2.api.request('/api/x',{method:'POST',body:{}})).rejects.toMatchObject({code:'SERVER_ERROR',message:'Bad input.',status:400});
});

describe('API refresh and session boundaries', () => {
  it('AUTH-03 parallel expired requests share one refresh and replay each request exactly once', async () => {
    let rotations = 0, originals = 0, replays = 0;
    const f = await fixture(async (url, options) => {
      if (url.endsWith('/refresh')) { rotations++; await new Promise(resolve => setTimeout(resolve, 10)); return response(200, session('new')); }
      if (options.headers.Authorization === 'Bearer header.old.signature') { originals++; return denied(); }
      replays++; expect(options.body).toBe(JSON.stringify({ chunk: 'unchanged' }));
      return response(200, { accepted: true });
    });
    const results = await Promise.all(Array.from({ length: 10 }, () => f.api.request('/api/runs/chunks', { method: 'POST', body: { chunk: 'unchanged' } })));
    expect(results.every(value => value.accepted)).toBe(true);
    expect([rotations, originals, replays]).toEqual([1, 10, 10]);
    expect(f.vault.snapshot().session.refreshToken).toBe('n'.repeat(43));
  });

  it('AUTH-03 a late old-token 401 uses the already rotated session without a second refresh', async () => {
    let rotations = 0;
    const f = await fixture(async (url, options) => {
      if (url.endsWith('/refresh')) { rotations++; return response(200, session('new')); }
      if (options.headers.Authorization.includes('.old.')) { await new Promise(resolve => setTimeout(resolve, url.endsWith('/late') ? 30 : 0)); return denied(); }
      return response(200, { ok: true });
    });
    await Promise.all([f.api.request('/api/early'), f.api.request('/api/late')]);
    expect(rotations).toBe(1);
  });

  it('AUTH-03 a second 401 is returned without a refresh loop', async () => {
    let calls = 0;
    const f = await fixture(async url => { calls++; return url.endsWith('/refresh') ? response(200, session('new')) : denied(); });
    await expect(f.api.request('/api/me')).rejects.toMatchObject({ status: 401 });
    expect(calls).toBe(3);
  });

  it.each(['offline', 'timeout', 'server', 'rate'])('AUTH-04 %s refresh failure preserves the saved session', async reason => {
    const f = await fixture(async (url, options) => {
      if (!url.endsWith('/refresh')) return denied();
      if (reason === 'offline') throw Error('offline');
      if (reason === 'timeout') return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(Error('timeout'))));
      return response(reason === 'server' ? 503 : 429, { error: { code: 'TEMPORARY', message: 'Try again.' } });
    }, { timeoutMs: 15 });
    await expect(f.api.request('/api/me')).rejects.toBeDefined();
    expect(f.vault.snapshot().session).toEqual(session());
    expect(f.onSessionLost).not.toHaveBeenCalled();
  });

  it('AUTH-04 only an explicit refresh 401 clears credentials and asks for sign-in', async () => {
    const f = await fixture(async () => denied());
    await expect(f.api.request('/api/me')).rejects.toMatchObject({ status: 401 });
    expect(f.vault.snapshot().session).toBeNull();
    expect(f.onSessionLost).toHaveBeenCalledOnce();
  });

  it('AUTH-12 suspended/deleted refresh responses keep data and expose the account message', async () => {
    for (const code of ['ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED']) {
      const f = await fixture(async url => url.endsWith('/refresh') ? response(403, { error: { code, message: 'Account unavailable.' } }) : denied());
      await expect(f.api.request('/api/me')).rejects.toMatchObject({ code });
      expect(f.onAccountBlocked).toHaveBeenCalledOnce();
      expect(f.vault.snapshot().session).not.toBeNull();
    }
  });

  it('public login errors do not refresh or send an existing bearer token', async () => {
    const fetchImpl = vi.fn(async (_url, options) => { expect(options.headers.Authorization).toBeUndefined(); return denied(); });
    const f = await fixture(fetchImpl);
    await expect(f.api.request('/api/auth/login', { auth: false, method: 'POST', body: {} })).rejects.toMatchObject({ status: 401 });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('an in-flight refresh cannot resurrect a session after sign-out', async () => {
    let deliver;
    const f = await fixture(async url => url.endsWith('/refresh') ? new Promise(resolve => { deliver = resolve; }) : denied());
    const pending = f.api.refresh();
    await f.vault.clear(); deliver(response(200, session('new')));
    await expect(pending).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(f.vault.snapshot().session).toBeNull();
  });

  it('successful 204 responses have no body; malformed JSON is a friendly response error', async () => {
    const f = await fixture(async () => response(204));
    expect(await f.api.request('/api/auth/logout')).toBeNull();
    const bad = await fixture(async () => new Response('not json', { status: 200 }));
    await expect(bad.api.request('/api/me')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('profile metadata writes cannot discard a concurrent refresh or lose verified-email state', async () => {
    let deliver;
    const f = await fixture(async () => new Promise(resolve => { deliver = resolve; }));
    const pending = f.api.refresh(), before = f.vault.snapshot();
    await f.vault.set({ ...before.session, user: { ...before.session.user, emailVerified: true } }, before.revision);
    expect(f.vault.snapshot().revision).toBe(before.revision);
    deliver(response(200, session('new'))); await pending;
    expect(f.vault.snapshot().session).toMatchObject({ refreshToken: 'n'.repeat(43), user: { emailVerified: true } });
  });

  it('AUTH-04 a profile metadata update cannot suppress an explicit refresh 401', async () => {
    let deliver;
    const f = await fixture(async () => new Promise(resolve => { deliver = resolve; }));
    const pending = f.api.refresh(), before = f.vault.snapshot();
    await f.vault.set({ ...before.session, user: { ...before.session.user, emailVerified: true } }, before.revision);
    deliver(denied()); await expect(pending).rejects.toMatchObject({ status: 401 });
    expect(f.vault.snapshot().session).toBeNull(); expect(f.onSessionLost).toHaveBeenCalledOnce();
  });

  it('a late account error for an older signed-in account cannot block the new account', async () => {
    let deliver;
    const f = await fixture(async () => new Promise(resolve => { deliver = resolve; }));
    const pending = f.api.request('/api/me');
    await f.vault.set({ ...session('new'), user: { ...session().user, id: 'user-two' } });
    deliver(response(403, { error: { code: 'ACCOUNT_SUSPENDED', message: 'Old account is suspended.' } }));
    await expect(pending).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
    expect(f.onAccountBlocked).not.toHaveBeenCalled(); expect(f.vault.snapshot().session.user.id).toBe('user-two');
  });
});

it('LIFE-06 run queries and retry requests retain version/install headers without permitting an external URL',async()=>{
 const fetchImpl=vi.fn(async()=>response(200,{runs:[]})),{api}=await fixture(fetchImpl);api.setInstallId('11111111-1111-4111-8111-111111111111');
 await api.request('/api/runs?limit=20&cursor=abc%2D123');expect(fetchImpl.mock.calls[0][1].headers).toMatchObject({'X-App-Version-Code':'8','X-Install-Id':'11111111-1111-4111-8111-111111111111'});
 for(const path of ['https://evil.test/api/runs','//evil.test/api/runs','/api/runs#other','/api/runs?cursor=%xx'])await expect(api.request(path)).rejects.toThrow('Invalid API path');expect(fetchImpl).toHaveBeenCalledOnce();
});

describe('cold-start resilience: timeout, retry, jitter', () => {
  const down = () => response(503, { error: { code: 'UNAVAILABLE', message: 'Waking up.' } });
  const setup = async fetchImpl => { vi.useFakeTimers(); return fixture(fetchImpl); };
  const run = async (promise) => { const settled = promise.then(v => ({ v }), e => ({ e })); await vi.runAllTimersAsync(); return settled; };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('constants: 45 s deadline, 3 attempts, 0/1000/3000 ms delays', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(45000);
    expect(MAX_RETRIES).toBe(2);
    expect(RETRY_DELAYS_MS).toEqual([0, 1000, 3000]);
    expect(RETRY_DELAYS_MS.length).toBe(MAX_RETRIES + 1);
  });
  it('a 503 followed by a 200 succeeds after 1 retry', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(down()).mockResolvedValueOnce(response(200, { ok: true }));
    const f = await setup(fetchImpl);
    expect((await run(f.api.request('/api/me'))).v).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it.each([502, 504])('%i is retried', async status => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(status, { error: 'x' })).mockResolvedValueOnce(response(200, { ok: 1 }));
    const f = await setup(fetchImpl);
    expect((await run(f.api.request('/api/me'))).v).toEqual({ ok: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('three network errors return the error after exactly 3 attempts', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const f = await setup(fetchImpl);
    const r = await run(f.api.request('/api/me'));
    expect(r.e).toMatchObject({ code: 'NETWORK_UNAVAILABLE' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it('persistent 503 gives up after 3 attempts and surfaces the 503', async () => {
    const fetchImpl = vi.fn(async () => down());
    const f = await setup(fetchImpl);
    expect((await run(f.api.request('/api/me'))).e).toMatchObject({ status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it.each([400, 404, 409, 429, 500])('%i returns immediately without retry', async status => {
    const fetchImpl = vi.fn(async () => response(status, { error: { code: 'NO', message: 'No.' } }));
    const f = await setup(fetchImpl);
    expect((await run(f.api.request('/api/me'))).e).toMatchObject({ status });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('a request completes inside 45 s after a 10 s cold-start delay', async () => {
    const fetchImpl = vi.fn(() => new Promise(resolve => setTimeout(() => resolve(response(200, { ok: 'warm' })), 10000)));
    const f = await setup(fetchImpl);
    const started = Date.now();
    const r = await run(f.api.request('/api/me'));
    expect(r.v).toEqual({ ok: 'warm' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(10000);
    expect(Date.now() - started).toBeLessThan(REQUEST_TIMEOUT_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('retries share the single 45 s deadline: a hung final attempt times out, not extends it', async () => {
    let n = 0;
    const fetchImpl = vi.fn((url, o) => ++n < 3 ? Promise.resolve(down())
      : new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(Error('aborted')))));
    const f = await setup(fetchImpl);
    const started = Date.now();
    const r = await run(f.api.request('/api/me'));
    expect(r.e).toMatchObject({ code: 'REQUEST_TIMEOUT' });
    expect(Date.now() - started).toBe(REQUEST_TIMEOUT_MS);
  });
  it('a timeout is not retried', async () => {
    const fetchImpl = vi.fn((url, o) => new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(Error('aborted')))));
    const f = await setup(fetchImpl);
    expect((await run(f.api.request('/api/me'))).e).toMatchObject({ code: 'REQUEST_TIMEOUT' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('waits 1000 and 3000 ms plus 100-300 ms jitter before the retries', async () => {
    const stamps = [];
    const fetchImpl = vi.fn(async () => { stamps.push(Date.now()); return down(); });
    const f = await setup(fetchImpl);
    await run(f.api.request('/api/me'));
    const [g1, g2] = [stamps[1] - stamps[0], stamps[2] - stamps[1]];
    expect(g1).toBeGreaterThanOrEqual(1000 + JITTER_MS.min); expect(g1).toBeLessThanOrEqual(1000 + JITTER_MS.max);
    expect(g2).toBeGreaterThanOrEqual(3000 + JITTER_MS.min); expect(g2).toBeLessThanOrEqual(3000 + JITTER_MS.max);
  });
  it('jitter uses crypto.getRandomValues and stays within 100-300 ms, covering both ends', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const seen = Array.from({ length: 2000 }, jitterMs);
    expect(spy).toHaveBeenCalledTimes(2000);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(100);
    expect(Math.max(...seen)).toBeLessThanOrEqual(300);
    expect(new Set(seen).size).toBeGreaterThan(100);
    spy.mockImplementation(b => { b[0] = 0; return b; }); expect(jitterMs()).toBe(100);
    spy.mockImplementation(b => { b[0] = 200; return b; }); expect(jitterMs()).toBe(300);
  });
});
