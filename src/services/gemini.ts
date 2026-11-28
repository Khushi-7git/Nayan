/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getActiveManualGeminiKey } from './manualKeys';
import type { MemoryFramePayload } from '../vision/memory';
import type { LanguageCode } from '../state/machine';
import type { ReadApiResponse } from '../../server/readResponse';

// Model constant specified in single constant at the top
export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_REQUEST_TIMEOUT_MS = 15_000;

export class GeminiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.code = code;
  }
}

export interface SceneNarrationResult {
  urgency: 'hazard' | 'info' | 'silent';
  speech: string;
  language: LanguageCode;
  code?: string;
  error?: string;
}

export interface QuestionResult {
  speech: string;
  language: LanguageCode;
  question?: string;
  code?: string;
  error?: string;
}

export type { ReadApiResponse };

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

function buildGeminiHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const manualKey = getActiveManualGeminiKey();
  if (manualKey) {
    headers['X-Gemini-API-Key'] = manualKey;
  }
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  outerSignal?: AbortSignal,
  timeoutMs: number = GEMINI_REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const onOuterAbort = () => {
    controller.abort(outerSignal?.reason);
  };
  if (outerSignal) {
    if (outerSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    outerSignal.addEventListener('abort', onOuterAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (timedOut && !outerSignal?.aborted) {
      throw new GeminiError(504, 'timeout', `Request timed out after ${timeoutMs}ms`);
    }
    if (outerSignal?.aborted || err?.name === 'AbortError') {
      throw new DOMException('Aborted', 'AbortError');
    }
    throw new GeminiError(0, 'network_error', err?.message || 'Network request failed');
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function parseJsonResponse<T>(response: Response, label: string): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    let errBody: any = null;
    let bodyText = '';
    if (contentType.includes('application/json')) {
      errBody = await response.json().catch(() => null);
    } else {
      bodyText = await response.text().catch(() => '');
    }
    const code =
      (errBody && typeof errBody.code === 'string' && errBody.code) ||
      (response.status === 429
        ? 'rate_limited'
        : response.status === 413
        ? 'payload_too_large'
        : response.status === 504
        ? 'timeout'
        : 'gemini_error');
    const msg =
      (errBody && typeof errBody.error === 'string' && errBody.error) ||
      `${label} failed with status ${response.status}${bodyText ? `: ${bodyText.slice(0, 120)}` : ''}`;
    throw new GeminiError(response.status, code, msg);
  }
  if (!contentType.includes('application/json')) {
    const bodyText = await response.text().catch(() => '');
    throw new GeminiError(
      502,
      'invalid_response',
      `${label} returned non-JSON (${contentType || 'unknown'}): ${bodyText.slice(0, 120)}`
    );
  }
  return (await response.json()) as T;
}

/**
 * Calls Gemini server endpoint to narrate current scene.
 */
export async function narrateScene(
  imageBase64: string,
  recentNarration: string[] = [],
  language: LanguageCode = 'en',
  signal?: AbortSignal,
  timeoutMs: number = GEMINI_REQUEST_TIMEOUT_MS
): Promise<SceneNarrationResult> {
  const response = await fetchWithTimeout(
    '/api/gemini/scene',
    {
      method: 'POST',
      headers: buildGeminiHeaders(),
      body: JSON.stringify({
        imageBase64,
        recentNarration,
        language,
      }),
    },
    signal,
    timeoutMs
  );

  const data = await parseJsonResponse<SceneNarrationResult>(response, 'Scene narration');
  return {
    urgency: data.urgency || 'silent',
    speech: data.speech || '',
    language: data.language || language,
    code: data.code,
    error: data.error,
  };
}

/**
 * Calls Gemini server endpoint to answer user question based on camera view.
 */
export async function answerQuestion(
  question: string,
  imageBase64: string,
  history: ConversationTurn[] = [],
  language: LanguageCode = 'en',
  signal?: AbortSignal,
  audioBase64?: string,
  recentFrames: MemoryFramePayload[] = [],
  timeoutMs: number = GEMINI_REQUEST_TIMEOUT_MS
): Promise<QuestionResult> {
  const response = await fetchWithTimeout(
    '/api/gemini/question',
    {
      method: 'POST',
      headers: buildGeminiHeaders(),
      body: JSON.stringify({
        question,
        imageBase64,
        history,
        language,
        audioBase64,
        recentFrames,
      }),
    },
    signal,
    timeoutMs
  );

  const data = await parseJsonResponse<QuestionResult>(response, 'Question answering');
  return {
    speech: data.speech || '',
    language: data.language || language,
    question: data.question,
    code: data.code,
    error: data.error,
  };
}

/**
 * Calls Gemini server endpoint to extract structured fields from a printed item still capture.
 */
export async function readPrintedItem(
  imageBase64: string,
  language: LanguageCode = 'en',
  signal?: AbortSignal,
  options?: { lowConfidence?: boolean; timeoutMs?: number }
): Promise<ReadApiResponse & { code?: string; error?: string }> {
  const response = await fetchWithTimeout(
    '/api/gemini/read',
    {
      method: 'POST',
      headers: buildGeminiHeaders(),
      body: JSON.stringify({
        imageBase64,
        language,
        ...(options?.lowConfidence ? { lowConfidence: true } : {}),
      }),
    },
    signal,
    options?.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS
  );

  return await parseJsonResponse<ReadApiResponse & { code?: string; error?: string }>(
    response,
    'Printed text read'
  );
}

