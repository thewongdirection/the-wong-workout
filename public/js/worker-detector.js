// The page's side of pose-worker.js: the same interface as detector.js, over messages.

const startWorker = () => new Worker(new URL('./pose-worker.js', import.meta.url), { type: 'module' });

/** Like createDetector in detector.js, but in a background worker. Rejects if that can't be done here. */
export async function createWorkerDetector(model, { onProgress, start = startWorker }) {
  const worker = start();
  const waiting = new Map();
  let nextId = 0;
  let failure = null;

  const fail = (message) => {
    failure = new Error(message);
    for (const { reject } of waiting.values()) reject(failure);
    waiting.clear();
    worker.terminate();
  };
  worker.onerror = (event) => fail(event.message || 'The background worker failed.');
  worker.onmessage = ({ data: { id, result, error, progress } }) => {
    if (progress) return onProgress?.(...progress);
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) resolve(result);
    else reject(new Error(error));
  };
  const call = (method, args, transfer = []) =>
    new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      waiting.set(nextId, { resolve, reject });
      worker.postMessage({ id: nextId++, method, args }, transfer);
    });

  try {
    await call('create', [model]);
  } catch (err) {
    worker.terminate();
    throw err;
  }
  return {
    restart: () => call('restart', []),
    detect: (image, timeMs) => call('detect', [image, timeMs], [image]),
  };
}
