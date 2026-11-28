export interface ApiKeyStatus {
  configured: boolean;
  present: boolean;
  length: number;
  formatValid: boolean;
  isPlaceholder: boolean;
  hasSurroundingQuotesOrWhitespace: boolean;
  envSource: string | null;
}

export interface RuntimeConfigStatus {
  hasGeminiKey: boolean;
  hasGnaniKey: boolean;
  runtime: string;
  gemini: ApiKeyStatus;
  gnani: ApiKeyStatus;
}

export interface HealthStatus {
  status: 'ok';
  hasGeminiKey: boolean;
  hasGnaniKey: boolean;
  demoMode: boolean;
}

export function isPlaceholderKey(value: string): boolean {
  if (!value) return false;
  return (
    /^(your|my|enter|replace|sample|placeholder|changeme|dummy)[_-]?/i.test(value) ||
    /_(api_)?key$/i.test(value)
  );
}

function cleanEnvValue(raw: string): string {
  const trimmed = raw.trim();
  const unquoted = trimmed.replace(/^(['"])(.*)\1$/, '$2');
  return unquoted.trim();
}

export function resolveEnvKey(
  candidates: ReadonlyArray<readonly [string, string | undefined]>
): { value: string; raw: string; source: string | null } {
  for (const [name, rawVal] of candidates) {
    if (typeof rawVal === 'string' && cleanEnvValue(rawVal).length > 0) {
      return {
        value: cleanEnvValue(rawVal),
        raw: rawVal,
        source: name,
      };
    }
  }
  return { value: '', raw: '', source: null };
}

export function resolveRequestKey(
  headerValue: string | string[] | undefined,
  envFallback: string
): { value: string; source: 'manual-header' | 'server-env' | 'none' } {
  const rawHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const cleanedHeader = typeof rawHeader === 'string' ? cleanEnvValue(rawHeader) : '';
  if (cleanedHeader.length > 0 && !isPlaceholderKey(cleanedHeader)) {
    return { value: cleanedHeader, source: 'manual-header' };
  }
  const cleanedEnv = cleanEnvValue(envFallback || '');
  if (cleanedEnv.length > 0 && !isPlaceholderKey(cleanedEnv)) {
    return { value: cleanedEnv, source: 'server-env' };
  }
  return { value: '', source: 'none' };
}

export function inspectApiKey(
  candidates: ReadonlyArray<readonly [string, string | undefined]>,
  kind: 'gemini' | 'gnani'
): ApiKeyStatus {
  const { value, raw, source } = resolveEnvKey(candidates);
  const present = value.length > 0;
  const isPlaceholder = present && isPlaceholderKey(value);
  const hasInternalWhitespace = /\s/.test(value);
  const hasSurroundingQuotesOrWhitespace = present && raw !== value;

  const formatValid =
    present &&
    !isPlaceholder &&
    !hasInternalWhitespace &&
    (kind === 'gemini'
      ? /^[A-Za-z0-9._-]{20,}$/.test(value)
      : value.length >= 16);

  return {
    configured: present && !isPlaceholder,
    present,
    length: value.length,
    formatValid,
    isPlaceholder,
    hasSurroundingQuotesOrWhitespace,
    envSource: source,
  };
}

export function buildConfigStatus(env: Record<string, string | undefined>): RuntimeConfigStatus {
  const gemini = inspectApiKey(
    [
      ['GEMINI_API_KEY', env.GEMINI_API_KEY],
      ['VITE_GEMINI_API_KEY', env.VITE_GEMINI_API_KEY],
    ],
    'gemini'
  );

  const gnani = inspectApiKey(
    [
      ['GNANI_API_KEY', env.GNANI_API_KEY],
      ['VITE_GNANI_API_KEY', env.VITE_GNANI_API_KEY],
      ['GNANI_KEY', env.GNANI_KEY],
    ],
    'gnani'
  );

  return {
    hasGeminiKey: gemini.configured,
    hasGnaniKey: gnani.configured,
    runtime: env.VERCEL ? 'vercel' : 'node',
    gemini,
    gnani,
  };
}

/**
 * Returns non-secret health and keyless-boot status for GET /api/health.
 */
export function buildHealthStatus(env: Record<string, string | undefined>): HealthStatus {
  const status = buildConfigStatus(env);
  return {
    status: 'ok',
    hasGeminiKey: status.hasGeminiKey,
    hasGnaniKey: status.hasGnaniKey,
    demoMode: !status.hasGeminiKey || !status.hasGnaniKey,
  };
}
