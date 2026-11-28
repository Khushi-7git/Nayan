/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const DEFAULT_RATE_LIMIT_PER_MIN = 30;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // ~2 MB cap
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // ~5 MB cap

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const DATA_URL_RE = /^data:([^;,]+);base64,([\s\S]+)$/i;
const STRICT_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Resolves per-minute IP rate limit from env, defaulting cleanly to 30 req/min.
 */
export function resolveRateLimitPerMin(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.RATE_LIMIT_PER_MIN;
  if (!raw) return DEFAULT_RATE_LIMIT_PER_MIN;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_RATE_LIMIT_PER_MIN;
  }
  return Math.floor(parsed);
}

/**
 * Extracts normalized client IP from proxy headers or socket address.
 */
export function extractClientIp(req: {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}): string {
  const xff = req.headers?.['x-forwarded-for'];
  const rawXff = Array.isArray(xff) ? xff[0] : xff;
  if (typeof rawXff === 'string' && rawXff.trim()) {
    const firstHop = rawXff.split(',')[0].trim();
    if (firstHop) return firstHop;
  }
  const direct = (req.ip || req.socket?.remoteAddress || '').trim();
  return direct || 'unknown';
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

/**
 * In-memory sliding-window per-IP rate limiter.
 */
export class RateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly hitsByIp = new Map<string, number[]>();

  constructor(options: { maxRequests?: number; windowMs?: number } = {}) {
    this.maxRequests =
      typeof options.maxRequests === 'number' && options.maxRequests > 0
        ? Math.floor(options.maxRequests)
        : DEFAULT_RATE_LIMIT_PER_MIN;
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs > 0
        ? Math.floor(options.windowMs)
        : RATE_LIMIT_WINDOW_MS;
  }

  check(ip: string, now = Date.now()): RateLimitCheckResult {
    const key = ip || 'unknown';
    const cutoff = now - this.windowMs;
    const existing = this.hitsByIp.get(key) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      this.hitsByIp.set(key, recent);
      const oldestInWindow = recent[0] ?? now;
      const retryAfterMs = Math.max(1000, oldestInWindow + this.windowMs - now);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      };
    }

    recent.push(now);
    this.hitsByIp.set(key, recent);

    // Opportunistic cleanup if map grows
    if (this.hitsByIp.size > 2000) {
      for (const [k, timestamps] of this.hitsByIp) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          this.hitsByIp.delete(k);
        }
      }
    }

    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSec: 0,
    };
  }

  reset(): void {
    this.hitsByIp.clear();
  }
}

export type ImageValidationSuccess = {
  ok: true;
  base64: string;
  mimeType: SupportedImageMime;
  byteLength: number;
};

export type ImageValidationFailure = {
  ok: false;
  status: 400 | 413;
  code: 'missing_image' | 'unsupported_mime_type' | 'invalid_base64' | 'payload_too_large' | 'invalid_image_header';
  error: string;
};

export type ImageValidationResult = ImageValidationSuccess | ImageValidationFailure;

function normalizeDeclaredMime(rawMime: string): SupportedImageMime | null {
  const lower = rawMime.trim().toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  return null;
}

/**
 * Inspects decoded binary magic bytes for JPEG, PNG, and WebP headers.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): SupportedImageMime | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Strictly validates an image payload (raw base64 or data URL) for MIME type,
 * base64 syntax, decoded byte size (<= 2 MB), and image magic bytes.
 */
export function validateImagePayload(
  rawInput: unknown,
  maxBytes: number = MAX_IMAGE_BYTES
): ImageValidationResult {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'missing_image',
      error: 'imageBase64 is required',
    };
  }

  const trimmed = rawInput.trim();
  let declaredMime: SupportedImageMime | null = null;
  let base64Part = trimmed;

  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(DATA_URL_RE);
    if (!match) {
      return {
        ok: false,
        status: 400,
        code: 'unsupported_mime_type',
        error: 'Only JPEG, PNG, and WebP base64 images are supported.',
      };
    }
    declaredMime = normalizeDeclaredMime(match[1]);
    if (!declaredMime) {
      return {
        ok: false,
        status: 400,
        code: 'unsupported_mime_type',
        error: 'Only JPEG, PNG, and WebP images are supported.',
      };
    }
    base64Part = match[2];
  }

  const compactBase64 = base64Part.replace(/\s+/g, '');
  // Fast upper-bound rejection before full decode (~1.37x base64 expansion)
  const maxEncodedChars = Math.ceil((maxBytes * 4) / 3) + 16;
  if (compactBase64.length > maxEncodedChars) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      error: 'Image exceeds the 2 MB limit. Please capture or upload a smaller image.',
    };
  }

  if (
    compactBase64.length === 0 ||
    compactBase64.length % 4 === 1 ||
    !STRICT_BASE64_RE.test(compactBase64)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_base64',
      error: 'Invalid base64 image payload.',
    };
  }

  const buf = Buffer.from(compactBase64, 'base64');
  if (buf.byteLength === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_base64',
      error: 'Invalid base64 image payload.',
    };
  }

  if (buf.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      error: 'Image exceeds the 2 MB limit. Please capture or upload a smaller image.',
    };
  }

  const detectedMime = detectImageMimeFromBytes(buf);
  if (!detectedMime) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_image_header',
      error: 'Unsupported or corrupted image data. Use JPEG, PNG, or WebP.',
    };
  }

  if (declaredMime && declaredMime !== detectedMime) {
    return {
      ok: false,
      status: 400,
      code: 'unsupported_mime_type',
      error: 'Image header does not match declared MIME type.',
    };
  }

  return {
    ok: true,
    base64: compactBase64,
    mimeType: detectedMime,
    byteLength: buf.byteLength,
  };
}

export function validateAudioBase64(
  rawInput: unknown,
  maxBytes: number = MAX_AUDIO_BYTES
): { ok: true; buffer: Buffer } | { ok: false; status: 400 | 413; code: string; error: string } {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'missing_audio',
      error: 'audioBase64 is required',
    };
  }

  const compact = rawInput.trim().replace(/^data:audio\/[^;]+;base64,/i, '').replace(/\s+/g, '');
  const maxEncodedChars = Math.ceil((maxBytes * 4) / 3) + 16;
  if (compact.length > maxEncodedChars) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      error: 'Audio clip is too large.',
    };
  }
  if (!compact || compact.length % 4 === 1 || !STRICT_BASE64_RE.test(compact)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_base64',
      error: 'Invalid base64 audio payload.',
    };
  }
  const buf = Buffer.from(compact, 'base64');
  if (buf.byteLength === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_base64',
      error: 'Invalid base64 audio payload.',
    };
  }
  if (buf.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      error: 'Audio clip is too large.',
    };
  }
  return { ok: true, buffer: buf };
}

/**
 * Scrubs any accidental key-shaped tokens from error logs before printing.
 */
export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  return raw
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(x-api-key-id|x-gemini-api-key|api_key|apiKey)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 300);
}
