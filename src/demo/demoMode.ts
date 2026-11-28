/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';
import type { ReadApiResponse, ReadCategory } from '../../server/readResponse';
import {
  formatReadSpeech,
  validateReadResult,
  type ValidatedReadResult,
} from '../services/readFlow';

export interface DemoLocalizedText {
  en: string;
  // TODO: Proofread Hindi text with a native speaker before final submission
  hi: string;
  // TODO: Proofread Marathi text with a native speaker before final submission
  mr: string;
}

export interface DemoLocalizedPhrases {
  en: string[];
  // TODO: Proofread Hindi question phrases with a native speaker before final submission
  hi: string[];
  // TODO: Proofread Marathi question phrases with a native speaker before final submission
  mr: string[];
}

export interface DemoSampleItem {
  id: string;
  image: string;
  title: DemoLocalizedText;
  questionPhrases: DemoLocalizedPhrases;
  result: ReadApiResponse;
  spokenText: DemoLocalizedText;
}

export interface DemoManifest {
  version: number;
  items: DemoSampleItem[];
}

export type DemoModeReason = 'query_param' | 'no_gemini_key' | 'offline' | 'user_selected';

export interface DemoModeStatus {
  enabled: boolean;
  reason: DemoModeReason | null;
}

export const DEMO_BADGE_COPY: DemoLocalizedText = {
  en: 'DEMO MODE: sample results',
  // TODO: Proofread Hindi badge text
  hi: 'डेमो मोड: नमूना परिणाम',
  // TODO: Proofread Marathi badge text
  mr: 'डेमो मोड: नमुना निकाल',
};

export const DEMO_WELCOME_COPY: DemoLocalizedText = {
  en: 'Demo mode active with sample results. Tap a sample item below or ask a sample question to hear how I read it.',
  // TODO: Proofread Hindi welcome speech
  hi: 'नमूना परिणामों के साथ डेमो मोड चालू है। सुनने के लिए नीचे कोई नमूना चुनें या नमूना सवाल पूछें।',
  // TODO: Proofread Marathi welcome speech
  mr: 'नमुना निकालांसह डेमो मोड सुरू आहे. ऐकण्यासाठी खालीलपैकी एक नमुना निवडा किंवा नमुना प्रश्न विचारा.',
};

export const DEMO_UNMATCHED_HINT: DemoLocalizedText = {
  en: 'In Demo Mode, tap one of the five sample items or ask about the five hundred rupee note, hundred rupee note, Dolo medicine, expired Crocin, or Parle G.',
  // TODO: Proofread Hindi unmatched hint
  hi: 'डेमो मोड में, नीचे दिए पाँच नमूनों में से एक चुनें या पाँच सौ का नोट, सौ का नोट, डोलो दवा, एक्सपायर्ड क्रोसिन, या पारले जी के बारे में पूछें।',
  // TODO: Proofread Marathi unmatched hint
  mr: 'डेमो मोडमध्ये, खालील पाच नमुन्यांपैकी एक निवडा किंवा पाचशेची नोट, शंभरची नोट, डोलो औषध, मुदत संपलेले क्रोसिन किंवा पार्ले जी बद्दल विचारा.',
};

const VALID_CATEGORIES = new Set<ReadCategory>([
  'currency',
  'medicine',
  'food_label',
  'bill',
  'other',
  'unknown',
]);

export function parseDemoQueryFlag(search: string): boolean {
  if (!search) return false;
  try {
    const clean = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(clean);
    const val = (params.get('demo') || '').trim().toLowerCase();
    return val === '1' || val === 'true' || val === 'yes';
  } catch {
    return false;
  }
}

/**
 * Determines whether Demo Mode is enabled from URL ?demo=1, server key status, offline state,
 * or explicit user selection. Live keys + online + no ?demo=1 keeps normal live AI mode.
 */
export function isDemoModeEnabled(options: {
  search?: string;
  keyStatusLoaded: boolean;
  hasGeminiKey: boolean;
  isOffline: boolean;
  userSelectedDemo: boolean;
}): DemoModeStatus {
  if (parseDemoQueryFlag(options.search || '')) {
    return { enabled: true, reason: 'query_param' };
  }
  if (options.isOffline) {
    return { enabled: true, reason: 'offline' };
  }
  if (options.userSelectedDemo) {
    return { enabled: true, reason: 'user_selected' };
  }
  if (options.keyStatusLoaded && !options.hasGeminiKey) {
    return { enabled: true, reason: 'no_gemini_key' };
  }
  return { enabled: false, reason: null };
}

