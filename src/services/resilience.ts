/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LanguageCode } from '../state/machine';

export type CameraUnavailableReason = 'insecure_origin' | 'camera_denied' | 'camera_unavailable';
export type MicUnavailableReason = 'mic_denied' | 'mic_unavailable' | 'stt_failed';

export const CLIENT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export function classifyCameraFailure(params: {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
  error?: unknown;
}): CameraUnavailableReason {
  if (!params.isSecureContext) {
    return 'insecure_origin';
  }
  const errName =
    params.error && typeof params.error === 'object'
      ? String((params.error as { name?: unknown }).name || '')
      : '';
  const errMsg =
    params.error && typeof params.error === 'object'
      ? String((params.error as { message?: unknown }).message || '')
      : String(params.error || '');

  if (
    /NotAllowedError|PermissionDeniedError/i.test(errName) ||
    /permission|denied|not\s*allowed/i.test(errMsg)
  ) {
    return 'camera_denied';
  }
  return 'camera_unavailable';
}

export function getCameraFallbackNotice(
  reason: CameraUnavailableReason,
  lang: LanguageCode
): string {
  if (reason === 'insecure_origin') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi insecure-origin notice
      return 'यह पता सुरक्षित एचटीटीपीएस नहीं है, इसलिए कैमरा बंद है। आप फोटो अपलोड कर सकती हैं या डेमो मोड आज़मा सकती हैं।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi insecure-origin notice
      return 'हा पत्ता सुरक्षित एचटीटीपीएस नाही, त्यामुळे कॅमेरा सुरू होऊ शकत नाही. तुम्ही फोटो अपलोड करू शकता किंवा डेमो मोड वापरू शकता.';
    }
    return 'Camera access requires HTTPS or localhost. You can upload a photo or use Demo Mode instead.';
  }

  if (reason === 'camera_denied') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi camera-denied notice
      return 'कैमरा की अनुमति नहीं मिली। आप फोटो अपलोड कर सकती हैं या डेमो मोड उपयोग कर सकती हैं।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi camera-denied notice
      return 'कॅमेऱ्याची परवानगी नाकारली गेली आहे. तुम्ही फोटो अपलोड करू शकता किंवा डेमो मोड वापरू शकता.';
    }
    return 'Camera permission was denied. You can upload a photo or use Demo Mode instead.';
  }

  if (lang === 'hi') {
    // TODO: Proofread Hindi camera-unavailable notice
    return 'इस डिवाइस पर कैमरा उपलब्ध नहीं है। आप फोटो अपलोड कर सकती हैं या डेमो मोड उपयोग कर सकती हैं।';
  }
  if (lang === 'mr') {
    // TODO: Proofread Marathi camera-unavailable notice
    return 'या डिव्हाइसवर कॅमेरा उपलब्ध नाही. तुम्ही फोटो अपलोड करू शकता किंवा डेमो मोड वापरू शकता.';
  }
  return 'No live camera is available right now. You can upload a photo or try Demo Mode instead.';
}

export function getMicFallbackNotice(
  reason: MicUnavailableReason,
  lang: LanguageCode
): string {
  if (reason === 'mic_denied') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi mic-denied notice
      return 'माइक्रोफोन की अनुमति नहीं मिली। नीचे दिए सवाल बटन या टाइप बॉक्स का उपयोग करें।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi mic-denied notice
      return 'मायक्रोफोनची परवानगी मिळाली नाही. खालील प्रश्न बटणे किंवा टाइप बॉक्स वापरा.';
    }
    return 'Microphone access was denied. Tap a suggested question or type below.';
  }

  if (reason === 'stt_failed') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi STT-failed notice
      return 'आवाज़ समझने में दिक्कत हुई। आप नीचे दिए सवाल चुन सकती हैं या टाइप कर सकती हैं।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi STT-failed notice
      return 'आवाज समजण्यात अडचण आली. तुम्ही खालील प्रश्न निवडू शकता किंवा टाइप करू शकता.';
    }
    return 'Speech recognition had trouble hearing that. Tap a suggested question or type below.';
  }

  if (lang === 'hi') {
    // TODO: Proofread Hindi mic-unavailable notice
    return 'माइक्रोफोन उपलब्ध नहीं है। नीचे दिए सवाल बटन या टाइप बॉक्स का उपयोग करें।';
  }
  if (lang === 'mr') {
    // TODO: Proofread Marathi mic-unavailable notice
    return 'मायक्रोफोन उपलब्ध नाही. खालील प्रश्न बटणे किंवा टाइप बॉक्स वापरा.';
  }
  return 'Microphone is unavailable. Tap a suggested question or type below.';
}

export function getOfflineNotice(lang: LanguageCode): string {
  if (lang === 'hi') {
    // TODO: Proofread Hindi offline notice
    return 'इंटरनेट कनेक्शन नहीं है। अब मैं डेमो मोड पर जा रही हूँ ताकि आप नमूना परिणाम सुन सकें।';
  }
  if (lang === 'mr') {
    // TODO: Proofread Marathi offline notice
    return 'इंटरनेट कनेक्शन नाही आहे. नमुना निकाल ऐकण्यासाठी मी डेमो मोड सुरू करत आहे.';
  }
  return 'You are offline. Switching to Demo Mode so you can try sample results.';
}

