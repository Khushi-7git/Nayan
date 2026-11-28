/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';
import type { ReadApiResponse, ReadCategory } from '../../server/readResponse';

export const READ_CONFIDENCE_THRESHOLD = 0.6;

export const VALID_INR_DENOMINATIONS = [10, 20, 50, 100, 200, 500, 2000] as const;
export type ValidInrDenomination = (typeof VALID_INR_DENOMINATIONS)[number];

const VALID_DENOMINATION_SET = new Set<number>(VALID_INR_DENOMINATIONS);

export type ExpiryStatus = 'valid' | 'expired' | 'unknown';

export interface ParsedExpiry {
  status: ExpiryStatus;
  month?: number; // 1..12
  year?: number; // 4-digit e.g. 2026
  day?: number; // 1..31 when explicit day is present
}

export type ReadFollowUpTopic = 'expiry' | 'price' | 'due_date' | 'name' | 'more' | 'general';

export interface ReadFollowUpDetection {
  isFollowUp: boolean;
  topic: ReadFollowUpTopic;
}

export interface ValidatedReadFields {
  name?: string;
  denomination?: ValidInrDenomination;
  expiry?: ParsedExpiry;
  mrp?: number;
  amount?: number;
  dueDate?: ParsedExpiry;
}

export interface ValidatedReadResult {
  status: 'ok' | 'uncertain';
  category: ReadCategory;
  confidence: number;
  reframeHint?: string;
  fields: ValidatedReadFields;
}

export interface FormattedReadSpeech {
  text: string;
  hasMore: boolean;
}

const FRESH_READ_EXPLICIT_PATTERNS: RegExp[] = [
  /\bread\s+(this|it|that|aloud|again)\b/i,
  /\bread\s+(the\s+)?(text|label|packet|bottle|strip|medicine|bill|receipt|note|currency|price|expiry|date)\b/i,
  /\bwhat\s+(note|currency|medicine|tablet|bill|product)\s+is\s+(this|that)\b/i,
  /\bwhich\s+(note|currency|medicine|bill)\s+is\s+(this|that)\b/i,
  /\bhow\s+much\s+is\s+this\s+note\b/i,
  /\bwhat\s+(does\s+(this|it)\s+say|is\s+written|['’]?s\s+written)\b/i,
  /\bscan\s+(this|it|again)\b/i,
  // Hinglish
  /\bpadh(o|na|kar|ke)?\b/i,
  /\b(ye|yeh)\s+kya\s+likha\b/i,
  /\bkya\s+likha\s+(hai|h)\b/i,
  /\b(kaun|kon|konsa|kaunsa)\s+(sa\s+)?note\b/i,
  /\bkitne\s+(ka|rupaye\s+ka)\s+note\b/i,
  /\b(ye|yeh)\s+(note|dawai|medicine|bill)\s+(kya|kitne)\b/i,
  // Hindi Devanagari
  /पढ़(?:कर|के|ो|\s*बताओ|\s*सुनाओ)?/,
  /(?:यह|ये)\s*क्या\s*लिखा/,
  /क्या\s*लिखा\s*है/,
  /(?:कौन\s*सा|कितने\s*का)\s*नोट/,
  // Marathi Devanagari
  /वाच(?:ून|\s*दाखव|\s*सांग)?/,
  /हे\s*काय\s*लिहिल/,
  /काय\s*लिहिलं/,
  /ही\s*कोणती\s*नोट/,
  /कितीची\s*नोट/,
];

const ATTRIBUTE_READ_PATTERNS: RegExp[] = [
  /\bexpiry\b/i,
  /\bexpire[sd]?\b/i,
  /\bbest\s+before\b/i,
  /\bmrp\b/i,
  /\bdue\s+date\b/i,
  /\bexpiry\s+kab\b/i,
  /\bkab\s+expire\b/i,
  /\bbill\s+kitna\b/i,
  /\bprice\s+kitna\b/i,
  /\bmrp\s+kitn[ai]\b/i,
  /एक्सपायर/,
  /मुदत\s*(कधी|केव्हा)?/,
  /बिल\s*कित/,
  /किंमत\s*किती/,
  /एमआरपी/,
];

/**
 * Detects whether a user utterance should route to the "Read this" flow
 * instead of general scene Q&A. Accepts English, Hindi, Marathi, and Hinglish.
 */
export function detectReadIntent(transcript: string, _lang: LanguageCode = 'en'): boolean {
  const normalized = transcript.trim();
  if (!normalized) return false;

  if (FRESH_READ_EXPLICIT_PATTERNS.some((re) => re.test(normalized))) {
    return true;
  }
  return ATTRIBUTE_READ_PATTERNS.some((re) => re.test(normalized));
}

/**
 * Detects whether the user is asking a follow-up about the last read result
 * (e.g., "aur expiry kab hai?", "price kitna hai?", "yes" to "should I read more?")
 * so it can be answered from memory without taking a new camera capture.
 */
export function detectReadFollowUp(
  transcript: string,
  hasLastRead: boolean
): ReadFollowUpDetection {
  const none: ReadFollowUpDetection = { isFollowUp: false, topic: 'general' };
  if (!hasLastRead) return none;

  const q = transcript.trim();
  if (!q) return none;

  // Affirmative / "read more" follow-up responses take precedence over generic read words like "padho"
  if (
    /^(?:(?:yes|yeah|yep|sure|ok|okay|please|haan|ha|ji\s+haan|ho|hoy|हाँ|हां|जी\s*हाँ|हो|होय)[,\s]+)?(?:read\s+more|tell\s+me\s+more|more|aur\s+padho|aage\s+padho|aur\s+batao|और\s*पढ़ो|और\s*बताओ|आगे\s*पढ़ो|अजून\s*वाच|पुढे\s*वाच)[।.!?\s]*$/i.test(
      q
    ) ||
    /^(?:yes|yeah|yep|sure|ok|okay|please|haan|ha|ji\s+haan|ho|hoy|हाँ|हां|जी\s*हाँ|हो|होय)[।.!?\s]*$/i.test(
      q
    )
  ) {
    return { isFollowUp: true, topic: 'more' };
  }

  // Explicit requests to read a new item or re-read fresh always trigger a fresh capture
  if (FRESH_READ_EXPLICIT_PATTERNS.some((re) => re.test(q))) {
    return none;
  }

  if (/\b(expiry|expire[sd]?|expiring|best\s+before)\b/i.test(q) || /एक्सपायर|मुदत/.test(q)) {
    return { isFollowUp: true, topic: 'expiry' };
  }

  if (
    /\b(due\s+date|last\s+date)\b/i.test(q) ||
    /अंतिम\s*तारीख|कधी\s*भराय/.test(q)
  ) {
    return { isFollowUp: true, topic: 'due_date' };
  }

  if (
    /\b(price|mrp|cost|amount|how\s+much|rupees?|kitna|kitne)\b/i.test(q) ||
    /किंमत|किती\s*(?:रुपय|आहे|पैसे)|कितन[ाे]\s*(?:है|रुपय)|दाम|एमआरपी/.test(q)
  ) {
    return { isFollowUp: true, topic: 'price' };
  }

  if (
    /\b(what\s+(is|was)\s+(the\s+)?name|which\s+(medicine|product|brand)|naam\s+kya)\b/i.test(q) ||
    /नाम\s*क्या|कोणते\s*औषध/.test(q)
  ) {
    return { isFollowUp: true, topic: 'name' };
  }

  return none;
}

/**
 * Validates currency denominations strictly against valid Indian Rupee notes.
 */
export function validateCurrencyDenomination(raw: unknown): ValidInrDenomination | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && VALID_DENOMINATION_SET.has(raw)
      ? (raw as ValidInrDenomination)
      : null;
  }
  if (typeof raw !== 'string') return null;

  const cleaned = raw
    .replace(/^(?:rs\.?|inr|₹)\s*/i, '')
    .replace(/\s*(?:rupees?|rs\.?|inr|\/-)\s*$/i, '')
    .replace(/,/g, '')
    .trim();

  if (!/^\d+$/.test(cleaned)) {
    return null;
  }
  const num = Number(cleaned);
  return VALID_DENOMINATION_SET.has(num) ? (num as ValidInrDenomination) : null;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function normalizeTwoOrFourDigitYear(rawYear: string): number | null {
  if (/^\d{4}$/.test(rawYear)) {
    const y = Number(rawYear);
    return y >= 1990 && y <= 2100 ? y : null;
  }
  if (/^\d{2}$/.test(rawYear)) {
    const y = 2000 + Number(rawYear);
    return y >= 2000 && y <= 2099 ? y : null;
  }
  return null;
}

function isValidCalendarDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(year, month - 1, day);
  return (
    check.getFullYear() === year &&
    check.getMonth() === month - 1 &&
    check.getDate() === day
  );
}

