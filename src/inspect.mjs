import { makeSource, passages } from './source.mjs';
import { decide, pickPassages, readClause } from './policy.mjs';
import { publicUrl, samePublisher, readPublicPage } from './public-web.mjs';
import { findRules, modelPick } from './connectors.mjs';

export function pasted(text) {
  const src = makeSource({ bytes: Buffer.from(text), kind: 'paste' });
  const { blocks } = passages(src);
  const first = blocks[0],
    rest = blocks.slice(1);
  const selection = pickPassages(first ? [first] : [], rest);
  const clause = rest.find((b) => b.id === selection.rule);
  const observed = clause && readClause(clause.quote);
  const clues = {
    CREDITS: 'The supplied terms describe spending credits.',
    'REAL CASH': 'The supplied terms use explicit cash-payout wording.',
    TRAP: 'The supplied terms describe a required payment.',
  };
  const r = decide({
    claimSource: src,
    ruleSource: src,
    claims: blocks,
    rules: rest,
    selection,
    title: 'Pasted offer text',
    scope: 'User-supplied text only',
    mode: 'paste',
    note: 'The hash identifies your pasted UTF-8 text. No official page was fetched and no model or connector was called.',
  });
  if (observed && !observed.doubtful && observed.kinds.length === 1)
    r.explanation =
      clues[observed.kinds[0]] +
      ' This is a text-only reading, not independently fetched evidence. No official stamp can be issued.';
  return r;
}

export function unavailable(title, reason) {
  const r = decide({
    title,
    scope: 'Unverified URL',
    mode: 'unavailable',
    claims: [],
    rules: [],
    selection: {},
  });
  return {
    ...r,
    explanation: reason,
    note: 'No official stamp was issued. You can inspect a recorded case or use Paste text for a text-only reading.',
  };
}

export async function inspectLive(
  url,
  config,
  { read = readPublicPage, search = findRules, extract = modelPick } = {},
) {
  const root = publicUrl(url),
    signal = AbortSignal.timeout(20000);
  // Authenticate the room by doing useful connector work first. A configured-but-ungranted
  // process must not retrieve a user-selected page and subsequently pretend it was a Sprite read.
  const started = performance.now();
  const hits = await search(config.gateway, root.href);
  const elapsedMs = Math.round(performance.now() - started);
  const offer = await read(root, { signal, origin: root });
  const inlineRules =
    /\/(?:rules|official-rules|terms|terms-and-conditions)(?:\.(?:html?|txt|md))?\/?$/i.test(
      new URL(offer.url).pathname,
    );
  const doc = passages(offer, { rulesPage: inlineRules });
  const linked = [];
  for (const l of doc.links) {
    try {
      const u = publicUrl(new URL(l.href, offer.url).href);
      if (samePublisher(root, u) && u.href !== offer.url && !linked.includes(u.href)) linked.push(u.href);
    } catch {
      /* not an acceptable source */
    }
  }
  // The search result must be vouched for by an explicit link on the submitted site. Never quote a search result.
  const chosen = hits.find((hit) => linked.includes(hit)) ?? linked[0];
  const ruleSource = chosen ? await read(chosen, { signal, origin: root }) : offer;
  const rules = chosen
    ? passages(ruleSource, { rulesPage: true }).blocks
    : doc.blocks.filter((b) => b.inRules);
  const claims = doc.blocks;
  const selection =
    config.modelGateway && rules.length && claims.length
      ? await extract(config.modelGateway, config.model, claims, rules)
      : pickPassages(claims, rules);
  const title = (claims.find((b) => b.heading)?.quote ?? root.hostname).replace(/^#+\s*/, '').slice(0, 100);
  const report = decide({
    claimSource: offer,
    ruleSource,
    claims,
    rules,
    selection,
    title,
    scope: 'Submitted offer and its published rules',
    mode: 'live',
    connector:
      config.modelGateway && rules.length && claims.length
        ? 'Tavily search + Ollama passage selection'
        : 'Tavily search',
    note: chosen
      ? 'Checked the submitted offer and one same-origin rules page it links to. Other terms may exist.'
      : 'Checked the submitted page for inline rules. No linked, same-origin rules page was available.',
  });
  return {
    ...report,
    discovery: {
      provider: 'Tavily Sprites connector',
      action: 'POST /search',
      results: hits.length,
      elapsedMs,
      rulesSource: ruleSource.url,
      selection: chosen
        ? hits.includes(chosen)
          ? 'search hit corroborated by organizer link'
          : 'organizer rules link'
        : 'inline rules only',
    },
  };
}
