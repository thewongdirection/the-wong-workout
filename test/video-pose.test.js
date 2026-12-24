import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PoseTracker } from '../public/js/pose.js';
import { readDuration, seek, waitForEvent } from '../public/js/video.js';

/** Enough of HTMLVideoElement for seeking: answers each seek with 'seeked' a moment later. */
class FakeVideo extends EventTarget {
  #time = 0;

  /**
   * reportedDuration: what the browser says before scanning (Infinity for MediaRecorder WebM).
   * lastFrame: seeks past it are never answered, like an Android recording whose sound runs on.
   */
  constructor({ duration = 1, reportedDuration = duration, answersSeeks = true, lastFrame = Infinity } = {}) {
    super();
    this.realDuration = duration;
    this.duration = reportedDuration;
    this.answersSeeks = answersSeeks;
    this.lastFrame = lastFrame;
    this.loads = 0;
    this.seeks = [];
  }

  get currentTime() {
    return this.#time;
  }

  set currentTime(t) {
    this.seeks.push(t);
    if (!this.answersSeeks || t > this.lastFrame) return;
    setTimeout(() => {
      if (this.duration === Infinity && t >= this.realDuration) {
        this.duration = this.realDuration;
        this.dispatchEvent(new Event('durationchange'));
      }
      this.#time = Math.min(t, this.duration);
      this.dispatchEvent(new Event('seeked'));
    }, 1);
  }

  load() {
    this.loads++;
    setTimeout(() => this.dispatchEvent(new Event('loadeddata')), 1);
  }
}

function fakeLandmarker() {
  const log = [];
  return {
    log,
    setOptions: async (options) => log.push(['setOptions', options]),
    detectForVideo: (video, timestampMs) => {
      log.push(['detect', timestampMs]);
      return { landmarks: [[{ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }]] };
    },
  };
}

describe('video helpers', () => {
  it('reads the real duration of a video that reports Infinity (MediaRecorder WebM)', async () => {
    const video = new FakeVideo({ duration: 2.5, reportedDuration: Infinity });
    assert.equal(await readDuration(video), 2.5);
    assert.equal(video.currentTime, 0); // back at the start
  });

  it('does not seek when the duration is already known', async () => {
    const video = new FakeVideo({ duration: 3 });
    assert.equal(await readDuration(video), 3);
    assert.deepEqual(video.seeks, []);
  });

  it('cancels a seek when the signal aborts, even if the video never answers', async () => {
    const video = new FakeVideo({ answersSeeks: false });
    const controller = new AbortController();
    const pending = seek(video, 0.5, { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await assert.rejects(seek(video, 0.5, { signal: controller.signal }), { name: 'AbortError' }); // already aborted
  });

  it('gives up on a seek that never completes', async () => {
    await assert.rejects(seek(new FakeVideo({ answersSeeks: false }), 0.5, { timeoutMs: 20 }), /stopped responding/);
  });

  it('rejects on a media error and removes its listeners', async () => {
    const video = new FakeVideo({ answersSeeks: false });
    let listening = 0;
    const add = video.addEventListener.bind(video);
    const remove = video.removeEventListener.bind(video);
    video.addEventListener = (...a) => (listening++, add(...a));
    video.removeEventListener = (...a) => (listening--, remove(...a));
    const pending = waitForEvent(video, 'seeked');
    video.dispatchEvent(new Event('error'));
    await assert.rejects(pending, /could not be decoded/);
    assert.equal(listening, 0);
  });
});

describe('PoseTracker.track', () => {
  it('tracks a video whose duration is only known after scanning', async () => {
    const tracker = new PoseTracker(fakeLandmarker());
    const frames = await tracker.track(new FakeVideo({ duration: 0.5, reportedDuration: Infinity }), { fps: 10 });
    assert.equal(frames.length, 5);
    assert.ok(frames.every((f) => f.landmarks?.length === 1));
  });

  it('grades what it has when the pictures end before the stated duration', async () => {
    const video = new FakeVideo({ duration: 2, lastFrame: 1.9 });
    const frames = await new PoseTracker(fakeLandmarker()).track(video, { fps: 10 });
    assert.equal(frames.length, 19);
    assert.ok(frames.at(-1).t <= 1.9);
    assert.equal(video.loads, 1); // the stuck element is reset for playback
  });

  it('still fails when the video stops answering part-way through', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const video = new FakeVideo({ duration: 2, lastFrame: 1 });
    const outcome = new PoseTracker(fakeLandmarker()).track(video, { fps: 10 }).then(() => 'graded', (err) => err.message);
    let result;
    outcome.then((r) => (result = r));
    for (let i = 0; i < 40 && !result; i++) {
      await new Promise(setImmediate);
      t.mock.timers.tick(1000);
    }
    assert.match(result, /stopped responding/);
    assert.equal(video.loads, 0);
  });

  it('stops promptly when cancelled during a seek that never finishes', async () => {
    const tracker = new PoseTracker(fakeLandmarker());
    const controller = new AbortController();
    const pending = tracker.track(new FakeVideo({ duration: 2, answersSeeks: false }), { fps: 10, signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(pending, { name: 'AbortError' });
  });

  it('resets the landmarker before each video and keeps timestamps increasing', async () => {
    const landmarker = fakeLandmarker();
    const tracker = new PoseTracker(landmarker);
    await tracker.track(new FakeVideo({ duration: 0.3 }), { fps: 10 });
    await tracker.track(new FakeVideo({ duration: 0.3 }), { fps: 10 });
    const kinds = landmarker.log.map(([kind]) => kind);
    assert.deepEqual(kinds, ['setOptions', 'detect', 'detect', 'detect', 'setOptions', 'detect', 'detect', 'detect']);
    const stamps = landmarker.log.filter(([kind]) => kind === 'detect').map(([, ms]) => ms);
    assert.ok(stamps.every((ms, i) => i === 0 || ms > stamps[i - 1]));
  });
});
