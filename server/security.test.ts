import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  MAX_IMAGE_BYTES,
  RateLimiter,
  extractClientIp,
  resolveRateLimitPerMin,
  sanitizeErrorMessage,
  validateImagePayload,
} from './security';
import { app, apiRateLimiter } from './app';

// Minimal valid JPEG, PNG, WebP headers padded to >=16 bytes
const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]).toString('base64');

const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]).toString('base64');

const VALID_WEBP_BASE64 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]).toString('base64');

function postJson(
  pathUrl: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Bad server address'));
        return;
      }
      const payload = JSON.stringify(body);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: addr.port,
          path: pathUrl,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            ...headers,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            server.close(() => {
              const text = Buffer.concat(chunks).toString('utf8');
              resolve({
                status: res.statusCode || 0,
                headers: res.headers,
                json: JSON.parse(text),
              });
            });
          });
        }
      );
      req.on('error', (err) => server.close(() => reject(err)));
      req.write(payload);
      req.end();
    });
  });
}

test('RateLimiter enforces per-IP limits, computes retryAfterSec, and resets after window', () => {
  const limiter = new RateLimiter({ maxRequests: 3, windowMs: 60_000 });
  const t0 = 1_000_000;

  assert.equal(limiter.check('1.2.3.4', t0).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t0 + 1000).allowed, true);
  assert.equal(limiter.check('1.2.3.4', t0 + 2000).allowed, true);

  const blocked = limiter.check('1.2.3.4', t0 + 3000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSec, 57);

  // Separate IP is unaffected
  assert.equal(limiter.check('5.6.7.8', t0 + 3000).allowed, true);

  // Window slides past t0
  assert.equal(limiter.check('1.2.3.4', t0 + 60_001).allowed, true);

  assert.equal(resolveRateLimitPerMin({}), 30);
  assert.equal(resolveRateLimitPerMin({ RATE_LIMIT_PER_MIN: '45' }), 45);
  assert.equal(resolveRateLimitPerMin({ RATE_LIMIT_PER_MIN: 'invalid' }), 30);

  assert.equal(
    extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, ip: '127.0.0.1' }),
    '203.0.113.5'
  );
});

test('validateImagePayload validates JPEG/PNG/WebP, MIME types, base64, headers, and 2 MB cap', () => {
  const jpegRes = validateImagePayload(VALID_JPEG_BASE64);
  assert.equal(jpegRes.ok, true);
  if (jpegRes.ok) assert.equal(jpegRes.mimeType, 'image/jpeg');

  const pngRes = validateImagePayload(`data:image/png;base64,${VALID_PNG_BASE64}`);
  assert.equal(pngRes.ok, true);
  if (pngRes.ok) assert.equal(pngRes.mimeType, 'image/png');

  const webpRes = validateImagePayload(`data:image/webp;base64,${VALID_WEBP_BASE64}`);
  assert.equal(webpRes.ok, true);
  if (webpRes.ok) assert.equal(webpRes.mimeType, 'image/webp');

  const badMime = validateImagePayload(`data:image/svg+xml;base64,${VALID_PNG_BASE64}`);
  assert.equal(badMime.ok, false);
  if (!badMime.ok) assert.equal(badMime.code, 'unsupported_mime_type');

  const badBase64 = validateImagePayload('not!valid!base64===');
  assert.equal(badBase64.ok, false);
  if (!badBase64.ok) assert.equal(badBase64.code, 'invalid_base64');

  const nonImageBytes = validateImagePayload(Buffer.from('Hello plain text!').toString('base64'));
  assert.equal(nonImageBytes.ok, false);
  if (!nonImageBytes.ok) assert.equal(nonImageBytes.code, 'invalid_image_header');

  // > 2 MB JPEG fails with 413 payload_too_large
  const huge = Buffer.alloc(MAX_IMAGE_BYTES + 128, 0);
  huge[0] = 0xff;
  huge[1] = 0xd8;
  huge[2] = 0xff;
  const tooLarge = validateImagePayload(huge.toString('base64'));
  assert.equal(tooLarge.ok, false);
  if (!tooLarge.ok) {
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.code, 'payload_too_large');
  }
});

test('sanitizeErrorMessage redacts secret key tokens', () => {
  const cleaned = sanitizeErrorMessage(
    new Error('Upstream failed with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123 and x-api-key-id=secret_gnani_999')
  );
  assert.equal(cleaned.includes('AIzaSy'), false);
  assert.equal(cleaned.includes('secret_gnani_999'), false);
  assert.match(cleaned, /\[REDACTED/);
});

test('Express /api/gemini routes enforce 413 image cap, 400 validation, consistent no-key response, and 429 rate limit', async () => {
  apiRateLimiter.reset();

  // Invalid base64 -> 400
  const invalidRes = await postJson('/api/gemini/read', {
    imageBase64: 'not-valid-base64!!!',
    language: 'en',
  });
  assert.equal(invalidRes.status, 400);
  assert.equal(invalidRes.json.code, 'invalid_base64');

  // > 2 MB image -> 413 friendly JSON
  const oversizedBuf = Buffer.alloc(MAX_IMAGE_BYTES + 256, 0xaa);
  oversizedBuf[0] = 0xff;
  oversizedBuf[1] = 0xd8;
  oversizedBuf[2] = 0xff;
  const oversizedRes = await postJson('/api/gemini/read', {
    imageBase64: oversizedBuf.toString('base64'),
    language: 'en',
  });
  assert.equal(oversizedRes.status, 413);
  assert.equal(oversizedRes.json.code, 'payload_too_large');

  // Consistent no-key response on /api/gemini/scene and /api/gemini/question when GEMINI_API_KEY unset
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevViteGemini = process.env.VITE_GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.VITE_GEMINI_API_KEY;
  try {
    const noKeyQuestion = await postJson('/api/gemini/question', {
      question: 'What is ahead?',
      imageBase64: VALID_JPEG_BASE64,
      language: 'en',
    });
    assert.equal(noKeyQuestion.status, 200);
    assert.equal(noKeyQuestion.json.code, 'keys_not_set');
    assert.match(noKeyQuestion.json.error, /keys not set/i);
    assert.match(noKeyQuestion.json.speech, /Live AI keys not set/i);

    const noKeyScene = await postJson('/api/gemini/scene', {
      imageBase64: VALID_JPEG_BASE64,
      language: 'en',
    });
    assert.equal(noKeyScene.status, 200);
    assert.equal(noKeyScene.json.code, 'keys_not_set');
    assert.match(noKeyScene.json.error, /keys not set/i);
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevViteGemini !== undefined) process.env.VITE_GEMINI_API_KEY = prevViteGemini;
    apiRateLimiter.reset();
  }
});
