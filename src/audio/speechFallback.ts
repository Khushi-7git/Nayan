/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';

export interface SpeechSynthesisVoiceLike {
  name: string;
  lang: string;
  default?: boolean;
}

export interface SpeechUtteranceLike {
  text: string;
  lang: string;
  rate?: number;
  voice: SpeechSynthesisVoiceLike | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: any) => void) | null;
}

export interface SpeechSynthesisLike {
  getVoices(): ReadonlyArray<SpeechSynthesisVoiceLike>;
  speak(utterance: SpeechUtteranceLike): void;
  cancel(): void;
}

export interface SpeechDriver {
  synth: SpeechSynthesisLike;
  createUtterance: (text: string) => SpeechUtteranceLike;
}

export function getTargetBcp47Lang(lang: LanguageCode): 'en-IN' | 'hi-IN' | 'mr-IN' {
  switch (lang) {
    case 'mr':
      return 'mr-IN';
    case 'hi':
      return 'hi-IN';
    case 'en':
    default:
      return 'en-IN';
  }
}

function normalizeBcp47(tag: string | undefined): string {
  return (tag || '').trim().toLowerCase().replace(/_/g, '-');
}

/**
 * Selects the best available SpeechSynthesisVoice for the locked language
 * ('en-IN', 'hi-IN', 'mr-IN'), falling back gracefully to related or default voices.
 */
export function selectVoiceForLanguage(
  voices: ReadonlyArray<SpeechSynthesisVoiceLike>,
  lang: LanguageCode
): SpeechSynthesisVoiceLike | null {
  if (!voices || voices.length === 0) {
    return null;
  }

  const preferredTags: Record<LanguageCode, string[]> = {
    mr: ['mr-in', 'mr', 'hi-in', 'hi'],
    hi: ['hi-in', 'hi', 'en-in'],
    en: ['en-in', 'en'],
  };

  for (const tag of preferredTags[lang] || preferredTags.en) {
    const exact = voices.find((v) => normalizeBcp47(v.lang) === tag);
    if (exact) return exact;
    if (!tag.includes('-')) {
      const prefix = voices.find((v) => normalizeBcp47(v.lang).startsWith(`${tag}-`));
      if (prefix) return prefix;
    }
  }

  return voices.find((v) => Boolean(v.default)) || voices[0] || null;
}

export function isGnaniAuthOrMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: unknown }).status;
  return status === 401 || status === 402 || status === 403;
}

export function shouldUseSpeechSynthesisFallback(options: {
  gnaniAvailable: boolean;
  error?: unknown;
  consecutiveFailures?: number;
  hasSpeechSynthesis: boolean;
  isCancelled?: boolean;
}): boolean {
  const {
    gnaniAvailable,
    error,
    consecutiveFailures = 0,
    hasSpeechSynthesis,
    isCancelled = false,
  } = options;

  if (isCancelled || !hasSpeechSynthesis) {
    return false;
  }

  if (!gnaniAvailable) {
    return true;
  }

  if (!error || typeof error !== 'object') {
    return consecutiveFailures >= 2;
  }

  if (isGnaniAuthOrMissingError(error)) {
    return true;
  }

  const status = (error as { status?: unknown }).status;
  if (typeof status === 'number' && (status === 0 || status === 429 || status >= 500)) {
    return true;
  }

  if (error instanceof TypeError || (error as { name?: unknown }).name === 'TypeError') {
    return true;
  }

  return consecutiveFailures >= 2;
}

export function getBrowserSpeechDriver(): SpeechDriver | null {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    !window.speechSynthesis ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return null;
  }

  return {
    synth: window.speechSynthesis as unknown as SpeechSynthesisLike,
    createUtterance: (text: string) =>
      new SpeechSynthesisUtterance(text) as unknown as SpeechUtteranceLike,
  };
}
