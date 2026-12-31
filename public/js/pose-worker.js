// Runs the pose detector off the page's thread, so the clip can keep playing while it
// is tracked. Each request {id, method, args} is answered with {id, result} or
// {id, error}; 'create' also reports {progress}. The page's side is worker-detector.js.

import { createDetector } from './detector.js';

let detector;
const methods = {
  async create(model) {
    detector = await createDetector(model, { inWorker: true, onProgress: (...progress) => postMessage({ progress }) });
  },
  restart: () => detector.restart(),
  detect: (image, timeMs) => detector.detect(image, timeMs),
};

addEventListener('message', async ({ data: { id, method, args } }) => {
  try {
    postMessage({ id, result: await methods[method](...args) });
  } catch (err) {
    postMessage({ id, error: err?.message ?? String(err) });
  }
});
