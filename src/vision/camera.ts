/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createSimulatedMediaStream } from './frames';
import {
  classifyCameraFailure,
  type CameraUnavailableReason,
} from '../services/resilience';

export interface MediaDevicesLike {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  enumerateDevices?: () => Promise<Array<{ kind: string; deviceId: string; label?: string }>>;
}

const REAR_CAMERA_LABEL_RE = /\b(back|rear|environment|world|external)\b|facing\s*back/i;
const FRONT_CAMERA_LABEL_RE = /\b(front|user|selfie|facetime)\b|facing\s*front/i;

export function pickRearCameraDeviceId(
  devices: Array<{ kind: string; deviceId: string; label?: string }>
): string | null {
  const videoInputs = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
  if (videoInputs.length === 0) return null;

  const explicitRear = videoInputs.find((d) => d.label && REAR_CAMERA_LABEL_RE.test(d.label));
  if (explicitRear) return explicitRear.deviceId;

  // On mobile phones with 2+ cameras when labels lack "back", browsers commonly list
  // front first and rear second, or only non-front cameras when filtering out front.
  const nonFront = videoInputs.find((d) => d.label && !FRONT_CAMERA_LABEL_RE.test(d.label));
  if (nonFront && videoInputs.some((d) => d.label && FRONT_CAMERA_LABEL_RE.test(d.label))) {
    return nonFront.deviceId;
  }

  return null;
}

const DEFAULT_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function stopStream(stream: MediaStream | null | undefined) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => track.stop());
  } catch {
    // ignore
  }
}

function isFrontFacingTrack(stream: MediaStream): boolean {
  try {
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) return false;
    const facing = videoTrack.getSettings?.().facingMode;
    if (facing === 'user') return true;
    const label = videoTrack.label || '';
    return FRONT_CAMERA_LABEL_RE.test(label) && !REAR_CAMERA_LABEL_RE.test(label);
  } catch {
    return false;
  }
}

function hasAudioTrack(stream: MediaStream): boolean {
  try {
    return typeof stream.getAudioTracks === 'function' && stream.getAudioTracks().length > 0;
  } catch {
    return false;
  }
}

/**
 * Acquires a rear/back camera + microphone MediaStream on mobile devices,
 * falling back cleanly to any available camera (desktops/laptops) or simulated stream.
 */
export async function acquireRearCameraStream(
  mediaDevices: MediaDevicesLike | undefined = typeof navigator !== 'undefined'
    ? navigator.mediaDevices
    : undefined,
  fallbackStreamFactory: () => MediaStream = createSimulatedMediaStream
): Promise<MediaStream> {
  const result = await acquireRearCameraStreamWithStatus({
    mediaDevices,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext !== false : true,
    fallbackStreamFactory,
  });
  return result.stream;
}

export interface CameraAcquisitionResult {
  stream: MediaStream;
  isSimulated: boolean;
  unavailableReason: CameraUnavailableReason | null;
  audioAvailable: boolean;
}

/**
 * Acquires a rear/back camera + microphone MediaStream on mobile devices,
 * reporting the failure reason (insecure_origin | camera_denied | camera_unavailable)
 * if live camera hardware cannot be opened.
 */