export function getGeminiFallbackNotice(
  details: { status?: number; code?: string },
  lang: LanguageCode
): string {
  if (details.status === 413 || details.code === 'payload_too_large') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi 413 notice
      return 'यह तस्वीर दो मेगाबाइट से बड़ी है। कृपया छोटी तस्वीर चुनें या डेमो मोड आज़माएँ।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi 413 notice
      return 'हा फोटो दोन मेगाबाइटपेक्षा मोठा आहे. कृपया लहान फोटो निवडा किंवा डेमो मोड वापरा.';
    }
    return 'That photo is larger than two megabytes. Please pick a smaller photo or try Demo Mode.';
  }

  if (details.status === 429 || details.code === 'rate_limited') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi 429 notice
      return 'अभी बहुत ज़्यादा अनुरोध आ रहे हैं। कुछ सेकंड बाद फिर कोशिश करें या डेमो मोड आज़माएँ।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi 429 notice
      return 'सध्या खूप जास्त विनंत्या येत आहेत. काही सेकंदांनी पुन्हा प्रयत्न करा किंवा डेमो मोड वापरा.';
    }
    return 'Too many requests right now. Please wait a moment and try again, or try Demo Mode.';
  }

  if (details.status === 504 || details.code === 'timeout') {
    if (lang === 'hi') {
      // TODO: Proofread Hindi timeout notice
      return 'जवाब आने में समय लग गया। कृपया फिर से कोशिश करें या डेमो मोड आज़माएँ।';
    }
    if (lang === 'mr') {
      // TODO: Proofread Marathi timeout notice
      return 'उत्तर येण्यास खूप वेळ लागला. कृपया पुन्हा प्रयत्न करा किंवा डेमो मोड वापरा.';
    }
    return 'That took too long to respond. Please try again, or try Demo Mode.';
  }

  if (lang === 'hi') {
    // TODO: Proofread Hindi generic retry notice
    return 'मैं अभी यह नहीं देख पा रही हूँ। कृपया दोबारा कोशिश करें या डेमो मोड आज़माएँ।';
  }
  if (lang === 'mr') {
    // TODO: Proofread Marathi generic retry notice
    return 'मी आत्ता हे पाहू शकले नाही. कृपया पुन्हा प्रयत्न करा किंवा डेमो मोड वापरा.';
  }
  return 'I could not reach the vision service just now. Please try again, or try Demo Mode.';
}

export interface SuggestedQuestionChip {
  id: string;
  label: string;
  prompt: string;
}

export function getSuggestedQuestions(lang: LanguageCode): SuggestedQuestionChip[] {
  if (lang === 'hi') {
    // TODO: Proofread Hindi suggested question chips
    return [
      { id: 'front', label: 'सामने क्या है?', prompt: 'मेरे सामने क्या है बताइए' },
      { id: 'read', label: 'इसे पढ़ो', prompt: 'यह क्या लिखा है पढ़ो' },
      { id: 'note', label: 'कौन सा नोट है?', prompt: 'यह कौन सा नोट है?' },
      { id: 'expiry', label: 'एक्सपायरी कब है?', prompt: 'इसकी एक्सपायरी कब है?' },
    ];
  }
  if (lang === 'mr') {
    // TODO: Proofread Marathi suggested question chips
    return [
      { id: 'front', label: 'समोर काय आहे?', prompt: 'माझ्या समोर काय आहे सांगा' },
      { id: 'read', label: 'हे वाचून दाखव', prompt: 'हे काय लिहिलं आहे वाचून दाखव' },
      { id: 'note', label: 'ही कोणती नोट आहे?', prompt: 'ही कोणती नोट आहे?' },
      { id: 'expiry', label: 'मुदत कधी आहे?', prompt: 'याची मुदत कधी आहे?' },
    ];
  }
  return [
    { id: 'front', label: "What's ahead?", prompt: "Tell me what's in front of me" },
    { id: 'read', label: 'Read this', prompt: 'Read this' },
    { id: 'note', label: 'What note is this?', prompt: 'What note is this?' },
    { id: 'expiry', label: 'Check expiry', prompt: 'When does this expire?' },
  ];
}

export function validateClientImageFile(file: {
  size: number;
  type: string;
}): { ok: true } | { ok: false; reason: 'too_large' | 'unsupported_type' } {
  const mime = (file.type || '').toLowerCase();
  if (mime && mime !== 'image/jpeg' && mime !== 'image/jpg' && mime !== 'image/png' && mime !== 'image/webp') {
    return { ok: false, reason: 'unsupported_type' };
  }
  if (file.size > CLIENT_MAX_UPLOAD_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  return { ok: true };
}
