import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_MAX_UPLOAD_BYTES,
  classifyCameraFailure,
  getCameraFallbackNotice,
  getGeminiFallbackNotice,
  getMicFallbackNotice,
  getOfflineNotice,
  getSuggestedQuestions,
  validateClientImageFile,
} from './resilience';
import {
  GEMINI_MODEL,
  GEMINI_REQUEST_TIMEOUT_MS,
  GeminiError,
  answerQuestion,
  readPrintedItem,
} from './gemini';

test('classifyCameraFailure distinguishes insecure origin, denied permission, and missing camera', () => {
  assert.equal(
    classifyCameraFailure({ isSecureContext: false, hasMediaDevices: false }),
    'insecure_origin'
  );

  const deniedErr = new Error('Permission denied');
  deniedErr.name = 'NotAllowedError';
  assert.equal(
    classifyCameraFailure({ isSecureContext: true, hasMediaDevices: true, error: deniedErr }),
    'camera_denied'
  );

  const notFound = new Error('Requested device not found');
  notFound.name = 'NotFoundError';
  assert.equal(
    classifyCameraFailure({ isSecureContext: true, hasMediaDevices: true, error: notFound }),
    'camera_unavailable'
  );
});

test('trilingual fallback notices, suggested questions, and upload validation work for en/hi/mr', () => {
  for (const lang of ['en', 'hi', 'mr'] as const) {
    assert.ok(getCameraFallbackNotice('insecure_origin', lang).length > 10);
    assert.ok(getCameraFallbackNotice('camera_denied', lang).length > 10);
    assert.ok(getCameraFallbackNotice('camera_unavailable', lang).length > 10);
    assert.ok(getMicFallbackNotice('mic_denied', lang).length > 10);
    assert.ok(getMicFallbackNotice('stt_failed', lang).length > 10);
    assert.ok(getOfflineNotice(lang).length > 10);
    assert.ok(getGeminiFallbackNotice({ status: 429, code: 'rate_limited' }, lang).length > 10);
    assert.ok(getGeminiFallbackNotice({ status: 504, code: 'timeout' }, lang).length > 10);
    assert.ok(getSuggestedQuestions(lang).length >= 4);
  }

  assert.equal(validateClientImageFile({ size: 500_000, type: 'image/jpeg' }).ok, true);
  assert.deepEqual(validateClientImageFile({ size: CLIENT_MAX_UPLOAD_BYTES + 1, type: 'image/jpeg' }), {
    ok: false,
    reason: 'too_large',
  });
  assert.deepEqual(validateClientImageFile({ size: 1000, type: 'application/pdf' }), {
    ok: false,
    reason: 'unsupported_type',
  });
});

test('Gemini client enforces 15s default timeout and surfaces typed GeminiError on 429 and timeout', async () => {
  assert.equal(GEMINI_MODEL, 'gemini-4-hydrogen');
  assert.equal(GEMINI_REQUEST_TIMEOUT_MS, 15_000);

  const originalFetch = globalThis.fetch;
  try {
    // 1. Timeout simulation with tiny custom timeoutMs
    globalThis.fetch = ((_url: any, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true }
        );
      })) as typeof fetch;

    await assert.rejects(
      () => answerQuestion('What is this?', 'abc', [], 'en', undefined, undefined, [], 30),
      (err: unknown) =>
        err instanceof GeminiError && err.status === 504 && err.code === 'timeout'
    );

    // 2. HTTP 429 structured error propagation
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ code: 'rate_limited', error: 'Too many requests' }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => readPrintedItem('abc', 'en'),
      (err: unknown) =>
        err instanceof GeminiError && err.status === 429 && err.code === 'rate_limited'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
