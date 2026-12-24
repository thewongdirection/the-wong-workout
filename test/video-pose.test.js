import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PoseTracker, shareLoad } from '../public/js/pose.js';
import { fitWithin, onEachFrame, readDuration, seek, waitForEvent } from '../public/js/video.js';

/** Enough of HTMLVideoElement for seeking: answers each seek with 'seeked' a moment later. */
class FakeVideo extends EventTarget {
  #time = 0;

  /**
   * reportedDuration: what the browser says before scanning (Infinity for MediaRecorder WebM).
   * lastFrame: seeks past it are never answered, as Chrome on Android can do near the end of a clip.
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

  videoWidth = 3840;
  videoHeight = 2160;
  pause() {}

  load() {
    this.loads++;
    setTimeout(() => this.dispatchEvent(new Event('loadeddata')), 1);
  }
}

/**
 * A FakeVideo that also plays, reporting each frame as browsers do. Frames advance only
 * between play() and pause(). stallsAt: playback silently stops there.
 */
class PlayingVideo extends FakeVideo {
  constructor({ frameRate = 30, stallsAt = Infinity, ...options }) {
    super(options);
    Object.assign(this, { frameRate, stallsAt, frame: 0, playing: false, plays: 0, ended: false });
  }

  requestVideoFrameCallback(callback) {
    this.callback = callback;
    return 1;
  }

  cancelVideoFrameCallback() {
    this.callback = null;
  }

  async play() {
    this.playing = true;
    this.plays++;
    this.#advance();
  }

  pause() {
    this.playing = false;
  }

  #advance() {
    setImmediate(() => {
      const mediaTime = this.frame / this.frameRate;
      if (!this.playing || mediaTime >= this.stallsAt) return;
      if (mediaTime >= this.duration) {
        this.ended = true;
        this.dispatchEvent(new Event('ended'));
        return;
      }
      this.frame++;
      const { callback } = this;
      this.callback = null;
      callback?.(0, { mediaTime });
      this.#advance();
    });
  }
}

const createCanvas = () => ({ getContext: () => ({ drawImage() {} }) });
const track = (video, options, landmarker = fakeLandmarker()) => new PoseTracker(landmarker).track(video, { createCanvas, ...options });

/** Run `promise` to its end under mocked timers; resolves to its value or its error message. */
async function runClock(t, promise) {
  let result;
  promise.then((value) => (result = { value }), (err) => (result = { error: err.message }));
  for (let i = 0; i < 3000 && !result; i++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(100);
  }
  return result;
}

