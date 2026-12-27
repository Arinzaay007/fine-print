# FINE PRINT

**The headline promises. The footnote decides.**

A personal offer inspector built for Fly.io Hack-mas. Give it the organizer’s hackathon, job, grant, or giveaway link. It looks for the advertised benefit and the clause that explains what you actually receive. A proof card puts the two quotes next to each other. **The reader selects passages; code issues the stamp.**

![The Fine Print inspection desk, with offer-link and paste-text inputs and the judges’ demo](docs/inspection-desk.webp)

## Judges: start here

With **Node 22+** and npm:

```sh
npm ci --ignore-scripts
npm start
```

1. Open **http://localhost:8080** → **Run demo case**. No account, API key, model subscription, or external request is needed after installation.
2. Inspect the **$5,000 NumHack infrastructure sponsor award**. The organizer’s published terms say it is paid in **Modal platform credits**. Open either official source line, then expand **Byte offsets & full proof record**. This is a dated replay, not a live connector call or a claim about the whole event.
3. Choose **My shortlist → I need cash**. The personal note changes; the stamp does not. Save the case on your device or download the JSON receipt.
4. Open **Case files → The category prize**. The same organizer explicitly describes *cash prizes* for a different award. Two clearly labeled fictional specimens exercise the fee and insufficient-evidence rules.
5. Try **Paste text**. The desk identifies passages in what you supplied, but never promotes a paste to verified official terms.

`npm test` runs the engine, source, connector-contract, and HTTP integration tests offline. `npm run dev` starts Node’s watch mode. `PORT` overrides the default 8080. The web service binds to `0.0.0.0`; browser requests are same-origin.

## The four stamps

| Stamp | What the code requires (after verifying **both** quotes) |
| --- | --- |
| **REAL CASH · FP-01** | Explicit cash-payout or bank-transfer language tied to the benefit. A dollar sign, cash *value*, or an entry fee paid in cash is not sufficient. |
| **CREDITS · FP-02** | The benefit is explicitly issued as spending credits. A credit-card requirement or merely mentioning a cloud service is not a credit award. |
| **TRAP · FP-03** | The clause explicitly requires a payment, fee, or deposit to enter, apply for, or claim the benefit. This is a **condition flag**, not an accusation about the organizer. |
| **NO VERDICT · FP-00** | Missing source or quote, changed archive, unmatched bytes, conditional or competing payout types, unsupported wording, or paste-only evidence. Unknown does not mean fraudulent. |

The ugly-sweater inspector is an illustration, not a participant in the policy. There is no model-generated trust score, organizer blacklist, or automatic application/payment.

## Why this needs a Sprite

The replay does **not** need cloud infrastructure. The live agent has a different job:

| Job | What the Sprite is for | Where to look |
| --- | --- | --- |
| Open an unfamiliar offer | The live service belongs on a **dedicated, uncredentialed Sprite**, not a developer’s workstation. Each inspection uses a time-limited child process, a fresh temporary directory, and an allowlisted environment with no inherited keys. Pages are parsed as data; no page scripts, commands, or downloads are executed. | `src/room.mjs`, `src/worker.mjs`, `src/public-web.mjs` |
| Locate the organizer’s rules | The agent makes a real **`POST /search` through the Tavily Sprites REST connector**. The gateway supplies the provider credential by Sprite identity; the worker sends no bearer token. The search helps rank same-origin rules links. Search snippets and third-party summaries cannot become evidence. | `src/connectors.mjs`, `src/inspect.mjs` |
| Keep connector use bounded | One live inspection at a time, up to 12 starts per UTC day for this single service. The count is reserved before the read, and the counter file survives a Sprite sleep or process restart. Demo/paste never spend this budget. | `server.mjs` |
| Wake a personal desk on demand | A Sprite HTTP service serves the interface and runs the worker in the same VM. No secrets or separately addressed backend in the browser. Saved cases and the payout preference stay per-browser, not in a shared public user profile. | `scripts/start-sprite.mjs`, `public/app.js` |

**Boundary:** the Sprite VM is the isolation boundary. A fresh Node process is an extra limit, **not** a new hardware sandbox per URL. Do not provision a new VM for each click or put a Fly control-plane token, SSH credentials, provider keys, or private repositories inside the serving Sprite.

## Run the live agent on Fly Sprites 2

