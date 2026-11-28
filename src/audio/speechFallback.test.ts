import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioPlayerService } from './player';
import {
  getTargetBcp47Lang,
  selectVoiceForLanguage,
  shouldUseSpeechSynthesisFallback,
  type SpeechDriver,
  type SpeechSynthesisVoiceLike,
  type SpeechUtteranceLike,
} from './speechFallback';
import { GnaniError, gnaniQueue } from '../services/gnani';

function createMockSpeechDriver(
  voices: SpeechSynthesisVoiceLike[],
  options: { autoCompleteMs?: number } = {}
): {
  driver: SpeechDriver;
  spoken: SpeechUtteranceLike[];
  getCancelCount: () => number;
} {
  const spoken: SpeechUtteranceLike[] = [];
  let cancelCount = 0;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  let activeUtterance: SpeechUtteranceLike | null = null;

  const driver: SpeechDriver = {
    synth: {
      getVoices: () => voices,
      speak: (utterance) => {
        spoken.push(utterance);
        activeUtterance = utterance;
        queueMicrotask(() => {
          utterance.onstart?.();
        });
        if (typeof options.autoCompleteMs === 'number') {
          activeTimer = setTimeout(() => {
            if (activeUtterance === utterance) {
              activeUtterance = null;
              utterance.onend?.();
            }
          }, options.autoCompleteMs);
        }
      },
      cancel: () => {
        cancelCount++;
        if (activeTimer) {
          clearTimeout(activeTimer);
          activeTimer = null;
        }
        const prev = activeUtterance;
        activeUtterance = null;
        if (prev) {
          prev.onerror?.({ error: 'canceled' });
        }
      },
    },
    createUtterance: (text: string) => ({
      text,
      lang: '',
      rate: 1,
      voice: null,
      onstart: null,
      onend: null,
      onerror: null,
    }),
  };

  return {
    driver,
    spoken,
    getCancelCount: () => cancelCount,
  };
}

test('shouldUseSpeechSynthesisFallback selects fallback when Gnani missing, 401/402/403, or repeated failure', () => {
  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: false,
      hasSpeechSynthesis: true,
    }),
    true
  );

  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: true,
      error: new GnaniError(401, 'Missing GNANI_API_KEY'),
      hasSpeechSynthesis: true,
    }),
    true
  );

  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: true,
      error: new GnaniError(403, 'Forbidden'),
      hasSpeechSynthesis: true,
    }),
    true
  );

  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: true,
      error: new GnaniError(502, 'Upstream unavailable'),
      hasSpeechSynthesis: true,
    }),
    true
  );

  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: false,
      hasSpeechSynthesis: false,
    }),
    false
  );

  assert.equal(
    shouldUseSpeechSynthesisFallback({
      gnaniAvailable: true,
      error: new GnaniError(401, 'Missing key'),
      hasSpeechSynthesis: true,
      isCancelled: true,
    }),
    false
  );
});

test('selectVoiceForLanguage picks locked language voices (en-IN, hi-IN, mr-IN) with graceful fallback', () => {
  assert.equal(getTargetBcp47Lang('en'), 'en-IN');
  assert.equal(getTargetBcp47Lang('hi'), 'hi-IN');
  assert.equal(getTargetBcp47Lang('mr'), 'mr-IN');

  const voices: SpeechSynthesisVoiceLike[] = [
    { name: 'US English', lang: 'en-US', default: true },
    { name: 'Indian English', lang: 'en-IN' },
    { name: 'Hindi India', lang: 'hi_IN' },
    { name: 'Marathi India', lang: 'mr-IN' },
  ];

  assert.equal(selectVoiceForLanguage(voices, 'en')?.name, 'Indian English');
  assert.equal(selectVoiceForLanguage(voices, 'hi')?.name, 'Hindi India');
  assert.equal(selectVoiceForLanguage(voices, 'mr')?.name, 'Marathi India');

  // Graceful fallback when Marathi is missing -> falls back to Hindi -> default
  const withoutMarathi = voices.filter((v) => v.lang !== 'mr-IN');
  assert.equal(selectVoiceForLanguage(withoutMarathi, 'mr')?.name, 'Hindi India');

  // Graceful fallback to default / first available voice when none match
  const onlyFrench: SpeechSynthesisVoiceLike[] = [
    { name: 'French', lang: 'fr-FR' },
    { name: 'Default Voice', lang: 'de-DE', default: true },
  ];
  assert.equal(selectVoiceForLanguage(onlyFrench, 'hi')?.name, 'Default Voice');
  assert.equal(selectVoiceForLanguage([], 'en'), null);
});

