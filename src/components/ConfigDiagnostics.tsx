/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import {
  formatKeyDiagnostic,
  KeyBadgeTone,
  RuntimeConfigResponse,
} from '../services/configDiagnostics';

interface ConfigDiagnosticsProps {
  compact?: boolean;
  manualGeminiSet?: boolean;
  manualGnaniSet?: boolean;
  onConfigLoaded?: (config: RuntimeConfigResponse) => void;
}

function StatusIcon({ tone }: { tone: KeyBadgeTone }) {
  if (tone === 'ok') {
    return <CheckCircle2 className="w-4 h-4 text-forest shrink-0" aria-hidden="true" />;
  }
  if (tone === 'warn') {
    return <AlertTriangle className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />;
  }
  return <XCircle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />;
}

function badgeClasses(tone: KeyBadgeTone): string {
  if (tone === 'ok') {
    return 'bg-forest text-white border-forest';
  }
  if (tone === 'warn') {
    return 'bg-demo text-ink border-ink/30';
  }
  return 'bg-danger text-white border-danger';
}

export const ConfigDiagnostics: React.FC<ConfigDiagnosticsProps> = ({
  compact = false,
  manualGeminiSet = false,
  manualGnaniSet = false,
  onConfigLoaded,
}) => {
  const [config, setConfig] = useState<RuntimeConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const onConfigLoadedRef = useRef(onConfigLoaded);
  onConfigLoadedRef.current = onConfigLoaded;

  const checkConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/config', { cache: 'no-store' });
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          `/api/config returned ${response.status}${text ? `: ${text.slice(0, 80)}` : ''}`
        );
      }
      if (!contentType.includes('application/json')) {
        throw new Error(`/api/config returned ${contentType || 'non-JSON'} (check API rewrite)`);
      }
      const data = (await response.json()) as RuntimeConfigResponse;
      setConfig(data);
      onConfigLoadedRef.current?.(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to reach /api/config');
      setConfig(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkConfig();
  }, [checkConfig]);

  const geminiSummary = manualGeminiSet
    ? {
        label: 'Manual key',
        tone: 'ok' as KeyBadgeTone,
        detail: 'Using manually entered Vision API key',
      }
    : config
    ? formatKeyDiagnostic(config.gemini, config.hasGeminiKey)
    : null;
  const gnaniSummary = manualGnaniSet
    ? {
        label: 'Manual key',
        tone: 'ok' as KeyBadgeTone,
        detail: 'Using manually entered Voice API key',
      }
    : config
    ? formatKeyDiagnostic(config.gnani, config.hasGnaniKey)
    : null;

  return (
    <section
      className={`w-full bg-paper border-2 border-ink/25 rounded-xl text-left shadow-sm ${
        compact ? 'p-4' : 'p-5'
      }`}
      aria-label="Runtime API key diagnostics"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-line">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[18px] font-semibold text-ink tracking-tight">
            API Diagnostics
          </h2>
          {config?.runtime && (
            <span className="text-xs uppercase tracking-wider px-2 py-0.5 bg-paper-2 border border-line rounded text-ink-muted">
              {config.runtime}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            checkConfig();
          }}
          disabled={loading}
          className="min-h-[48px] inline-flex items-center gap-1.5 text-sm font-semibold text-ink bg-paper-2 hover:bg-lavender border border-line rounded-lg px-3.5 py-2 cursor-pointer disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          aria-label="Refresh API status"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{loading ? 'Checking' : 'Refresh'}</span>
        </button>
      </div>

      {error ? (
        <div className="mt-3 flex items-start gap-2 text-base text-danger bg-paper-2 border-2 border-danger rounded-lg p-3">
          <XCircle className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
          <span className="break-words">{error}</span>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {/* Vision API status row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {geminiSummary ? (
                <StatusIcon tone={geminiSummary.tone} />
              ) : (
                <span className="w-4 h-4 rounded bg-paper-2 animate-pulse shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-[18px] font-semibold text-ink leading-tight">Vision API</p>
                <p className="text-sm text-ink-muted truncate">
                  {geminiSummary ? geminiSummary.detail : 'Checking /api/config...'}
                </p>
              </div>
            </div>
            {geminiSummary && (
              <span
                className={`text-xs font-bold px-2 py-1 border rounded shrink-0 ${badgeClasses(
                  geminiSummary.tone
                )}`}
              >
                {geminiSummary.label}
              </span>
            )}
          </div>

          {/* Voice API status row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {gnaniSummary ? (
                <StatusIcon tone={gnaniSummary.tone} />
              ) : (
                <span className="w-4 h-4 rounded bg-paper-2 animate-pulse shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-[18px] font-semibold text-ink leading-tight">Voice API</p>
                <p className="text-sm text-ink-muted truncate">
                  {gnaniSummary ? gnaniSummary.detail : 'Checking /api/config...'}
                </p>
              </div>
            </div>
            {gnaniSummary && (
              <span
                className={`text-xs font-bold px-2 py-1 border rounded shrink-0 ${badgeClasses(
                  gnaniSummary.tone
                )}`}
              >
                {gnaniSummary.label}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