export async function acquireRearCameraStreamWithStatus(options: {
  mediaDevices?: MediaDevicesLike;
  isSecureContext?: boolean;
  fallbackStreamFactory?: () => MediaStream;
} = {}): Promise<CameraAcquisitionResult> {
  const mediaDevices =
    options.mediaDevices !== undefined
      ? options.mediaDevices
      : typeof navigator !== 'undefined'
      ? navigator.mediaDevices
      : undefined;
  const isSecureContext =
    options.isSecureContext !== undefined
      ? options.isSecureContext
      : typeof window !== 'undefined'
      ? window.isSecureContext !== false
      : true;
  const fallbackStreamFactory = options.fallbackStreamFactory ?? createSimulatedMediaStream;

  if (!isSecureContext || !mediaDevices?.getUserMedia) {
    return {
      stream: fallbackStreamFactory(),
      isSimulated: true,
      unavailableReason: classifyCameraFailure({
        isSecureContext,
        hasMediaDevices: Boolean(mediaDevices?.getUserMedia),
      }),
      audioAvailable: false,
    };
  }

  let lastError: unknown = null;

  // 1. Strictly prefer the back (environment) camera with ideal HD resolution
  try {
    const stream = await mediaDevices.getUserMedia({
      video: {
        facingMode: { exact: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: DEFAULT_AUDIO_CONSTRAINTS,
    });
    return {
      stream,
      isSimulated: false,
      unavailableReason: null,
      audioAvailable: hasAudioTrack(stream),
    };
  } catch (err) {
    lastError = err;
  }

  // 2. Retry strict environment camera without resolution constraints
  try {
    const stream = await mediaDevices.getUserMedia({
      video: {
        facingMode: { exact: 'environment' },
      },
      audio: DEFAULT_AUDIO_CONSTRAINTS,
    });
    return {
      stream,
      isSimulated: false,
      unavailableReason: null,
      audioAvailable: hasAudioTrack(stream),
    };
  } catch (err) {
    lastError = err;
  }

  // 3. Enumerate video devices and select rear camera explicitly if labeled
  if (mediaDevices.enumerateDevices) {
    try {
      const devices = await mediaDevices.enumerateDevices();
      const rearDeviceId = pickRearCameraDeviceId(devices);
      if (rearDeviceId) {
        const stream = await mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: rearDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: DEFAULT_AUDIO_CONSTRAINTS,
        });
        return {
          stream,
          isSimulated: false,
          unavailableReason: null,
          audioAvailable: hasAudioTrack(stream),
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  // 4. Try ideal environment constraint
  try {
    const stream = await mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: DEFAULT_AUDIO_CONSTRAINTS,
    });

    if (isFrontFacingTrack(stream) && mediaDevices.enumerateDevices) {
      try {
        const devices = await mediaDevices.enumerateDevices();
        const detectedRearId = pickRearCameraDeviceId(devices);
        if (detectedRearId) {
          stopStream(stream);
          const switched = await mediaDevices.getUserMedia({
            video: {
              deviceId: { exact: detectedRearId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: DEFAULT_AUDIO_CONSTRAINTS,
          });
          return {
            stream: switched,
            isSimulated: false,
            unavailableReason: null,
            audioAvailable: hasAudioTrack(switched),
          };
        }
      } catch {
        // Keep the working stream if switching failed
      }
    }

    return {
      stream,
      isSimulated: false,
      unavailableReason: null,
      audioAvailable: hasAudioTrack(stream),
    };
  } catch (err) {
    lastError = err;
  }

  // 5. Generic hardware camera fallback (with audio first, then video-only if mic was denied)
  try {
    const genericStream = await mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });

    if (isFrontFacingTrack(genericStream) && mediaDevices.enumerateDevices) {
      try {
        const devices = await mediaDevices.enumerateDevices();
        const detectedRearId = pickRearCameraDeviceId(devices);
        if (detectedRearId) {
          stopStream(genericStream);
          const switched = await mediaDevices.getUserMedia({
            video: { deviceId: { exact: detectedRearId } },
            audio: true,
          });
          return {
            stream: switched,
            isSimulated: false,
            unavailableReason: null,
            audioAvailable: hasAudioTrack(switched),
          };
        }
      } catch {
        // Keep genericStream if rear switch fails
      }
    }

    return {
      stream: genericStream,
      isSimulated: false,
      unavailableReason: null,
      audioAvailable: hasAudioTrack(genericStream),
    };
  } catch (err) {
    lastError = err;
  }

  // 6. Video-only camera in case microphone permission was denied
  try {
    const videoOnlyStream = await mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    return {
      stream: videoOnlyStream,
      isSimulated: false,
      unavailableReason: null,
      audioAvailable: false,
    };
  } catch (err) {
    lastError = err;
  }

  // 7. Audio-only fallback in case camera was denied/missing but microphone works
  let audioOnlyTrack: MediaStreamTrack | null = null;
  try {
    const audioStream = await mediaDevices.getUserMedia({
      video: false,
      audio: DEFAULT_AUDIO_CONSTRAINTS,
    });
    audioOnlyTrack = audioStream.getAudioTracks?.()[0] || null;
  } catch {
    audioOnlyTrack = null;
  }

  const simulated = fallbackStreamFactory();
  if (audioOnlyTrack) {
    try {
      const videoTrack = simulated.getVideoTracks?.()[0];
      if (videoTrack) {
        return {
          stream: new MediaStream([videoTrack, audioOnlyTrack]),
          isSimulated: true,
          unavailableReason: classifyCameraFailure({
            isSecureContext,
            hasMediaDevices: true,
            error: lastError,
          }),
          audioAvailable: true,
        };
      }
    } catch {
      // ignore if MediaStream constructor unavailable in mock environment
    }
  }

  return {
    stream: simulated,
    isSimulated: true,
    unavailableReason: classifyCameraFailure({
      isSecureContext,
      hasMediaDevices: true,
      error: lastError,
    }),
    audioAvailable: false,
  };
}
