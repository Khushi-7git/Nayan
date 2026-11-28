import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_SAMPLE_WIDTH,
  QUALITY_SAMPLE_HEIGHT,
  DARK_BRIGHTNESS_THRESHOLD,
  BRIGHT_BRIGHTNESS_THRESHOLD,
  SHARPNESS_THRESHOLD,
  assessFrame,
  getGuidancePrompt,
  mapReframeHintToReason,
} from './quality.ts';

function makeUniformFrame(value: number): Uint8Array {
  const arr = new Uint8Array(QUALITY_SAMPLE_WIDTH * QUALITY_SAMPLE_HEIGHT);
  arr.fill(value);
  return arr;
}

function makeSmoothGradientFrame(): Uint8Array {
  const arr = new Uint8Array(QUALITY_SAMPLE_WIDTH * QUALITY_SAMPLE_HEIGHT);
  for (let y = 0; y < QUALITY_SAMPLE_HEIGHT; y++) {
    for (let x = 0; x < QUALITY_SAMPLE_WIDTH; x++) {
      // Smooth ramp with ~0 Laplacian everywhere
      arr[y * QUALITY_SAMPLE_WIDTH + x] = Math.min(200, Math.max(60, 70 + x));
    }
  }
  return arr;
}

function makeSharpPrintedTextLikeFrame(): Uint8Array {
  // Alternating crisp dark/light 2px stripes mimicking high-contrast printed characters
  const arr = new Uint8Array(QUALITY_SAMPLE_WIDTH * QUALITY_SAMPLE_HEIGHT);
  for (let y = 0; y < QUALITY_SAMPLE_HEIGHT; y++) {
    for (let x = 0; x < QUALITY_SAMPLE_WIDTH; x++) {
      const darkBar = (Math.floor(x / 2) + Math.floor(y / 3)) % 2 === 0;
      arr[y * QUALITY_SAMPLE_WIDTH + x] = darkBar ? 45 : 210;
    }
  }
  return arr;
}

test('assessFrame identifies dark, bright, blurry, and sharp synthetic 96x72 patterns', () => {
  const dark = assessFrame(makeUniformFrame(15), QUALITY_SAMPLE_WIDTH, QUALITY_SAMPLE_HEIGHT);
  assert.equal(dark.verdict, 'too_dark');
  assert.ok(dark.brightness < DARK_BRIGHTNESS_THRESHOLD);

  const bright = assessFrame(makeUniformFrame(248), QUALITY_SAMPLE_WIDTH, QUALITY_SAMPLE_HEIGHT);
  assert.equal(bright.verdict, 'too_bright');
  assert.ok(bright.brightness > BRIGHT_BRIGHTNESS_THRESHOLD);

  const blurryUniform = assessFrame(
    makeUniformFrame(128),
    QUALITY_SAMPLE_WIDTH,
    QUALITY_SAMPLE_HEIGHT
  );
  assert.equal(blurryUniform.verdict, 'blurry');
  assert.ok(blurryUniform.sharpness < SHARPNESS_THRESHOLD);

  const blurryRamp = assessFrame(
    makeSmoothGradientFrame(),
    QUALITY_SAMPLE_WIDTH,
    QUALITY_SAMPLE_HEIGHT
  );
  assert.equal(blurryRamp.verdict, 'blurry');
  assert.ok(blurryRamp.sharpness < SHARPNESS_THRESHOLD);

  const sharp = assessFrame(
    makeSharpPrintedTextLikeFrame(),
    QUALITY_SAMPLE_WIDTH,
    QUALITY_SAMPLE_HEIGHT
  );
  assert.equal(sharp.verdict, 'ok');
  assert.ok(sharp.sharpness > SHARPNESS_THRESHOLD * 10);
});

test('guidance prompts exist in en, hi, and mr for all verdicts and reframe hints', () => {
  assert.equal(mapReframeHintToReason('too_close'), 'too_close');
  assert.equal(mapReframeHintToReason('dark'), 'too_dark');
  assert.equal(mapReframeHintToReason('glare'), 'too_bright');
  assert.equal(mapReframeHintToReason('cropped'), 'cropped');

  for (const lang of ['en', 'hi', 'mr'] as const) {
    for (const reason of ['too_close', 'too_dark', 'too_bright', 'too_far', 'blurry'] as const) {
      const text = getGuidancePrompt(reason, lang);
      assert.ok(text.length > 6, `empty prompt for ${reason} in ${lang}`);
    }
  }
  assert.match(getGuidancePrompt('too_close', 'hi'), /पीछे/);
  assert.match(getGuidancePrompt('too_dark', 'hi'), /रोशनी कम/);
  assert.match(getGuidancePrompt('blurry', 'hi'), /स्थिर/);
});
