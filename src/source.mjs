// A passage is a slice of the original entity body, not a rendering of a web page.
import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { parse } from 'parse5';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const rulesWords =
  /\b(?:official rules|rules|terms(?: and conditions)?|fine print|prize details|prizes(?: and awards)?|award details|compensation|payout|eligibility)\b/i;
const ignored = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'form',
  'head',
  'svg',
  'code',
  'pre',
  'iframe',
]);
const plainRuleHeading =
  /^(?:official rules|rules|terms(?: and conditions)?|fine print|prize details|prizes(?: and awards)?|award details|compensation|payout|eligibility)(?:[\s:.(]|$)/i;
const blockTags = /^(?:h[1-6]|p|li|blockquote|dd|div|section|article)$/;

export function makeSource({
  bytes,
  url = null,
  format = 'text',
  kind = 'live',
  capturedAt = new Date().toISOString(),
  expectedHash = null,
}) {
  const body = Buffer.from(bytes);
  if (!body.length || !isUtf8(body)) throw new Error('The source is empty or is not readable UTF-8 text.');
  return {
    bytes: body,
    text: body.toString('utf8'),
    url,
    format,
    kind,
    capturedAt,
    sha256: digest(body),
    expectedHash,
  };
}

/** A clause cannot be trimmed to reverse its meaning. Only complete blocks are proposed. */
export function passages(source, { rulesPage = false } = {}) {
  const { text } = source;
  const blocks = [],
    links = [];
  let section = false,
    sectionLevel = 0;
  const headings = (value, level) => {
    if (rulesWords.test(value)) {
      section = true;
      sectionLevel = level;
    } else if (level <= sectionLevel) {
      section = false;
      sectionLevel = 0;
    }
  };
  const add = (from, to, heading = false) => {
    const raw = text.slice(from, to),
      quote = raw.trim();
    if (
      quote.length < 4 ||
      quote.length > 850 ||
      blocks.length >= 450 ||
      /[\x00-\x08\x0b-\x1f\x7f]/.test(quote.replace(/[\r\n\t]/g, ' '))
    )
      return;
    const start = Buffer.byteLength(text.slice(0, from + raw.indexOf(quote)));
    blocks.push({
      id: blocks.length,
      quote,
      start,
      end: start + Buffer.byteLength(quote),
      heading,
      inRules: rulesPage || section,
    });
  };
  if (source.format !== 'html') {
    let code = false;
    for (const m of text.matchAll(/[^\n]+/g)) {
      const line = m[0].trim();
      if (/^(```|~~~)/.test(line)) {
        code = !code;
        continue;
      }
      if (code || /^(?:!\[|<|\|[\s|:-]+\|$)/.test(line)) continue;
      const h = /^(#{1,6})\s+/.exec(line);
      if (h || (line.length < 65 && plainRuleHeading.test(line))) headings(line, h?.[1].length ?? 1);
      add(m.index, m.index + m[0].length, Boolean(h));
    }
  } else {
    const dom = parse(text, { sourceCodeLocationInfo: true });
    function walk(n, chrome = false) {
      const tag = n.tagName,
        attrs = Object.fromEntries((n.attrs ?? []).map((a) => [a.name, a.value]));
      if (
        ignored.has(tag) ||
        'hidden' in attrs ||
        attrs['aria-hidden'] === 'true' ||
        /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? '')
      )
        return;
      chrome ||= tag === 'nav' || tag === 'footer';
      if (tag === 'a' && attrs.href && links.length < 100) {
        const labelText = (el) =>
          el.nodeName === '#text' ? el.value : (el.childNodes ?? []).map(labelText).join(' ');
        const label = (attrs['aria-label'] ?? labelText(n)).trim();
        if (rulesWords.test(label) && !/privacy|cookie|website terms of use/i.test(label))
          links.push({ href: attrs.href, label });
      }
      const loc = n.sourceCodeLocation;
      if (
        !chrome &&
        blockTags.test(tag ?? '') &&
        loc?.startTag &&
        loc.endTag &&
        n.childNodes.every((c) => c.nodeName === '#text')
      ) {
        const raw = text.slice(loc.startTag.endOffset, loc.endTag.startOffset);
        // Do not assemble a 'verbatim' quote out of tags or decoded HTML entities.
        if (raw === n.childNodes.map((c) => c.value).join('')) {
          const h = /^h([1-6])$/.exec(tag);
          if (h) headings(raw.trim(), Number(h[1]));
          add(loc.startTag.endOffset, loc.endTag.startOffset, Boolean(h));
        }
      }
      for (const child of n.childNodes ?? []) walk(child, chrome);
    }
    walk(dom);
  }
  return { blocks, links };
}

export function byteProof(source, block) {
  if (!source || !block || typeof block.quote !== 'string' || !block.quote.trim()) return null;
  if (
    ![block.start, block.end].every(Number.isSafeInteger) ||
    block.start < 0 ||
    block.end > source.bytes.length ||
    block.end <= block.start
  )
    return null;
  if (
    digest(source.bytes) !== source.sha256 ||
    (source.expectedHash && source.sha256 !== source.expectedHash)
  )
    return null;
  if (!source.bytes.subarray(block.start, block.end).equals(Buffer.from(block.quote, 'utf8'))) return null;
  return {
    quote: block.quote,
    url: source.url,
    byteStart: block.start,
    byteEnd: block.end,
    capturedAt: source.capturedAt,
    sha256: source.sha256,
    byteLength: source.bytes.length,
    kind: source.kind,
  };
}
