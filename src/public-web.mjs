// The untrusted URL reader. No cookies, authorization, proxy environment, JavaScript, or ambient fetch dispatcher.
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { makeSource } from './source.mjs';

export const MAX_BYTES = 400_000;
export function publicUrl(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error('Enter a complete public https:// offer URL.');
  }
  if (
    typeof value !== 'string' ||
    value.length > 1800 ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    u.search
  )
    throw new Error('Use a public HTTPS offer link without credentials, ports, or query parameters.');
  const host = u.hostname.toLowerCase();
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
    isIP(host) ||
    /(?:^|\.)(?:localhost|internal|local|test|invalid|example|home|onion|sprites\.dev|sprites\.app)$/.test(
      host,
    )
  )
    throw new Error('This is not a supported public organizer address.');
  u.hash = '';
  return u;
}

export function publicV4(address) {
  try {
    const ip = ipaddr.parse(address);
    return ip.kind() === 'ipv4' && ip.range() === 'unicast';
  } catch {
    return false;
  }
}

export function samePublisher(base, other) {
  if (base.origin !== other.origin) return false;
  // Shared hosting origins need an additional tenant boundary. Other sites must be linked by the submitted page.
  const parts = (u) => u.pathname.split('/').filter(Boolean);
  if (base.hostname === 'github.com')
    return (
      parts(base).length >= 2 && parts(base).slice(0, 2).join('/') === parts(other).slice(0, 2).join('/')
    );
  return true;
}

export async function readPublicPage(input, { origin = null, redirects = 0, signal } = {}) {
  const u = publicUrl(String(input));
  if (origin && !samePublisher(origin, u))
    throw new Error(
      'The rules lead away from the submitted publisher. Paste its official offer URL instead.',
    );
  signal?.throwIfAborted();
  // Select a public A record and use that very address in the socket. TLS still verifies the named host.
  const answers = await lookup(u.hostname, { family: 4, all: true });
  if (!answers.length || answers.some((a) => !publicV4(a.address)))
    throw new Error('The address is not a public IPv4 origin.');
  const chosen = answers[0];
  const result = await new Promise((resolve, reject) => {
    const req = https.get(
      u,
      {
        agent: false,
        family: 4,
        autoSelectFamily: false,
        signal: signal ?? AbortSignal.timeout(8500),
        servername: u.hostname,
        lookup(_h, opts, cb) {
          if (opts.all) cb(null, [chosen]);
          else cb(null, chosen.address, 4);
        },
        headers: {
          'User-Agent': 'FinePrint/1.0 (read-only offer inspector)',
          Accept: 'text/html, text/plain, text/markdown',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const status = res.statusCode ?? 500;
        if ([301, 302, 303, 307, 308].includes(status)) {
          const next = res.headers.location;
          res.destroy();
          return next ? resolve({ next }) : reject(new Error('The publisher sent an incomplete redirect.'));
        }
        const type = String(res.headers['content-type'] ?? '').toLowerCase();
        if (
          status !== 200 ||
          !/^text\/(html|plain|markdown)(;|$)/.test(type) ||
          (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')
        ) {
          res.destroy();
          return reject(
            new Error(
              'The publisher did not return a readable public HTML or text page. PDFs, logins, and rendered apps are not supported.',
            ),
          );
        }
        let size = 0;
        const chunks = [];
        res.on('data', (c) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy(new Error('The source exceeded the inspection size limit.'));
            return;
          }
          chunks.push(c);
        });
        res.on('error', reject);
        res.on('end', () => resolve({ body: Buffer.concat(chunks), type }));
      },
    );
    req.setTimeout(6500, () => req.destroy(new Error('The publisher took too long to reply.')));
    req.on('error', reject);
  });
  if (result.next) {
    if (redirects >= 2) throw new Error('Too many redirects to establish a source.');
    return readPublicPage(new URL(result.next, u).href, {
      origin: origin ?? u,
      redirects: redirects + 1,
      signal,
    });
  }
  return makeSource({
    bytes: result.body,
    url: u.href,
    format: result.type.startsWith('text/html') ? 'html' : 'text',
    kind: 'live',
  });
}
