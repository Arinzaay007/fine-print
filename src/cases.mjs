import { readFileSync } from 'node:fs';
import { makeSource, passages } from './source.mjs';
import { decide } from './policy.mjs';

const location = new URL('../data/sources/', import.meta.url);
const ref = '4a31bbff5f8c31f6b5099cbf85b6ff094fb3db83';
const numhack = {
  file: 'numhack.md',
  url: `https://github.com/numfocus/numhack-2024/blob/${ref}/README.md`,
  kind: 'archive',
  capturedAt: '2026-12-27T09:23:47Z',
  expectedHash: '6efff66315cc9d0f17bb3ac2c0ae0d9a49713d4066305353fc7bd8de4171ba9d',
};
const training = (file, expectedHash) => ({
  file,
  expectedHash,
  kind: 'training',
  capturedAt: '2026-12-27T09:24:00Z',
  url: `/specimens/${file}`,
});
const files = [
  {
    id: 'sponsor-award',
    no: '001',
    title: 'The $5,000 sponsor award',
    category: 'Hackathon',
    publisher: 'NumHack 2024',
    scope: 'Infrastructure Sponsor Award only',
    description: 'A four-figure award. What actually reaches the winning team?',
    source: numhack,
    lines: [94, 109],
    icon: 'trophy',
  },
  {
    id: 'category-prize',
    no: '002',
    title: 'The category prize',
    category: 'Hackathon',
    publisher: 'NumHack 2024',
    scope: 'Main category prizes only',
    description: 'The same event, a different prize. Follow the payout wording.',
    source: numhack,
    lines: [90, 99],
    icon: 'banknote',
  },
  {
    id: 'claim-fee',
    no: '003',
    title: 'The collection fee',
    category: 'Giveaway',
    publisher: 'Winter Draw · fictional',
    scope: 'Illustrative claim requirement',
    description: 'A winner is promised a prize. What must they pay to receive it?',
    source: training('winter-draw.txt', '5b2c3b8599c6ec5b07e90f08b7a728a3567db8d8659d6c05f210c3a5795dfda9'),
    lines: [3, 6],
    icon: 'ticket',
  },
  {
    id: 'studio-fund',
    no: '004',
    title: 'The unspecified grant',
    category: 'Grant',
    publisher: 'Studio Fund · fictional',
    scope: 'Illustrative grant terms',
    description: 'A headline amount, but the terms leave the payout open.',
    source: training('studio-grant.txt', 'cc3c52c1ed43f88a07858c0ab281981d969b0dcbd35fc205f9b83bf9a1e39c89'),
    lines: [3, 6],
    icon: 'file',
  },
];
export const cases = files.map(({ source, lines, ...rest }) => ({ ...rest, kind: source.kind }));

export function readCase(id) {
  const f = files.find((c) => c.id === id);
  if (!f) return null;
  const src = makeSource({ ...f.source, bytes: readFileSync(new URL(f.source.file, location)) });
  const lines = src.text.split('\n'),
    { blocks } = passages(src);
  // Curated scope/line anchors, not pre-filled verdicts. Never silently switch to a similar quote.
  const onLine = (n) => blocks.find((b) => b.quote === lines[n - 1]?.trim());
  const a = onLine(f.lines[0]),
    b = onLine(f.lines[1]);
  const report = decide({
    claimSource: src,
    ruleSource: src,
    claims: a ? [a] : [],
    rules: b ? [b] : [],
    selection: { claim: a?.id, rule: b?.id },
    title: f.title,
    scope: f.scope,
    mode: f.source.kind,
    note:
      f.source.kind === 'archive'
        ? 'Archived organizer text, not a current offer. This stamp covers only the named award.'
        : 'Fictional teaching specimen. This stamp demonstrates a rule; it is not about a real organizer.',
  });
  if (f.source.kind === 'archive') {
    if (report.evidence.headline) report.evidence.headline.url += `?plain=1#L${f.lines[0]}`;
    if (report.evidence.finePrint) report.evidence.finePrint.url += `?plain=1#L${f.lines[1]}`;
  }
  return { ...report, caseNo: f.no, publisher: f.publisher, snapshot: `/specimens/${f.source.file}` };
}
