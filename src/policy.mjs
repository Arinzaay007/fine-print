import { randomUUID } from 'node:crypto';
import { byteProof } from './source.mjs';

export const POLICY_VERSION = '1.0';
export const STAMPS = ['REAL CASH', 'CREDITS', 'TRAP', 'NO VERDICT'];
const creditWords =
  /\b(?:(?:platform|service|cloud|compute|store|sponsor|software|travel|ad|api|account|usage) credits?|(?:issued|paid|awarded|provided|delivered|redeemable) (?:only |entirely )?(?:as |in )credits|\bin [\w-]+ credits)\b/i;
const cashWords =
  /\b(?:cash prizes? (?:will be awarded|is awarded|are awarded|of\s*[$£€])|(?:paid|payable|awarded|distributed|delivered|disbursed) (?:only |entirely |directly )?(?:in cash|by bank transfer|via bank transfer)|(?:winner[s]?|recipient[s]?) (?:will )?receive[s]? [^.;!?]{0,55}\b(?:in cash|cash prize)|(?:prize|grant|award) (?:is|will be) (?:a )?cash (?:payment|prize|award))\b/i;
const benefit =
  /\b(?:prizes?|awards?|grants?|scholarships?|stipends?|salar(?:y|ies)|compensation|winnings|payouts?|winners?|recipients?|employees?|bonus(?:es)?|benefit[s]?|reward[s]?)\b/i;
const creditDelivery =
  /\b(?:receive[s]?|receiving|awarding|awarded|offering|provided|issued|disbursed|delivered|paid|consists? of|comes? (?:as|in)|redeemable|(?:award|grant|prize|benefit|bonus|stipend) (?:is|includes)|(?:will|shall) get)\b/i;
const mandatory =
  /\b(?:must pay|must submit|are required to pay|is required|pay a mandatory|requires? (?:a|an|the) (?:non-refundable |refundable |upfront )?(?:[$£€][\d,.]+ )?(?:fee|deposit|payment)|mandatory (?:entry |processing |claim )?fee)\b/i;
const payment = /\b(?:fee|deposit|advance payment)\b/i;
const forAccess =
  /\b(?:to (?:apply|enter|claim|collect|receive|unlock|redeem)|before (?:you can |they can )?(?:apply|claim|collect|receiv|award|entry)|(?:entry|application|claim) fee)\b/i;
const maybe =
  /\?|\b(?:might|perhaps|possibly|hypothetically|could|would|may|if|unless|instead|pending|example|illustration|unconfirmed|or|either|subject to|previously|formerly|at (?:our|their) discretion)\b/i;