test('AudioPlayerService uses speechSynthesis fallback when Gnani is unavailable, shows captions, and toggles echo-gating', async () => {
  const events: string[] = [];
  const preparedCaptions: string[] = [];
  const speakingChanges: boolean[] = [];

  const mock = createMockSpeechDriver(
    [
      { name: 'Hindi Voice', lang: 'hi-IN' },
      { name: 'English Voice', lang: 'en-IN' },
    ],
    { autoCompleteMs: 15 }
  );

  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response(null, { status: 401 });
  }) as typeof fetch;

  try {
    const player = new AudioPlayerService(
      {
        onTextPrepared: (text) => preparedCaptions.push(text),
        onSpeakingActiveChange: (active) => speakingChanges.push(active),
        onStartSpeaking: (text) => events.push(`start:${text}`),
        onFinishedSpeaking: () => events.push('finished'),
      },
      {
        gnaniAvailable: false,
        speechDriver: mock.driver,
        speechStartGraceMs: 500,
      }
    );

    const ok = await player.speak('मेरे सामने दो कदम आगे कुर्सी है।', {
      lang: 'hi',
      requestToken: 1,
    });

    assert.equal(ok, true);
    assert.equal(fetchCalled, false);
    assert.equal(preparedCaptions.length, 1);
    assert.equal(mock.spoken.length, 1);
    assert.equal(mock.spoken[0].lang, 'hi-IN');
    assert.equal(mock.spoken[0].voice?.name, 'Hindi Voice');
    assert.deepEqual(speakingChanges, [true, false]);
    assert.equal(events.length, 2);
    assert.equal(events[1], 'finished');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AudioPlayerService falls back on Gnani 401 and cancels speechSynthesis on barge-in', async () => {
  const speakingChanges: boolean[] = [];
  const errors: string[] = [];
  let finishedCount = 0;

  // Never auto-completes so we can test barge-in stopAll() cancellation
  const mock = createMockSpeechDriver([{ name: 'Marathi Voice', lang: 'mr-IN' }]);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(JSON.stringify({ error: 'Missing GNANI_API_KEY on server' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const player = new AudioPlayerService(
      {
        onSpeakingActiveChange: (active) => speakingChanges.push(active),
        onTtsError: (msg) => errors.push(msg),
        onFinishedSpeaking: () => {
          finishedCount++;
        },
      },
      {
        gnaniAvailable: true,
        speechDriver: mock.driver,
        speechStartGraceMs: 500,
      }
    );

    const speakPromise = player.speak('समोर पायऱ्या आहेत.', {
      lang: 'mr',
      requestToken: 2,
    });

    // Wait briefly for fetch 401 -> speechSynthesis.speak()
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(mock.spoken.length, 1);
    assert.equal(mock.spoken[0].lang, 'mr-IN');
    assert.equal(speakingChanges[0], true);

    // Barge-in cancellation via stopAll()
    player.stopAll();
    const ok = await speakPromise;

    assert.equal(ok, false);
    assert.ok(mock.getCancelCount() >= 2); // once before speak, once on stopAll barge-in
    assert.equal(speakingChanges[speakingChanges.length - 1], false);
    assert.equal(finishedCount, 0);
    assert.deepEqual(errors, []);
  } finally {
    gnaniQueue.clearPending();
    globalThis.fetch = originalFetch;
  }
});
