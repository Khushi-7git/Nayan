/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';

export const QUALITY_SAMPLE_WIDTH = 96;
export const QUALITY_SAMPLE_HEIGHT = 72;

// Named quality assessment thresholds (tuned for 96x72 Rec.601 8-bit grayscale)
export const DARK_BRIGHTNESS_THRESHOLD = 42;
export const BRIGHT_BRIGHTNESS_THRESHOLD = 225;
export const SHARPNESS_THRESHOLD = 45;

export type FrameQualityVerdict = 'ok' | 'blurry' | 'too_dark' | 'too_bright';

export interface FrameQualityAssessment {
  sharpness: number;
  brightness: number;
  verdict: FrameQualityVerdict;
}

/**
 * Pure on-device frame quality check over a small downscaled grayscale buffer (~96x72).
 * Computes mean luminance (0..255) and discrete 4-neighbor Laplacian variance.
 * Never allocates persistent state or retains image content.
 */
export function assessFrame(
  grayscalePixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): FrameQualityAssessment {
  if (
    !grayscalePixels ||
    width < 3 ||
    height < 3 ||
    grayscalePixels.length < width * height
  ) {
    return {
      sharpness: 0,
      brightness: 0,
      verdict: 'too_dark',
    };
  }

  const totalPixels = width * height;
  let sumLuminance = 0;
  for (let i = 0; i < totalPixels; i++) {
    sumLuminance += grayscalePixels[i];
  }
  const brightness = sumLuminance / totalPixels;

  // Discrete 3x3 4-neighbor Laplacian: L(x,y) = up + down + left + right - 4*center
  const interiorCount = (width - 2) * (height - 2);
  let sumLap = 0;
  let sumLapSq = 0;

  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOffset + x;
      const lap =
        grayscalePixels[idx - width] +
        grayscalePixels[idx + width] +
        grayscalePixels[idx - 1] +
        grayscalePixels[idx + 1] -
        4 * grayscalePixels[idx];
      sumLap += lap;
      sumLapSq += lap * lap;
    }
  }

  const meanLap = sumLap / interiorCount;
  const sharpness = Math.max(0, sumLapSq / interiorCount - meanLap * meanLap);

  let verdict: FrameQualityVerdict = 'ok';
  if (brightness < DARK_BRIGHTNESS_THRESHOLD) {
    verdict = 'too_dark';
  } else if (brightness > BRIGHT_BRIGHTNESS_THRESHOLD) {
    verdict = 'too_bright';
  } else if (sharpness < SHARPNESS_THRESHOLD) {
    verdict = 'blurry';
  }

  return {
    sharpness: Math.round(sharpness * 100) / 100,
    brightness: Math.round(brightness * 100) / 100,
    verdict,
  };
}

/**
 * Scalar ranking used to compare candidate frames without retaining pixel data.
 * Prefers well-lit frames over dark/overexposed ones, then higher sharpness.
 */
export function scoreFrameQuality(assessment: FrameQualityAssessment): number {
  const lightingPenalty =
    assessment.verdict === 'too_dark' || assessment.verdict === 'too_bright' ? -10_000 : 0;
  return lightingPenalty + assessment.sharpness;
}

export type GuidanceReason =
  | FrameQualityVerdict
  | 'too_close'
  | 'too_far'
  | 'cropped'
  | 'glare'
  | 'dark';

/**
 * Maps a raw model reframe_hint or local quality verdict to a normalized GuidanceReason.
 */
export function mapReframeHintToReason(
  hint: string | undefined,
  fallbackVerdict: FrameQualityVerdict = 'blurry'
): GuidanceReason {
  const normalized = (hint || '').trim().toLowerCase();
  if (!normalized) return fallbackVerdict;
  if (normalized.includes('close')) return 'too_close';
  if (normalized.includes('far')) return 'too_far';
  if (normalized.includes('dark') || normalized.includes('dim') || normalized.includes('light')) {
    return 'too_dark';
  }
  if (normalized.includes('glare') || normalized.includes('bright') || normalized.includes('overexpos')) {
    return 'too_bright';
  }
  if (normalized.includes('crop') || normalized.includes('cut') || normalized.includes('edge')) {
    return 'cropped';
  }
  return 'blurry';
}

/**
 * Returns one short spoken correction in the locked language (en / hi / mr).
 */
export function getGuidancePrompt(reason: GuidanceReason, lang: LanguageCode): string {
  switch (reason) {
    case 'too_dark':
    case 'dark':
      if (lang === 'hi') return 'रोशनी कम है, लाइट के पास जाइए।';
      if (lang === 'mr') return 'प्रकाश कमी आहे, थोड्या उजेडात या.';
      return 'Light is low. Please move near a brighter light.';

    case 'too_bright':
    case 'glare':
      if (lang === 'hi') return 'रोशनी बहुत तेज़ है, फ़ोन थोड़ा झुकाइए।';
      if (lang === 'mr') return 'उजेड खूप जास्त आहे, फोन थोडा वाकवा.';
      return 'Too much glare. Please tilt slightly away from the light.';

    case 'too_close':
    case 'cropped':
      if (lang === 'hi') return 'थोड़ा पीछे जाइए।';
      if (lang === 'mr') return 'थोडे मागे घ्या.';
      return 'Move the phone slightly back.';

    case 'too_far':
      if (lang === 'hi') return 'थोड़ा पास लाइए।';
      if (lang === 'mr') return 'थोडे जवळ आणा.';
      return 'Move the phone slightly closer.';

    case 'blurry':
    case 'ok':
    default:
      if (lang === 'hi') return 'फ़ोन स्थिर रखिए।';
      if (lang === 'mr') return 'फोन स्थिर ठेवा.';
      return 'Hold the phone steady.';
  }
}
