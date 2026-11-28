/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface HealthKeyStatus {
  loaded: boolean;
  gemini: boolean;
  gnani: boolean;
  demoMode: boolean;
}

export const INITIAL_KEY_STATUS: HealthKeyStatus = {
  loaded: false,
  gemini: false,
  gnani: false,
  demoMode: true,
};

export interface EffectiveKeyAvailability {
  hasGemini: boolean;
  hasGnani: boolean;
  isKeylessBannerVisible: boolean;
}

/**
 * Parses GET /api/health response into normalized KeyStatus.
 * Falls back safely to keyless demo mode if payload is malformed.
 */
export function parseHealthResponse(payload: unknown): HealthKeyStatus {
  if (!payload || typeof payload !== 'object') {
    return {
      loaded: true,
      gemini: false,
      gnani: false,
      demoMode: true,
    };
  }
  const obj = payload as Record<string, unknown>;
  const gemini = obj.hasGeminiKey === true;
  const gnani = obj.hasGnaniKey === true;
  const demoMode = typeof obj.demoMode === 'boolean' ? obj.demoMode : !gemini || !gnani;
  return {
    loaded: true,
    gemini,
    gnani,
    demoMode,
  };
}

/**
 * Combines server /api/health status with optional browser-stored manual keys.
 */
export function computeEffectiveKeyStatus(
  keyStatus: HealthKeyStatus,
  manualGeminiSet: boolean,
  manualGnaniSet: boolean
): EffectiveKeyAvailability {
  const hasGemini = keyStatus.gemini || manualGeminiSet;
  const hasGnani = keyStatus.gnani || manualGnaniSet;
  return {
    hasGemini,
    hasGnani,
    isKeylessBannerVisible: keyStatus.loaded && (!hasGemini || !hasGnani),
  };
}
