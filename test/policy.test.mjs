import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSource, passages, byteProof } from '../src/source.mjs';
import { decide } from '../src/policy.mjs';
import { pasted } from '../src/inspect.mjs';
import { readCase } from '../src/cases.mjs';

function sample(...clauses) {
  const src = makeSource({
    bytes: ['Win a $500 prize for your project.', ...clauses].join('\n'),
    url: 'https://publisher.org/awards',
    kind: 'live',
  });
  const { blocks } = passages(src);
  return {
    claimSource: src,
    ruleSource: src,
    claims: blocks.slice(0, 1),
    rules: blocks.slice(1),
    mode: 'live',
    selection: { claim: 0, rule: 1 },
  };
}
for (const [quote, want] of [
  ['The award will be paid in cash.', 'REAL CASH'],
  ['Cash prizes will be awarded to all three winners.', 'REAL CASH'],
  ['The stipend is paid by bank transfer.', 'REAL CASH'],
  ['The winner receives $500 in service credits.', 'CREDITS'],
  ['The prize is issued as credits.', 'CREDITS'],
  ['The award consists of platform credits. They cannot be redeemed for cash.', 'CREDITS'],
  ['Recipients must pay a $25 processing fee to claim the prize.', 'TRAP'],
  ['A $10 application fee is required to apply.', 'TRAP'],
  ['$500 grand prize.', 'NO VERDICT'],
  ['Prizes have a cash value of $500.', 'NO VERDICT'],
  ['A credit card is required for identification.', 'NO VERDICT'],
  ['The application fee is paid in cash.', 'NO VERDICT'],
  ['Our team builds tools for cloud credits.', 'NO VERDICT'],
  ['The prize will not be paid in cash.', 'NO VERDICT'],
  ['Non-cash prizes will be awarded.', 'NO VERDICT'],
  ['The winner may receive $500 in service credits.', 'NO VERDICT'],
  ['The award will be paid in cash or a gift card.', 'NO VERDICT'],
  ['The application fee is not required to enter.', 'NO VERDICT'],
  ['Never pay a processing fee to claim a prize.', 'NO VERDICT'],
  ['The winner must pay taxes on the award.', 'NO VERDICT'],
])
  test(`${want}: ${quote}`, () => assert.equal(decide(sample(quote)).verdict, want));

test('both exact quotes required even when the clause clearly describes cash', () => {
  const s = sample('The prize will be paid in cash.');
  for (const selection of [
    undefined,
    { claim: 0, rule: -1 },
    { claim: 999, rule: 1 },
    { claim: 0, rule: '1' },
  ])
    assert.equal(decide({ ...s, selection }).verdict, 'NO VERDICT');
  assert.equal(decide({ ...s, rules: s.claims, selection: { claim: 0, rule: 0 } }).verdict, 'NO VERDICT');
});
test('a generated quote differing by one punctuation mark, case, or offset fails closed', () => {
  const s = sample('The prize will be paid in cash.');
  for (const b of [
    { ...s.rules[0], quote: 'The prize will be paid in cash!' },
    { ...s.rules[0], quote: s.rules[0].quote.toUpperCase() },
    { ...s.rules[0], start: s.rules[0].start - 1 },
  ]) {
    const r = decide({ ...s, rules: [b] });
    assert.equal(r.verdict, 'NO VERDICT');
    assert.equal(r.evidence.finePrint, null);
  }
});
test('changing even unquoted archived bytes invalidates the hash', () => {
  const s = sample('The prize will be paid in cash.');
  s.ruleSource.bytes[0] = 0x20;
  assert.equal(decide(s).verdict, 'NO VERDICT');
  const next = sample('The prize will be paid in cash.');
  next.ruleSource.expectedHash = 'bad import';
  assert.equal(decide(next).verdict, 'NO VERDICT');
});
test('model cannot decide or hide competing eligible rules', () => {
  const s = sample('The prize will be paid in cash.', 'The winners receive cloud credits.');
  assert.equal(
    decide({ ...s, selection: { claim: 0, rule: 1, verdict: 'REAL CASH' } }).verdict,
    'NO VERDICT',
  );
  assert.equal(decide({ ...sample('Terms still to be announced.'), verdict: 'TRAP' }).verdict, 'NO VERDICT');
  assert.equal(
    decide(sample('A $25 application fee is required to apply.', 'No application fee is required.')).verdict,
    'NO VERDICT',
  );
});
test('UTF-8 ranges are bytes, not character positions, and cover the complete quote', () => {
  const src = makeSource({
    bytes: '£ · 🧶\r\n  Winners receive $500 in store credits.  \r\n',
    url: 'https://publisher.org/grant',
  });
  const b = passages(src).blocks.at(-1),
    proof = byteProof(src, b);
  assert.ok(proof);
  assert.equal(proof.byteStart, Buffer.byteLength('£ · 🧶\r\n  '));
  assert.equal(src.bytes.subarray(proof.byteStart, proof.byteEnd).toString(), proof.quote);
});
test('no official stamp for pasted words; never invent a publisher URL', () => {
  const r = pasted('Win a $750 prize.\nRecipients must pay a $25 fee to claim the prize.');
  assert.equal(r.verdict, 'NO VERDICT');
  assert.equal(r.evidence.finePrint.url, null);
  assert.equal(r.evidence.finePrint.kind, 'paste');
  assert.equal(r.connector, null);
});
for (const [id, stamp] of [
  ['sponsor-award', 'CREDITS'],
  ['category-prize', 'REAL CASH'],
  ['claim-fee', 'TRAP'],
  ['studio-fund', 'NO VERDICT'],
])
  test(`saved source: ${id}`, () => {
    const r = readCase(id);
    assert.equal(r.verdict, stamp);
    assert.equal(r.connector, null);
    assert.match(r.evidence.finePrint.sha256, /^[a-f0-9]{64}$/);
    assert.ok(r.evidence.headline.url);
    assert.ok(r.evidence.finePrint.url);
    assert.ok(Number.isFinite(Date.parse(r.evidence.finePrint.capturedAt)));
    assert.ok(Number.isFinite(Date.parse(r.inspectedAt)));
    assert.ok(!/organizer is a scam/i.test(r.explanation));
  });

test('downloaded receipt can be verified against independent local files', async () => {
  const { verifyReceipt } = await import('../scripts/verify-proof.mjs');
  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile(new URL('../data/sources/numhack.md', import.meta.url));
  const r = readCase('sponsor-award');
  assert.equal(verifyReceipt(r, bytes), true);
  r.evidence.headline.byteEnd--;
  assert.throws(() => verifyReceipt(r, bytes), /does not match/);
});
test('a heading unrelated to any advertised benefit cannot anchor a live payout', () => {
  const src = makeSource({
      bytes: 'About our company\nThe prize will be paid in cash.',
      url: 'https://publisher.org/rules',
    }),
    { blocks } = passages(src);
  assert.equal(
    decide({
      claimSource: src,
      ruleSource: src,
      claims: [blocks[0]],
      rules: [blocks[1]],
      selection: { claim: 0, rule: 1 },
      mode: 'live',
    }).verdict,
    'NO VERDICT',
  );
});
