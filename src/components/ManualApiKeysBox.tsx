/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Check, Trash2 } from 'lucide-react';
import {
  cleanManualKey,
  clearStoredManualKeys,
  getStoredGeminiKey,
  getStoredGnaniKey,
  setStoredGeminiKey,
  setStoredGnaniKey,
} from '../services/manualKeys';
import type { LanguageCode } from '../state/machine';

interface ManualApiKeysBoxProps {
  compact?: boolean;
  language?: LanguageCode;
  onKeysChanged?: () => void;
}

export const ManualApiKeysBox: React.FC<ManualApiKeysBoxProps> = ({
  compact = false,
  language = 'en',
  onKeysChanged,
}) => {
  const [geminiInput, setGeminiInput] = useState<string>(() => getStoredGeminiKey());
  const [gnaniInput, setGnaniInput] = useState<string>(() => getStoredGnaniKey());
  const [savedGemini, setSavedGemini] = useState<string>(() => getStoredGeminiKey());
  const [savedGnani, setSavedGnani] = useState<string>(() => getStoredGnaniKey());
  const [showGemini, setShowGemini] = useState(false);
  const [showGnani, setShowGnani] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const hasSavedAny = Boolean(savedGemini || savedGnani);
  const hasSavedBoth = Boolean(savedGemini && savedGnani);
  const isDirty =
    cleanManualKey(geminiInput) !== savedGemini ||
    cleanManualKey(gnaniInput) !== savedGnani;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const nextGemini = setStoredGeminiKey(geminiInput);
    const nextGnani = setStoredGnaniKey(gnaniInput);

    setGeminiInput(nextGemini);
    setGnaniInput(nextGnani);
    setSavedGemini(nextGemini);
    setSavedGnani(nextGnani);

    if (nextGemini || nextGnani) {
      setStatusMessage(
        language === 'mr'
          ? 'एपीआई की या ब्राउझरमध्ये जतन केल्या आहेत.'
          : language === 'hi'
          ? 'एपीआई की सहेजी गईं।'
          : 'API keys saved for this browser.'
      );
    } else {
      setStatusMessage(
        language === 'mr'
          ? 'मॅन्युअल एपीआई की काढून टाकल्या आहेत.'
          : language === 'hi'
          ? 'एपीआई की हटाई गईं।'
          : 'Manual API keys cleared.'
      );
    }
    onKeysChanged?.();
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearStoredManualKeys();
    setGeminiInput('');
    setGnaniInput('');
    setSavedGemini('');
    setSavedGnani('');
    setStatusMessage(
      language === 'mr'
        ? 'मॅन्युअल एपीआई की काढून टाकल्या आहेत.'
        : language === 'hi'
        ? 'एपीआई की हटाई गईं।'
        : 'Manual API keys cleared.'
    );
    onKeysChanged?.();
  };

  return (
    <section
      className={`w-full bg-paper border-2 border-ink/25 rounded-xl text-left shadow-sm ${
        compact ? 'p-4' : 'p-5'
      }`}
      aria-label="Manual API keys for deployed app"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
          <h2 className="text-[18px] font-semibold text-ink tracking-tight">
            {language === 'mr'
              ? 'एपीआई की (मॅन्युअल)'
              : language === 'hi'
              ? 'एपीआई की (मैन्युअल)'
              : 'Manual API Keys'}
          </h2>
        </div>

        {hasSavedAny && (
          <span
            className={`text-xs font-bold px-2 py-1 border rounded shrink-0 ${
              hasSavedBoth
                ? 'bg-forest text-white border-forest'
                : 'bg-demo text-ink border-ink/30'
            }`}
          >
            {hasSavedBoth ? '2/2 saved' : '1/2 saved'}
          </span>
        )}
      </div>

      <p className="mt-2.5 text-sm text-ink-muted leading-snug">
        {language === 'mr'
          ? 'होस्ट केलेले अ‍ॅप चालवण्यासाठी तुमच्या Vision आणि Voice API की टाका.'
          : language === 'hi'
          ? 'होस्ट किए गए ऐप को चलाने के लिए अपनी Vision और Voice API key दर्ज करें।'
          : 'Enter your Vision and Voice API keys to run Nayan in this hosted version.'}
      </p>

      <form onSubmit={handleSave} className="mt-3 space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="manual-gemini-key"
              className="text-sm font-semibold text-ink"
            >
              Vision API Key
            </label>
            {savedGemini && (
              <span className="text-xs text-forest font-bold">
                Saved ({savedGemini.length} chars)
              </span>
            )}
          </div>
          <div className="relative flex items-center">
            <input
              id="manual-gemini-key"
              type={showGemini ? 'text' : 'password'}
              value={geminiInput}
              onChange={(e) => {
                setGeminiInput(e.target.value);
                setStatusMessage(null);
              }}
              placeholder="Enter Vision API key"
              autoComplete="off"
              spellCheck={false}
              className="w-full min-h-[48px] text-[18px] pl-3 pr-12 py-2 bg-paper-2 border border-line rounded-lg text-ink focus:outline-none focus:border-brand focus:bg-paper placeholder:text-ink-muted focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowGemini((prev) => !prev);
              }}
              className="absolute right-1 min-h-[48px] min-w-[48px] inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label={showGemini ? 'Hide Vision API key' : 'Show Vision API key'}
            >
              {showGemini ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="manual-gnani-key"
              className="text-sm font-semibold text-ink"
            >
              Voice API Key
            </label>
            {savedGnani && (
              <span className="text-xs text-forest font-bold">
                Saved ({savedGnani.length} chars)
              </span>
            )}
          </div>
          <div className="relative flex items-center">
            <input
              id="manual-gnani-key"
              type={showGnani ? 'text' : 'password'}
              value={gnaniInput}
              onChange={(e) => {
                setGnaniInput(e.target.value);
                setStatusMessage(null);
              }}
              placeholder="Enter Voice API key"
              autoComplete="off"
              spellCheck={false}
              className="w-full min-h-[48px] text-[18px] pl-3 pr-12 py-2 bg-paper-2 border border-line rounded-lg text-ink focus:outline-none focus:border-brand focus:bg-paper placeholder:text-ink-muted focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowGnani((prev) => !prev);
              }}
              className="absolute right-1 min-h-[48px] min-w-[48px] inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label={showGnani ? 'Hide Voice API key' : 'Show Voice API key'}
            >
              {showGnani ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-brand hover:bg-brand-hover active:scale-[0.99] text-white text-base font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>
              {isDirty
                ? language === 'mr'
                  ? 'की जतन करा'
                  : language === 'hi'
                  ? 'की सहेजें'
                  : 'Save keys'
                : language === 'mr'
                ? 'की जतन करा'
                : language === 'hi'
                ? 'की अपडेट करें'
                : 'Save keys'}
            </span>
          </button>

          {(hasSavedAny || geminiInput || gnaniInput) && (
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[48px] inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-paper-2 hover:bg-lavender border border-line text-ink text-base font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label="Clear saved API keys"
            >
              <Trash2 className="w-4 h-4 text-ink" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <p
            role="status"
            className="text-sm font-semibold text-forest bg-paper-2 border-2 border-forest rounded-lg px-3 py-2"
          >
            {statusMessage}
          </p>
        )}
      </form>
    </section>
  );
};
