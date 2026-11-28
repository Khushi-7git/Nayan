import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_STILL_WIDTH,
  STILL_JPEG_QUALITY,
  MAX_STILL_BASE64_BYTES,
  computeStillDimensions,
} from './frames.ts';

test('still capture constants target ~1280px, JPEG 0.85, and <1 MB payload', () => {
  assert.equal(MAX_STILL_WIDTH, 1280);
  assert.equal(STILL_JPEG_QUALITY, 0.85);
  assert.ok(MAX_STILL_BASE64_BYTES < 1_000_000);
});

test('computeStillDimensions scales down wide video preserving aspect ratio and avoids upscaling small video', () => {
  assert.deepEqual(computeStillDimensions(1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(computeStillDimensions(1280, 960), { width: 1280, height: 960 });
  assert.deepEqual(computeStillDimensions(640, 480), { width: 640, height: 480 });
  assert.deepEqual(computeStillDimensions(0, 480), { width: 0, height: 0 });
});
