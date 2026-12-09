import { get } from 'node:http';

export const codexWorkerKind = 'skilldelta-codex-worker';

function readLocalResponse(url, key) {
  return new Promise((resolve, reject) => {
    // A direct request keeps the loopback bearer key away from HTTP proxies.
    const request = get(url, {
      agent: false, signal: AbortSignal.timeout(3000),
      headers: { accept: 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    }, response => {
      response.on('error', reject);
      if (response.statusCode !== 200) {
        resolve({ status: response.statusCode });
        response.destroy();
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 4096) {
          reject(new Error('Worker metadata exceeds the response cap.'));
          response.destroy();
        } else chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
          resolve({ status: response.statusCode, data });
        } catch { resolve({ status: response.statusCode }); }
      });
    });
    request.on('error', reject);
  });
}

export async function checkCodexWorker(endpoint, key, model, timeoutMs, add) {
  let url;
  try { url = new URL(endpoint); } catch {}
  if (url?.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/evaluate' ||
      url.username || url.password || url.search || url.hash) {
    add('worker', 'fail', 'Set --endpoint to the worker’s http://127.0.0.1:PORT/evaluate URL.');
    return;
  }

  let reply;
  try { reply = await readLocalResponse(url, key); }
  catch {
    add('worker', 'fail', 'Could not read worker metadata. Start skilldelta-codex and check its loopback port.');
    return;
  }
  if (reply.status === 401) {
    add('worker', 'fail', 'Worker rejected authentication. Match SKILLDELTA_API_KEY to SKILLDELTA_WORKER_KEY.');
    return;
  }
  const health = reply.data;
  if (reply.status !== 200 || health?.schemaVersion !== 1 || health.kind !== codexWorkerKind ||
      typeof health.model !== 'string' || !health.model || typeof health.busy !== 'boolean' ||
      !Number.isInteger(health.timeoutMs) || health.timeoutMs < 1000 || health.timeoutMs > 600000) {
    add('worker', 'fail', 'Endpoint did not return Codex worker metadata. Check the endpoint and update the worker.');
    return;
  }
  if (health.model !== model) {
    add('worker', 'fail', 'Model label differs. Copy the label printed by the Codex worker into your config or --model.');
    return;
  }
  add('worker', health.busy ? 'warn' : 'pass', health.busy
    ? 'Worker accepted the probe and model label. Wait for its current attempt before running another.'
    : 'Worker accepted the probe and model label. The probe did not run Codex.');
  if (timeoutMs <= health.timeoutMs) {
    add('worker-timeout', 'warn', 'Set the client --timeout-ms above the worker timeout to allow for cleanup.');
  }
}
