import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Stand-in for the Bluesky OAuth client. It keeps the one property the route
 * relies on: callback() returns the app state that the matching authorize()
 * call was given. `code` doubles as the DID so each attempt is a distinct
 * account.
 */
const pending = new Map<string, string | null>();
vi.mock('../../src/auth/bsky/client.js', () => ({
  createBskyClient: async () => ({
    authorize: async (handle: string, opts?: { state?: string }) => {
      pending.set(handle, opts?.state ?? null);
      return new URL(`https://as.invalid/authorize?attempt=${handle}`);
    },
    callback: async (params: URLSearchParams) => {
      const attempt = params.get('state') ?? '';
      if (!pending.has(attempt)) throw new Error('unknown attempt');
      const state = pending.get(attempt) ?? null;
      pending.delete(attempt);
      return { session: { did: params.get('code') }, state };
    },
  }),
}));

import { SESSION_COOKIE } from '../../src/auth/session.js';
import { call, loginAs, newCtx, type Ctx } from '../helpers.js';

const USER_A = '00000000-0000-0000-0000-000000000fa1';

const start = (ctx: Ctx, handle: string) =>
  call(ctx, 'GET', `/api/auth/bsky/start?handle=${handle}`);
const finish = (ctx: Ctx, handle: string, did: string) =>
  call(ctx, 'GET', `/api/auth/bsky/callback?state=${handle}&code=${did}`);
const identityCount = async (ctx: Ctx): Promise<number> =>
  (await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM identity').first<{ n: number }>())!.n;

describe('integration: Bluesky sign-in', () => {
  beforeEach(() => {
    pending.clear();
    vi.stubGlobal('fetch', async () =>
      Response.json({ handle: 'someone.bsky.social', displayName: 'Someone' }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('signs in when the callback completes the attempt this browser started', async () => {
    const ctx = newCtx();
    expect((await start(ctx, 'a.test')).status).toBe(302);
    const res = await finish(ctx, 'a.test', 'did:plc:a');

    expect(res.status).toBe(302);
    expect(res.res.headers.get('Location')).toBe('/');
    expect(ctx.cookies.has(SESSION_COOKIE)).toBe(true);
    const me = await call(ctx, 'GET', '/api/auth/me');
    expect(me.status).toBe(200);
  });

  it('links to the signed-in user when that user started the attempt', async () => {
    const ctx = newCtx();
    await loginAs(ctx, USER_A);
    await start(ctx, 'a.test');
    expect((await finish(ctx, 'a.test', 'did:plc:a')).status).toBe(302);

    const row = await ctx.env.DB.prepare(
      "SELECT user_id FROM identity WHERE provider_id = 'did:plc:a'",
    ).first<{ user_id: string }>();
    expect(row?.user_id).toBe(USER_A);
  });

  it('asks for a fresh start when the browser has no attempt in progress', async () => {
    const ctx = newCtx();
    pending.set('a.test', null);
    const res = await finish(ctx, 'a.test', 'did:plc:a');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'bsky_callback_failed' });
    expect(ctx.cookies.has(SESSION_COOKIE)).toBe(false);
    expect(await identityCount(ctx)).toBe(0);
  });

  it.each([
    ['signed out', false],
    ['signed in', true],
  ])('leaves accounts unchanged on a mismatched attempt (%s)', async (_label, signedIn) => {
    const ctx = newCtx();
    if (signedIn) await loginAs(ctx, USER_A);
    const before = ctx.cookies.get(SESSION_COOKIE);

    const other: Ctx = { env: ctx.env, cookies: new Map() };
    await start(other, 'other.test');
    await start(ctx, 'mine.test');
    const res = await finish(ctx, 'other.test', 'did:plc:other');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'bsky_callback_failed' });
    expect(ctx.cookies.get(SESSION_COOKIE)).toBe(before);
    expect(await identityCount(ctx)).toBe(0);
  });

  it('uses each attempt once', async () => {
    const ctx = newCtx();
    await start(ctx, 'a.test');
    expect((await finish(ctx, 'a.test', 'did:plc:a')).status).toBe(302);
    expect((await finish(ctx, 'a.test', 'did:plc:a')).status).toBe(400);
  });

  it('keeps a newer attempt usable when an older one finishes after it starts', async () => {
    const ctx = newCtx();
    await start(ctx, 'a.test');
    vi.stubGlobal('fetch', async () => {
      await start(ctx, 'b.test');
      return Response.json({ handle: 'someone.bsky.social' });
    });
    expect((await finish(ctx, 'a.test', 'did:plc:a')).status).toBe(302);

    vi.stubGlobal('fetch', async () => Response.json({ handle: 'someone.bsky.social' }));
    expect((await finish(ctx, 'b.test', 'did:plc:b')).status).toBe(302);
  });
});
