import test from 'node:test';
import assert from 'node:assert/strict';
import {
  guidedCapture,
  SAMPLE_INTERVAL_MS,
  STABLE_OK_DURATION_MS,
  MIN_PROMPT_INTERVAL_MS,
  MAX_GUIDANCE_PROMPTS,
  MAX_GUIDANCE_DURATION_MS,
} from './guidedCapture.ts';
import type { FrameQualityAssessment } from './quality.ts';
import { GnaniSerialQueue } from '../services/gnani.ts';

test('guidedCapture skips quality check immediately on simulated streams', async () => {
  let sampled = 0;
  const spoken: string[] = [];
  const result = await guidedCapture({
    lang: 'en',
    isSimulated: true,
    sampleAssessment: () => {
      sampled++;
      return { sharpness: 0, brightness: 120, verdict: 'blurry' };
    },
    captureStillFrame: () => 'simulated-still-b64',
    speakGuidance: async (t) => {
      spoken.push(t);
    },
    isCancelled: () => false,
  });

  assert.equal(result.reason, 'simulated_skip');
  assert.equal(result.lowConfidenceCapture, false);
  assert.equal(result.imageBase64, 'simulated-still-b64');
  assert.equal(sampled, 0);
  assert.equal(spoken.length, 0);
});

test('guidedCapture auto-captures only after frame stays ok for ~600 ms (no spurious prompts)', async () => {
  let clock = 0;
  const spoken: string[] = [];
  const sampleTimes: number[] = [];

  const result = await guidedCapture({
    lang: 'en',
    isSimulated: false,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    sampleAssessment: () => {
      sampleTimes.push(clock);
      return { sharpness: 400, brightness: 135, verdict: 'ok' };
    },
    captureStillFrame: () => `still-${clock}`,
    speakGuidance: async (t) => {
      spoken.push(t);
    },
    isCancelled: () => false,
  });

  assert.equal(result.reason, 'ok_stable');
  assert.equal(result.lowConfidenceCapture, false);
  assert.equal(result.promptCount, 0);
  assert.deepEqual(spoken, []);
  // Sampled every 300ms: t=0, 300, 600 (>= 600ms stable)
  assert.deepEqual(sampleTimes, [0, SAMPLE_INTERVAL_MS, STABLE_OK_DURATION_MS]);
  assert.equal(result.imageBase64, `still-${STABLE_OK_DURATION_MS}`);
});

test('guidedCapture throttles prompts to >= 3 s, stops after 3 prompts, and picks highest-quality frame flagged lowConfidence', async () => {
  let clock = 0;
  const spokenAt: Array<{ at: number; text: string }> = [];

  // Quality varies across samples: peak blurry sharpness happens around t=3300ms (sharpness 40)
  const sampleAssessment = (): FrameQualityAssessment => {
    if (clock === 3300) {
      return { sharpness: 40, brightness: 130, verdict: 'blurry' };
    }
    return { sharpness: 8, brightness: 130, verdict: 'blurry' };
  };

  const result = await guidedCapture({
    lang: 'hi',
    isSimulated: false,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    sampleAssessment,
    captureStillFrame: () => `frame-at-${clock}`,
    speakGuidance: async (text) => {
      spokenAt.push({ at: clock, text });
    },
    isCancelled: () => false,
  });

  assert.equal(result.reason, 'max_prompts');
  assert.equal(result.lowConfidenceCapture, true);
  assert.equal(result.promptCount, MAX_GUIDANCE_PROMPTS);
  assert.equal(spokenAt.length, MAX_GUIDANCE_PROMPTS);
  assert.equal(spokenAt[0].at, 0);
  assert.ok(spokenAt[1].at - spokenAt[0].at >= MIN_PROMPT_INTERVAL_MS);
  assert.ok(spokenAt[2].at - spokenAt[1].at >= MIN_PROMPT_INTERVAL_MS);
  // Best blurry frame captured at t=3300ms (sharpness 40 > 8 + 25) is preserved for low-confidence fallback
  assert.equal(result.imageBase64, 'frame-at-3300');
});