/**
 * Parses common Indian packaging / pharmacy expiry strings and compares against device date.
 * Month-only dates (e.g. "08/2026", "08/26", "AUG 2026") expire at the END of that month.
 */
export function parseExpiry(
  raw: string | undefined,
  referenceDate: Date = new Date()
): ParsedExpiry {
  if (!raw || typeof raw !== 'string') {
    return { status: 'unknown' };
  }

  let normalized = raw.toUpperCase().replace(/\s+/g, ' ').trim();
  const afterKeywordMatch = normalized.match(
    /\b(?:EXPIRY(?:\s+DATE)?|EXP\.?(?:\s+DATE)?|USE\s+(?:BY|BEFORE)|BEST\s+BEFORE|BB|DUE(?:\s+DATE)?|VALID\s+UPTO)\b\s*[:\-]*\s*(.+)$/
  );
  if (afterKeywordMatch && afterKeywordMatch[1]) {
    normalized = afterKeywordMatch[1].trim();
  }

  const cleaned = normalized
    .replace(/\b(?:EXPIRY(?:\s+DATE)?|EXP\.?(?:\s+DATE)?|USE\s+(?:BY|BEFORE)|BEST\s+BEFORE|BB|DUE(?:\s+DATE)?|VALID\s+UPTO|DATE)\b\s*[:\-]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return { status: 'unknown' };

  let month: number | undefined;
  let year: number | undefined;
  let day: number | undefined;

  // 1. ISO date: YYYY-MM-DD or YYYY/MM/DD
  let m = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const parsedYear = normalizeTwoOrFourDigitYear(m[1]);
    const parsedMonth = Number(m[2]);
    const parsedDay = Number(m[3]);
    if (parsedYear && isValidCalendarDay(parsedYear, parsedMonth, parsedDay)) {
      year = parsedYear;
      month = parsedMonth;
      day = parsedDay;
    }
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YY
  if (!year) {
    m = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
    if (m) {
      const parsedDay = Number(m[1]);
      const parsedMonth = Number(m[2]);
      const parsedYear = normalizeTwoOrFourDigitYear(m[3]);
      if (parsedYear && isValidCalendarDay(parsedYear, parsedMonth, parsedDay)) {
        year = parsedYear;
        month = parsedMonth;
        day = parsedDay;
      }
    }
  }

  // 3. MM/YYYY, MM-YYYY, MM/YY, MM.YYYY
  if (!year) {
    m = cleaned.match(/^(\d{1,2})[-/.](\d{2}|\d{4})$/);
    if (m) {
      const parsedMonth = Number(m[1]);
      const parsedYear = normalizeTwoOrFourDigitYear(m[2]);
      if (parsedYear && parsedMonth >= 1 && parsedMonth <= 12) {
        year = parsedYear;
        month = parsedMonth;
      }
    }
  }

  // 4. YYYY-MM or YYYY/MM
  if (!year) {
    m = cleaned.match(/^(\d{4})[-/.](\d{1,2})$/);
    if (m) {
      const parsedYear = normalizeTwoOrFourDigitYear(m[1]);
      const parsedMonth = Number(m[2]);
      if (parsedYear && parsedMonth >= 1 && parsedMonth <= 12) {
        year = parsedYear;
        month = parsedMonth;
      }
    }
  }

  // 5. DD MMM YYYY or DD-MMM-YYYY
  if (!year) {
    m = cleaned.match(/^(\d{1,2})[\s\-,/.]+([A-Z]{3,9})[\s\-,/.]+(\d{2}|\d{4})$/);
    if (m) {
      const parsedDay = Number(m[1]);
      const parsedMonth = MONTH_NAME_MAP[m[2].toLowerCase()];
      const parsedYear = normalizeTwoOrFourDigitYear(m[3]);
      if (parsedYear && parsedMonth && isValidCalendarDay(parsedYear, parsedMonth, parsedDay)) {
        year = parsedYear;
        month = parsedMonth;
        day = parsedDay;
      }
    }
  }

  // 6. MMM YYYY or MMM-YYYY or MMM YY
  if (!year) {
    m = cleaned.match(/^([A-Z]{3,9})[\s\-,/.]+(\d{2}|\d{4})$/);
    if (m) {
      const parsedMonth = MONTH_NAME_MAP[m[1].toLowerCase()];
      const parsedYear = normalizeTwoOrFourDigitYear(m[2]);
      if (parsedYear && parsedMonth) {
        year = parsedYear;
        month = parsedMonth;
      }
    }
  }

  if (!year || !month) {
    return { status: 'unknown' };
  }

  // Month-only dates expire at the END of that month
  const effectiveEndDay = day ?? new Date(year, month, 0).getDate();
  const expiryNumeric = year * 10000 + month * 100 + effectiveEndDay;
  const refNumeric =
    referenceDate.getFullYear() * 10000 +
    (referenceDate.getMonth() + 1) * 100 +
    referenceDate.getDate();

  const status: ExpiryStatus = refNumeric > expiryNumeric ? 'expired' : 'valid';
  return day !== undefined
    ? { status, month, year, day }
    : { status, month, year };
}

function parsePositiveAmount(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/^(?:rs\.?|inr|mrp|₹)\s*/i, '')
    .replace(/,/g, '')
    .replace(/\s*(?:only|\/-)\s*$/i, '')
    .trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

/**
 * Applies code-level validation and confidence gating to raw model extraction.
 */
export function validateReadResult(
  raw: ReadApiResponse,
  referenceDate: Date = new Date()
): ValidatedReadResult {
  const confidence = Number.isFinite(raw.confidence) ? raw.confidence : 0;

  if (confidence < READ_CONFIDENCE_THRESHOLD || raw.needs_reframe || raw.category === 'unknown') {
    return {
      status: 'uncertain',
      category: raw.category === 'currency' ? 'unknown' : raw.category,
      confidence,
      reframeHint: raw.reframe_hint,
      fields: {},
    };
  }

  const rawFields = raw.fields || {};

  if (raw.category === 'currency') {
    const denomination = validateCurrencyDenomination(rawFields.denomination);
    if (!denomination) {
      return {
        status: 'uncertain',
        category: 'unknown',
        confidence,
        reframeHint: raw.reframe_hint,
        fields: {},
      };
    }
    return {
      status: 'ok',
      category: 'currency',
      confidence,
      fields: { denomination },
    };
  }

  const name =
    typeof rawFields.name === 'string' && rawFields.name.trim()
      ? rawFields.name.trim()
      : undefined;
  const expiry = rawFields.expiry_raw
    ? parseExpiry(rawFields.expiry_raw, referenceDate)
    : undefined;
  const mrp = parsePositiveAmount(rawFields.mrp);
  const amount = parsePositiveAmount(rawFields.amount);
  const dueDate = rawFields.due_date ? parseExpiry(rawFields.due_date, referenceDate) : undefined;

  const hasValidExpiry = Boolean(expiry && expiry.status !== 'unknown');
  const hasValidDueDate = Boolean(dueDate && dueDate.status !== 'unknown');
  const hasAnyValidatedField = Boolean(
    name || hasValidExpiry || mrp !== undefined || amount !== undefined || hasValidDueDate
  );

  if (!hasAnyValidatedField) {
    return {
      status: 'uncertain',
      category: 'unknown',
      confidence,
      reframeHint: raw.reframe_hint,
      fields: {},
    };
  }

  return {
    status: 'ok',
    category: raw.category,
    confidence,
    fields: {
      ...(name ? { name } : {}),
      ...(hasValidExpiry ? { expiry } : {}),
      ...(mrp !== undefined ? { mrp } : {}),
      ...(amount !== undefined ? { amount } : {}),
      ...(hasValidDueDate ? { dueDate } : {}),
    },
  };
}

// ============================================================================
// Pure number/date/name-to-words formatters (zero digits or symbols left over)
// ============================================================================

const EN_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function integerToWordsEn(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num < 20) return EN_ONES[num];
  if (num < 100) {
    const t = Math.floor(num / 10);
    const o = num % 10;
    return o === 0 ? EN_TENS[t] : `${EN_TENS[t]} ${EN_ONES[o]}`;
  }
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem === 0 ? `${EN_ONES[h]} hundred` : `${EN_ONES[h]} hundred ${integerToWordsEn(rem)}`;
  }
  if (num < 100000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem === 0
      ? `${integerToWordsEn(th)} thousand`
      : `${integerToWordsEn(th)} thousand ${integerToWordsEn(rem)}`;
  }
  if (num < 10000000) {
    const lk = Math.floor(num / 100000);
    const rem = num % 100000;
    return rem === 0
      ? `${integerToWordsEn(lk)} lakh`
      : `${integerToWordsEn(lk)} lakh ${integerToWordsEn(rem)}`;
  }
  const cr = Math.floor(num / 10000000);
  const rem = num % 10000000;
  return rem === 0
    ? `${integerToWordsEn(cr)} crore`
    : `${integerToWordsEn(cr)} crore ${integerToWordsEn(rem)}`;
}