The local default is intentionally **Demo room**. Setting up an actual Sprite is an operator step; localhost does not impersonate Fly. Fly’s connector model is documented here [1](https://docs.fly.io/sprites/concepts/connectors), and the Sprites 2 SSH, copy, and service commands here [3](https://docs.fly.io/sprites/sprites-2/getting-started).

1. From your **own Fly-authenticated workstation**, create a dedicated Sprite. In your Fly organization’s **Sprites → Connectors**, add **Tavily** (REST, not Tavily MCP). Configure the provider in the dashboard, grant **only this Sprite** access, and allow `POST /search`. Set a provider-side budget appropriate for a public demo. Connector calls may use provider credits; no such calls occur in the offline demo.

   ```sh
   ORG=your-fly-org
   SPRITE=fine-print
   ssh "$ORG@sprites.dev" sprite create "$SPRITE"
   ```

2. Copy just the application from this checkout, without Git history, local dependencies, or credentials:

   ```sh
   tar -czf /tmp/fine-print-app.tgz package.json package-lock.json server.mjs src public data scripts test
   scp /tmp/fine-print-app.tgz "$SPRITE--default--$ORG@sprites.dev:/tmp/fine-print-app.tgz"
   ssh "$SPRITE--default--$ORG@sprites.dev"
   ```

3. **Inside the Sprite**, with Node 22+ installed:

   ```sh
   mkdir -p "$HOME/fine-print" && cd "$HOME/fine-print"
   tar -xzf /tmp/fine-print-app.tgz
   npm ci --omit=dev --ignore-scripts
   npm test
   sprite-env connectors find tavily
   sprite-env service register http --port 8080 --protocol http -- \
     "$(command -v node)" "$PWD/scripts/start-sprite.mjs"
   ```

   The entry point discovers `gateway_base_url` with `sprite-env connectors find tavily`. If your runtime doesn’t return the discovery JSON, register the command with `/usr/bin/env FP_TAVILY_GATEWAY="<the gateway base URL from Fly>"` immediately before the Node binary. A gateway **address is not a key**. Only the documented `sprite.internal` or `api.sprites.dev` gateway origin and the exact provider/connection path are accepted. No direct provider-key fallback exists.

4. From the workstation, use `ssh "$ORG@sprites.dev" sprite get "$SPRITE"` to see its assigned URL. Open it privately first. Check that the header reads **Sprite room**, inspect a public organizer URL, and expand the proof record: a completed search records the connector, route, result count, selection method, and elapsed milliseconds. A configured header is **not** evidence of a successful live call. A failed connector or unreadable source cannot produce a payout stamp.

5. Only when ready to make it accessible to judges without login, run `ssh "$ORG@sprites.dev" sprite update "$SPRITE" --public` on the workstation. This exposes the service and its shared, capped live allowance. The replay works regardless of remaining provider budget.

### Optional model reader

The default live path needs only the Tavily connector. A local extractive reader chooses candidate passages. To have an AI select them instead, grant the same Sprite an **Ollama Sprites connector** limited to `POST /v1/chat/completions`, and supply `FP_MODEL_GATEWAY` (its non-secret base URL) and `FP_MODEL` (an enabled model name) in the service environment. The connector’s compatible endpoint is described here [3](https://ollama.com/blog/fly-io-sprites).

Only numbered passages from the public pages are sent; there are no model tools. Only two integer IDs are accepted back. Fabricated prose, verdict fields, missing IDs, or failed model calls cannot authorize a stamp. Paste and replay never call the model. You can also start `server.mjs` directly inside a correctly configured Sprite with `FP_LIVE=1` and `FP_TAVILY_GATEWAY` set.

## Evidence and reproducibility

1. Validate the URL, then require a successful Tavily gateway lookup for candidate rules before fetching any user-selected page. Read the public offer as bounded, uncompressed UTF-8 response bytes and discover explicit rules links in it. Follow at most one corroborated, same-origin link (or use a marked inline rules section). Never treat an arbitrary search result as an official publisher.
2. Enumerate complete source passages. Hidden/script content is not a passage. Do not fabricate a continuous quote by joining HTML tags or decoding entities. The optional model cannot supply a replacement string or strip a negation out of a passage.
3. For **each** selected passage, check that the exact UTF-8 quote equals `bytes.subarray(byteStart, byteEnd)`. Recompute the full-source SHA-256; archives must also match their pinned capture digest. Only then apply the deterministic rules, including checks for competing kinds of payout in the examined scope.
4. The receipt includes both URLs, zero-based **byte** ranges (exclusive end), capture timestamps, SHA-256 digests, inspection time, policy version, scope, source mode, and the reason. A live recheck compares the new source hashes with the earlier proof, without overwriting the saved record.

To independently check a downloaded demo proof:

```sh
node scripts/verify-proof.mjs path/to/fine-print-RECEIPT.json data/sources/numhack.md
```

For different claim/rules pages, pass the original rules file as a third argument. The verifier does not contact the network. It fails if either quote, offset, length, or digest disagrees. For live sources you need the original response bodies to reproduce an old digest; the public server does not retain them.

**Demo provenance:** the full `numhack.md` bytes were fetched on **2026-12-27 at 09:23:47 UTC** from the organizer’s [pinned README](https://github.com/numfocus/numhack-2024/blob/4a31bbff5f8c31f6b5099cbf85b6ff094fb3db83/README.md). Captured SHA-256: `6efff66315cc9d0f17bb3ac2c0ae0d9a49713d4066305353fc7bd8de4171ba9d`. File 001 pairs lines 94 and 109 for the infrastructure award; file 002 pairs lines 90 and 99 for the main prize category. These are **human-scoped passage selections**, not prewritten verdicts. Both run the actual verifier and policy on each inspection. NumFOCUS’s MIT notice is in `data/sources/LICENSE.numhack`. The giveaway and grant specimens are original fictional text, clearly labeled and linked to their exact local source files.

## Honest limits

- **Content, not truth.** A hash identifies bytes, not a trusted publisher signature. A written promise is not proof of payment, solvency, eligibility, or intent. `TRAP` describes a documented mandatory cost; it does not label the organizer a scam.
- **Authority starts with your URL.** Supply an official organizer page. The reader checks link provenance, not legal ownership. It skips off-site terms, login walls, private or IP-literal URLs, URLs with query parameters, and non-default ports. Remove tracking parameters rather than pasting private invitation links.
- **Narrow reading.** English text, public HTTPS/IPv4, HTML or plain text, at most 400,000 bytes per page, two redirects, one offer plus at most one rules page, and a 24-second worker ceiling. No JS browser, PDF/OCR, currency conversion, comprehensive legal analysis, or guarantee that every exception will be recognized. Unsupported wording can correctly yield no verdict.
- **Real actions vs replay.** Live URL checks require a working Sprite connector; no mock is silently substituted. The two archived cases are historical, not current applications. Training-stamp examples are not real offers. Pasted text may be explained but always has an official status of **NO VERDICT**.
- **Privacy and cost.** The live connector sees the public URL/host being researched; the optional model sees selected public passages. The server does not store offer text, IP-based histories, or personal notes. Only a daily counter is written on the Sprite (`FP_STATE_DIR` can change its location). Saving a receipt is explicit, uses browser local storage (up to 12), and can be undone in Case files. Clear site data to clear the preference too. Do not paste sensitive documents on a shared device.

## Small code map

| File | Responsibility |
| --- | --- |
| `src/source.mjs`, `src/policy.mjs` | Extract whole passages, check byte evidence, assign the four stamps. |
| `src/public-web.mjs` | Read public pages with validated, pinned DNS, TLS, redirect, size, and time limits. |
| `src/connectors.mjs`, `src/inspect.mjs` | Gateway calls, source selection, and orchestration. |
| `src/cases.mjs`, `data/sources/` | Pinned case manifests, raw bytes, and notices. |
| `src/room.mjs`, `src/worker.mjs`, `scripts/start-sprite.mjs` | Isolated live read lifecycle and Sprite entry point. |
| `server.mjs`, `public/` | HTTP API, inspection desk, proof cards, case shelf, and honest-limits field guide. |
| `test/`, `scripts/verify-proof.mjs` | Offline regressions and independent receipt verification. |

All application code, interface design, and training cases are original to Fine Print. The resident inspector is an original generated illustration. Self-hosted Newsreader and Public Sans include their font licenses in `public/assets/fonts/`. Only attributed evidence is reproduced from the organizer; no application code or design was copied from Two Truths.