test('guidedCapture stops after ~12 s timeout even if speech consumes budget before 3 prompts', async () => {
  let clock = 0;
  let promptCount = 0;

  const result = await guidedCapture({
    lang: 'mr',
    isSimulated: false,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    sampleAssessment: () => ({ sharpness: 5, brightness: 15, verdict: 'too_dark' }),
    captureStillFrame: () => `dark-${clock}`,
    speakGuidance: async () => {
      promptCount++;
      // Simulate slow TTS taking 6.5s per prompt
      clock += 6500;
    },
    isCancelled: () => false,
  });

  assert.equal(result.reason, 'timeout');
  assert.equal(result.lowConfidenceCapture, true);
  assert.ok(clock >= MAX_GUIDANCE_DURATION_MS);
  assert.ok(promptCount <= 2);
});

test('guidedCapture supports initialReframeHint and cancels cleanly on requestToken barge-in', async () => {
  let clock = 0;
  let cancelled = false;
  const spoken: string[] = [];

  const result = await guidedCapture({
    lang: 'en',
    isSimulated: false,
    initialReframeHint: 'too_close',
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    sampleAssessment: () => ({ sharpness: 500, brightness: 140, verdict: 'ok' }),
    captureStillFrame: () => 'reframed-still',
    speakGuidance: async (t) => {
      spoken.push(t);
    },
    isCancelled: () => cancelled,
  });

  assert.equal(result.reason, 'ok_stable');
  assert.equal(result.imageBase64, 'reframed-still');
  assert.equal(spoken.length, 1);
  assert.match(spoken[0], /slightly back/i);

  // Now verify barge-in cancellation interrupts immediately
  cancelled = true;
  const aborted = await guidedCapture({
    lang: 'en',
    isSimulated: false,
    sampleAssessment: () => ({ sharpness: 10, brightness: 140, verdict: 'blurry' }),
    captureStillFrame: () => 'should-not-capture',
    speakGuidance: async () => {},
    isCancelled: () => cancelled,
  });
  assert.equal(aborted.cancelled, true);
  assert.equal(aborted.reason, 'cancelled');
});

test('GnaniSerialQueue lets hazards jump ahead and drops stale low-priority guidance so queue cannot clog', async () => {
  const queue = new GnaniSerialQueue();
  const order: string[] = [];

  let releaseFirst!: () => void;
  const firstBlocker = new Promise<void>((r) => {
    releaseFirst = r;
  });

  const pActive = queue.enqueue(async () => {
    await firstBlocker;
    order.push('active');
  }, false);

  const pLowGuidance = queue
    .enqueue(
      async () => {
        order.push('low-guidance');
      },
      { priority: 'low' }
    )
    .catch((err) => {
      order.push(`dropped:${err.message}`);
    });

  const pHazard = queue.enqueue(async () => {
    order.push('hazard');
  }, true);

  releaseFirst();
  await Promise.all([pActive, pLowGuidance, pHazard]);

  assert.deepEqual(order, [
    'dropped:Cancelled: Superseded by higher-priority request',
    'active',
    'hazard',
  ]);
  assert.equal(order.includes('low-guidance'), false);
});

test('GnaniSerialQueue orders normal ahead of pending low when enqueued after higher priority is cleared', async () => {
  const queue = new GnaniSerialQueue();
  const order: string[] = [];

  let releaseFirst!: () => void;
  const firstBlocker = new Promise<void>((r) => {
    releaseFirst = r;
  });

  const pActive = queue.enqueue(async () => {
    await firstBlocker;
    order.push('active');
  }, false);

  const pNormal = queue.enqueue(async () => {
    order.push('normal');
  }, false);

  const pHazard = queue.enqueue(async () => {
    order.push('hazard');
  }, true);

  releaseFirst();
  await Promise.all([pActive, pNormal, pHazard]);

  const pLowAfter = queue.enqueue(
    async () => {
      order.push('low-guidance');
    },
    { priority: 'low' }
  );
  await pLowAfter;

  assert.deepEqual(order, ['active', 'hazard', 'normal', 'low-guidance']);
});