const HI_0_TO_99 = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

function integerToWordsHi(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num < 100) return HI_0_TO_99[num];
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem === 0 ? `${HI_0_TO_99[h]} सौ` : `${HI_0_TO_99[h]} सौ ${integerToWordsHi(rem)}`;
  }
  if (num < 100000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem === 0
      ? `${integerToWordsHi(th)} हज़ार`
      : `${integerToWordsHi(th)} हज़ार ${integerToWordsHi(rem)}`;
  }
  if (num < 10000000) {
    const lk = Math.floor(num / 100000);
    const rem = num % 100000;
    return rem === 0
      ? `${integerToWordsHi(lk)} लाख`
      : `${integerToWordsHi(lk)} लाख ${integerToWordsHi(rem)}`;
  }
  const cr = Math.floor(num / 10000000);
  const rem = num % 10000000;
  return rem === 0
    ? `${integerToWordsHi(cr)} करोड़`
    : `${integerToWordsHi(cr)} करोड़ ${integerToWordsHi(rem)}`;
}

const MR_0_TO_99 = [
  'शून्य', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ',
  'दहा', 'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस',
  'वीस', 'एकवीस', 'बावीस', 'तेवीस', 'चोवीस', 'पंचवीस', 'सव्वीस', 'सत्तावीस', 'अठ्ठावीस', 'एकोणतीस',
  'तीस', 'एकतीस', 'बत्तीस', 'तेहतीस', 'चौतीस', 'पस्तीस', 'छत्तीस', 'सदतीस', 'अडतीस', 'एकोणचाळीस',
  'चाळीस', 'एक्केचाळीस', 'बेचाळीस', 'त्रेचाळीस', 'चव्वेचाळीस', 'पंचेचाळीस', 'सेहेचाळीस', 'सत्तेचाळीस', 'अठ्ठेचाळीस', 'एकोणपन्नास',
  'पन्नास', 'एकावन्न', 'बावन्न', 'त्रेपन्न', 'चोपन्न', 'पंचावन्न', 'छप्पन्न', 'सत्तावन्न', 'अठ्ठावन्न', 'एकोणसाठ',
  'साठ', 'एकसष्ट', 'बासष्ट', 'त्रेसष्ट', 'चौसष्ट', 'पासष्ट', 'सहासष्ट', 'सदुसष्ट', 'अडुसष्ट', 'एकोणसत्तर',
  'सत्तर', 'एकाहत्तर', 'बाहत्तर', 'त्र्याहत्तर', 'चौऱ्याहत्तर', 'पंच्याहत्तर', 'शहात्तर', 'सत्याहत्तर', 'अठ्ठ्याहत्तर', 'एकोणऐंशी',
  'ऐंशी', 'एक्याऐंशी', 'ब्याऐंशी', 'त्र्याऐंशी', 'चौऱ्याऐंशी', 'पंच्याऐंशी', 'शहाऐंशी', 'सत्याऐंशी', 'अठ्ठ्याऐंशी', 'एकोणनव्वद',
  'नव्वद', 'एक्याण्णव', 'ब्याण्णव', 'त्र्याण्णव', 'चौऱ्याण्णव', 'पंच्याण्णव', 'शहाण्णव', 'सत्याण्णव', 'अठ्ठ्याण्णव', 'नव्व्याण्णव',
];

