import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_KEY_STATUS,
  computeEffectiveKeyStatus,
  parseHealthResponse,
} from './keyStatus';

test('parseHealthResponse parses valid and malformed /api/health payloads', () => {
  assert.deepEqual(
    parseHealthResponse({
      status: 'ok',
      hasGeminiKey: false,
      hasGnaniKey: false,
      demoMode: true,
    }),
    {
      loaded: true,
      gemini: false,
      gnani: false,
      demoMode: true,
    }
  );

  assert.deepEqual(
    parseHealthResponse({
      status: 'ok',
      hasGeminiKey: true,
      hasGnaniKey: true,
      demoMode: false,
    }),
    {
      loaded: true,
      gemini: true,
      gnani: true,
      demoMode: false,
    }
  );

  assert.deepEqual(parseHealthResponse(null), {
    loaded: true,
    gemini: false,
    gnani: false,
    demoMode: true,
  });
});

test('computeEffectiveKeyStatus respects server keys, manual keys, and banner visibility', () => {
  // Before /api/health resolves, banner stays hidden
  assert.deepEqual(computeEffectiveKeyStatus(INITIAL_KEY_STATUS, false, false), {
    hasGemini: false,
    hasGnani: false,
    isKeylessBannerVisible: false,
  });

  // Loaded with no keys -> banner visible, polling/Gnani disabled
  const loadedEmpty = parseHealthResponse({
    status: 'ok',
    hasGeminiKey: false,
    hasGnaniKey: false,
    demoMode: true,
  });
  assert.deepEqual(computeEffectiveKeyStatus(loadedEmpty, false, false), {
    hasGemini: false,
    hasGnani: false,
    isKeylessBannerVisible: true,
  });

  // Manual keys entered on localhost production build enable live mode and hide banner
  assert.deepEqual(computeEffectiveKeyStatus(loadedEmpty, true, true), {
    hasGemini: true,
    hasGnani: true,
    isKeylessBannerVisible: false,
  });
});
