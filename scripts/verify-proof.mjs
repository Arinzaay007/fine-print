// Recheck a downloaded proof against original response-body FILES; never fetch a URL from a receipt.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { byteProof, makeSource } from '../src/source.mjs';

export function verifyReceipt(report, headlineBytes, rulesBytes = headlineBytes) {
  for (const [key, bytes] of [
    ['headline', headlineBytes],
    ['finePrint', rulesBytes],
  ]) {
    const ev = report?.evidence?.[key];
    if (!ev || !/^[a-f0-9]{64}$/.test(ev.sha256)) throw new Error(`${key}: no source digest to verify`);
    const src = makeSource({ bytes, expectedHash: ev.sha256 });
    if (
      ev.byteLength !== src.bytes.length ||
      !byteProof(src, { quote: ev.quote, start: ev.byteStart, end: ev.byteEnd })
    )
      throw new Error(`${key}: source digest, length, or quote range does not match`);
  }
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, claim, rule = claim] = process.argv.slice(2);
  if (!file || !claim) {
    console.error('Usage: node scripts/verify-proof.mjs RECEIPT.json HEADLINE-SOURCE [RULES-SOURCE]');
    process.exitCode = 2;
  } else
    try {
      verifyReceipt(JSON.parse(await readFile(file, 'utf8')), await readFile(claim), await readFile(rule));
      console.log(
        'Both quotes match their byte ranges and full-source SHA-256 digests. This verifies content, not authorship or payment.',
      );
    } catch (e) {
      console.error('Not verified:', e.message);
      process.exitCode = 1;
    }
}