const MR_HUNDREDS = ['', 'शंभर', 'दोनशे', 'तीनशे', 'चारशे', 'पाचशे', 'सहाशे', 'सातशे', 'आठशे', 'नऊशे'];

function integerToWordsMr(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num < 100) return MR_0_TO_99[num];
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem === 0 ? MR_HUNDREDS[h] : `${MR_HUNDREDS[h]} ${integerToWordsMr(rem)}`;
  }
  if (num < 100000) {
    const th = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem === 0
      ? `${integerToWordsMr(th)} हजार`
      : `${integerToWordsMr(th)} हजार ${integerToWordsMr(rem)}`;
  }
  if (num < 10000000) {
    const lk = Math.floor(num / 100000);
    const rem = num % 100000;
    return rem === 0
      ? `${integerToWordsMr(lk)} लाख`
      : `${integerToWordsMr(lk)} लाख ${integerToWordsMr(rem)}`;
  }
  const cr = Math.floor(num / 10000000);
  const rem = num % 10000000;
  return rem === 0
    ? `${integerToWordsMr(cr)} कोटी`
    : `${integerToWordsMr(cr)} कोटी ${integerToWordsMr(rem)}`;
}

export function numberToWords(n: number, lang: LanguageCode): string {
  if (lang === 'hi') return integerToWordsHi(n);
  if (lang === 'mr') return integerToWordsMr(n);
  return integerToWordsEn(n);
}

