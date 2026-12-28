// Drives the installed Chrome over a debugging pipe, headless, with a throwaway profile.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launch(extensionDir, hostRules) {
  const profile = mkdtempSync(join(tmpdir(), 'screentime-e2e-'));
  const child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--disable-background-networking', '--ignore-certificate-errors',
    `--host-resolver-rules=${hostRules}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  let nextId = 0;
  let buffer = '';
  const waiting = new Map();
  const exceptions = [];
  child.stdio[4].on('data', (chunk) => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const message = JSON.parse(part);
      if (message.method === 'Runtime.exceptionThrown') {
        const { exceptionDetails: d } = message.params;
        exceptions.push(d.exception?.description || d.text);
      }
      const pending = waiting.get(message.id);
      if (!pending) continue;
      waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    }
  });
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    // Chrome never answers for a page that went away in the meantime.
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`No answer to ${method}`)); }, 10000);
    const settle = (done) => (value) => { clearTimeout(timer); done(value); };
    waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
    child.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });

  const { id: extensionId } = await cdp('Extensions.loadUnpacked', { path: extensionDir });

  async function attach(targetId) {
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    await cdp('Runtime.enable', {}, sessionId);
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await cdp('Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    return {
      targetId, evaluate,
      cdp: (method, params) => cdp(method, params, sessionId),
      front: () => cdp('Target.activateTarget', { targetId }),
      close: () => cdp('Target.closeTarget', { targetId }),
      detach: () => cdp('Target.detachFromTarget', { sessionId }),
    };
  }
  const targets = async () => (await cdp('Target.getTargets')).targetInfos;

  return {
    cdp, attach, targets, extensionId, exceptions,
    async open(url) { return attach((await cdp('Target.createTarget', { url })).targetId); },
    async stop() {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGKILL');
      await gone;
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

export async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await check(); if (last) return last; } catch (error) { last = error.message; }
    await sleep(100);
  }
  throw new Error(`Timed out: ${what} (last: ${last})`);
}
