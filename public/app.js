const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icon = (name) => `<svg aria-hidden="true" class="ic"><use href="/assets/icons.svg#${name}"/></svg>`;
const stamps = {
  'REAL CASH': ['cash', 'banknote'],
  CREDITS: ['credits', 'credits'],
  TRAP: ['trap', 'flag'],
  'NO VERDICT': ['unknown', 'unknown'],
};
const modes = {
  archive: 'Archived source',
  training: 'Training specimen',
  paste: 'Text-only reading',
  live: 'Live inspection',
  unavailable: 'Unverified link',
};
const safeHref = (raw) => {
  if (typeof raw !== 'string') return null;
  if (/^\/specimens\/(numhack\.md|winter-draw\.txt|studio-grant\.txt)$/.test(raw)) return raw;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};
const sourceLink = (url, label, cls = 'text-link') =>
  safeHref(url)
    ? `<a class="${cls}" href="${esc(safeHref(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('external')}</a>`
    : '';
const prettyTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d)
    ? 'Not recorded'
    : d
        .toISOString()
        .replace('T', ' ')
        .replace(/\.\d{3}Z$/, ' UTC');
};
const storageKey = 'fineprint.saved.v1';
function savedFiles() {
  try {
    const a = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return Array.isArray(a)
      ? a
          .filter(
            (r) =>
              r &&
              Object.hasOwn(stamps, r.verdict) &&
              typeof r.id === 'string' &&
              r.evidence &&
              typeof r.title === 'string',
          )
          .slice(0, 12)
      : [];
  } catch {
    return [];
  }
}
function writeSaved(list) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list.slice(0, 12)));
    return true;
  } catch {
    toast('This browser could not save the file. Download the proof instead.');
    return false;
  }
}
let state = { live: false, cases: [] },
  mode = 'url',
  filter = 'all',
  report = null,
  pending = false,
  timer = null,
  sequence = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (el.hidden = true), 3200);
}
function setMode(next, focus = false) {
  mode = next === 'paste' ? 'paste' : 'url';
  $('#url-group').hidden = mode !== 'url';
  $('#paste-group').hidden = mode !== 'paste';
  for (const b of $$('[data-mode]')) {
    const on = b.dataset.mode === mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  $('#input-help span').textContent =
    mode === 'paste'
      ? 'Text-only reading. Pasted words cannot verify an official payout.'
      : state.live
        ? 'Read-only Sprite room · One live rules lookup per inspection.'
        : 'Read-only desk · Live links need a Sprite. Demo cases work offline.';
  clearError();
  if (focus) $(mode === 'paste' ? '#offer-text' : '#offer-url').focus();
}
function clearError() {
  const el = $('#form-error');
  el.textContent = '';
  el.hidden = true;
  $('#offer-url').removeAttribute('aria-invalid');
  $('#offer-text').removeAttribute('aria-invalid');
}
function showError(msg, input) {
  const el = $('#form-error');
  el.textContent = msg;
  el.hidden = false;
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
}
function go(hash) {
  if (location.hash !== hash) location.hash = hash;
  else route();
}
function route() {
  const [path, sub] = (location.hash.slice(1) || 'desk').split('/');
  const view = ['desk', 'guide', 'cases'].includes(path) ? path : 'desk';
  for (const v of $$('.view')) v.hidden = v.id !== `view-${view}`;
  for (const link of $$('[data-nav]')) {
    if (link.dataset.nav === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `${{ desk: 'Inspection desk', cases: 'Case files', guide: 'Field guide' }[view]} — Fine Print`;
  if (view === 'cases') renderCases();
  if (view === 'guide' && sub) {
    const el = ['cash', 'credits', 'trap', 'unknown'].includes(sub)
      ? $(`#def-${sub}`)
      : sub === 'limits'
        ? $('#limits')
        : null;
    if (el) {
      if (el.tagName === 'DETAILS') el.open = true;
      requestAnimationFrame(() => el.scrollIntoView({ block: 'center' }));
      return;
    }
  }
  if (view === 'desk' && sub === 'proof' && report) {
    requestAnimationFrame(() => $('#proof').scrollIntoView({ block: 'start' }));
    return;
  }
  if (path === 'workspace') {
    requestAnimationFrame(() => $('#workspace').focus());
    return;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
function renderCases() {
  const grid = $('#case-grid'),
    saved = savedFiles();
  for (const b of $$('[data-filter]')) {
    const on = b.dataset.filter === filter;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  const files = state.cases.filter((c) => filter === 'all' || filter === c.kind),
    own = filter === 'all' || filter === 'saved' ? saved : [];
  const n = files.length + own.length;
  $('#case-count').textContent = `${String(n).padStart(2, '0')} ${n === 1 ? 'file' : 'files'} on this shelf`;
  grid.innerHTML =
    files
      .map(
        (f) =>
          `<article class="case-card" data-kind="${esc(f.kind)}"><div class="case-top"><span class="micro">FILE ${esc(f.no)} / ${f.kind === 'archive' ? 'ARCHIVED' : 'TRAINING'}</span>${icon(['trophy', 'banknote', 'ticket', 'file'].includes(f.icon) ? f.icon : 'file')}</div><h2>${esc(f.title)}</h2><p>${esc(f.description)}</p><div class="case-bottom"><span class="micro muted">${esc(f.publisher)}</span><button type="button" class="link-button" data-run="${esc(f.id)}">Inspect file ${icon('arrow')}</button></div></article>`,
      )
      .join('') +
    own
      .map(
        (r) =>
          `<article class="case-card"><div class="case-top"><span class="micro">DEVICE FILE / ${esc(modes[r.mode] || 'Saved')}</span><span class="pill ${stamps[r.verdict][0]}">${esc(r.verdict)}</span></div><h2>${esc(r.title)}</h2><p>Saved inspection · ${esc(prettyTime(r.inspectedAt))}</p><div class="case-bottom"><button type="button" class="link-button muted" data-delete="${esc(r.id)}">${icon('trash')} Remove</button><button type="button" class="link-button" data-open="${esc(r.id)}">Open proof ${icon('arrow')}</button></div></article>`,
      )
      .join('');
  if (!n)
    grid.innerHTML = `<div class="empty">${icon('folder')}<h2>${filter === 'saved' ? 'Your shelf is empty.' : 'No files on this shelf.'}</h2><p>Inspect an offer and choose “Save case” on its proof card.</p></div>`;
}
function markedQuote(text, rule, stamp) {
  // Markup for reading only. Concatenating the text nodes still gives the exact bytes' decoded quote.
  const patterns = {
    CREDITS: /(?:(?:platform|store|cloud|compute|service|usage) credits|issued as credits)/i,
    'REAL CASH': /(?:cash prizes? (?:will be|are) awarded|paid in cash|paid by bank transfer)/i,
    TRAP: /(?:[$£€][\d,.]+ (?:processing |application |entry )?(?:fee|deposit)|mandatory fee)/i,
  };
  const pattern = rule ? patterns[stamp] : /[$£€][\d,.]+/;
  const m = pattern && stamp !== 'NO VERDICT' && pattern.exec(text);
  return m
    ? esc(text.slice(0, m.index)) + '<mark>' + esc(m[0]) + '</mark>' + esc(text.slice(m.index + m[0].length))
    : esc(text);
}
function quoteBox(side, ev, isPaste, stamp) {
  const rule = side === 'finePrint';
  const link =
    ev?.kind === 'training'
      ? 'Read training source'
      : ev?.kind === 'archive'
        ? 'Open archived official line'
        : 'Open official page';
  return `<div class="quote-box ${rule ? 'terms' : ''}"><span class="micro">${rule ? '02 / THE FINE PRINT' : '01 / THE HEADLINE'}</span><blockquote>${ev ? markedQuote(ev.quote, rule, stamp) : 'No verifiable passage.'}</blockquote>${ev ? sourceLink(ev.url, link) || `<span class="micro">${isPaste ? 'From your pasted text' : 'Source unverified'}</span>` : ''}</div>`;
}
const lenses = {
  evidence: 'Just the evidence',
  cash: 'I need cash',
  credits: 'I can use credits',
  fees: 'No upfront fees',
};
function lens() {
  try {
    const k = localStorage.getItem('fineprint.lens.v1');
    return Object.hasOwn(lenses, k) ? k : 'evidence';
  } catch {
    return 'evidence';
  }
}
function lensNote(k, v) {
  if (k === 'evidence') return 'Your preference stays on this device. It never changes the stamp.';
  if (v === 'NO VERDICT')
    return 'Leave this offer undecided: the checked words do not verify your requirement.';
  if (v === 'TRAP')
    return 'The terms specify a payment. Read that condition before putting this offer on your shortlist.';
  if (k === 'fees')
    return 'This stamp concerns the payout, not the absence of fees. Check the entry costs separately.';
  if (v === 'CREDITS')
    return k === 'cash'
      ? 'Not a cash match for your shortlist: this award supplies spending credits.'
      : 'This benefit may suit your shortlist. Check which services accept the credits and when they expire.';
  return 'The terms describe money. Check dates and eligibility before shortlisting the offer.';
}
function fields(r) {
  let s = `<dt>Inspection time</dt><dd>${esc(prettyTime(r.inspectedAt))}</dd><dt>Code policy</dt><dd>${esc(r.rule)} · v${esc(r.version)}</dd><dt>Connector used</dt><dd>${esc(r.connector || 'None for this inspection')}</dd>`;
  if (r.discovery)
    s += `<dt>Discovery call</dt><dd>${esc(r.discovery.action)} · ${esc(r.discovery.results)} results · ${esc(r.discovery.elapsedMs)} ms</dd><dt>Rules selection</dt><dd>${esc(r.discovery.selection)}</dd>`;
  for (const [key, label] of [
    ['headline', 'Headline'],
    ['finePrint', 'Fine print'],
  ]) {
    const e = r.evidence[key];
    if (!e) continue;
    s += `<dt>${label} / captured</dt><dd>${esc(prettyTime(e.capturedAt))}</dd><dt>${label} / bytes</dt><dd>[${esc(e.byteStart)}, ${esc(e.byteEnd)}) of ${esc(e.byteLength)} bytes</dd><dt>${label} / SHA-256</dt><dd>${esc(e.sha256)}</dd>`;
  }
  return s;
}
function showProof(r, scroll = true) {
  report = r;
  const el = $('#proof'),
    [tone, ic] = stamps[r.verdict] ?? stamps['NO VERDICT'];
  el.className = 'proof ' + tone;
  el.hidden = false;
  const isSaved = savedFiles().some((x) => x.id === r.id),
    hasProof = Boolean(r.evidence.headline && r.evidence.finePrint);
  const meta = r.evidence.finePrint ?? r.evidence.headline;
  el.innerHTML = `<div class="proof-heading"><div><div class="micro accent">PROOF CARD / ${esc(modes[r.mode] || 'Inspection')} ${r.caseNo ? '· Nº ' + esc(r.caseNo) : ''}</div><h2>${esc(r.title)}</h2><p class="proof-scope">${r.publisher ? esc(r.publisher) + ' · ' : ''}${esc(r.scope)}</p></div><span class="rubber">${icon(ic)} ${esc(r.verdict)}</span></div><p class="proof-description">${esc(r.explanation)}</p>${r.recheck ? `<p class="recheck-note">${esc(r.recheck)}</p>` : ''}<div class="quote-grid">${quoteBox('headline', r.evidence.headline, r.mode === 'paste', r.verdict)}${quoteBox('finePrint', r.evidence.finePrint, r.mode === 'paste', r.verdict)}</div>${r.note ? `<p class="proof-note">${icon('file')}<span>${esc(r.note)}</span></p>` : ''}
  ${meta ? `<div class="proof-dateline"><span>${icon('clock')} ${esc(prettyTime(meta.capturedAt))}</span><span>SHA-256 ${esc(meta.sha256.slice(0, 14))}…</span></div>` : ''}
  <div class="lens"><div><label for="payout-lens">My shortlist</label><select id="payout-lens">${Object.entries(
    lenses,
  )
    .map(([k, v]) => `<option value="${k}" ${lens() === k ? 'selected' : ''}>${v}</option>`)
    .join(
      '',
    )}</select></div><p id="lens-note" aria-live="polite">${esc(lensNote(lens(), r.verdict))}</p></div>
  <details class="receipt"><summary>${icon('seal')} ${hasProof ? 'Byte offsets & full proof record' : 'Inspection record'} ${icon('chevron')}</summary><dl>${fields(r)}</dl>${sourceLink(r.snapshot, 'Read saved source bytes')}</details>
  <div class="proof-actions"><button type="button" class="btn secondary" data-action="save" ${isSaved ? 'disabled' : ''}>${icon(isSaved ? 'check' : 'bookmark')}${isSaved ? 'Saved to case files' : 'Save case'}</button><button type="button" class="btn secondary" data-action="download">${icon('download')}Download proof</button>${r.mode === 'live' && safeHref(r.evidence.headline?.url) ? '<button type="button" class="btn secondary" data-action="recheck">Recheck source</button>' : ''}${r.mode === 'unavailable' ? '<button type="button" class="btn secondary" data-action="use-text">Use pasted text</button>' : ''}<button class="link-button" type="button" data-action="again">Inspect another ${icon('arrow')}</button></div>`;
  if (scroll) {
    if (location.hash !== '#desk/proof') go('#desk/proof');
    else route();
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'start' });
    });
  }
}
function loading(on, msg = '') {
  pending = on;
  $('#progress').hidden = !on;
  $('#progress').textContent = msg;
  $('#workspace').setAttribute('aria-busy', String(on));
  for (const b of $$('button[data-run],#offer-form button[type="submit"]')) b.disabled = on;
}
async function run(body, previous = null) {
  if (pending) return;
  const token = ++sequence;
  clearError();
  report = null;
  $('#proof').hidden = true;
  if ($('#view-desk').hidden) go('#desk');
  loading(
    true,
    body.mode === 'case'
      ? 'Reading the saved source and checking its byte ranges…'
      : body.mode === 'paste'
        ? 'Checking the passages you supplied…'
        : 'Checking the reading room and official source…',
  );
  try {
    const res = await fetch('/api/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(32000),
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'The inspection did not complete.');
    if (previous) {
      const keys = ['headline', 'finePrint'];
      const comparable =
        result.mode === 'live' &&
        keys.every(
          (k) =>
            previous.evidence[k] && result.evidence[k] && previous.evidence[k].url === result.evidence[k].url,
        );
      result.recheck = !comparable
        ? 'Recheck: the same two sources could not be verified again.'
        : keys.every((k) => previous.evidence[k].sha256 === result.evidence[k].sha256)
          ? `Recheck: both source hashes match your earlier check (${prettyTime(previous.inspectedAt)}).`
          : `Recheck: source bytes changed since ${prettyTime(previous.inspectedAt)}. Then: ${previous.verdict}. Now: ${result.verdict}.`;
    }
    if (token === sequence) showProof(result);
  } catch (e) {
    if (token === sequence) {
      if ($('#view-desk').hidden) go('#desk');
      showError(
        e.name === 'TimeoutError'
          ? 'The reading room timed out. Try a recorded case or paste the offer text.'
          : e.message || 'Cannot reach the inspection desk.',
      );
    }
  } finally {
    if (token === sequence) loading(false);
  }
}
$('#offer-form').addEventListener('submit', (e) => {
  e.preventDefault();
  clearError();
  if (mode === 'paste') {
    const input = $('#offer-text');
    if (input.value.trim().length < 8) return showError('Paste a headline and its terms first.', input);
    return run({ mode, text: input.value });
  }
  const input = $('#offer-url');
  let value = input.value.trim();
  if (!value) return showError('Paste the official offer URL, or try the demo case.', input);
  if (!/^[a-z][a-z\d+.-]*:/i.test(value)) value = 'https://' + value;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || !u.hostname.includes('.')) throw new Error();
  } catch {
    return showError('Use a complete public HTTPS offer address.', input);
  }
  run({ mode: 'url', url: value });
});
for (const el of [$('#offer-url'), $('#offer-text')]) el.addEventListener('input', clearError);
document.addEventListener('change', (e) => {
  if (e.target.id === 'payout-lens' && report) {
    const k = e.target.value;
    try {
      localStorage.setItem('fineprint.lens.v1', k);
    } catch {
      /* memory only */
    }
    $('#lens-note').textContent = lensNote(k, report.verdict);
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mode) return setMode(b.dataset.mode, true);
  if (b.dataset.filter) {
    filter = b.dataset.filter;
    return renderCases();
  }
  if (b.dataset.run) return run({ mode: 'case', caseId: b.dataset.run });
  if (b.dataset.open) {
    const r = savedFiles().find((x) => x.id === b.dataset.open);
    if (r) showProof(r);
    return;
  }
  if (b.dataset.delete) {
    if (writeSaved(savedFiles().filter((x) => x.id !== b.dataset.delete))) {
      renderCases();
      if (report && report.id === b.dataset.delete) showProof(report, false);
      toast('Removed from this device.');
    }
    return;
  }
  if (!report) return;
  if (b.dataset.action === 'use-text') {
    report = null;
    $('#proof').hidden = true;
    go('#desk');
    requestAnimationFrame(() => setMode('paste', true));
    return;
  }
  if (b.dataset.action === 'recheck' && report.mode === 'live' && safeHref(report.evidence.headline?.url))
    return run({ mode: 'url', url: report.evidence.headline.url }, report);
  if (b.dataset.action === 'save') {
    const previous = savedFiles();
    if (previous.length >= 12) return toast('Your shelf holds 12 files. Remove one or download the proof.');
    if (writeSaved([report, ...previous.filter((x) => x.id !== report.id)])) {
      showProof(report, false);
      toast('Proof saved on this device.');
    }
  }
  if (b.dataset.action === 'download') {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `fine-print-${report.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  }
  if (b.dataset.action === 'again') {
    report = null;
    $('#proof').hidden = true;
    go('#desk');
    requestAnimationFrame(() => $(mode === 'url' ? '#offer-url' : '#offer-text').focus());
  }
});
window.addEventListener('storage', (e) => {
  if (e.key === storageKey) {
    renderCases();
    if (report) showProof(report, false);
  }
});
route();
try {
  const res = await fetch('/api/desk');
  if (!res.ok) throw new Error();
  state = await res.json();
  $('#room-status').textContent = state.live ? 'Sprite room' : 'Demo room';
  setMode(mode);
  renderCases();
} catch {
  $('#room-status').textContent = 'Desk offline';
  showError('The desk service is unavailable. Reload to reconnect.');
}