function normalizeLocalizedText(raw: unknown, fallback = ''): DemoLocalizedText {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const en = typeof obj.en === 'string' && obj.en.trim() ? obj.en.trim() : fallback;
  const hi = typeof obj.hi === 'string' && obj.hi.trim() ? obj.hi.trim() : en;
  const mr = typeof obj.mr === 'string' && obj.mr.trim() ? obj.mr.trim() : en;
  return { en, hi, mr };
}

function normalizePhraseList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .map((p) => p.trim());
}

function normalizeReadResult(raw: unknown): ReadApiResponse {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const catRaw = typeof obj.category === 'string' ? (obj.category as ReadCategory) : 'unknown';
  const category: ReadCategory = VALID_CATEGORIES.has(catRaw) ? catRaw : 'unknown';
  const rawFields =
    obj.fields && typeof obj.fields === 'object' ? (obj.fields as Record<string, unknown>) : {};

  const fields: ReadApiResponse['fields'] = {};
  if (typeof rawFields.name === 'string' && rawFields.name.trim()) {
    fields.name = rawFields.name.trim();
  }
  if (typeof rawFields.denomination === 'number' || typeof rawFields.denomination === 'string') {
    const parsedNum = Number(rawFields.denomination);
    if (Number.isFinite(parsedNum)) fields.denomination = parsedNum;
  }
  if (typeof rawFields.expiry_raw === 'string' && rawFields.expiry_raw.trim()) {
    fields.expiry_raw = rawFields.expiry_raw.trim();
  }
  if (typeof rawFields.mrp === 'number' || typeof rawFields.mrp === 'string') {
    const parsedMrp = Number(rawFields.mrp);
    if (Number.isFinite(parsedMrp)) fields.mrp = parsedMrp;
  }
  if (typeof rawFields.amount === 'number' || typeof rawFields.amount === 'string') {
    const parsedAmount = Number(rawFields.amount);
    if (Number.isFinite(parsedAmount)) fields.amount = parsedAmount;
  }
  if (typeof rawFields.due_date === 'string' && rawFields.due_date.trim()) {
    fields.due_date = rawFields.due_date.trim();
  }

  const confidence =
    typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
      ? Math.max(0, Math.min(1, obj.confidence))
      : 0;

  return {
    category,
    fields,
    confidence,
    needs_reframe: Boolean(obj.needs_reframe),
    ...(typeof obj.reframe_hint === 'string' && obj.reframe_hint.trim()
      ? { reframe_hint: obj.reframe_hint.trim() }
      : {}),
  };
}

/**
 * Defensively parses and validates public/demo/manifest.json payloads.
 */
export function parseDemoManifest(raw: unknown): DemoManifest {
  if (!raw || typeof raw !== 'object') {
    return { version: 1, items: [] };
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'number' && Number.isFinite(obj.version) ? obj.version : 1;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];

  const items: DemoSampleItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const image = typeof item.image === 'string' ? item.image.trim() : '';
    if (!id || !image) continue;

    const phrasesObj =
      item.questionPhrases && typeof item.questionPhrases === 'object'
        ? (item.questionPhrases as Record<string, unknown>)
        : {};

    items.push({
      id,
      image,
      title: normalizeLocalizedText(item.title, id),
      questionPhrases: {
        en: normalizePhraseList(phrasesObj.en),
        hi: normalizePhraseList(phrasesObj.hi),
        mr: normalizePhraseList(phrasesObj.mr),
      },
      result: normalizeReadResult(item.result),
      spokenText: normalizeLocalizedText(item.spokenText),
    });
  }

  return { version, items };
}

