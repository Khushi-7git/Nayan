/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  AssistantState,
  INITIAL_STATE,
  transitionState,
  LanguageCode,
  detectTextLanguage,
} from './state/machine';
import {
  AudioCaptureService,
  hasBrowserSpeechRecognition,
  startBrowserSpeechRecognitionOnce,
} from './audio/capture';
import { AudioPlayerService } from './audio/player';
import {
  VisionTracker,
  assessVideoFrameQuality,
  captureStill,
  captureVideoThumbnail,
  encodeVideoFrameBase64,
  getFallbackFrameBase64,
  isSimulatedVideoStream,
} from './vision/frames';
import { guidedCapture } from './vision/guidedCapture';
import { acquireRearCameraStreamWithStatus } from './vision/camera';
import { VisualFrameMemory } from './vision/memory';
import { bytesToBase64 } from './audio/wav';
import { Eye, BookOpen, Send, Activity, ChevronDown, ChevronUp, Play, Upload, Mic } from 'lucide-react';
import {
  narrateScene,
  answerQuestion,
  readPrintedItem,
  GeminiError,
  ConversationTurn,
} from './services/gemini';
import {
  detectReadIntent,
  detectReadFollowUp,
  validateReadResult,
  formatReadSpeech,
  formatReadFollowUpSpeech,
  type ValidatedReadResult,
} from './services/readFlow';
import { transcribeAudio, GnaniError } from './services/gnani';
import { isEchoOfAssistantSpeech, sanitizeForTTS } from './services/sanitize';
import { Orb } from './components/Orb';
import { ConfigDiagnostics } from './components/ConfigDiagnostics';
import { ManualApiKeysBox } from './components/ManualApiKeysBox';
import {
  getBrowserDeployedFlag,
  getStoredGeminiKey,
  getStoredGnaniKey,
} from './services/manualKeys';
import {
  INITIAL_KEY_STATUS,
  computeEffectiveKeyStatus,
  parseHealthResponse,
  type HealthKeyStatus,
} from './services/keyStatus';
import {
  DEMO_BADGE_COPY,
  DEMO_UNMATCHED_HINT,
  DEMO_WELCOME_COPY,
  isDemoModeEnabled,
  loadDemoManifest,
  matchDemoSampleByQuestion,
  parseDemoQueryFlag,
  runDemoSamplePipeline,
  type DemoSampleItem,
} from './demo/demoMode';
import {
  getCameraFallbackNotice,
  getGeminiFallbackNotice,
  getMicFallbackNotice,
  getOfflineNotice,
  getSuggestedQuestions,
  validateClientImageFile,
  type CameraUnavailableReason,
  type MicUnavailableReason,
} from './services/resilience';

const GREETING_EN =
  "Hi, I'm Nayan. Ask me anything anytime, and keep using your cane carefully.";
const GREETING_HI =
  'नमस्ते, मैं नयन हूँ। कभी भी कुछ भी पूछें, और अपनी छड़ी ध्यान से इस्तेमाल करें।';
const GREETING_MR =
  'नमस्कार, मी नयन आहे. कधीही काहीही विचारा, आणि तुमची काठी काळजीपूर्वक वापरा.';

const LANGUAGE_OPTIONS: { code: LanguageCode; shortLabel: string; name: string }[] = [
  { code: 'en', shortLabel: 'EN', name: 'English' },
  { code: 'hi', shortLabel: 'हिं', name: 'Hindi' },
  { code: 'mr', shortLabel: 'म', name: 'Marathi' },
];

function pickLang<T>(lang: LanguageCode, values: { en: T; hi: T; mr: T }): T {
  return values[lang] ?? values.en;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  return bytesToBase64(new Uint8Array(arrayBuffer));
}

