/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppState } from '../state/machine';

interface OrbProps {
  state: AppState;
  rms?: number;
  orbRef?: React.RefObject<HTMLDivElement | null>;
}

export const Orb: React.FC<OrbProps> = ({ state, rms = 0, orbRef }) => {
  // Always pair visual colour with explicit text state label
  let label = 'READY';
  if (state === 'LISTENING') label = 'LISTENING';
  else if (state === 'THINKING' || state === 'TRANSCRIBING') label = 'THINKING';
  else if (state === 'SPEAKING') label = 'SPEAKING';
  else if (state === 'QUIET') label = 'QUIET';

  return (
    <div
      ref={orbRef}
      className="flex flex-col items-center justify-center select-none py-1"
      style={{ '--orb-rms': String(rms) } as React.CSSProperties}
      aria-hidden="true"
    >
      {/* 96px Orb Container */}
      <div
        className="relative flex items-center justify-center w-[96px] h-[96px]"
        style={{
          transform:
            state === 'LISTENING'
              ? 'scale(min(1.24, calc(1 + var(--orb-rms, 0) * 3.2)))'
              : 'scale(1)',
          transition: 'transform 0.1s ease-out',
        }}
      >
        {/* Outer Halo / Ring */}
        <div
          className={`absolute inset-0 rounded-full transition-all duration-300 ${
            state === 'LISTENING'
              ? 'ring-4 ring-brand ring-offset-2 ring-offset-paper bg-lavender/70 animate-orb-pulse'
              : state === 'THINKING' || state === 'TRANSCRIBING'
              ? 'bg-gradient-to-tr from-lavender via-brand/70 to-brand animate-orb-shimmer'
              : state === 'SPEAKING'
              ? 'ring-4 ring-forest ring-offset-2 ring-offset-paper bg-forest/20 animate-orb-pulse'
              : state === 'OBSERVING'
              ? 'ring-4 ring-lavender bg-lavender/65'
              : 'bg-paper-2 border-2 border-ink-muted/40'
          }`}
        />

        {/* Middle Concentric Circle */}
        <div
          className={`absolute w-[72px] h-[72px] rounded-full transition-all duration-300 ${
            state === 'LISTENING'
              ? 'bg-brand/25 border-2 border-brand'
              : state === 'THINKING' || state === 'TRANSCRIBING'
              ? 'bg-gradient-to-br from-lavender to-brand animate-orb-shimmer'
              : state === 'SPEAKING'
              ? 'bg-forest'
              : state === 'OBSERVING'
              ? 'bg-lavender border-2 border-brand/30'
              : 'bg-paper-2 border border-ink-muted/50'
          }`}
        />

        {/* Inner Core */}
        <div
          className={`relative w-[52px] h-[52px] rounded-full flex items-center justify-center transition-all duration-300 ${
            state === 'QUIET'
              ? 'bg-paper border border-ink-muted/50'
              : state === 'SPEAKING'
              ? 'bg-paper border border-forest/40'
              : 'bg-paper border border-brand/25'
          }`}
        >
          {state === 'LISTENING' ? (
            <div className="flex items-center gap-[3px] h-5">
              {[0.4, 0.9, 0.6, 1.0, 0.5].map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] bg-brand rounded-full transition-[height] duration-75"
                  style={{
                    height: `clamp(5px, calc((var(--orb-rms, 0) * 100px + 5px) * ${h}), 20px)`,
                  }}
                />
              ))}
            </div>
          ) : state === 'SPEAKING' ? (
            <div className="flex items-center gap-[3px] h-5">
              <span className="w-[3px] h-3.5 bg-forest rounded-full animate-bounce [animation-delay:-0.3s]" />
              <span className="w-[3px] h-5 bg-forest rounded-full animate-bounce [animation-delay:-0.15s]" />
              <span className="w-[3px] h-2.5 bg-forest rounded-full animate-bounce" />
            </div>
          ) : state === 'THINKING' || state === 'TRANSCRIBING' ? (
            <div className="w-4 h-4 border-2 border-brand border-t-transparent rounded-full animate-spin" />
          ) : state === 'OBSERVING' ? (
            <div className="w-3 h-3 rounded-full bg-brand" />
          ) : (
            <div className="w-2.5 h-2.5 rounded-full bg-ink-muted" />
          )}
        </div>
      </div>

      {/* Explicit uppercase state label paired with colour */}
      <span
        data-testid="orb-state-label"
        className={`mt-2 text-sm font-bold tracking-wider uppercase transition-colors duration-300 ${
          state === 'LISTENING' || state === 'THINKING' || state === 'TRANSCRIBING'
            ? 'text-brand'
            : state === 'SPEAKING'
            ? 'text-forest'
            : state === 'QUIET'
            ? 'text-ink-muted'
            : 'text-ink'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
