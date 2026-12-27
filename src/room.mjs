import { fork } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The Sprite is the VM isolation boundary, not the Node process. Each live read gets a clean working directory and no inherited keys.
export async function runRoom(url, config) {
  const dir = await mkdtemp(join(tmpdir(), 'fine-print-room-'));
  try {
    return await new Promise((resolve, reject) => {
      const worker = fork(fileURLToPath(new URL('./worker.mjs', import.meta.url)), [], {
        cwd: dir,
        env: { LANG: 'C.UTF-8', TZ: 'UTC' },
        execArgv: ['--max-old-space-size=80', '--disable-proto=throw'],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      });
      const timer = setTimeout(() => {
        worker.kill('SIGKILL');
        reject(new Error('The reading room timed out. No verdict was issued.'));
      }, 24000);
      worker.once('message', (msg) => {
        clearTimeout(timer);
        worker.kill();
        if (msg.error) reject(new Error(msg.error));
        else resolve(msg.report);
      });
      worker.once('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      worker.once('exit', () => {
        clearTimeout(timer);
        reject(new Error('The reading room closed before verification finished.'));
      });
      worker.send({ url, config });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