export default function App() {
  const [assistant, setAssistant] = useState<AssistantState>(INITIAL_STATE);
  const [hasStarted, setHasStarted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');

  const [customQuestion, setCustomQuestion] = useState('');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [serverRuntime, setServerRuntime] = useState<string | undefined>(undefined);
  const [keysRevision, setKeysRevision] = useState(0);
  const [keyStatus, setKeyStatus] = useState<HealthKeyStatus>(INITIAL_KEY_STATUS);
  const [showManualKeys, setShowManualKeys] = useState(false);

  // Demo Mode & Fallback Resilience States
  const [userSelectedDemo, setUserSelectedDemo] = useState<boolean>(() =>
    typeof window !== 'undefined' ? parseDemoQueryFlag(window.location.search) : false
  );
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [demoSamples, setDemoSamples] = useState<DemoSampleItem[]>([]);
  const [activeDemoSample, setActiveDemoSample] = useState<DemoSampleItem | null>(null);
  const [cameraUnavailableReason, setCameraUnavailableReason] =
    useState<CameraUnavailableReason | null>(null);
  const [micUnavailableReason, setMicUnavailableReason] = useState<MicUnavailableReason | null>(
    null
  );
  const [uploadedPhoto, setUploadedPhoto] = useState<{
    previewUrl: string;
    base64: string;
    fileName: string;
  } | null>(null);
  const [offerDemoMode, setOfferDemoMode] = useState(false);
  const [activeKeylessBanner, setActiveKeylessBanner] = useState(false);
  const [hasRealCamera, setHasRealCamera] = useState(false);
  const [readBannerTone, setReadBannerTone] = useState<'valid' | 'expired' | null>(null);

  const isDeployed = getBrowserDeployedFlag(serverRuntime);
  const manualGeminiSet = isDeployed && Boolean(getStoredGeminiKey());
  const manualGnaniSet = isDeployed && Boolean(getStoredGnaniKey());
  // Reference keysRevision so UI refreshes immediately when keys are saved or cleared
  void keysRevision;

  const effectiveKeys = computeEffectiveKeyStatus(
    keyStatus,
    manualGeminiSet,
    manualGnaniSet
  );
  const effectiveKeysRef = useRef(effectiveKeys);
  effectiveKeysRef.current = effectiveKeys;
  const healthCheckPromiseRef = useRef<Promise<void> | null>(null);

  const demoStatus = isDemoModeEnabled({
    search: typeof window !== 'undefined' ? window.location.search : '',
    keyStatusLoaded: keyStatus.loaded,
    hasGeminiKey: effectiveKeys.hasGemini,
    isOffline,
    userSelectedDemo,
  });
  const isDemoMode = demoStatus.enabled;
  const isDemoModeRef = useRef(isDemoMode);
  isDemoModeRef.current = isDemoMode;
  const demoSamplesRef = useRef<DemoSampleItem[]>(demoSamples);
  demoSamplesRef.current = demoSamples;
  const activeDemoSampleRef = useRef<DemoSampleItem | null>(activeDemoSample);
  activeDemoSampleRef.current = activeDemoSample;
  const browserSpeechRecStopRef = useRef<(() => void) | null>(null);
  const photoUploadInputRef = useRef<HTMLInputElement | null>(null);

  // References to long-lived services and objects
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const orbRef = useRef<HTMLDivElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCaptureRef = useRef<AudioCaptureService | null>(null);
  const audioPlayerRef = useRef<AudioPlayerService | null>(null);
  const visionTrackerRef = useRef<VisionTracker>(new VisionTracker());
  const frameMemoryRef = useRef<VisualFrameMemory>(new VisualFrameMemory());
  const wakeLockRef = useRef<any>(null);

  // AbortController for in-flight Gemini requests
  const geminiAbortRef = useRef<AbortController | null>(null);
  // Backoff timestamp when proactive scene narration encounters 429 quota/rate limits
  const sceneRateLimitUntilRef = useRef<number>(0);
  // Conversation history for context (last 6 turns, shared across scene & Q&A)
  const conversationHistoryRef = useRef<ConversationTurn[]>([]);
  // Last structured Read result in memory for capture-free follow-ups
  const lastReadResultRef = useRef<ValidatedReadResult | null>(null);
  // Cached valid camera frame and pre-captured question snapshot from speech onset
  const lastValidFrameBase64Ref = useRef<string>('');
  const preCapturedFrameRef = useRef<{ base64: string; thumb: Uint8Array | null } | null>(null);

  // Ref to always access latest assistant state inside callbacks
  const assistantRef = useRef<AssistantState>(assistant);
  assistantRef.current = assistant;

  // Track double tap & startup guards
  const lastTapTimeRef = useRef<number>(0);
  const isStartingRef = useRef<boolean>(false);
  const autostartAttemptedRef = useRef<boolean>(false);
  const lastSpokenAtRef = useRef<number>(0);
  const lastSpokenPhraseRef = useRef<string>('');

  // Audio capture & playback use server-side /api/* proxy endpoints with environment keys

  // Initialize AudioPlayer
  useEffect(() => {
    const player = new AudioPlayerService({
      onSpeakingActiveChange: (active) => {
        audioCaptureRef.current?.setAssistantSpeaking(active);
        if (!active && lastSpokenAtRef.current > 0) {
          lastSpokenAtRef.current = Date.now();
        }
      },
      onTextPrepared: (text, isNarration) => {
        setErrorMessage(null);
        setAssistant((prev) => {
          const recent =
            isNarration && prev.recentNarration[0] !== text
              ? [text, ...prev.recentNarration].slice(0, 3)
              : prev.recentNarration;
          return {
            ...prev,
            lastSpokenText: text,
            recentNarration: recent,
          };
        });
      },
      onStartSpeaking: (text, isNarration) => {
        setErrorMessage(null);
        lastSpokenPhraseRef.current = text;
        lastSpokenAtRef.current = Date.now();
        setAssistant((prev) =>
          transitionState(prev, { type: 'SPEAKING_START', text, isNarration })
        );
      },
      onFinishedSpeaking: () => {
        lastSpokenAtRef.current = Date.now();
        setAssistant((prev) =>
          transitionState(prev, {
            type: prev.state === 'THINKING' ? 'REQUEST_FAILED' : 'SPEAKING_FINISHED',
          })
        );
      },
      onTtsError: (message) => {
        setErrorMessage(message);
      },
    });
    audioPlayerRef.current = player;

    return () => {
      browserSpeechRecStopRef.current?.();
      player.stopAll();
      audioCaptureRef.current?.stop();
      geminiAbortRef.current?.abort();
      frameMemoryRef.current.reset();
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    sceneRateLimitUntilRef.current = 0;
  }, [keysRevision]);

  // Keep AudioPlayerService in sync with Gnani key availability and Demo Mode
  // In Demo Mode, never call /api/gnani/tts — always use browser speechSynthesis fallback + captions
  useEffect(() => {
    if (!keyStatus.loaded && !isDemoMode) return;
    audioPlayerRef.current?.setGnaniAvailable(effectiveKeys.hasGnani && !isDemoMode);
  }, [keyStatus.loaded, effectiveKeys.hasGnani, isDemoMode]);

  // Request Wake Lock to prevent screen sleep
  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
      }
    } catch {
      // Ignore wake lock denial
    }
  };

  /**
   * Speak error message and display it
   */
  const speakAndShowError = useCallback(async (message: string, langOverride?: LanguageCode) => {
    setErrorMessage(message);
    const token = assistantRef.current.requestToken;
    const played = await audioPlayerRef.current?.speak(message, {
      lang: langOverride || assistantRef.current.language,
      requestToken: token,
    });
    if (!played && assistantRef.current.requestToken === token) {
      setAssistant((prev) => transitionState(prev, { type: 'REQUEST_FAILED' }));
    }
  }, []);

  /**
   * Proactive Scene Narration Execution
   */
  const executeSceneNarration = useCallback(async () => {
    const current = assistantRef.current;
    if (
      isDemoModeRef.current ||
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      !effectiveKeysRef.current.hasGemini ||
      Date.now() < sceneRateLimitUntilRef.current ||
      current.state !== 'OBSERVING' ||
      current.isQuiet ||
      visionTrackerRef.current.isBusy ||
      !videoRef.current
    ) {
      return;
    }

    const thumbnail = captureVideoThumbnail(videoRef.current);
    if (!thumbnail) return;

    const { trigger } = visionTrackerRef.current.checkShouldTrigger(thumbnail);
    if (!trigger) return;

    const frameBase64 = encodeVideoFrameBase64(videoRef.current, 320, 0.5);
    if (!frameBase64) return;
    lastValidFrameBase64Ref.current = frameBase64;
    if (frameMemoryRef.current.shouldCaptureFrame(thumbnail)) {
      const memFrame = encodeVideoFrameBase64(videoRef.current, 256, 0.45) || frameBase64;
      frameMemoryRef.current.recordFrame(memFrame, thumbnail);
    }

    visionTrackerRef.current.markProcessing(true);
    const currentToken = current.requestToken;

    // Abort previous Gemini call if any
    geminiAbortRef.current?.abort();
    const abortController = new AbortController();
    geminiAbortRef.current = abortController;

    try {
      const result = await narrateScene(
        frameBase64,
        current.recentNarration,
        current.language,
        abortController.signal
      );

      // Check if state changed or barge-in occurred
      if (
        assistantRef.current.requestToken !== currentToken ||
        assistantRef.current.state !== 'OBSERVING'
      ) {
        return;
      }

      if (result.urgency === 'silent' || !result.speech.trim()) {
        return;
      }

      // Record narration thumbnail & add to conversational memory so follow-up questions have full context
      visionTrackerRef.current.markNarrationSpoken(thumbnail);
      const displayNarration = sanitizeForTTS(result.speech, result.language || current.language) || result.speech;
      frameMemoryRef.current.annotateLatest(displayNarration);
      conversationHistoryRef.current = [
        ...conversationHistoryRef.current.slice(-5),
        { role: 'assistant', text: displayNarration },
      ];

      const isHazard = result.urgency === 'hazard';
      if (isHazard && 'vibrate' in navigator) {
        navigator.vibrate([200, 100, 200]);
      }

      // Speak narration while keeping isBusy=true until TTS synthesis/playback finishes or aborts
      await audioPlayerRef.current?.speak(result.speech, {
        lang: result.language || current.language,
        isHazard,
        isNarration: true,
        requestToken: currentToken,
      });
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        if (err instanceof GeminiError && (err.status === 429 || err.code === 'rate_limited')) {
          sceneRateLimitUntilRef.current = Date.now() + 60_000;
          setOfferDemoMode(true);
          console.warn('Scene narration paused for 60s after Gemini rate limit; Demo Mode offered.');
        } else {
          console.warn('Scene narration error:', err instanceof Error ? err.message : 'Error');
        }
      }
    } finally {
      visionTrackerRef.current.markProcessing(false);
    }
  }, []);

  /**
   * Captures distinct camera keyframes into visual memory even while speaking/quiet/listening
   */
  const recordVisualMemoryTick = useCallback(() => {
    if (!videoRef.current) return;
    const thumbnail = captureVideoThumbnail(videoRef.current);
    if (!thumbnail) return;
    if (!frameMemoryRef.current.shouldCaptureFrame(thumbnail)) return;
    const frameBase64 = encodeVideoFrameBase64(videoRef.current, 256, 0.45);
    if (!frameBase64) return;
    lastValidFrameBase64Ref.current = frameBase64;
    frameMemoryRef.current.recordFrame(frameBase64, thumbnail);
  }, []);

  // Vision Loop: Every 450ms record distinct keyframes and trigger proactive narration while OBSERVING
  // Skips 450ms scene polling completely when Gemini key is missing, offline, or in Demo Mode.
  useEffect(() => {
    if (!hasStarted) return;

    recordVisualMemoryTick();
    if (!effectiveKeys.hasGemini || isDemoMode || isOffline) {
      return;
    }

    // Immediately trigger narration check when entering OBSERVING
    if (assistant.state === 'OBSERVING' && !assistant.isQuiet) {
      executeSceneNarration();
    }

    const interval = setInterval(() => {
      recordVisualMemoryTick();
      if (assistant.state === 'OBSERVING' && !assistant.isQuiet) {
        executeSceneNarration();
      }
    }, 450);

    return () => clearInterval(interval);
  }, [
    hasStarted,
    effectiveKeys.hasGemini,
    isDemoMode,
    isOffline,
    assistant.state,
    assistant.isQuiet,
    executeSceneNarration,
    recordVisualMemoryTick,
  ]);

  /**
   * Captures current video frame + thumbnail pair for instant question answering.
   */
  const snapshotQuestionFrame = useCallback(() => {
    let base64 = '';
    let thumb: Uint8Array | null = null;
    if (videoRef.current) {
      const encodedFrame = encodeVideoFrameBase64(videoRef.current, 448, 0.65);
      if (encodedFrame) {
        base64 = encodedFrame;
        lastValidFrameBase64Ref.current = encodedFrame;
      }
      thumb = captureVideoThumbnail(videoRef.current);
    }
    if (!base64 && lastValidFrameBase64Ref.current) {
      base64 = lastValidFrameBase64Ref.current;
    }
    if (!base64) {
      base64 = getFallbackFrameBase64();
    }
    return { base64, thumb };
  }, []);

  /**
   * Handles the "Read this" flow and follow-ups from memory while pausing proactive narration
   * and holding VisionTracker for the entire flow. Returns true if handled.
   */
  const tryHandleReadFlow = useCallback(
    async (
      transcript: string,
      lang: LanguageCode,
      currentToken: number,
      preThumb: Uint8Array | null
    ): Promise<boolean> => {
      const cleanTranscript = transcript.trim();
      if (!cleanTranscript) return false;

      const followUp = detectReadFollowUp(
        cleanTranscript,
        Boolean(lastReadResultRef.current)
      );
      const isFreshRead = !followUp.isFollowUp && detectReadIntent(cleanTranscript, lang);
      if (!followUp.isFollowUp && !isFreshRead) {
        return false;
      }

      // Hold VisionTracker & pause proactive narration for the entire read flow
      visionTrackerRef.current.markProcessing(true);
      let ackThumb = preThumb;

      try {
        if (followUp.isFollowUp && lastReadResultRef.current) {
          const replyText = formatReadFollowUpSpeech(
            lastReadResultRef.current,
            followUp.topic,
            lang
          );
          conversationHistoryRef.current = [
            ...conversationHistoryRef.current.slice(-5),
            { role: 'user', text: cleanTranscript },
            { role: 'assistant', text: replyText },
          ];
          lastSpokenPhraseRef.current = replyText;
          setAssistant((prev) => ({
            ...prev,
            language: lang,
            lastTranscript: cleanTranscript,
            lastSpokenText: replyText,
          }));
          await audioPlayerRef.current?.speak(replyText, {
            lang,
            requestToken: currentToken,
            skipSanitize: true,
          });
          return true;
        }

        // Keyless behaviour: never call /api/gemini/read when Gemini key is missing
        if (!effectiveKeysRef.current.hasGemini) {
          setActiveKeylessBanner(true);
          const keylessReadMsg = pickLang(lang, {
            en: 'Live AI vision key is not set, so I cannot read printed text right now. Demo mode is available.',
            hi: 'लाइव एआई विज़न कुंजी सेट नहीं है, इसलिए मैं अभी लिखा हुआ नहीं पढ़ सकती। डेमो मोड उपलब्ध है।',
            mr: 'लाइव्ह एआय व्हिजन की सेट केलेली नाही, त्यामुळे मी आत्ता मजकूर वाचू शकत नाही. डेमो मोड उपलब्ध आहे.',
          });
          lastSpokenPhraseRef.current = keylessReadMsg;
          setAssistant((prev) => ({
            ...prev,
            language: lang,
            lastTranscript: cleanTranscript,
            lastSpokenText: keylessReadMsg,
          }));
          await audioPlayerRef.current?.speak(keylessReadMsg, {
            lang,
            requestToken: currentToken,
            skipSanitize: true,
          });
          return true;
        }

        const isSimulated = isSimulatedVideoStream(videoRef.current);
        const runGuidedStillCapture = async (initialReframeHint?: string) =>
          await guidedCapture({
            lang,
            isSimulated,
            sampleAssessment: () =>
              videoRef.current ? assessVideoFrameQuality(videoRef.current) : null,
            captureStillFrame: () =>
              (videoRef.current ? captureStill(videoRef.current) : null) ||
              getFallbackFrameBase64(),
            speakGuidance: async (guidanceText) => {
              if (assistantRef.current.requestToken !== currentToken) return;
              lastSpokenPhraseRef.current = guidanceText;
              await audioPlayerRef.current?.speak(guidanceText, {
                lang,
                requestToken: currentToken,
                skipSanitize: true,
                isLowPriority: true,
              });
              if (assistantRef.current.requestToken === currentToken) {
                setAssistant((prev) => transitionState(prev, { type: 'THINKING_START' }));
              }
            },
            isCancelled: () => assistantRef.current.requestToken !== currentToken,
            initialReframeHint,
          });

        let captureOutcome = await runGuidedStillCapture();
        if (
          captureOutcome.cancelled ||
          assistantRef.current.requestToken !== currentToken
        ) {
          return true;
        }

        let stillBase64 = captureOutcome.imageBase64 || getFallbackFrameBase64();
        if (videoRef.current) {
          ackThumb = captureVideoThumbnail(videoRef.current) || ackThumb;
        }

        geminiAbortRef.current?.abort();
        let abortController = new AbortController();
        geminiAbortRef.current = abortController;

        let rawResponse = await readPrintedItem(
          stillBase64,
          lang,
          abortController.signal,
          { lowConfidence: captureOutcome.lowConfidenceCapture }
        );
        if (assistantRef.current.requestToken !== currentToken) {
          return true;
        }

        // If the server returns needs_reframe on a real camera stream, reuse guidance once with reframe_hint
        if (rawResponse.needs_reframe && !isSimulated) {
          captureOutcome = await runGuidedStillCapture(rawResponse.reframe_hint);
          if (
            captureOutcome.cancelled ||
            assistantRef.current.requestToken !== currentToken
          ) {
            return true;
          }
          stillBase64 = captureOutcome.imageBase64 || stillBase64;
          if (videoRef.current) {
            ackThumb = captureVideoThumbnail(videoRef.current) || ackThumb;
          }
          abortController = new AbortController();
          geminiAbortRef.current = abortController;
          rawResponse = await readPrintedItem(
            stillBase64,
            lang,
            abortController.signal,
            { lowConfidence: captureOutcome.lowConfidenceCapture }
          );
          if (assistantRef.current.requestToken !== currentToken) {
            return true;
          }
        }

        const validated = validateReadResult(rawResponse, new Date());
        lastReadResultRef.current = validated;
        setReadBannerTone(
          validated.fields.expiry?.status === 'expired'
            ? 'expired'
            : validated.status === 'ok'
            ? 'valid'
            : null
        );

        const formatted = formatReadSpeech(validated, lang);
        conversationHistoryRef.current = [
          ...conversationHistoryRef.current.slice(-5),
          { role: 'user', text: cleanTranscript },
          { role: 'assistant', text: formatted.text },
        ];

        lastSpokenPhraseRef.current = formatted.text;
        setAssistant((prev) => ({
          ...prev,
          language: lang,
          lastTranscript: cleanTranscript,
          lastSpokenText: formatted.text,
        }));

        await audioPlayerRef.current?.speak(formatted.text, {
          lang,
          requestToken: currentToken,
          skipSanitize: true,
        });
        return true;
      } catch (err: any) {
        if (assistantRef.current.requestToken !== currentToken) {
          return true;
        }
        if (err?.name !== 'AbortError') {
          const status = err instanceof GeminiError ? err.status : undefined;
          const code = err instanceof GeminiError ? err.code : undefined;
          if (status === 429 || status === 504) {
            console.warn('Read flow fallback notice:', err instanceof Error ? err.message : 'Rate limited');
          } else {
            console.error('Read flow error:', err instanceof Error ? err.message : 'Error');
          }
          const retryText = getGeminiFallbackNotice({ status, code }, lang);
          setOfferDemoMode(true);
          setErrorMessage(retryText);
          lastSpokenPhraseRef.current = retryText;
          setAssistant((prev) => ({
            ...prev,
            language: lang,
            lastSpokenText: retryText,
          }));
          await audioPlayerRef.current?.speak(retryText, {
            lang,
            requestToken: currentToken,
            skipSanitize: true,
          });
        }
        return true;
      } finally {
        visionTrackerRef.current.markProcessing(false);
        if (assistantRef.current.requestToken === currentToken) {
          visionTrackerRef.current.markSceneAcknowledged(ackThumb, 2500);
        }
      }
    },
    []
  );

  /**
   * Executes a Demo Mode sample through the exact same validation, expiry parsing,
   * confidence gating, speech formatting, and browser speech synthesis pipeline.
   * Never calls /api/gemini/* or /api/gnani/*.
   */
  const runDemoSample = useCallback(
    async (sample: DemoSampleItem, questionLabel?: string, langOverride?: LanguageCode) => {
      const lang = langOverride || assistantRef.current.language;
      setErrorMessage(null);
      setOfferDemoMode(false);
      setInterimTranscript('');
      setUploadedPhoto(null);
      setActiveDemoSample(sample);
      activeDemoSampleRef.current = sample;

      audioPlayerRef.current?.unlockAudio();
      audioCaptureRef.current?.cancelCurrentSpeech();
      audioPlayerRef.current?.stopAll();
      audioPlayerRef.current?.setGnaniAvailable(false);
      geminiAbortRef.current?.abort();

      const promptLabel =
        questionLabel || sample.questionPhrases[lang]?.[0] || sample.title[lang] || sample.title.en;
      const nextThinkingState: AssistantState = {
        ...transitionState(assistantRef.current, { type: 'BARGE_IN_OR_TAP' }),
        state: 'THINKING',
        language: lang,
        lastTranscript: promptLabel,
      };
      const currentToken = nextThinkingState.requestToken;
      assistantRef.current = nextThinkingState;
      setAssistant(nextThinkingState);

      const { validated, speech } = runDemoSamplePipeline(sample, lang, new Date());
      lastReadResultRef.current = validated;
      setReadBannerTone(
        validated.fields.expiry?.status === 'expired'
          ? 'expired'
          : validated.status === 'ok'
          ? 'valid'
          : null
      );

      conversationHistoryRef.current = [
        ...conversationHistoryRef.current.slice(-5),
        { role: 'user', text: promptLabel },
        { role: 'assistant', text: speech },
      ];
      lastSpokenPhraseRef.current = speech;

      if (assistantRef.current.requestToken !== currentToken) return;

      setAssistant((prev) => ({
        ...prev,
        language: lang,
        lastTranscript: promptLabel,
        lastSpokenText: speech,
      }));

      await audioPlayerRef.current?.speak(speech, {
        lang,
        requestToken: currentToken,
        skipSanitize: true,
      });
    },
    []
  );

  /**
   * Routes typed/spoken queries while Demo Mode is active without touching /api/gemini or /api/gnani.
   */
  const handleDemoQuestion = useCallback(
    async (query: string, lang: LanguageCode, currentToken: number) => {
      const cleanQuery = query.trim();
      audioPlayerRef.current?.setGnaniAvailable(false);

      // 1. Check read follow-up in memory first ("expiry kab hai?", "price?", "read more")
      const followUp = detectReadFollowUp(cleanQuery, Boolean(lastReadResultRef.current));
      if (followUp.isFollowUp && lastReadResultRef.current) {
        const replyText = formatReadFollowUpSpeech(lastReadResultRef.current, followUp.topic, lang);
        conversationHistoryRef.current = [
          ...conversationHistoryRef.current.slice(-5),
          { role: 'user', text: cleanQuery },
          { role: 'assistant', text: replyText },
        ];
        lastSpokenPhraseRef.current = replyText;
        setAssistant((prev) => ({
          ...prev,
          language: lang,
          lastTranscript: cleanQuery,
          lastSpokenText: replyText,
        }));
        await audioPlayerRef.current?.speak(replyText, {
          lang,
          requestToken: currentToken,
          skipSanitize: true,
        });
        return;
      }

      // 2. Match against manifest samples
      let samples = demoSamplesRef.current;
      if (samples.length === 0) {
        const loaded = await loadDemoManifest();
        samples = loaded.items;
        demoSamplesRef.current = samples;
        setDemoSamples(samples);
      }
      if (assistantRef.current.requestToken !== currentToken) return;

      const matched = matchDemoSampleByQuestion(
        samples,
        cleanQuery,
        lang,
        activeDemoSampleRef.current?.id
      );
      if (matched) {
        await runDemoSample(matched, cleanQuery, lang);
        return;
      }

      const hint = DEMO_UNMATCHED_HINT[lang] || DEMO_UNMATCHED_HINT.en;
      lastSpokenPhraseRef.current = hint;
      setAssistant((prev) => ({
        ...prev,
        language: lang,
        lastTranscript: cleanQuery,
        lastSpokenText: hint,
      }));
      await audioPlayerRef.current?.speak(hint, {
        lang,
        requestToken: currentToken,
        skipSanitize: true,
      });
    },
    [runDemoSample]
  );

  /**
   * Enters Demo Mode cleanly (keyless, ?demo=1, offline, or fallback offer).
   */
  const enterDemoMode = useCallback(
    async (opts?: { speakWelcome?: boolean }) => {
      setUserSelectedDemo(true);
      isDemoModeRef.current = true;
      setHasRealCamera(false);
      setReadBannerTone(null);
      setOfferDemoMode(false);
      setErrorMessage(null);
      setHasStarted(true);
      audioPlayerRef.current?.unlockAudio();
      audioCaptureRef.current?.cancelCurrentSpeech();
      audioPlayerRef.current?.stopAll();
      audioPlayerRef.current?.setGnaniAvailable(false);
      geminiAbortRef.current?.abort();

      let samples = demoSamplesRef.current;
      if (samples.length === 0) {
        const loaded = await loadDemoManifest();
        samples = loaded.items;
        demoSamplesRef.current = samples;
        setDemoSamples(samples);
      }
      if (samples.length > 0 && !activeDemoSampleRef.current) {
        setActiveDemoSample(samples[0]);
        activeDemoSampleRef.current = samples[0];
      }

      const lang = assistantRef.current.language;
      const welcome = DEMO_WELCOME_COPY[lang] || DEMO_WELCOME_COPY.en;
      const nextState: AssistantState = {
        ...transitionState(assistantRef.current, { type: 'START' }),
        state: 'OBSERVING',
        lastSpokenText: welcome,
      };
      const token = nextState.requestToken;
      assistantRef.current = nextState;
      setAssistant(nextState);

      if (opts?.speakWelcome !== false) {
        lastSpokenPhraseRef.current = welcome;
        await audioPlayerRef.current?.speak(welcome, {
          lang,
          requestToken: token,
          skipSanitize: true,
        });
      }
    },
    []
  );

  /**
   * Handle captured speech audio from VAD or tap
   */
  const handleSpeechCaptured = useCallback(async (wavBlob: Blob, fallbackTranscript?: string) => {
    const cleanFallback = (fallbackTranscript || '').trim();
    setInterimTranscript('');
    // Skip empty/short noise clips (<400ms emits 44-byte WAV header only)
    if (wavBlob.size <= 44 && !cleanFallback) {
      preCapturedFrameRef.current = null;
      setAssistant((prev) => transitionState(prev, { type: 'TRANSCRIPTION_EMPTY' }));
      return;
    }

    // Grab the visual frame right as the user finished speaking so we answer what they pointed at
    const capturedFrame = preCapturedFrameRef.current || snapshotQuestionFrame();
    preCapturedFrameRef.current = null;

    setErrorMessage(null);
    setAssistant((prev) => {
      const next = transitionState(prev, { type: 'SPEECH_CAPTURED' });
      return cleanFallback ? { ...next, lastTranscript: cleanFallback } : next;
    });

    const currentToken = assistantRef.current.requestToken;
    let transcript = '';
    let detectedLang = assistantRef.current.language;

    if (effectiveKeysRef.current.hasGnani && !isDemoModeRef.current && navigator.onLine !== false) {
      try {
        const sttResult = await transcribeAudio(wavBlob, undefined, detectedLang);
        transcript = (sttResult.transcript || '').trim();
        detectedLang = sttResult.detectedLanguage || detectedLang;
      } catch (err: any) {
        if (assistantRef.current.requestToken !== currentToken) return;

        console.warn('Gnani STT error, checking fallback transcript');

        if (cleanFallback) {
          transcript = cleanFallback;
          detectedLang = detectTextLanguage(transcript, detectedLang);
        } else {
          setMicUnavailableReason('stt_failed');
          if (err instanceof GnaniError && (err.status === 401 || err.status === 402 || err.status === 403)) {
            speakAndShowError(
              getMicFallbackNotice('stt_failed', detectedLang),
              detectedLang
            );
            return;
          }
        }
      }
    } else if (cleanFallback) {
      transcript = cleanFallback;
      detectedLang = detectTextLanguage(transcript, detectedLang);
    }

    if (assistantRef.current.requestToken !== currentToken) return;

    // Also use browser SpeechRecognition fallback if Gnani STT returned HTTP 200 with empty transcript
    if (!transcript && cleanFallback) {
      transcript = cleanFallback;
      detectedLang = detectTextLanguage(transcript, detectedLang);
    }

    // Only base64-encode WAV audio for multimodal Gemini fallback if live Gemini is active
    let audioBase64 = '';
    if (
      !transcript &&
      wavBlob.size > 44 &&
      effectiveKeysRef.current.hasGemini &&
      !isDemoModeRef.current &&
      navigator.onLine !== false
    ) {
      try {
        audioBase64 = await blobToBase64(wavBlob);
      } catch {
        // ignore
      }
    }

    if (!transcript && !audioBase64) {
      // Empty transcript and no audio: increment failure count and surface STT fallback chips on >=2 failures
      setAssistant((prev) => {
        const next = transitionState(prev, { type: 'TRANSCRIPTION_EMPTY' });
        if (next.consecutiveSttFailures >= 2) {
          setMicUnavailableReason('stt_failed');
          speakAndShowError(getMicFallbackNotice('stt_failed', detectedLang), detectedLang);
        }
        return next;
      });
      return;
    }

    // Discard acoustic echo if captured text matches Nayan's own recently spoken output
    if (transcript && lastSpokenPhraseRef.current) {
      const msSinceSpoken = Date.now() - lastSpokenAtRef.current;
      if (isEchoOfAssistantSpeech(transcript, lastSpokenPhraseRef.current, msSinceSpoken)) {
        setAssistant((prev) => transitionState(prev, { type: 'TRANSCRIPTION_EMPTY' }));
        return;
      }
    }

    setAssistant((prev) =>
      transitionState(prev, {
        type: 'TRANSCRIPTION_SUCCESS',
        transcript:
          transcript ||
          pickLang(detectedLang, {
            en: 'Your question',
            hi: 'आपका सवाल',
            mr: 'तुमचा प्रश्न',
          }),
        detectedLanguage: detectedLang,
      })
    );

    // Demo Mode / Offline routing (never calls /api/gemini/* or /api/gnani/*)
    if (isDemoModeRef.current && transcript) {
      await handleDemoQuestion(transcript, detectedLang, currentToken);
      return;
    }

    // Route "Read this" intents & follow-ups from memory before general Q&A
    if (transcript) {
      const handledByRead = await tryHandleReadFlow(
        transcript,
        detectedLang,
        currentToken,
        capturedFrame.thumb
      );
      if (handledByRead) return;
    }

    // Reuse uploaded photo if user uploaded one, else live frame snapped when user asked
    const imageBase64 = uploadedPhoto?.base64 || capturedFrame.base64;

    // Call Gemini with user question and history context (or report keyless status cleanly)
    if (!effectiveKeysRef.current.hasGemini) {
      const keylessAnswer = pickLang(detectedLang, {
        en: 'Live AI vision key is not set. Demo mode is available on the start screen.',
        hi: 'लाइव एआई विज़न कुंजी सेट नहीं है। स्टार्ट स्क्रीन पर डेमो मोड उपलब्ध है।',
        mr: 'लाइव्ह एआय व्हिजन की सेट केलेली नाही. स्टार्ट स्क्रीनवर डेमो मोड उपलब्ध आहे.',
      });
      setAssistant((prev) => ({
        ...prev,
        lastSpokenText: keylessAnswer,
      }));
      await audioPlayerRef.current?.speak(keylessAnswer, {
        lang: detectedLang,
        requestToken: currentToken,
      });
      return;
    }

    geminiAbortRef.current?.abort();
    const abortController = new AbortController();
    geminiAbortRef.current = abortController;

    try {
      const recentMemoryFrames = frameMemoryRef.current.selectFramesForQuestion(
        Date.now(),
        capturedFrame.thumb,
        transcript
      );
      const questionRes = await answerQuestion(
        transcript,
        imageBase64,
        conversationHistoryRef.current,
        detectedLang,
        abortController.signal,
        audioBase64 || undefined,
        recentMemoryFrames
      );

      if (assistantRef.current.requestToken !== currentToken) return;

      const answerText = questionRes.speech.trim();
      const replyLang = questionRes.language || detectedLang;
      const finalQuestion =
        questionRes.question ||
        transcript ||
        pickLang(detectedLang, {
          en: 'What is in front of me?',
          hi: 'सामने क्या है?',
          mr: 'माझ्या समोर काय आहे?',
        });

      // Update conversation history
      conversationHistoryRef.current = [
        ...conversationHistoryRef.current.slice(-5),
        { role: 'user', text: finalQuestion },
        { role: 'assistant', text: answerText },
      ];

      // Show answer text immediately on screen as soon as Gemini responds, while Gnani Shivani audio prepares
      const displayAnswer = sanitizeForTTS(answerText, replyLang) || answerText;
      lastSpokenPhraseRef.current = displayAnswer;
      setAssistant((prev) => ({
        ...prev,
        language: replyLang,
        lastTranscript: finalQuestion,
        lastSpokenText: displayAnswer,
      }));

      await audioPlayerRef.current?.speak(answerText, {
        lang: replyLang,
        requestToken: currentToken,
      });

      if (assistantRef.current.requestToken === currentToken) {
        visionTrackerRef.current.markSceneAcknowledged(capturedFrame.thumb, 1800);
      }
    } catch (err: any) {
      if (assistantRef.current.requestToken !== currentToken) return;
      if (err.name !== 'AbortError') {
        console.error('Answer question error:', err instanceof Error ? err.message : 'Error');
        const status = err instanceof GeminiError ? err.status : undefined;
        const code = err instanceof GeminiError ? err.code : undefined;
        setOfferDemoMode(true);
        speakAndShowError(getGeminiFallbackNotice({ status, code }, detectedLang), detectedLang);
      }
    }
  }, [
    snapshotQuestionFrame,
    speakAndShowError,
    tryHandleReadFlow,
    handleDemoQuestion,
    uploadedPhoto,
  ]);

  /**
   * Directly asks Nayan a question about the current camera view
   */
  const askDirectQuestion = useCallback(
    async (questionText: string) => {
      const q = questionText.trim();
      if (!q) return;

      setErrorMessage(null);
      setReadBannerTone(null);
      setInterimTranscript('');
      audioPlayerRef.current?.unlockAudio();
      audioCaptureRef.current?.cancelCurrentSpeech();
      audioPlayerRef.current?.stopAll();
      geminiAbortRef.current?.abort();

      const nextDirectState: AssistantState = {
        ...transitionState(assistantRef.current, { type: 'BARGE_IN_OR_TAP' }),
        state: 'THINKING',
        lastTranscript: q,
      };
      const currentToken = nextDirectState.requestToken;
      assistantRef.current = nextDirectState;
      setAssistant(nextDirectState);

      const capturedFrame = snapshotQuestionFrame();
      const imageBase64 = uploadedPhoto?.base64 || capturedFrame.base64;

      const abortController = new AbortController();
      geminiAbortRef.current = abortController;

      const questionLang = detectTextLanguage(q, assistantRef.current.language);

      // Demo Mode / Offline routing (zero /api/gemini/* or /api/gnani/* requests)
      if (isDemoModeRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        await handleDemoQuestion(q, questionLang, currentToken);
        return;
      }

      const handledByRead = await tryHandleReadFlow(
        q,
        questionLang,
        currentToken,
        capturedFrame.thumb
      );
      if (handledByRead) return;

      if (!effectiveKeysRef.current.hasGemini) {
        const keylessAnswer = pickLang(questionLang, {
          en: 'Live AI vision key is not set. Demo mode is available on the start screen.',
          hi: 'लाइव एआई विज़न कुंजी सेट नहीं है। स्टार्ट स्क्रीन पर डेमो मोड उपलब्ध है।',
          mr: 'लाइव्ह एआय व्हिजन की सेट केलेली नाही. स्टार्ट स्क्रीनवर डेमो मोड उपलब्ध आहे.',
        });
        setOfferDemoMode(true);
        setAssistant((prev) => ({
          ...prev,
          lastSpokenText: keylessAnswer,
        }));
        await audioPlayerRef.current?.speak(keylessAnswer, {
          lang: questionLang,
          requestToken: currentToken,
          skipSanitize: true,
        });
        return;
      }

      try {
        const recentMemoryFrames = uploadedPhoto
          ? []
          : frameMemoryRef.current.selectFramesForQuestion(
              Date.now(),
              capturedFrame.thumb,
              q
            );
        const questionRes = await answerQuestion(
          q,
          imageBase64,
          conversationHistoryRef.current,
          questionLang,
          abortController.signal,
          undefined,
          recentMemoryFrames
        );

        if (assistantRef.current.requestToken !== currentToken) return;

        const answerText = questionRes.speech.trim();
        const replyLang = questionRes.language || questionLang;

        conversationHistoryRef.current = [
          ...conversationHistoryRef.current.slice(-5),
          { role: 'user', text: q },
          { role: 'assistant', text: answerText },
        ];

        const displayAnswer = sanitizeForTTS(answerText, replyLang) || answerText;
        lastSpokenPhraseRef.current = displayAnswer;
        setAssistant((prev) => ({
          ...prev,
          lastSpokenText: displayAnswer,
        }));

        await audioPlayerRef.current?.speak(answerText, {
          lang: replyLang,
          requestToken: currentToken,
        });

        if (assistantRef.current.requestToken === currentToken) {
          visionTrackerRef.current.markSceneAcknowledged(capturedFrame.thumb, 1800);
        }
      } catch (err: any) {
        if (assistantRef.current.requestToken !== currentToken) return;
        if (err?.name !== 'AbortError') {
          const status = err instanceof GeminiError ? err.status : undefined;
          const code = err instanceof GeminiError ? err.code : undefined;
          if (status === 429 || status === 504) {
            console.warn('Question fallback notice:', err instanceof Error ? err.message : 'Rate limited');
          } else {
            console.error('Answer direct question error:', err instanceof Error ? err.message : 'Error');
          }
          setOfferDemoMode(true);
          speakAndShowError(getGeminiFallbackNotice({ status, code }, questionLang), questionLang);
        }
      }
    },
    [
      snapshotQuestionFrame,
      speakAndShowError,
      tryHandleReadFlow,
      handleDemoQuestion,
      uploadedPhoto,
    ]
  );

  /**
   * Handles "Upload a photo" file input (camera denied / unavailable / insecure origin / manual check).
   */
  const handlePhotoUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lang = assistantRef.current.language;
    const validation = validateClientImageFile(file);
    if (validation.ok === false) {
      const errMsg =
        validation.reason === 'too_large'
          ? getGeminiFallbackNotice({ status: 413, code: 'payload_too_large' }, lang)
          : pickLang(lang, {
              en: 'Please choose a JPEG, PNG, or WebP photo under 2 megabytes.',
              hi: 'कृपया दो मेगाबाइट से कम की जेपीईजी, पीएनजी या वेबपी तस्वीर चुनें।',
              mr: 'कृपया दोन मेगाबाइटपेक्षा कमी आकाराचा जेपीईजी, पीएनजी किंवा वेबपी फोटो निवडा.',
            });
      setOfferDemoMode(true);
      await speakAndShowError(errMsg, lang);
      return;
    }

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image file'));
        el.src = dataUrl;
      });

      const maxWidth = 1280;
      const scale = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const previewUrl = canvas.toDataURL('image/jpeg', 0.85);
      const base64 = previewUrl.replace(/^data:image\/jpeg;base64,/, '');

      setErrorMessage(null);
      setActiveDemoSample(null);
      activeDemoSampleRef.current = null;
      setUploadedPhoto({ previewUrl, base64, fileName: file.name });

      audioPlayerRef.current?.unlockAudio();
      audioCaptureRef.current?.cancelCurrentSpeech();
      audioPlayerRef.current?.stopAll();
      geminiAbortRef.current?.abort();

      const nextState: AssistantState = {
        ...transitionState(assistantRef.current, { type: 'BARGE_IN_OR_TAP' }),
        state: 'THINKING',
        lastTranscript: file.name,
      };
      const currentToken = nextState.requestToken;
      assistantRef.current = nextState;
      setAssistant(nextState);

      if (
        isDemoModeRef.current ||
        !effectiveKeysRef.current.hasGemini ||
        navigator.onLine === false
      ) {
        setOfferDemoMode(true);
        const demoUploadNotice = pickLang(lang, {
          en: 'Photo loaded. Live AI keys are not active, so please pick one of the demo samples below or add an API key to read live photos.',
          hi: 'फोटो लोड हो गया है। लाइव एआई कुंजी उपलब्ध नहीं है, इसलिए नीचे दिए डेमो नमूने आज़माएँ।',
          mr: 'फोटो लोड झाला आहे. लाइव्ह एआय की उपलब्ध नाही, त्यामुळे खालीलपैकी एक डेमो नमुना निवडा.',
        });
        lastSpokenPhraseRef.current = demoUploadNotice;
        setAssistant((prev) => ({
          ...prev,
          lastSpokenText: demoUploadNotice,
        }));
        await audioPlayerRef.current?.speak(demoUploadNotice, {
          lang,
          requestToken: currentToken,
          skipSanitize: true,
        });
        return;
      }

      const abortController = new AbortController();
      geminiAbortRef.current = abortController;
      const rawResponse = await readPrintedItem(base64, lang, abortController.signal);
      if (assistantRef.current.requestToken !== currentToken) return;

      const validated = validateReadResult(rawResponse, new Date());
      lastReadResultRef.current = validated;
      setReadBannerTone(
        validated.fields.expiry?.status === 'expired'
          ? 'expired'
          : validated.status === 'ok'
          ? 'valid'
          : null
      );
      const formatted = formatReadSpeech(validated, lang);
      lastSpokenPhraseRef.current = formatted.text;
      setAssistant((prev) => ({
        ...prev,
        language: lang,
        lastTranscript: file.name,
        lastSpokenText: formatted.text,
      }));
      await audioPlayerRef.current?.speak(formatted.text, {
        lang,
        requestToken: currentToken,
        skipSanitize: true,
      });
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        const status = err instanceof GeminiError ? err.status : undefined;
        const code = err instanceof GeminiError ? err.code : undefined;
        setOfferDemoMode(true);
        await speakAndShowError(getGeminiFallbackNotice({ status, code }, lang), lang);
      }
    }
  }, [speakAndShowError]);

  /**
   * Browser SpeechRecognition push-to-talk fallback when Gnani STT or WebAudio mic capture fails.
   */
  const triggerFallbackSpeechRecognition = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const lang = assistantRef.current.language;
      browserSpeechRecStopRef.current?.();
      setErrorMessage(null);
      setInterimTranscript('');

      const nextListenState = transitionState(assistantRef.current, {
        type: 'BARGE_IN_OR_TAP',
      });
      assistantRef.current = nextListenState;
      setAssistant(nextListenState);

      const stopHandle = startBrowserSpeechRecognitionOnce(lang, {
        onInterim: (text) => setInterimTranscript(text),
        onFinal: (text) => {
          browserSpeechRecStopRef.current = null;
          setInterimTranscript('');
          askDirectQuestion(text);
        },
        onError: () => {
          browserSpeechRecStopRef.current = null;
          setInterimTranscript('');
          setMicUnavailableReason('stt_failed');
          speakAndShowError(getMicFallbackNotice('stt_failed', lang), lang);
        },
      });
      browserSpeechRecStopRef.current = stopHandle;
      if (!stopHandle) {
        setMicUnavailableReason('mic_unavailable');
        speakAndShowError(getMicFallbackNotice('mic_unavailable', lang), lang);
      }
    },
    [askDirectQuestion, speakAndShowError]
  );

  /**
   * Handle VAD Speech Start (Hands-free barge-in or normal voice start)
   */
  const handleSpeechStart = useCallback(
    (isBargeIn: boolean) => {
      if (isBargeIn) {
        // Barge-in: stop audio immediately, abort in-flight requests
        audioPlayerRef.current?.stopAll();
        geminiAbortRef.current?.abort();
      }
      setInterimTranscript('');
      // Pre-snap camera frame right at speech onset so "what is this?" matches what they were pointing at
      preCapturedFrameRef.current = snapshotQuestionFrame();

      const nextSpeechState = transitionState(assistantRef.current, {
        type: isBargeIn ? 'BARGE_IN_OR_TAP' : 'START_LISTENING',
      });
      assistantRef.current = nextSpeechState;
      setAssistant(nextSpeechState);
    },
    [snapshotQuestionFrame]
  );

  /**
   * Starts Nayan (User Gesture required for MediaDevices + AudioContext)
   */
  const startAssistant = async () => {
    if (isStartingRef.current || hasStarted) return;
    isStartingRef.current = true;
    setErrorMessage(null);
    audioPlayerRef.current?.unlockAudio();

    const startToken = assistantRef.current.requestToken;
    try {
      setHasStarted(true);
      await requestWakeLock();

      // Request rear/back camera and microphone with clear fallback reason diagnostics
      const acquisition = await acquireRearCameraStreamWithStatus();
      const stream = acquisition.stream;
      mediaStreamRef.current = stream;

      const videoTracks = stream.getVideoTracks?.() || [];
      const isLiveRealCamera =
        !acquisition.isSimulated && videoTracks.some((t) => t.readyState === 'live');
      setHasRealCamera(isLiveRealCamera);
      if (isLiveRealCamera) {
        setCameraUnavailableReason(null);
        videoTracks.forEach((track) => {
          track.addEventListener('ended', () => setHasRealCamera(false), { once: true });
        });
      } else {
        setCameraUnavailableReason(acquisition.unavailableReason || 'camera_unavailable');
      }

      // Assign video stream if video element is already available
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        videoRef.current.setAttribute('playsinline', 'true');
        videoRef.current.play().catch(() => {});
      }

      const initialLang = assistantRef.current.language;
      // Initialize mic capture service gracefully without failing startup if mic denied/unavailable
      const audioCapture = new AudioCaptureService();
      audioCaptureRef.current = audioCapture;
      audioCapture.setLanguage(initialLang);
      const micStartResult = await audioCapture.start(stream, {
        onSpeechStart: handleSpeechStart,
        onSpeechEnd: (blob, _durationMs, fallbackTranscript) => {
          handleSpeechCaptured(blob, fallbackTranscript);
        },
        onInterimTranscript: (partial) => {
          setInterimTranscript(partial);
        },
        onRmsUpdate: (rms) => {
          if (orbRef.current) {
            orbRef.current.style.setProperty('--orb-rms', rms.toFixed(4));
          }
        },
      });

      if (!micStartResult.ok) {
        setMicUnavailableReason(micStartResult.reason || 'mic_unavailable');
      }

      if (assistantRef.current.requestToken !== startToken) {
        return;
      }

      // Wait briefly for initial /api/health check so keyless ?autostart=1 avoids calling /api/gnani/tts
      if (healthCheckPromiseRef.current) {
        await Promise.race([
          healthCheckPromiseRef.current,
          new Promise<void>((r) => setTimeout(r, 1500)),
        ]);
      }

      const demoActiveNow =
        isDemoModeRef.current ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        parseDemoQueryFlag(window.location.search);
      audioPlayerRef.current?.setGnaniAvailable(
        effectiveKeysRef.current.hasGnani && !demoActiveNow
      );

      // Load demo samples if we are starting without Gemini keys or offline
      if (demoActiveNow && demoSamplesRef.current.length === 0) {
        loadDemoManifest().then((m) => {
          demoSamplesRef.current = m.items;
          setDemoSamples(m.items);
          if (m.items.length > 0 && !activeDemoSampleRef.current) {
            setActiveDemoSample(m.items[0]);
            activeDemoSampleRef.current = m.items[0];
          }
        });
      }

      // Announce camera fallback reason or greeting cleanly
      const introSpeech = acquisition.unavailableReason
        ? getCameraFallbackNotice(acquisition.unavailableReason, initialLang)
        : !micStartResult.ok && demoActiveNow
        ? DEMO_WELCOME_COPY[initialLang] || DEMO_WELCOME_COPY.en
        : pickLang(initialLang, {
            en: GREETING_EN,
            hi: GREETING_HI,
            mr: GREETING_MR,
          });

      await audioPlayerRef.current?.speak(introSpeech, {
        lang: initialLang,
        requestToken: startToken,
        skipSanitize: Boolean(acquisition.unavailableReason || demoActiveNow),
      });

      // Enter OBSERVING only if not interrupted during greeting
      if (assistantRef.current.requestToken === startToken) {
        setAssistant((prev) => transitionState(prev, { type: 'START' }));
      }
    } catch (err: any) {
      console.error('Initialization warning:', err instanceof Error ? err.message : 'Error');
      isStartingRef.current = false;
      setHasRealCamera(false);
      setCameraUnavailableReason('camera_unavailable');
      setMicUnavailableReason('mic_unavailable');
      const fallbackText = getCameraFallbackNotice('camera_unavailable', assistantRef.current.language);
      await speakAndShowError(fallbackText, assistantRef.current.language);
    }
  };

  /**
   * Screen Tap Handler
   * Double-tap: Toggle Quiet mode
   * Single-tap:
   *  - In SPEAKING/THINKING/TRANSCRIBING: stop everything and go to LISTENING now
   *  - In OBSERVING: go to LISTENING (push-to-talk)
   *  - In LISTENING: end capture now and send
   */
  const handleScreenTap = (e: React.MouseEvent | React.TouchEvent) => {
    audioPlayerRef.current?.unlockAudio();
    // Prevent interfering with buttons if user tapped on a specific control
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input')) {
      return;
    }

    const now = Date.now();
    const timeSinceLastTap = now - lastTapTimeRef.current;
    lastTapTimeRef.current = now;

    // Detect double-tap (within 350ms)
    if (timeSinceLastTap < 350) {
      // Toggle QUIET mode
      const isCurrentlyQuiet = assistantRef.current.isQuiet;
      const willBeQuiet = !isCurrentlyQuiet;
      const currentLang = assistantRef.current.language;

      // Cancel any ongoing capture or playback
      audioCaptureRef.current?.cancelCurrentSpeech();
      audioPlayerRef.current?.stopAll();
      geminiAbortRef.current?.abort();

      const nextQuietState = transitionState(assistantRef.current, { type: 'TOGGLE_QUIET' });
      const nextToken = nextQuietState.requestToken;
      assistantRef.current = nextQuietState;
      setAssistant(nextQuietState);

      const announcement = pickLang(currentLang, {
        en: willBeQuiet ? 'Quiet mode on' : 'Quiet mode off',
        hi: willBeQuiet ? 'शांत मोड चालू' : 'शांत मोड बंद',
        mr: willBeQuiet ? 'शांत मोड सुरू' : 'शांत मोड बंद',
      });

      audioPlayerRef.current?.speak(announcement, {
        lang: currentLang,
        requestToken: nextToken,
      });
      return;
    }

    // Single-tap interactions:
    const currentState = assistantRef.current.state;

    if (
      currentState === 'SPEAKING' ||
      currentState === 'THINKING' ||
      currentState === 'TRANSCRIBING'
    ) {
      // Stop everything and go to LISTENING now
      audioPlayerRef.current?.stopAll();
      geminiAbortRef.current?.abort();
      const nextTapState = transitionState(assistantRef.current, { type: 'BARGE_IN_OR_TAP' });
      assistantRef.current = nextTapState;
      setAssistant(nextTapState);
      audioCaptureRef.current?.forceStartListening();
    } else if (currentState === 'OBSERVING' || currentState === 'QUIET') {
      // Push-to-talk: start listening
      const nextTapState = transitionState(assistantRef.current, { type: 'BARGE_IN_OR_TAP' });
      assistantRef.current = nextTapState;
      setAssistant(nextTapState);
      audioCaptureRef.current?.forceStartListening();
    } else if (currentState === 'LISTENING') {
      // End capture now and send
      audioCaptureRef.current?.forceEndCaptureNow();
    }
  };

  /**
   * Select language (English, Hindi, or Marathi)
   */
  const selectLanguage = (newLang: LanguageCode, e: React.MouseEvent) => {
    e.stopPropagation();
    audioCaptureRef.current?.setLanguage(newLang);
    setAssistant((prev) =>
      transitionState(prev, { type: 'SET_LANGUAGE', language: newLang })
    );
  };

  const renderLanguageSelector = () => (
    <div
      role="group"
      aria-label="Language"
      className="inline-flex items-center bg-paper-2 border border-line rounded-xl p-1 gap-1 shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      {LANGUAGE_OPTIONS.map((opt) => {
        const active = assistant.language === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={(e) => selectLanguage(opt.code, e)}
            aria-pressed={active}
            aria-label={`Switch language to ${opt.name}`}
            className={`min-h-[48px] min-w-[48px] inline-flex items-center justify-center text-[18px] px-3.5 py-2 rounded-lg font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
              active
                ? 'bg-brand text-white hover:bg-brand-hover'
                : 'bg-transparent text-ink hover:bg-lavender'
            }`}
          >
            {opt.shortLabel}
          </button>
        );
      })}
    </div>
  );

  // Ensure video element receives the stream as soon as active screen mounts into DOM
  useEffect(() => {
    if (hasStarted && videoRef.current && mediaStreamRef.current) {
      const v = videoRef.current;
      if (v.srcObject !== mediaStreamRef.current) {
        v.srcObject = mediaStreamRef.current;
        v.muted = true;
        v.setAttribute('playsinline', 'true');
        v.play().catch(() => {});
      }
    }
  }, [hasStarted]);

  /**
   * Toggle Quiet mode via button
   */
  const toggleQuietMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const willBeQuiet = !assistantRef.current.isQuiet;
    const currentLang = assistantRef.current.language;

    audioCaptureRef.current?.cancelCurrentSpeech();
    audioPlayerRef.current?.stopAll();
    geminiAbortRef.current?.abort();

    const nextQuietState = transitionState(assistantRef.current, { type: 'TOGGLE_QUIET' });
    const nextToken = nextQuietState.requestToken;
    assistantRef.current = nextQuietState;
    setAssistant(nextQuietState);

    const announcement = pickLang(currentLang, {
      en: willBeQuiet ? 'Quiet mode on' : 'Quiet mode off',
      hi: willBeQuiet ? 'शांत मोड चालू' : 'शांत मोड बंद',
      mr: willBeQuiet ? 'शांत मोड सुरू' : 'शांत मोड बंद',
    });

    audioPlayerRef.current?.speak(announcement, {
      lang: currentLang,
      requestToken: nextToken,
    });
  };

  // Load Demo Mode manifest on mount & handle ?autostart=1 or ?demo=1 query parameters
  useEffect(() => {
    let active = true;
    loadDemoManifest().then((manifest) => {
      if (!active) return;
      demoSamplesRef.current = manifest.items;
      setDemoSamples(manifest.items);
      if (manifest.items.length > 0 && !activeDemoSampleRef.current) {
        setActiveDemoSample(manifest.items[0]);
        activeDemoSampleRef.current = manifest.items[0];
      }
    });

    if (!autostartAttemptedRef.current) {
      const params = new URLSearchParams(window.location.search);
      if (parseDemoQueryFlag(window.location.search)) {
        autostartAttemptedRef.current = true;
        enterDemoMode({ speakWelcome: false });
      } else if (params.get('autostart') === '1' && !hasStarted) {
        autostartAttemptedRef.current = true;
        startAssistant();
      }
    }
    return () => {
      active = false;
    };
  }, [hasStarted, enterDemoMode]);

  // Fetch /api/health once on mount to detect whether Gemini & Gnani keys are configured
  useEffect(() => {
    let active = true;
    const promise = fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const parsed = parseHealthResponse(data);
        setKeyStatus(parsed);
        const nextEffective = computeEffectiveKeyStatus(
          parsed,
          manualGeminiSet,
          manualGnaniSet
        );
        effectiveKeysRef.current = nextEffective;
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        const demoNow = !nextEffective.hasGemini || offlineNow || parseDemoQueryFlag(window.location.search);
        audioPlayerRef.current?.setGnaniAvailable(nextEffective.hasGnani && !demoNow);
      })
      .catch(() => {
        if (!active) return;
        const fallbackStatus = parseHealthResponse(null);
        setKeyStatus(fallbackStatus);
        const nextEffective = computeEffectiveKeyStatus(
          fallbackStatus,
          manualGeminiSet,
          manualGnaniSet
        );
        effectiveKeysRef.current = nextEffective;
        audioPlayerRef.current?.setGnaniAvailable(nextEffective.hasGnani && !isDemoModeRef.current);
      });
    healthCheckPromiseRef.current = promise;
    return () => {
      active = false;
    };
  }, []);

  // Offline / Online listeners: speak short notice and auto-switch to Demo Mode when offline
  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
      geminiAbortRef.current?.abort();
      audioPlayerRef.current?.setGnaniAvailable(false);
      const lang = assistantRef.current.language;
      const notice = getOfflineNotice(lang);
      setErrorMessage(notice);
      setAssistant((prev) => ({
        ...prev,
        lastSpokenText: notice,
      }));
      audioPlayerRef.current?.speak(notice, {
        lang,
        requestToken: assistantRef.current.requestToken,
        skipSanitize: true,
      });
    };
    const handleOnline = () => {
      setIsOffline(false);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // 1. Initial Launch / Start Screen
  if (!hasStarted) {
    return (
      <main
        className="w-screen h-[100dvh] bg-paper text-ink text-[18px] flex flex-col justify-between p-5 sm:p-8 select-none cursor-pointer overflow-y-auto overflow-x-hidden"
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('input, button, a, form')) return;
          startAssistant();
        }}
      >
        {/* Header */}
        <header className="flex items-center justify-between pt-1 gap-4 shrink-0">
          <span className="font-serif-heading text-3xl sm:text-4xl tracking-tight text-ink font-semibold whitespace-nowrap shrink-0">
            Nayan
          </span>
          {renderLanguageSelector()}
        </header>

        {/* Center Prompt */}
        <div className="flex-1 flex flex-col items-center justify-center text-center px-2 py-6 gap-5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              startAssistant();
            }}
            className="min-h-[48px] flex flex-col items-center justify-center text-center cursor-pointer rounded-2xl p-5 hover:bg-paper-2/60 transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            aria-label="Tap to start Nayan"
          >
            <div className="mb-5">
              <Orb state="OBSERVING" />
            </div>
            <h1 className="font-serif-heading text-[32px] sm:text-[40px] font-medium text-ink mb-3 leading-tight max-w-lg text-balance">
              {pickLang(assistant.language, {
                en: 'One sentence instead of menus',
                hi: 'मेनू के बजाय बस एक वाक्य',
                mr: 'मेनूऐवजी फक्त एक वाक्य',
              })}
            </h1>
            <p className="text-[18px] text-ink max-w-md leading-relaxed">
              {pickLang(assistant.language, {
                en: 'Tap anywhere to start. Hands-free voice guide describes what is ahead and answers questions.',
                hi: 'शुरू करने के लिए कहीं भी टैप करें। यह हैंड्स-फ़्री वॉइस गाइड सामने क्या है बताती है और सवालों के जवाब देती है।',
                mr: 'सुरू करण्यासाठी कुठेही टॅप करा. ही हँड्स-फ्री व्हॉइस गाइड समोर काय आहे ते सांगते आणि प्रश्नांची उत्तरे देते.',
              })}
            </p>
            <p className="mt-2.5 text-[18px] font-medium text-ink-muted max-w-md leading-relaxed">
              {pickLang(assistant.language, {
                en: 'Say "Read this" to read notes, medicine packs, food labels, or bills aloud.',
                hi: 'नोट, दवा की पट्टी, खाने के पैकेट या बिल सुनने के लिए "पढ़ो" कहें।',
                mr: 'नोटा, औषधांचे पाकीट, खाद्यपदार्थ किंवा बिल ऐकण्यासाठी "वाचून दाखव" म्हणा.',
              })}
            </p>
          </button>

          {(effectiveKeys.isKeylessBannerVisible || isDemoMode) && (
            <section
              className="w-full max-w-sm bg-paper-2 border-2 border-ink/25 rounded-xl p-5 text-left shadow-sm space-y-3.5"
              aria-label="Keyless demo status"
              onClick={(e) => e.stopPropagation()}
            >
              {isDemoMode && (
                <div
                  role="status"
                  className="inline-block bg-demo text-ink border border-ink/25 text-xs font-bold tracking-wide uppercase px-2.5 py-1 rounded"
                >
                  {DEMO_BADGE_COPY[assistant.language] || DEMO_BADGE_COPY.en}
                </div>
              )}
              <p className="text-[18px] font-semibold text-ink leading-snug">
                {pickLang(assistant.language, {
                  en: 'Live AI keys not set. Demo mode available.',
                  hi: 'लाइव एआई कुंजी सेट नहीं हैं। डेमो मोड उपलब्ध है।',
                  mr: 'लाइव्ह एआय की सेट केलेल्या नाहीत. डेमो मोड उपलब्ध आहे.',
                })}
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  enterDemoMode({ speakWelcome: true });
                }}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 py-3 px-4 bg-brand hover:bg-brand-hover active:scale-[0.99] text-white text-[18px] font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>
                  {pickLang(assistant.language, {
                    en: 'Try demo',
                    hi: 'डेमो आज़माएँ',
                    mr: 'डेमो पहा',
                  })}
                </span>
              </button>
            </section>
          )}

          {isDeployed && (
            <div
              className="w-full max-w-sm space-y-2.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-expanded={showManualKeys}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowManualKeys((prev) => !prev);
                }}
                className="w-full min-h-[48px] flex items-center justify-between px-4 py-3 bg-paper-2 hover:bg-lavender border border-line rounded-lg text-[18px] font-semibold text-ink transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                <span>
                  {pickLang(assistant.language, {
                    en: 'Use your own API keys',
                    hi: 'अपनी एपीआई कुंजी जोड़ें',
                    mr: 'तुमच्या स्वतःच्या एपीआई की वापरा',
                  })}
                </span>
                {showManualKeys ? (
                  <ChevronUp className="w-4 h-4 text-ink" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-ink" aria-hidden="true" />
                )}
              </button>
              {showManualKeys && (
                <ManualApiKeysBox
                  compact
                  language={assistant.language}
                  onKeysChanged={() => setKeysRevision((r) => r + 1)}
                />
              )}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              aria-live="assertive"
              className="px-4 py-3 bg-paper-2 border-2 border-danger text-danger text-[18px] font-semibold rounded-lg max-w-sm"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="text-center pb-1 shrink-0">
          <p className="text-[18px] text-ink-muted">
            Hands-free voice guide
          </p>
        </footer>
      </main>
    );
  }

  // 2. Active Single-Screen Experience
  const isTurnPending =
    assistant.state === 'LISTENING' ||
    assistant.state === 'TRANSCRIBING' ||
    assistant.state === 'THINKING';

  const previewBadgeMode: 'LIVE' | 'DEMO' | 'NO CAMERA' = isDemoMode
    ? 'DEMO'
    : hasRealCamera && !uploadedPhoto
    ? 'LIVE'
    : 'NO CAMERA';

  return (
    <main
      data-state={assistant.state}
      className="w-screen h-[100dvh] bg-paper text-ink text-[18px] flex flex-col justify-between px-4 py-1.5 sm:px-6 sm:py-2 gap-1 select-none overflow-y-auto overflow-x-hidden touch-manipulation"
      onClick={handleScreenTap}
      role="application"
      aria-label="Nayan active camera screen. Tap anywhere to talk, double-tap for quiet mode."
    >
      {/* 1. Header row */}
      <header className="flex flex-wrap items-center justify-between shrink-0 min-h-[48px] gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="font-serif-heading text-2xl sm:text-3xl tracking-tight text-ink font-semibold whitespace-nowrap shrink-0">
            Nayan
          </span>
          {isDemoMode && (
            <span
              role="status"
              data-testid="demo-mode-badge"
              className="inline-flex items-center px-2.5 py-1 bg-demo text-ink border border-ink/25 text-xs font-bold tracking-wide uppercase rounded shrink-0"
            >
              {DEMO_BADGE_COPY[assistant.language] || DEMO_BADGE_COPY.en}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowDiagnostics((prev) => !prev);
            }}
            aria-expanded={showDiagnostics}
            aria-label="Toggle API diagnostics"
            className={`min-h-[48px] min-w-[48px] inline-flex items-center justify-center gap-1.5 text-[18px] px-3.5 py-2 border rounded-lg font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
              showDiagnostics
                ? 'bg-brand text-white border-brand hover:bg-brand-hover'
                : 'bg-paper-2 text-ink border-line hover:bg-lavender'
            }`}
          >
            <Activity className="w-4 h-4" aria-hidden="true" />
            <span>API</span>
          </button>
          {renderLanguageSelector()}
        </div>
      </header>

      {(activeKeylessBanner || offerDemoMode) && (
        <section
          className="mx-auto w-full max-w-xl bg-paper-2 border-2 border-ink/25 rounded-xl px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 shrink-0"
          aria-label="Fallback demo offer"
          role="status"
          aria-live="polite"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-[18px] font-semibold text-ink leading-snug">
            {isOffline
              ? getOfflineNotice(assistant.language)
              : offerDemoMode
              ? pickLang(assistant.language, {
                  en: 'Live AI unavailable. You can retry or switch to Demo Mode.',
                  hi: 'लाइव एआई उपलब्ध नहीं है। दोबारा कोशिश करें या डेमो मोड आज़माएँ।',
                  mr: 'लाइव्ह एआय उपलब्ध नाही. पुन्हा प्रयत्न करा किंवा डेमो मोड वापरा.',
                })
              : pickLang(assistant.language, {
                  en: 'Live AI keys not set. Demo mode available.',
                  hi: 'लाइव एआई कुंजी सेट नहीं हैं। डेमो मोड उपलब्ध है।',
                  mr: 'लाइव्ह एआय की सेट केलेल्या नाहीत. डेमो मोड उपलब्ध आहे.',
                })}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            {!isDemoMode && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  enterDemoMode({ speakWelcome: true });
                }}
                className="min-h-[48px] inline-flex items-center justify-center text-[18px] font-semibold px-4 py-2 bg-brand text-white rounded-lg hover:bg-brand-hover cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                {pickLang(assistant.language, {
                  en: 'Try Demo Mode',
                  hi: 'डेमो मोड',
                  mr: 'डेमो मोड',
                })}
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveKeylessBanner(false);
                setOfferDemoMode(false);
              }}
              className="min-h-[48px] inline-flex items-center justify-center text-[18px] font-semibold px-4 py-2 border border-ink rounded-lg bg-paper hover:bg-lavender text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            >
              {pickLang(assistant.language, {
                en: 'Dismiss',
                hi: 'बंद करें',
                mr: 'बंद करा',
              })}
            </button>
          </div>
        </section>
      )}

      {errorMessage && (
        <button
          type="button"
          role="alert"
          aria-live="assertive"
          onClick={(e) => {
            e.stopPropagation();
            setErrorMessage(null);
          }}
          className="mx-auto min-h-[48px] px-4 py-2.5 bg-paper-2 border-2 border-danger text-danger text-[18px] font-semibold rounded-xl max-w-xl text-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
        >
          {errorMessage}
        </button>
      )}

      {showDiagnostics && (
        <div
          className="fixed inset-x-0 top-16 z-30 flex justify-center px-4 max-h-[80dvh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm space-y-3 shadow-lg rounded-xl">
            {isDeployed && (
              <ManualApiKeysBox
                compact
                language={assistant.language}
                onKeysChanged={() => setKeysRevision((r) => r + 1)}
              />
            )}
            <ConfigDiagnostics
              manualGeminiSet={manualGeminiSet}
              manualGnaniSet={manualGnaniSet}
              onConfigLoaded={(cfg) => {
                if (cfg.runtime && cfg.runtime !== serverRuntime) {
                  setServerRuntime(cfg.runtime);
                }
              }}
            />
          </div>
        </div>
      )}

      {/* 2. Camera / Sample Preview Card */}
      <div className="w-full flex-1 min-h-[195px] sm:min-h-[260px] flex items-center justify-center">
        <div className="relative w-full max-w-[460px] sm:max-w-[680px] md:max-w-[860px] h-full min-h-[195px] sm:min-h-[260px] max-h-[32dvh] sm:max-h-[34dvh] bg-paper-2 rounded-xl border-2 border-ink/20 overflow-hidden flex items-center justify-center shadow-xs">
          {uploadedPhoto ? (
            <img
              src={uploadedPhoto.previewUrl}
              alt={uploadedPhoto.fileName}
              className="w-full h-full object-contain bg-paper-2 pb-14 sm:pb-0"
            />
          ) : isDemoMode && activeDemoSample ? (
            <img
              src={activeDemoSample.image}
              alt={activeDemoSample.title[assistant.language] || activeDemoSample.title.en}
              className="w-full h-full object-contain bg-paper-2 pb-14 sm:pb-0"
            />
          ) : (
            <video
              ref={(el) => {
                videoRef.current = el;
                if (el && mediaStreamRef.current && el.srcObject !== mediaStreamRef.current) {
                  el.srcObject = mediaStreamRef.current;
                  el.muted = true;
                  el.setAttribute('playsinline', 'true');
                  el.play().catch(() => {});
                }
              }}
              onLoadedMetadata={(e) => {
                e.currentTarget.play().catch(() => {});
              }}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
              aria-hidden="true"
            />
          )}

          {/* Top-left preview status indicator: LIVE only when a real camera stream is active */}
          <div
            data-testid="preview-status-badge"
            className={`absolute top-3 left-3 inline-flex items-center px-2.5 py-1 rounded text-xs font-bold tracking-wider uppercase ${
              previewBadgeMode === 'LIVE'
                ? 'bg-forest text-white'
                : previewBadgeMode === 'DEMO'
                ? 'bg-demo text-ink border border-ink/25'
                : 'bg-paper text-ink border border-ink/30'
            }`}
          >
            {previewBadgeMode}
          </div>

          {/* Photo upload trigger shown when camera is unavailable, in Demo Mode, or inspecting a photo */}
          {(!hasRealCamera || isDemoMode || uploadedPhoto !== null) && (
            <div
              className="absolute bottom-3 right-3 flex items-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                ref={photoUploadInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                onChange={handlePhotoUpload}
                className="sr-only"
                aria-label="Upload a photo to read"
                data-testid="photo-upload-input"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  photoUploadInputRef.current?.click();
                }}
                className="min-h-[48px] inline-flex items-center gap-2 px-4 py-2 bg-paper hover:bg-lavender text-ink border-2 border-ink rounded-lg text-[18px] font-semibold shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>
                  {pickLang(assistant.language, {
                    en: 'Upload a photo',
                    hi: 'फोटो अपलोड करें',
                    mr: 'फोटो अपलोड करा',
                  })}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3. Caption block: display heading + transcript + read status */}
      <div
        className={`w-full max-w-3xl mx-auto px-4 py-1 sm:py-1.5 text-center shrink-0 min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
          readBannerTone === 'valid'
            ? 'bg-paper-2 border-2 border-forest'
            : readBannerTone === 'expired'
            ? 'bg-paper-2 border-2 border-danger'
            : ''
        }`}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {readBannerTone === 'valid' && (
          <span className="inline-flex items-center px-2.5 py-0.5 bg-forest text-white text-xs font-bold tracking-wider uppercase rounded">
            VALID
          </span>
        )}
        {readBannerTone === 'expired' && (
          <span className="inline-flex items-center px-2.5 py-0.5 bg-danger text-white text-xs font-bold tracking-wider uppercase rounded">
            EXPIRED
          </span>
        )}
        <p
          data-testid="assistant-caption"
          className={`font-serif-heading text-[20px] sm:text-[23px] font-medium leading-snug max-w-2xl transition-colors duration-200 ${
            isTurnPending ? 'text-ink-muted' : 'text-ink'
          }`}
        >
          {assistant.lastSpokenText ||
            pickLang(assistant.language, {
              en: 'Nayan is right here...',
              hi: 'नयन सुन रही है...',
              mr: 'नयन ऐकत आहे...',
            })}
        </p>
        {(interimTranscript || assistant.lastTranscript) && (
          <p className="text-[18px] text-ink-muted font-sans line-clamp-1 max-w-xl">
            You: {interimTranscript || assistant.lastTranscript}
          </p>
        )}
      </div>

      {/* Demo Samples Strip (shown cleanly in Demo Mode or when camera is unavailable/offered) */}
      {(isDemoMode || offerDemoMode || cameraUnavailableReason !== null) &&
        demoSamples.length > 0 && (
          <section
            aria-label="Demo samples"
            className="w-full max-w-5xl mx-auto px-1 py-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-stretch gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-5 sm:overflow-visible sm:pb-0">
              {demoSamples.map((sample) => {
                const isSelected = activeDemoSample?.id === sample.id && !uploadedPhoto;
                const title = sample.title[assistant.language] || sample.title.en;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    data-testid={`demo-sample-${sample.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      runDemoSample(sample);
                    }}
                    className={`min-h-[48px] flex flex-col items-start min-w-[144px] sm:min-w-0 px-2 py-1 rounded-xl border text-left transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                      isSelected
                        ? 'bg-lavender border-2 border-brand text-ink'
                        : 'bg-paper-2 border-line hover:border-brand text-ink'
                    }`}
                  >
                    <img
                      src={sample.image}
                      alt={title}
                      className="w-full h-7 object-cover rounded bg-paper mb-1"
                    />
                    <span className="text-[18px] font-semibold text-ink leading-tight line-clamp-2">
                      {title}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

      {/* 4. Voice Orb + Chips + Quick Actions */}
      <div className="w-full flex flex-col items-center justify-center shrink-0 py-0 gap-1.5">
        <Orb state={assistant.state} orbRef={orbRef} />

        {/* Tappable suggested-question chips & browser SpeechRecognition fallback */}
        {(micUnavailableReason !== null || isDemoMode || cameraUnavailableReason !== null) && (
          <div
            className="w-full max-w-4xl flex flex-wrap items-center justify-center gap-2 px-1"
            onClick={(e) => e.stopPropagation()}
          >
            {hasBrowserSpeechRecognition() && !isOffline && (
              <button
                type="button"
                onClick={triggerFallbackSpeechRecognition}
                className="min-h-[48px] inline-flex items-center gap-2 text-[18px] font-semibold px-4 py-2 bg-paper-2 border-2 border-ink text-ink rounded-lg hover:bg-lavender cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>
                  {pickLang(assistant.language, {
                    en: 'Speak now',
                    hi: 'बोलें',
                    mr: 'बोला',
                  })}
                </span>
              </button>
            )}
            {getSuggestedQuestions(assistant.language).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  askDirectQuestion(chip.prompt);
                }}
                className="min-h-[48px] inline-flex items-center text-[18px] font-medium px-4 py-2 bg-lavender border border-brand/35 text-ink rounded-lg hover:border-brand hover:bg-paper-2 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {/* Quick Question / Actions Bar */}
        <div
          className="w-full max-w-2xl flex flex-col items-center gap-2 px-1"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const prompt = pickLang(assistant.language, {
                  en: "Tell me what's in front of me",
                  hi: 'मेरे सामने क्या है बताइए',
                  mr: 'माझ्या समोर काय आहे सांगा',
                });
                askDirectQuestion(prompt);
              }}
              disabled={assistant.state === 'THINKING'}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 bg-brand hover:bg-brand-hover active:scale-[0.98] text-white text-[18px] font-semibold rounded-lg transition-all shadow-xs cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label={pickLang(assistant.language, {
                en: "Tell me what's in front of me",
                hi: 'मेरे सामने क्या है बताइए',
                mr: 'माझ्या समोर काय आहे सांगा',
              })}
            >
              <Eye className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>
                {pickLang(assistant.language, {
                  en: "Tell me what's in front of me",
                  hi: 'सामने क्या है बताइए',
                  mr: 'माझ्या समोर काय आहे सांगा',
                })}
              </span>
            </button>

            <button
              type="button"
              data-testid="read-this-button"
              onClick={(e) => {
                e.stopPropagation();
                const prompt = pickLang(assistant.language, {
                  en: 'Read this',
                  hi: 'यह पढ़ो',
                  mr: 'वाचून दाखवा',
                });
                askDirectQuestion(prompt);
              }}
              disabled={assistant.state === 'THINKING'}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 bg-lavender hover:bg-paper-2 active:scale-[0.98] text-ink border-2 border-brand text-[18px] font-semibold rounded-lg transition-all shadow-xs cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label={pickLang(assistant.language, {
                en: 'Read this',
                hi: 'यह पढ़ो',
                mr: 'वाचून दाखवा',
              })}
            >
              <BookOpen className="w-5 h-5 shrink-0 text-brand" aria-hidden="true" />
              <span>
                {pickLang(assistant.language, {
                  en: 'Read this',
                  hi: 'यह पढ़ो',
                  mr: 'वाचून दाखवा',
                })}
              </span>
            </button>
          </div>

          {/* Accessible typed question query input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customQuestion.trim()) {
                askDirectQuestion(customQuestion);
                setCustomQuestion('');
              }
            }}
            className="w-full flex items-center gap-2"
          >
            <input
              type="text"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder={pickLang(assistant.language, {
                en: 'Or type a question...',
                hi: 'या सवाल टाइप कीजिए...',
                mr: 'किंवा प्रश्न टाइप करा...',
              })}
              className="flex-1 min-h-[48px] text-[18px] px-4 py-2 bg-paper-2 border border-line rounded-lg text-ink focus:outline-none focus:border-brand focus:bg-paper placeholder:text-ink-muted focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label="Type a question for Nayan"
            />
            <button
              type="submit"
              disabled={!customQuestion.trim() || assistant.state === 'THINKING'}
              className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center p-3 bg-paper-2 hover:bg-lavender border border-line rounded-lg text-ink disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              aria-label="Send question"
            >
              <Send className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>

      {/* 5. Footer */}
      <footer className="w-full flex items-center justify-between shrink-0 pt-1 border-t border-line gap-3">
        <span className="text-[18px] text-ink-muted tracking-tight">
          Hands-free voice guide
        </span>

        <button
          type="button"
          onClick={toggleQuietMode}
          className={`min-h-[48px] inline-flex items-center text-[18px] px-4 py-2 rounded-lg font-semibold border border-line transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
            assistant.isQuiet
              ? 'bg-brand text-white border-brand hover:bg-brand-hover'
              : 'bg-paper-2 text-ink hover:bg-lavender'
          }`}
          aria-label={assistant.isQuiet ? 'Turn quiet mode off' : 'Turn quiet mode on'}
        >
          {assistant.isQuiet
            ? pickLang(assistant.language, {
                en: 'Quiet: ON',
                hi: 'शांत मोड चालू',
                mr: 'शांत मोड सुरू',
              })
            : pickLang(assistant.language, {
                en: 'Quiet mode',
                hi: 'शांत मोड',
                mr: 'शांत मोड',
              })}
        </button>
      </footer>
    </main>
  );
}
