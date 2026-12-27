// Sprites 2 entry point: run INSIDE the dedicated Sprite. No control-plane token is needed here.
import { execFileSync } from 'node:child_process';
import { gatewayBase } from '../src/connectors.mjs';
import { createDesk } from '../server.mjs';
let gateway = process.env.FP_TAVILY_GATEWAY;
if (!gateway) {
  let found;
  try {
    found = JSON.parse(
      execFileSync('sprite-env', ['connectors', 'find', 'tavily'], {
        encoding: 'utf8',
        timeout: 4500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    /* actionable message below */
  }
  gateway = found?.connector?.gateway_base_url ?? found?.gateway_base_url;
}
if (!gateway)
  throw new Error(
    'Grant this Sprite access to the Tavily REST connector, or set FP_TAVILY_GATEWAY to its non-secret gateway base URL. Use npm start for the offline desk.',
  );
const env = { ...process.env, FP_LIVE: '1', FP_TAVILY_GATEWAY: gatewayBase(gateway, 'tavily') };
const server = await createDesk({ env });
server.listen(Number(env.PORT || 8080), '0.0.0.0', () =>
  console.log('Fine Print ready on the Sprite. The live path requires a successful gateway call.'),
);
