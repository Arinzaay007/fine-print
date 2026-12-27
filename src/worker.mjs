import { inspectLive } from './inspect.mjs';
process.once('message', async ({ url, config }) => {
  let reply;
  try {
    reply = { report: await inspectLive(url, config) };
  } catch (e) {
    const safe = String(e.message);
    reply = {
      error: /^(?:The |Use a |This is |Too many |Enter a )/.test(safe)
        ? safe.slice(0, 260)
        : 'The official source or its connector could not be reached. No verified evidence was returned.',
    };
  }
  process.send(reply, () => process.disconnect());
});
