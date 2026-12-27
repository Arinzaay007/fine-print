import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesk } from '../server.mjs';
import { digest } from '../src/source.mjs';
async function withDesk(opts, fn) {
  const app = await createDesk(opts);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (body, headers = {}) =>
    fetch(base + '/api/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  try {
    await fn({ base, post });
  } finally {
    app.closeAllConnections();
    await new Promise((r) => app.close(r));
  }
}

test('no-key public demo: both published quote slices and receipt hash reproduce', async () =>
  withDesk({ env: {} }, async ({ base, post }) => {
    const info = await (await fetch(base + '/api/desk')).json();
    assert.equal(info.live, false);
    assert.equal(info.cases.length, 4);
    const r = await (await post({ mode: 'case', caseId: 'sponsor-award', verdict: 'TRAP' })).json();
    assert.equal(r.verdict, 'CREDITS');
    const raw = Buffer.from(await (await fetch(base + r.snapshot)).arrayBuffer());
    for (const e of Object.values(r.evidence)) {
      assert.equal(e.sha256, digest(raw));
      assert.equal(raw.subarray(e.byteStart, e.byteEnd).toString(), e.quote);
      assert.match(
        e.url,
        /^https:\/\/github.com\/numfocus\/numhack-2024\/blob\/[a-z0-9]{40}\/README\.md\?plain=1#L\d+$/,
      );
    }
  }));
test('offline URL never performs an outbound request; paste never masquerades as published evidence', async () =>
  withDesk({ env: {}, room: () => assert.fail('offline room invoked') }, async ({ post }) => {
    const r = await (await post({ mode: 'url', url: 'https://publisher.org/event' })).json();
    assert.equal(r.mode, 'unavailable');
    assert.equal(r.verdict, 'NO VERDICT');
    const p = await (
      await post({
        mode: 'paste',
        text: 'A $600 award.\nThe prize will be paid in cash.',
        url: 'https://publisher.org/',
        verdict: 'REAL CASH',
      })
    ).json();
    assert.equal(p.mode, 'paste');
    assert.equal(p.verdict, 'NO VERDICT');
    assert.equal(p.evidence.headline.url, null);
  }));
test('request boundaries and useful form errors', async () =>
  withDesk({ env: {} }, async ({ base, post }) => {
    assert.equal((await post({ mode: 'case', caseId: 'missing' })).status, 404);
    assert.equal((await post({ mode: 'maybe' })).status, 400);
    assert.equal((await post({ mode: 'url', url: 'abc' })).status, 422);
    assert.equal((await post({ mode: 'paste', text: 'a'.repeat(20001) })).status, 413);
    assert.equal((await post({ mode: 'paste', text: 'a'.repeat(65536) })).status, 413);
    assert.equal((await post({ mode: 'case' }, { origin: 'https://elsewhere.org' })).status, 403);
    assert.equal((await post({ mode: 'case' }, { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await fetch(base + '/api/inspect')).status, 405);
    assert.equal((await fetch(base + '/server.mjs')).status, 404);
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Judges, start here/);
    assert.match(home.headers.get('content-security-policy'), /object-src 'none'/);
  }));
test('live budget persists across server restart; cases remain available when exhausted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-budget-test-'));
  let calls = 0;
  const opts = {
    env: {
      FP_LIVE: '1',
      FP_TAVILY_GATEWAY: 'http://sprite.internal/v1/gateway/tavily/conn_test',
      FP_STATE_DIR: dir,
    },
    room: async () => {
      calls++;
      throw Error('The connector is unavailable.');
    },
  };
  try {
    await withDesk(opts, async ({ post }) => {
      for (let i = 0; i < 12; i++) {
        const r = await (await post({ mode: 'url', url: 'https://publisher.org/rules' })).json();
        assert.equal(r.verdict, 'NO VERDICT');
      }
    });
    await withDesk(opts, async ({ post }) => {
      assert.equal((await post({ mode: 'url', url: 'https://publisher.org/rules' })).status, 429);
      assert.equal((await post({ mode: 'case', caseId: 'sponsor-award' })).status, 200);
    });
    assert.equal(calls, 12);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
