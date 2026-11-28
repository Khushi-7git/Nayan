/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';
import {
  type FrameQualityAssessment,
  getGuidancePrompt,
  mapReframeHintToReason,
  scoreFrameQuality,
} from './quality';

export const SAMPLE_INTERVAL_MS = 300;
export const STABLE_OK_DURATION_MS = 600;
export const MIN_PROMPT_INTERVAL_MS = 3000;
export const MAX_GUIDANCE_PROMPTS = 3;
export const MAX_GUIDANCE_DURATION_MS = 12000;

export type GuidedCaptureStopReason =
  | 'simulated_skip'
  | 'ok_stable'
  | 'max_prompts'
  | 'timeout'
  | 'cancelled';

export interface GuidedCaptureDeps {
  lang: LanguageCode;
  isSimulated: boolean;
  sampleAssessment: () => FrameQualityAssessment | null;
  captureStillFrame: () => string | null;
  speakGuidance: (text: string) => Promise<void>;
  isCancelled: () => boolean;
  initialReframeHint?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface GuidedCaptureResult {
  cancelled: boolean;
  imageBase64: string | null;
  lowConfidenceCapture: boolean;
  reason: GuidedCaptureStopReason;
  promptCount: number;
  lastAssessment: FrameQualityAssessment | null;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Samples frame quality ~every 300 ms during a Read flow.
 * Auto-captures when frames stay "ok" for ~600 ms; otherwise speaks at most one
 * short correction every 3 s and stops after 3 prompts or ~12 s, returning the
 * best frame flagged low-confidence. Skips completely for simulated/fallback streams.
 */
export async function guidedCapture(deps: GuidedCaptureDeps): Promise<GuidedCaptureResult> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;

  if (deps.isCancelled()) {
    return {
      cancelled: true,
      imageBase64: null,
      lowConfidenceCapture: false,
      reason: 'cancelled',
      promptCount: 0,
      lastAssessment: null,
    };
  }

  // Skip local quality checks on simulated/fallback streams
  if (deps.isSimulated) {
    return {
      cancelled: false,
      imageBase64: deps.captureStillFrame(),
      lowConfidenceCapture: false,
      reason: 'simulated_skip',
      promptCount: 0,
      lastAssessment: null,
    };
  }

  const startedAt = now();
  let promptCount = 0;
  let lastPromptAt: number | null = null;
  let okSinceMs: number | null = null;
  let lastAssessment: FrameQualityAssessment | null = null;
  let bestScore = -Infinity;
  let bestCandidateStill: string | null = null;

  // If the server explicitly asked to reframe, issue that targeted correction first
  if (deps.initialReframeHint) {
    const initialReason = mapReframeHintToReason(deps.initialReframeHint);
    const initialText = getGuidancePrompt(initialReason, deps.lang);
    promptCount = 1;
    lastPromptAt = now();
    await deps.speakGuidance(initialText);
    if (deps.isCancelled()) {
      return {
        cancelled: true,
        imageBase64: null,
        lowConfidenceCapture: false,
        reason: 'cancelled',
        promptCount,
        lastAssessment: null,
      };
    }
    await sleep(SAMPLE_INTERVAL_MS);
    if (deps.isCancelled()) {
      return {
        cancelled: true,
        imageBase64: null,
        lowConfidenceCapture: false,
        reason: 'cancelled',
        promptCount,
        lastAssessment: null,
      };
    }
  }

  while (true) {
    if (deps.isCancelled()) {
      return {
        cancelled: true,
        imageBase64: null,
        lowConfidenceCapture: false,
        reason: 'cancelled',
        promptCount,
        lastAssessment,
      };
    }

    const t = now();
    const assessment = deps.sampleAssessment();
    if (!assessment) {
      return {
        cancelled: false,
        imageBase64: bestCandidateStill || deps.captureStillFrame(),
        lowConfidenceCapture: bestCandidateStill !== null,
        reason: 'simulated_skip',
        promptCount,
        lastAssessment,
      };
    }

    lastAssessment = assessment;
    const score = scoreFrameQuality(assessment);
    if (bestCandidateStill === null || score > bestScore + 25) {
      const candidate = deps.captureStillFrame();
      if (candidate) {
        bestScore = score;
        bestCandidateStill = candidate;
      }
    }

    if (assessment.verdict === 'ok') {
      if (okSinceMs === null) {
        okSinceMs = t;
      }
      if (t - okSinceMs >= STABLE_OK_DURATION_MS) {
        const finalStill = deps.captureStillFrame() || bestCandidateStill;
        return {
          cancelled: false,
          imageBase64: finalStill,
          lowConfidenceCapture: false,
          reason: 'ok_stable',
          promptCount,
          lastAssessment,
        };
      }
    } else {
      okSinceMs = null;

      if (t - startedAt >= MAX_GUIDANCE_DURATION_MS) {
        return {
          cancelled: false,
          imageBase64: bestCandidateStill || deps.captureStillFrame(),
          lowConfidenceCapture: true,
          reason: 'timeout',
          promptCount,
          lastAssessment,
        };
      }

      const cooldownElapsed =
        lastPromptAt === null || t - lastPromptAt >= MIN_PROMPT_INTERVAL_MS;

      if (cooldownElapsed) {
        if (promptCount >= MAX_GUIDANCE_PROMPTS) {
          return {
            cancelled: false,
            imageBase64: bestCandidateStill || deps.captureStillFrame(),
            lowConfidenceCapture: true,
            reason: 'max_prompts',
            promptCount,
            lastAssessment,
          };
        }

        const promptText = getGuidancePrompt(assessment.verdict, deps.lang);
        promptCount++;
        lastPromptAt = t;
        await deps.speakGuidance(promptText);

        if (deps.isCancelled()) {
          return {
            cancelled: true,
            imageBase64: null,
            lowConfidenceCapture: false,
            reason: 'cancelled',
            promptCount,
            lastAssessment,
          };
        }
      }
    }

    const afterTick = now();
    if (afterTick - startedAt >= MAX_GUIDANCE_DURATION_MS) {
      return {
        cancelled: false,
        imageBase64: bestCandidateStill || deps.captureStillFrame(),
        lowConfidenceCapture: true,
        reason: 'timeout',
        promptCount,
        lastAssessment,
      };
    }

    await sleep(SAMPLE_INTERVAL_MS);
  }
}