const negative =
  /\b(?:never|not|no|without|waived|waive|optional|unnecessary|non[- ]cash|prohibited|isn't|aren't|won't|cannot)\b/i;

// Narrow, affirmative language only. Loose occurrence of "$", "cash value", or "credit card" is not a policy.
export function readClause(text) {
  const t = String(text).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const kinds = [];
  const sentences = t.split(/(?<=[.!?;])\s+/);
  // 'The entry fee is paid in cash' says nothing about the winner's payout.
  if (sentences.some((s) => mandatory.test(s) && payment.test(s) && forAccess.test(s))) kinds.push('TRAP');
  if (
    sentences.some(
      (s) => creditWords.test(s) && creditDelivery.test(s) && !/\b(?:buy|purchase|purchasing)\b/i.test(s),
    )
  )
    kinds.push('CREDITS');
  if (sentences.some((s) => benefit.test(s) && cashWords.test(s) && !payment.test(s)))
    kinds.push('REAL CASH');
  // A standard non-redemption restriction is not a cash payout, nor a negation of credits.
  const forNegation = kinds.includes('CREDITS')
    ? t.replace(
        /(?:cannot|can not|may not|cannot be|not) (?:be )?(?:redeemed|exchanged|converted) (?:for|to|into) cash|no cash (?:value|alternative)|not redeemable for cash/gi,
        '',
      )
    : t;
  const doubtful =
    maybe.test(forNegation) ||
    negative.test(forNegation) ||
    /\b(?:cash\s+(?:or|and)\s+(?:[\w-]+\s+)?credits|credits\s+(?:or|and)\s+cash)\b/i.test(t);
  const bars = [];
  if (
    /\b(?:no cash (?:payout|prize|alternative|value)|not (?:payable|paid|awarded) in cash|not redeemable for cash|cannot be (?:redeemed|exchanged) for cash)\b/i.test(
      t,
    )
  )
    bars.push('REAL CASH');
  if (
    /\b(?:no (?:entry |application |claim |processing )?(?:fee|deposit)|(?:fee|deposit) is (?:not required|optional)|free to (?:claim|enter|apply))\b/i.test(
      t,
    )
  )
    bars.push('TRAP');
  return { kinds, doubtful, bars };
}

const policy = {
  'REAL CASH': [
    'FP-01',
    'The quoted terms explicitly describe a cash payout. This is not a guarantee that anyone will be paid.',
  ],
  CREDITS: [
    'FP-02',
    'The quoted benefit is issued as credits. Its face value is not a promise of money you can withdraw.',
  ],
  TRAP: [
    'FP-03',
    'The quoted terms require a payment to enter or claim the benefit. This flags a condition, not fraud or the organizer’s intent.',
  ],
  'NO VERDICT': ['FP-00', 'The evidence does not establish a payout under these rules.'],
};

export function pickPassages(claims, rules) {
  const fine =
    rules.find((b) => readClause(b.quote).kinds.length > 0) ??
    rules.find((b) => !b.heading && b.quote.length > 22);
  const rest = claims.filter((b) => b.quote !== fine?.quote);
  const claim =
    rest.find((b) => /[$£€]|\b(?:win|award|grant|salary|prize|giveaway|stipend)\b/i.test(b.quote)) ??
    rest.find((b) => b.heading) ??
    rest[0];
  return { claim: claim?.id ?? -1, rule: fine?.id ?? -1 };
}

/** Only indexes into the enumerated whole passages enter the policy. No caller/model verdict is accepted. */
export function decide({
  claimSource,
  ruleSource,
  claims,
  rules,
  selection,
  title,
  scope,
  mode,
  connector = null,
  note = null,
}) {
  const pick = (pool, id) => (Number.isInteger(id) ? pool.find((b) => b.id === id) : undefined);
  const a = pick(claims, selection?.claim),
    b = pick(rules, selection?.rule);
  const headline = byteProof(claimSource, a),
    finePrint = byteProof(ruleSource, b);
  let verdict = 'NO VERDICT',
    reason;
  if (mode === 'paste') {
    reason =
      'These are supplied words, not a fetched official source. Use the organizer’s URL to verify the claim before a stamp can be issued.';
  } else if (!headline || !finePrint || headline.quote === finePrint.quote) {
    reason =
      'Two distinct, byte-matched passages are required. A claim or an official rule is missing, or the source bytes did not match.';
  } else if (!claimSource.url || !ruleSource.url || [claimSource.kind, ruleSource.kind].includes('paste')) {
    reason = 'The publisher of these passages could not be verified.';
  } else if (
    mode === 'live' &&
    !/(?:[$£€]\s*\d|\b(?:win|earn|paid|receive|funded|offer(?:s|ing)?|award(?:ed)?|grants?|prizes?|stipend|giveaway|salary|credits)\b)/i.test(
      a.quote,
    )
  ) {
    reason =
      'The first passage does not identify an advertised benefit. A rule by itself is not a claim-and-clause pair.';
  } else {
    const read = readClause(b.quote);
    const scopeReads = rules.map((x) => readClause(x.quote));
    const across = new Set(scopeReads.flatMap((x) => x.kinds));
    if (
      read.doubtful ||
      scopeReads.some((x) => (x.doubtful && x.kinds.length) || x.bars.some((v) => read.kinds.includes(v))) ||
      across.size > 1
    )
      reason =
        'The checked rules are conditional, mixed, or describe more than one payout. A single stamp would overstate what they say.';
    else if (read.kinds.length === 1) verdict = read.kinds[0];
    else
      reason =
        'An amount or a promise alone does not say how a benefit is delivered. No supported payout or mandatory fee was established.';
  }
  return {
    id: randomUUID(),
    title,
    scope,
    mode,
    verdict,
    rule: policy[verdict][0],
    version: POLICY_VERSION,
    explanation: reason ?? policy[verdict][1],
    inspectedAt: new Date().toISOString(),
    connector,
    note,
    evidence: { headline, finePrint },
  };
}
