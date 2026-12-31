// The MediaPipe Pose Landmarker behind a small interface. Runs in pose-worker.js, or
// on the page itself where that fails. Everything stays in the browser.

import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe-1.2.3/vision_bundle.mjs';
import { fetchModel } from './model-download.js';

const RUNTIME = new URL('../vendor/mediapipe-1.2.3', import.meta.url).href;

/**
 * Download a model and start it, on the GPU when available, else the CPU. Resolves to
 *   restart()                 forget the last pose, before a new clip
 *   detect(image, timeMs)     the pose in an ImageBitmap (which it closes): its landmarks,
 *                             [{x, y, z, visibility}] with coordinates 0-1, or null.
 *                             Times must increase over the detector's whole life.
 */
export async function createDetector(model, { onProgress, inWorker }) {
  const [fileset, modelBytes] = await Promise.all([
    FilesetResolver.forVisionTasks(RUNTIME, inWorker), // module workers need the runtime as a module
    fetchModel(model, { onProgress }),
  ]);
  const make = (delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: modelBytes, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  const landmarker = await make('GPU').catch(() => make('CPU'));

  return {
    // In VIDEO mode the landmarker follows the pose from frame to frame. setOptions()
    // rebuilds its MediaPipe graph (tasks-vision 1.2.3), which drops that state.
    restart: () => landmarker.setOptions({ runningMode: 'VIDEO' }),
    async detect(image, timeMs) {
      try {
        const pose = landmarker.detectForVideo(image, timeMs).landmarks?.[0];
        return pose ? pose.map(({ x, y, z, visibility }) => ({ x, y, z, visibility })) : null;
      } finally {
        image.close();
      }
    },
  };
}
