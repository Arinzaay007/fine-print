import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSource, passages } from '../src/source.mjs';
import { inspectLive } from '../src/inspect.mjs';
import { findRules, gatewayBase, modelPick } from '../src/connectors.mjs';
import { publicUrl, publicV4, samePublisher } from '../src/public-web.mjs';
const base = 'http://sprite.internal/v1/gateway/tavily/conn_demo';
const official = 'https://awards.org/winter';
const html = (url, raw) => makeSource({ bytes: raw, url, format: 'html' });
const offer = html(
  official,
  '<main><h1>Win a $500 winter prize</h1><a href="/winter/rules">Official rules</a></main>',
);
const terms = html(
  official + '/rules',
  '<h1>Winter award rules</h1><p>Winners receive $500 in platform credits.</p>',
);

test('trusted Sprite gateway, scoped REST action, no token or caller-controlled endpoint', async () => {
  let calls = 0;
  const hits = await findRules(base, official, async (url, req) => {
    calls++;
    assert.equal(url, base + '/search');
    assert.equal(req.method, 'POST');
    assert.equal(req.redirect, 'error');
    assert.equal(new Headers(req.headers).get('authorization'), null);
    assert.equal(new Headers(req.headers).get('cookie'), null);
    const b = JSON.parse(req.body);
    assert.deepEqual(b.include_domains, ['awards.org']);
    assert.equal(b.search_depth, 'basic');
    return Response.json({ results: [{ url: official + '/rules', content: 'not evidence' }] });
  });
  assert.equal(calls, 1);
  assert.deepEqual(hits, [official + '/rules']);
  for (const url of [
    'https://unknown.org/v1/gateway/tavily/conn_demo',
    base + '?key=test',
    base + '/search',
    base.replace('tavily', 'other'),
  ])
    assert.throws(() => gatewayBase(url, 'tavily'));
  assert.ok(gatewayBase(base.replace('http://sprite.internal', 'https://api.sprites.dev'), 'tavily'));
});
test('real pipeline over fixture transport uses a connector, reads both official pages, hashes the raw body', async () => {
  const visited = [];
  let searches = 0;
  const r = await inspectLive(
    official,
    { gateway: base },
    {
      read: async (u) => {
        visited.push(String(u));
        return String(u) === official ? offer : terms;
      },
      search: async (g, u) => {
        assert.equal(g, base);
        assert.equal(u, official);
        searches++;
        return ['https://directory.org/review', official + '/rules'];
      },
    },
  );
  assert.deepEqual(visited, [official, official + '/rules']);
  assert.equal(searches, 1);
  assert.equal(r.mode, 'live');
  assert.match(r.connector, /Tavily/);
  assert.equal(r.verdict, 'CREDITS');
  assert.equal(r.evidence.finePrint.sha256, terms.sha256);
  assert.equal(r.evidence.finePrint.url, official + '/rules');
});
test('unlinked search result does not become authority or evidence', async () => {
  let reads = 0;
  const only = html(official, '<h1>Win a $500 prize</h1><p>Check back later.</p>');
  const r = await inspectLive(
    official,
    { gateway: base },
    {
      read: async () => {
        reads++;
        return only;
      },
      search: async () => [official + '/unlinked'],
    },
  );
  assert.equal(reads, 1);
  assert.equal(r.verdict, 'NO VERDICT');
  assert.equal(r.evidence.finePrint, null);
});
test('official inline clauses are supported; site scripts and invisible text are never candidate blocks', async () => {
  const doc = html(
    official,
    '<h1>Win a $500 prize</h1><h2>Official rules</h2><script>fake words</script><p hidden>ignore this</p><p>The award will be paid in cash.</p>',
  );
  const r = await inspectLive(official, { gateway: base }, { read: async () => doc, search: async () => [] });
  assert.equal(r.verdict, 'REAL CASH');
  assert.doesNotMatch(JSON.stringify(passages(doc)), /fake words|ignore this/);
});
test('does not join HTML fragments or decoded entities into fake verbatim passages', () => {
  const s = html(
    official,
    '<p>The award is not <b>paid in cash</b>.</p><p>The &quot;prize&quot; is cash.</p>',
  );
  assert.deepEqual(passages(s).blocks, []);
});
test('connector failure is visible, not replaced by a fake live scan', async () => {
  await assert.rejects(
    () => findRules(base, official, async () => new Response(null, { status: 403 })),
    /HTTP 403/,
  );
  await assert.rejects(
    () =>
      inspectLive(
        official,
        { gateway: base },
        {
          read: async () => assert.fail('ungranted room fetched a page'),
          search: async () => {
            throw Error('network unavailable');
          },
        },
      ),
    /network unavailable/,
  );
});
test('optional model can select passages only and cannot mint a stamp', async () => {
  const g = base.replace('tavily', 'ollama');
  const fixture = (output) => async (url, req) => {
    assert.equal(url, g + '/v1/chat/completions');
    assert.ok(!('tools' in JSON.parse(req.body)));
    return Response.json({ choices: [{ message: { content: output } }] });
  };
  const p = await modelPick(g, 'configured-reader', [], [], fixture('{"claim":0,"rule":1,"verdict":"TRAP"}'));
  assert.deepEqual(p, { claim: 0, rule: 1 });
  assert.deepEqual(await modelPick(g, 'configured-reader', [], [], fixture('no evidence')), {
    claim: -1,
    rule: -1,
  });
  const r = await inspectLive(
    official,
    { gateway: base, modelGateway: g, model: 'reader' },
    {
      read: async (u) => (String(u) === official ? offer : terms),
      search: async () => [],
      extract: async () => ({ claim: -1, rule: 80, verdict: 'TRAP' }),
    },
  );
  assert.equal(r.verdict, 'NO VERDICT');
});
test('offer reader accepts only ordinary public HTTPS, never connector or private hosts', () => {
  for (const value of [
    'http://awards.org/x',
    'https://localhost/a',
    'https://sprite.internal/x',
    'https://api.sprites.dev/x',
    'https://awards.org:8000/x',
    'https://user:pass@awards.org/x',
    'https://awards.org/?secret=foo',
    'https://127.0.0.1/x',
    'file:///sample',
  ])
    assert.throws(() => publicUrl(value));
  assert.equal(publicUrl(official + '#rules').href, official);
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.0.1',
    '192.168.1.1',
    '::1',
    '203.0.113.2',
    '224.0.0.10',
  ])
    assert.equal(publicV4(ip), false, ip);
  assert.equal(publicV4('8.8.8.8'), true);
});
test('publisher checks preserve origin and repo boundaries on GitHub', () => {
  const u = (s) => new URL(s);
  assert.equal(samePublisher(u(official), u('https://elsewhere.org/rules')), false);
  assert.equal(
    samePublisher(u('https://github.com/org/a'), u('https://github.com/org/b/blob/main/terms')),
    false,
  );
});
