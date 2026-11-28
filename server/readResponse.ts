/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ReadCategory =
  | 'currency'
  | 'medicine'
  | 'food_label'
  | 'bill'
  | 'other'
  | 'unknown';

export interface ReadRawFields {
  name?: string;
  denomination?: number | string;
  expiry_raw?: string;
  mrp?: number | string;
  amount?: number | string;
  due_date?: string;
}

export interface ReadApiResponse {
  category: ReadCategory;
  fields: ReadRawFields;
  confidence: number;
  needs_reframe: boolean;
  reframe_hint?: string;
  error?: string;
}

const VALID_CATEGORIES = new Set<ReadCategory>([
  'currency',
  'medicine',
  'food_label',
  'bill',
  'other',
  'unknown',
]);

function cleanShortString(val: unknown, maxLen = 120): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function cleanScalarField(val: unknown, maxLen = 40): number | string | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return cleanShortString(val, maxLen);
}

/**
 * Defensively parses Gemini JSON output for /api/gemini/read.
 * Never trusts raw model text or throws on malformed output.
 */
export function parseReadModelResponse(rawText: string | undefined): ReadApiResponse {
  const safeFallback: ReadApiResponse = {
    category: 'unknown',
    fields: {},
    confidence: 0,
    needs_reframe: true,
    reframe_hint: 'unreadable',
  };

  if (!rawText || typeof rawText !== 'string') {
    return safeFallback;
  }

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return safeFallback;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return safeFallback;
  }

  const rawCategory =
    typeof parsed.category === 'string' ? parsed.category.trim().toLowerCase() : 'unknown';
  const category: ReadCategory = VALID_CATEGORIES.has(rawCategory as ReadCategory)
    ? (rawCategory as ReadCategory)
    : 'unknown';

  const rawConfidence = Number(parsed.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, rawConfidence))
    : 0;

  const needs_reframe =
    typeof parsed.needs_reframe === 'boolean'
      ? parsed.needs_reframe
      : category === 'unknown' || confidence < 0.6;

  const rawFields =
    parsed.fields && typeof parsed.fields === 'object' && !Array.isArray(parsed.fields)
      ? parsed.fields
      : {};

  const fields: ReadRawFields = {};
  const name = cleanShortString(rawFields.name, 80);
  if (name !== undefined) fields.name = name;

  const denomination = cleanScalarField(rawFields.denomination, 24);
  if (denomination !== undefined) fields.denomination = denomination;

  const expiry_raw = cleanShortString(rawFields.expiry_raw, 40);
  if (expiry_raw !== undefined) fields.expiry_raw = expiry_raw;

  const mrp = cleanScalarField(rawFields.mrp, 24);
  if (mrp !== undefined) fields.mrp = mrp;

  const amount = cleanScalarField(rawFields.amount, 24);
  if (amount !== undefined) fields.amount = amount;

  const due_date = cleanShortString(rawFields.due_date, 40);
  if (due_date !== undefined) fields.due_date = due_date;

  const reframe_hint = cleanShortString(parsed.reframe_hint, 60);

  return {
    category,
    fields,
    confidence,
    needs_reframe,
    ...(reframe_hint ? { reframe_hint } : {}),
  };
}