function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[₹.,!?;:'"()\-।?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SAMPLE_KEYWORD_RULES: Array<{ id: string; patterns: RegExp[] }> = [
  {
    id: 'note-500',
    patterns: [/\b500\b/, /\bfive\s+hundred\b/, /पाँच\s*सौ/, /पाचशे/],
  },
  {
    id: 'note-100',
    patterns: [/\b100\b/, /\bone\s+hundred\b/, /\bhundred\b/, /\bsau\b/i, /(?<!पाँच\s)सौ/, /शंभर/],
  },
  {
    id: 'medicine-expired',
    patterns: [/\bcrocin\b/i, /\bexpired\b/i, /क्रोसिन/, /संपली/, /एक्सपायर्ड/, /दूसरी\s*दवा/],
  },
  {
    id: 'medicine-valid',
    patterns: [/\bdolo\b/i, /\bvalid\b/i, /\bmedicine\b/i, /दवा/, /औषध/],
  },
  {
    id: 'food-label',
    patterns: [/\bparle\b/i, /\bbiscuit\b/i, /\bfood\b/i, /\bsnack\b/i, /\blabel\b/i, /बिस्कुट/, /खाने/, /खाण्याचे/, /बिस्किट/],
  },
];

/**
 * Matches a typed or spoken sample question against the manifest items in any language.
 * Falls back cleanly to a keyword match or currency/medicine heuristics when needed.
 */
export function matchDemoSampleByQuestion(
  samples: DemoSampleItem[],
  query: string,
  _lang: LanguageCode = 'en',
  activeSampleId?: string | null
): DemoSampleItem | null {
  if (samples.length === 0) return null;
  const normalizedQuery = normalizeMatchText(query);
  if (!normalizedQuery) return null;

  // 1. Exact or substring match against manifest phrases across all 3 languages
  for (const sample of samples) {
    const allPhrases = [
      ...sample.questionPhrases.en,
      ...sample.questionPhrases.hi,
      ...sample.questionPhrases.mr,
      sample.title.en,
      sample.title.hi,
      sample.title.mr,
    ];
    for (const phrase of allPhrases) {
      const normalizedPhrase = normalizeMatchText(phrase);
      if (
        normalizedPhrase &&
        (normalizedQuery === normalizedPhrase ||
          normalizedQuery.includes(normalizedPhrase) ||
          (normalizedQuery.length >= 6 && normalizedPhrase.includes(normalizedQuery)))
      ) {
        return sample;
      }
    }
  }

  // 2. Semantic keyword rules (numbers, product names, language-neutral phrases)
  for (const rule of SAMPLE_KEYWORD_RULES) {
    if (rule.patterns.some((re) => re.test(query))) {
      const found = samples.find((s) => s.id === rule.id);
      if (found) return found;
    }
  }

  // 3. Generic "what note is this" / "read this" defaults to currently selected sample or ₹500 note
  if (
    /\b(note|currency)\b/i.test(query) ||
    /नोट/.test(query)
  ) {
    return (
      samples.find((s) => s.id === activeSampleId && s.result.category === 'currency') ||
      samples.find((s) => s.result.category === 'currency') ||
      null
    );
  }

  if (
    /\b(read\s+this|what\s+is\s+in\s+front|padho)\b/i.test(query) ||
    /पढ़ो|बताइए|वाचून|सांगा|समोर/.test(query)
  ) {
    return (
      (activeSampleId ? samples.find((s) => s.id === activeSampleId) : null) ||
      samples[0] ||
      null
    );
  }

  return null;
}

export interface DemoSampleExecution {
  validated: ValidatedReadResult;
  speech: string;
  hasMore: boolean;
}

/**
 * Executes a demo manifest item through the exact same validation, expiry parsing,
 * confidence gating, and speech formatting pipeline as live /api/gemini/read.
 */
export function runDemoSamplePipeline(
  sample: DemoSampleItem,
  lang: LanguageCode,
  referenceDate: Date = new Date()
): DemoSampleExecution {
  const validated = validateReadResult(sample.result, referenceDate);
  const formatted = formatReadSpeech(validated, lang);
  return {
    validated,
    speech: formatted.text,
    hasMore: formatted.hasMore,
  };
}

let cachedManifestPromise: Promise<DemoManifest> | null = null;

export async function loadDemoManifest(forceReload = false): Promise<DemoManifest> {
  if (!forceReload && cachedManifestPromise) {
    return cachedManifestPromise;
  }
  const loader = fetch('/demo/manifest.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => parseDemoManifest(data))
    .catch(() => ({ version: 1, items: [] }));
  cachedManifestPromise = loader;
  return loader;
}

export function resetDemoManifestCacheForTest(): void {
  cachedManifestPromise = null;
}