function fakeLandmarker() {
  const log = [];
  return {
    log,
    setOptions: async (options) => log.push(['setOptions', options]),
    detectForVideo: (video, timestampMs) => {
      log.push(['detect', timestampMs, video]);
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

describe('fitting a video into a size', () => {
  it('shrinks the longer side, keeps the shape and never enlarges', () => {
    assert.deepEqual(fitWithin({ videoWidth: 3840, videoHeight: 2160 }, 1920), { width: 1920, height: 1080 });
    assert.deepEqual(fitWithin({ videoWidth: 2160, videoHeight: 3840 }, 960), { width: 540, height: 960 });
    assert.deepEqual(fitWithin({ videoWidth: 640, videoHeight: 361 }, 1920), { width: 640, height: 362 }); // even, for encoders
  });
});

describe('PoseTracker.track by playing the clip', () => {
  it('goes through every frame once without seeking, in small copies', async () => {
    const video = new PlayingVideo({ duration: 2 });
    const landmarker = fakeLandmarker();
    const frames = await track(video, { fps: 30 }, landmarker);
    assert.equal(frames.length, 60);
    assert.deepEqual(video.seeks, []);
    assert.ok(frames.every((f, i) => Math.abs(f.t - i / 30) < 1e-9));
    assert.ok(video.plays >= 5); // paused between batches
    const { width, height } = landmarker.log.at(-1)[2];
    assert.deepEqual([width, height], [960, 540]);
  });

  it('skips frames when fewer are wanted than the clip has', async () => {
    assert.equal((await track(new PlayingVideo({ duration: 2 }), { fps: 15 })).length, 30);
    assert.equal((await track(new PlayingVideo({ duration: 2, frameRate: 60 }), { fps: 30 })).length, 60);
    assert.equal((await track(new PlayingVideo({ duration: 2, frameRate: 24 }), { fps: 30 })).length, 48);
  });

  it('carries on by seeking when playback stalls part-way', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const video = new PlayingVideo({ duration: 2, stallsAt: 1 });
    const { value: frames, error } = await runClock(t, track(video, { fps: 10 }));
    assert.equal(error, undefined);
    assert.equal(video.loads, 1); // the stuck element is reset first
    assert.ok(frames.at(-1).t > 1.8);
    assert.ok(frames.every((f, i) => i === 0 || f.t > frames[i - 1].t));
  });

  it('grades what it has when playback stalls near the end', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const video = new PlayingVideo({ duration: 2, stallsAt: 1.95 });
    const { value: frames } = await runClock(t, track(video, { fps: 10 }));
    assert.ok(frames.at(-1).t >= 1.8);
    assert.deepEqual(video.seeks, []);
  });

  it('waits, rather than failing, while the tab is hidden', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    globalThis.document = { hidden: true };
    t.after(() => delete globalThis.document);
    const video = new PlayingVideo({ duration: 2, stallsAt: 1 });
    const pending = track(video, { fps: 10 });
    setTimeout(() => {
      globalThis.document.hidden = false;
      video.stallsAt = Infinity;
      video.play();
    }, 30_000);
    const { value: frames } = await runClock(t, pending);
    assert.equal(video.loads, 0);
    assert.ok(frames.at(-1).t >= 1.8);
  });

  it('stops promptly when cancelled', async () => {
    const controller = new AbortController();
    const pending = track(new PlayingVideo({ duration: 2, stallsAt: 0.5 }), { fps: 30, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(pending, { name: 'AbortError' });
  });
});

describe('PoseTracker.track by seeking, where frames can’t be followed in playback', () => {
  it('tracks a video whose duration is only known after scanning', async () => {
    const tracker = new PoseTracker(fakeLandmarker());
    const frames = await tracker.track(new FakeVideo({ duration: 0.5, reportedDuration: Infinity }), { fps: 10, createCanvas });
    assert.equal(frames.length, 5);
    assert.ok(frames.every((f) => f.landmarks?.length === 1));
  });

  it('grades what it has when the last few frames can’t be reached', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { value: frames } = await runClock(t, track(new FakeVideo({ duration: 2, lastFrame: 1.9 }), { fps: 10 }));
    assert.equal(frames.length, 19);
  });

  it('still fails when the video stops answering part-way through', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { error } = await runClock(t, track(new FakeVideo({ duration: 2, lastFrame: 1 }), { fps: 10 }));
    assert.match(error, /stopped responding/);
  });

  it('stops promptly when cancelled during a seek that never finishes', async () => {
    const tracker = new PoseTracker(fakeLandmarker());
    const controller = new AbortController();
    const pending = tracker.track(new FakeVideo({ duration: 2, answersSeeks: false }), { fps: 10, createCanvas, signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(pending, { name: 'AbortError' });
  });

  it('resets the landmarker before each video and keeps timestamps increasing', async () => {
    const landmarker = fakeLandmarker();
    const tracker = new PoseTracker(landmarker);
    await tracker.track(new FakeVideo({ duration: 0.3 }), { fps: 10, createCanvas });
    await tracker.track(new FakeVideo({ duration: 0.3 }), { fps: 10, createCanvas });
    const kinds = landmarker.log.map(([kind]) => kind);
    assert.deepEqual(kinds, ['setOptions', 'detect', 'detect', 'detect', 'setOptions', 'detect', 'detect', 'detect']);
    const stamps = landmarker.log.filter(([kind]) => kind === 'detect').map(([, ms]) => ms);
    assert.ok(stamps.every((ms, i) => i === 0 || ms > stamps[i - 1]));
  });
});

describe('a load shared by several callers', () => {
  const started = () => {
    const load = {};
    load.join = shareLoad((report) => new Promise((resolve, reject) => Object.assign(load, { report, resolve, reject })));
    return load;
  };

  it('starts once and tells a late caller how far it is', async () => {
    const load = started();
    const early = load.join({});
    load.report(5, 10);
    const seen = [];
    const late = load.join({ onProgress: (...p) => seen.push(p) });
    load.report(10, 10);
    load.resolve('model');
    assert.deepEqual(await Promise.all([early, late]), ['model', 'model']);
    assert.deepEqual(seen, [[5, 10], [10, 10]]);
  });

  it('lets one caller give up without stopping the others', async () => {
    const load = started();
    const controller = new AbortController();
    const seen = [];
    const impatient = load.join({ signal: controller.signal, onProgress: () => seen.push(1) });
    const patient = load.join({});
    controller.abort();
    await assert.rejects(impatient, { name: 'AbortError' });
    load.report(1, 2);
    assert.deepEqual(seen, []);
    load.resolve('model');
    assert.equal(await patient, 'model');
    await assert.rejects(load.join({ signal: controller.signal }), { name: 'AbortError' });
  });

  it('passes a failure to everyone waiting', async () => {
    const load = started();
    const waiting = [load.join({}), load.join({})];
    load.reject(new Error('offline'));
    for (const caller of waiting) await assert.rejects(caller, /offline/);
  });
});

describe('drawing with each frame', () => {
  it('draws at once, then only when the picture changes, until stopped', async () => {
    const video = new PlayingVideo({ duration: 1, frameRate: 10 });
    const drawn = [];
    const stop = onEachFrame(video, (t) => drawn.push(t));
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(drawn, [0]); // paused: no redraws
    video.play();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(drawn.length, 11);
    assert.equal(drawn.at(-1), 0.9);
    stop();
    assert.equal(video.callback, null);
  });
});