export function formatAmountInWords(amount: number, lang: LanguageCode): string {
  const rounded = Math.round(amount * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  if (lang === 'hi') {
    if (paise > 0) {
      return `${integerToWordsHi(rupees)} रुपये और ${integerToWordsHi(paise)} पैसे`;
    }
    return `${integerToWordsHi(rupees)} रुपये`;
  }
  if (lang === 'mr') {
    if (paise > 0) {
      return `${integerToWordsMr(rupees)} रुपये आणि ${integerToWordsMr(paise)} पैसे`;
    }
    return `${integerToWordsMr(rupees)} रुपये`;
  }
  const rupeeLabel = rupees === 1 ? 'rupee' : 'rupees';
  if (paise > 0) {
    const paiseLabel = paise === 1 ? 'paisa' : 'paise';
    return `${integerToWordsEn(rupees)} ${rupeeLabel} and ${integerToWordsEn(paise)} ${paiseLabel}`;
  }
  return `${integerToWordsEn(rupees)} ${rupeeLabel}`;
}

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_HI = [
  'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];
const MONTHS_MR = [
  'जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून',
  'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर',
];

function formatMonthYearInWords(expiry: ParsedExpiry, lang: LanguageCode): string {
  if (!expiry.month || !expiry.year) return '';
  const monthIdx = Math.max(0, Math.min(11, expiry.month - 1));
  const yearWords = numberToWords(expiry.year, lang);
  if (lang === 'hi') return `${MONTHS_HI[monthIdx]} ${yearWords}`;
  if (lang === 'mr') return `${MONTHS_MR[monthIdx]} ${yearWords}`;
  return `${MONTHS_EN[monthIdx]} ${yearWords}`;
}

/**
 * Strips stray symbols and turns embedded digits/units in validated item names
 * into clean spoken words in the locked language without touching sanitizeForTTS.
 */
function cleanItemNameForSpeech(rawName: string, lang: LanguageCode): string {
  const unitLabels =
    lang === 'hi'
      ? { mg: 'मिलीग्राम', ml: 'मिलीलीटर', kg: 'किलोग्राम', g: 'ग्राम', gm: 'ग्राम' }
      : lang === 'mr'
      ? { mg: 'मिलीग्रॅम', ml: 'मिलीलीटर', kg: 'किलोग्रॅम', g: 'ग्रॅम', gm: 'ग्रॅम' }
      : { mg: 'milligrams', ml: 'milliliters', kg: 'kilograms', g: 'grams', gm: 'grams' };

  return rawName
    .replace(/[®™©*#_~`|\\/<>{}[\]()₹$%+=@&^]+/g, ' ')
    .replace(/\b(\d+)\s*(mg|ml|kg|gm|g)\b/gi, (_m, numStr: string, unit: string) => {
      const unitKey = unit.toLowerCase() as keyof typeof unitLabels;
      return `${numberToWords(Number(numStr), lang)} ${unitLabels[unitKey]}`;
    })
    .replace(/\b\d+\b/g, (numStr) => numberToWords(Number(numStr), lang))
    .replace(/\s+/g, ' ')
    .trim();
}

function getPharmacistNotice(lang: LanguageCode): string {
  if (lang === 'hi') {
    return 'इस्तेमाल करने से पहले किसी फार्मासिस्ट या पास के व्यक्ति से पक्का कर लें।';
  }
  if (lang === 'mr') {
    return 'वापरण्यापूर्वी कृपया फार्मसिस्ट किंवा जवळच्या व्यक्तीकडून खात्री करून घ्या.';
  }
  return 'Please confirm with a pharmacist or someone nearby before using it.';
}

function getReadMoreOffer(lang: LanguageCode): string {
  if (lang === 'hi') return 'क्या मैं और पढ़ूँ?';
  if (lang === 'mr') return 'मी अजून वाचू का?';
  return 'Should I read more?';
}

function getUncertainPrompt(hint: string | undefined, lang: LanguageCode): string {
  const normalized = (hint || '').toLowerCase();
  if (normalized.includes('dark')) {
    if (lang === 'hi') return 'रोशनी कम होने से मुझे साफ़ नहीं दिख रहा है। कृपया थोड़ी रोशनी में फिर से दिखाएँ।';
    if (lang === 'mr') return 'कमी प्रकाशामुळे मला नीट दिसत नाही आहे. कृपया थोड्या प्रकाशात पुन्हा दाखवा.';
    return 'It is too dark to read clearly. Please move to better light and ask me again.';
  }
  if (normalized.includes('close')) {
    if (lang === 'hi') return 'कैमरा बहुत पास है, मुझे पक्का नहीं दिख रहा। कृपया थोड़ा दूर रखकर फिर से पूछें।';
    if (lang === 'mr') return 'कॅमेरा खूप जवळ आहे, मला नीट वाचता येत नाही. कृपया थोडे दूर धरून पुन्हा विचारा.';
    return 'I am not sure because it is too close. Please hold it slightly farther back and try again.';
  }
  if (normalized.includes('far')) {
    if (lang === 'hi') return 'लेख बहुत दूर है, मुझे पक्का नहीं दिख रहा। कृपया थोड़ा पास लाकर फिर से पूछें।';
    if (lang === 'mr') return 'मजकूर खूप दूर आहे, मला नीट वाचता येत नाही. कृपया थोडे जवळ आणून पुन्हा विचारा.';
    return 'I am not sure because the text is too far away. Please hold it closer and try again.';
  }
  if (lang === 'hi') {
    return 'मुझे यह साफ़ नहीं दिख रहा है, मैं पक्का नहीं कह सकती। कृपया इसे सीधा पकड़कर फिर से पढ़ने को कहें।';
  }
  if (lang === 'mr') {
    return 'मला हे नीट दिसत नाही आहे, मी खात्रीने सांगू शकत नाही. कृपया सरळ धरून पुन्हा वाचायला सांगा.';
  }
  return 'I am not sure what this says. Please hold it steady in front of the camera and ask me to read it again.';
}

function formatExpiryClause(expiry: ParsedExpiry, lang: LanguageCode): string {
  const dateWords = formatMonthYearInWords(expiry, lang);
  if (!dateWords) return '';
  if (expiry.status === 'expired') {
    if (lang === 'hi') return `इसकी एक्सपायरी ${dateWords} में निकल चुकी है`;
    if (lang === 'mr') return `याची मुदत ${dateWords} मध्ये संपली आहे`;
    return `it expired in ${dateWords}`;
  }
  if (lang === 'hi') return `इसकी एक्सपायरी ${dateWords} तक है`;
  if (lang === 'mr') return `याची मुदत ${dateWords} पर्यंत आहे`;
  return `expiry is ${dateWords}`;
}

/**
 * Formats validated structured read fields into spoken words in the locked language.
 * Maximum ~2 sentences; never passes raw model prose; amounts & dates rendered as words.
 */
export function formatReadSpeech(
  validated: ValidatedReadResult,
  lang: LanguageCode
): FormattedReadSpeech {
  if (validated.status !== 'ok') {
    return {
      text: getUncertainPrompt(validated.reframeHint, lang),
      hasMore: false,
    };
  }

  const { category, fields } = validated;

  if (category === 'currency' && fields.denomination) {
    const denomWords = numberToWords(fields.denomination, lang);
    const text =
      lang === 'hi'
        ? `यह ${denomWords} रुपये का नोट है।`
        : lang === 'mr'
        ? `ही ${denomWords} रुपयांची नोट आहे.`
        : `This is a ${denomWords} rupee note.`;
    return { text, hasMore: false };
  }

  const spokenName = fields.name ? cleanItemNameForSpeech(fields.name, lang) : '';

  if (category === 'medicine') {
    let firstSentence = '';
    if (spokenName && fields.expiry) {
      const exp = formatExpiryClause(fields.expiry, lang);
      firstSentence =
        lang === 'hi'
          ? `यह ${spokenName} लगती है, और ${exp}।`
          : lang === 'mr'
          ? `हे ${spokenName} वाटते, आणि ${exp}.`
          : `This appears to be ${spokenName}, and ${exp}.`;
    } else if (spokenName) {
      firstSentence =
        lang === 'hi'
          ? `यह दवा ${spokenName} लगती है।`
          : lang === 'mr'
          ? `हे औषध ${spokenName} वाटते.`
          : `This medicine appears to be ${spokenName}.`;
    } else if (fields.expiry) {
      const exp = formatExpiryClause(fields.expiry, lang);
      firstSentence =
        lang === 'hi'
          ? `दवा की पट्टी पर ${exp}।`
          : lang === 'mr'
          ? `औषधाच्या पाकिटावर ${exp}.`
          : `On this medicine pack, ${exp}.`;
    } else if (fields.mrp !== undefined) {
      const mrpWords = formatAmountInWords(fields.mrp, lang);
      firstSentence =
        lang === 'hi'
          ? `इस दवा की कीमत ${mrpWords} लिखी है।`
          : lang === 'mr'
          ? `या औषधाची किंमत ${mrpWords} लिहिली आहे.`
          : `The printed price on this medicine is ${mrpWords}.`;
    }

    const hasExtraMrp = Boolean(fields.mrp !== undefined && (spokenName || fields.expiry));
    const pharmacistLine = getPharmacistNotice(lang);
    const text = hasExtraMrp
      ? `${firstSentence} ${pharmacistLine} ${getReadMoreOffer(lang)}`
      : `${firstSentence} ${pharmacistLine}`;
    return { text: text.trim(), hasMore: hasExtraMrp };
  }

  if (category === 'food_label') {
    const expiryClause = fields.expiry ? formatExpiryClause(fields.expiry, lang) : '';
    const mrpWords = fields.mrp !== undefined ? formatAmountInWords(fields.mrp, lang) : '';

    if (spokenName && expiryClause) {
      const firstSentence =
        lang === 'hi'
          ? `यह ${spokenName} है, और ${expiryClause}।`
          : lang === 'mr'
          ? `हे ${spokenName} आहे, आणि ${expiryClause}.`
          : `This is ${spokenName}, and ${expiryClause}.`;
      if (mrpWords) {
        return {
          text: `${firstSentence} ${getReadMoreOffer(lang)}`,
          hasMore: true,
        };
      }
      return { text: firstSentence, hasMore: false };
    }

    if (spokenName && mrpWords) {
      const text =
        lang === 'hi'
          ? `यह ${spokenName} है, कीमत ${mrpWords}।`
          : lang === 'mr'
          ? `हे ${spokenName} आहे, किंमत ${mrpWords}.`
          : `This is ${spokenName}, price ${mrpWords}.`;
      return { text, hasMore: false };
    }

    if (spokenName) {
      const text =
        lang === 'hi'
          ? `यह पैकेट ${spokenName} का है।`
          : lang === 'mr'
          ? `हे पॅकेट ${spokenName} चे आहे.`
          : `This package is ${spokenName}.`;
      return { text, hasMore: false };
    }

    if (expiryClause) {
      const firstSentence =
        lang === 'hi'
          ? `पैकेट पर ${expiryClause}।`
          : lang === 'mr'
          ? `पॅकेटवर ${expiryClause}.`
          : `On this package, ${expiryClause}.`;
      return mrpWords
        ? { text: `${firstSentence} ${getReadMoreOffer(lang)}`, hasMore: true }
        : { text: firstSentence, hasMore: false };
    }

    if (mrpWords) {
      const text =
        lang === 'hi'
          ? `पैकेट पर कीमत ${mrpWords} लिखी है।`
          : lang === 'mr'
          ? `पॅकेटवर किंमत ${mrpWords} लिहिली आहे.`
          : `The printed price is ${mrpWords}.`;
      return { text, hasMore: false };
    }
  }

  if (category === 'bill') {
    const billAmount = fields.amount ?? fields.mrp;
    const amountWords = billAmount !== undefined ? formatAmountInWords(billAmount, lang) : '';
    const dueWords = fields.dueDate ? formatMonthYearInWords(fields.dueDate, lang) : '';

    if (spokenName && amountWords) {
      const firstSentence =
        lang === 'hi'
          ? `यह ${spokenName} का बिल है, कुल राशि ${amountWords} है।`
          : lang === 'mr'
          ? `हे ${spokenName} चे बिल आहे, एकूण रक्कम ${amountWords} आहे.`
          : `This bill from ${spokenName} is for ${amountWords}.`;
      if (dueWords) {
        return {
          text: `${firstSentence} ${getReadMoreOffer(lang)}`,
          hasMore: true,
        };
      }
      return { text: firstSentence, hasMore: false };
    }

    if (amountWords) {
      const firstSentence =
        lang === 'hi'
          ? `इस बिल की कुल राशि ${amountWords} है।`
          : lang === 'mr'
          ? `या बिलाची एकूण रक्कम ${amountWords} आहे.`
          : `The total amount on this bill is ${amountWords}.`;
      if (dueWords) {
        return {
          text: `${firstSentence} ${getReadMoreOffer(lang)}`,
          hasMore: true,
        };
      }
      return { text: firstSentence, hasMore: false };
    }

    if (spokenName && dueWords) {
      const text =
        lang === 'hi'
          ? `यह ${spokenName} का बिल है, अंतिम तिथि ${dueWords} में है।`
          : lang === 'mr'
          ? `हे ${spokenName} चे बिल आहे, देय तारीख ${dueWords} मध्ये आहे.`
          : `This bill from ${spokenName} is due in ${dueWords}.`;
      return { text, hasMore: false };
    }
  }

  // Fallback for 'other'
  const otherParts: string[] = [];
  if (spokenName) otherParts.push(spokenName);
  const genericAmount = fields.amount ?? fields.mrp;
  if (genericAmount !== undefined) {
    otherParts.push(formatAmountInWords(genericAmount, lang));
  }
  if (fields.expiry) {
    otherParts.push(formatExpiryClause(fields.expiry, lang));
  }
  if (otherParts.length > 0) {
    const lead = otherParts.slice(0, 2).join(', ');
    const hasMore = otherParts.length > 2;
    const text =
      lang === 'hi'
        ? `इस पर ${lead} लिखा है।${hasMore ? ` ${getReadMoreOffer(lang)}` : ''}`
        : lang === 'mr'
        ? `यावर ${lead} लिहिले आहे.${hasMore ? ` ${getReadMoreOffer(lang)}` : ''}`
        : `This reads ${lead}.${hasMore ? ` ${getReadMoreOffer(lang)}` : ''}`;
    return { text, hasMore };
  }

  return {
    text: getUncertainPrompt(validated.reframeHint, lang),
    hasMore: false,
  };
}

/**
 * Answers follow-up questions about the last validated read result without a new camera capture.
 */
export function formatReadFollowUpSpeech(
  validated: ValidatedReadResult,
  topic: ReadFollowUpTopic,
  lang: LanguageCode
): string {
  if (validated.status !== 'ok') {
    return getUncertainPrompt(validated.reframeHint, lang);
  }

  const { category, fields } = validated;

  if (topic === 'expiry') {
    if (fields.expiry && fields.expiry.status !== 'unknown') {
      const clause = formatExpiryClause(fields.expiry, lang);
      const base =
        lang === 'hi'
          ? `${clause}।`
          : lang === 'mr'
          ? `${clause}.`
          : `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;
      return category === 'medicine' ? `${base} ${getPharmacistNotice(lang)}` : base;
    }
    return lang === 'hi'
      ? 'पिछली तस्वीर में एक्सपायरी की तारीख साफ़ नहीं दिखी। कृपया एक्सपायरी वाला हिस्सा पास लाकर फिर से पढ़ने को कहें।'
      : lang === 'mr'
      ? 'मागील फोटोमध्ये मुदतीची तारीख स्पष्ट दिसली नाही. कृपया तारीख जवळ आणून पुन्हा वाचायला सांगा.'
      : 'I could not see an expiry date on that item. Please show the expiry side and ask me to read it again.';
  }

  if (topic === 'price') {
    const val = fields.denomination ?? fields.mrp ?? fields.amount;
    if (val !== undefined) {
      const words = formatAmountInWords(val, lang);
      if (category === 'currency') {
        return lang === 'hi'
          ? `यह ${numberToWords(val, lang)} रुपये का नोट है।`
          : lang === 'mr'
          ? `ही ${numberToWords(val, lang)} रुपयांची नोट आहे.`
          : `It is a ${numberToWords(val, lang)} rupee note.`;
      }
      return lang === 'hi'
        ? `इसकी कीमत ${words} लिखी है।`
        : lang === 'mr'
        ? `याची किंमत ${words} लिहिली आहे.`
        : `The printed amount is ${words}.`;
    }
    return lang === 'hi'
      ? 'पिछली तस्वीर में कीमत साफ़ नहीं दिखी। कृपया कीमत वाला हिस्सा दिखाकर फिर से पूछें।'
      : lang === 'mr'
      ? 'मागील फोटोमध्ये किंमत स्पष्ट दिसली नाही. कृपया किंमत असलेला भाग दाखवून पुन्हा विचारा.'
      : 'I could not read a price or amount on that item. Please show that part and ask me to read it again.';
  }

  if (topic === 'due_date') {
    if (fields.dueDate && fields.dueDate.status !== 'unknown') {
      const dueWords = formatMonthYearInWords(fields.dueDate, lang);
      return lang === 'hi'
        ? `बिल की अंतिम तिथि ${dueWords} में है।`
        : lang === 'mr'
        ? `बिलाची देय तारीख ${dueWords} मध्ये आहे.`
        : `The due date is in ${dueWords}.`;
    }
    return lang === 'hi'
      ? 'पिछली तस्वीर में अंतिम तिथि नहीं दिखी। कृपया बिल दोबारा दिखाएँ।'
      : lang === 'mr'
      ? 'मागील फोटोमध्ये देय तारीख दिसली नाही. कृपया बिल पुन्हा दाखवा.'
      : 'I did not see a due date on that bill. Please show it again if you want me to check.';
  }

  if (topic === 'name') {
    if (fields.name) {
      const cleanName = cleanItemNameForSpeech(fields.name, lang);
      const base =
        lang === 'hi'
          ? `नाम ${cleanName} लिखा है।`
          : lang === 'mr'
          ? `नाव ${cleanName} असे लिहिले आहे.`
          : `The name says ${cleanName}.`;
      return category === 'medicine' ? `${base} ${getPharmacistNotice(lang)}` : base;
    }
    return lang === 'hi'
      ? 'पिछली तस्वीर में नाम साफ़ नहीं दिखा। कृपया फिर से पढ़ने को कहें।'
      : lang === 'mr'
      ? 'मागील फोटोमध्ये नाव स्पष्ट दिसले नाही. कृपया पुन्हा वाचायला सांगा.'
      : 'I could not make out a clear name. Please ask me to read it again.';
  }

  // 'more' or 'general' -> read remaining details concisely
  const extras: string[] = [];
  const priceVal = fields.mrp ?? fields.amount;
  if (priceVal !== undefined) {
    const amountWords = formatAmountInWords(priceVal, lang);
    extras.push(
      lang === 'hi'
        ? `अधिकतम कीमत ${amountWords} है`
        : lang === 'mr'
        ? `किंमत ${amountWords} आहे`
        : `Printed price is ${amountWords}`
    );
  }
  if (fields.dueDate && fields.dueDate.status !== 'unknown') {
    const dueWords = formatMonthYearInWords(fields.dueDate, lang);
    extras.push(
      lang === 'hi'
        ? `अंतिम तिथि ${dueWords} में है`
        : lang === 'mr'
        ? `देय तारीख ${dueWords} मध्ये आहे`
        : `Due date is in ${dueWords}`
    );
  }
  if (fields.expiry && fields.expiry.status !== 'unknown' && category === 'other') {
    extras.push(formatExpiryClause(fields.expiry, lang));
  }

  if (extras.length > 0) {
    const summary =
      lang === 'hi' || lang === 'mr'
        ? `${extras.slice(0, 2).join(', ')}।`
        : `${extras.slice(0, 2).join('. ')}.`;
    return category === 'medicine' ? `${summary} ${getPharmacistNotice(lang)}` : summary;
  }

  return lang === 'hi'
    ? 'मेरे पास अभी केवल इतनी ही साफ़ जानकारी है। अधिक पढ़ने के लिए कृपया फिर से दिखाएँ।'
    : lang === 'mr'
    ? 'सध्या माझ्याकडे एवढीच स्पष्ट माहिती आहे. अधिक वाचण्यासाठी कृपया पुन्हा दाखवा.'
    : 'That is all the clear text I could read from that view. Please show another side if you need more.';
}
