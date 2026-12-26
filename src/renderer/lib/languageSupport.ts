import type { LLMModelInfo, LLMProviderName, LLMTestResult } from './api'
import type { SupportedLanguage } from './storage'

export type ModelLanguageCompatibility = 'compatible' | 'incompatible' | 'unverified'

/**
 * Derive backend-backed compatibility status for a model under the given language.
 * Unverified models (e.g. missing backend metadata) are never marked compatible for Hindi.
 */
export function getModelCompatibilityStatus(
  model: Pick<LLMModelInfo, 'language_compatible'> | undefined,
  language: SupportedLanguage
): ModelLanguageCompatibility {
  if (model?.language_compatible === false) return 'incompatible'
  if (language !== 'hi') return 'compatible'
  if (model?.language_compatible === true) return 'compatible'
  return 'unverified'
}

export function formatLanguageCompatibilityMessage(
  code: string | undefined,
  detail: string | undefined,
  language: SupportedLanguage
): string {
  const cleanDetail = (detail || '').trim()

  if (code === 'UNSUPPORTED_LANGUAGE_MODEL') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'The selected model does not support Hindi (hi). Select a Hindi-compatible model in Settings or configure LLM_HINDI_MODELS on the server.',
      es: 'El modelo seleccionado no es compatible con hindi (hi). Elige un modelo compatible en Configuración o configura LLM_HINDI_MODELS en el servidor.',
      ca: 'El model seleccionat no és compatible amb hindi (hi). Trieu un model compatible a Configuració o configureu LLM_HINDI_MODELS al servidor.',
      hi: 'चयनित मॉडल हिन्दी (hi) के लिए समर्थित नहीं है। कृपया सेटिंग्स में हिन्दी-समर्थित मॉडल चुनें या सर्वर पर LLM_HINDI_MODELS कॉन्फ़िगर करें।',
    }
    return cleanDetail ? `${prefix[language]} (${cleanDetail})` : prefix[language]
  }

  if (code === 'UNSUPPORTED_LANGUAGE') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'The selected language is not supported by the server.',
      es: 'El idioma seleccionado no es compatible con el servidor.',
      ca: 'L’idioma seleccionat no és compatible amb el servidor.',
      hi: 'चयनित भाषा सर्वर द्वारा समर्थित नहीं है।',
    }
    return cleanDetail ? `${prefix[language]} (${cleanDetail})` : prefix[language]
  }

  return cleanDetail
}

export function formatSttErrorMessage(
  code: string | undefined,
  detail: string | undefined,
  language: SupportedLanguage | string | undefined
): string {
  const cleanDetail = (detail || '').trim()
  const lang: SupportedLanguage =
    language === 'hi' || language === 'es' || language === 'ca' || language === 'en'
      ? language
      : 'en'

  if (code === 'HINDI_STT_UNAVAILABLE') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'Hindi speech transcription is unavailable. Ensure Whisper is running with a Hindi-capable multilingual model.',
      es: 'La transcripción de voz en hindi no está disponible. Asegúrate de que Whisper esté ejecutándose con un modelo multilingüe compatible con hindi.',
      ca: 'La transcripció de veu en hindi no està disponible. Assegureu-vos que Whisper funcioni amb un model multilingüe compatible amb hindi.',
      hi: 'हिन्दी वॉइस लिप्यंतरण सेवा उपलब्ध नहीं है। सुनिश्चित करें कि Whisper सेवा हिन्दी-समर्थित बहुभाषी मॉडल के साथ चल रही है।',
    }
    return cleanDetail ? `${prefix[lang]} (${cleanDetail})` : prefix[lang]
  }

  if (code === 'UNSUPPORTED_LANGUAGE_MODEL') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'The configured Whisper speech model does not support Hindi transcription. Configure a multilingual Whisper model (e.g. small or medium) or WHISPER_HINDI_MODELS.',
      es: 'El modelo de voz Whisper configurado no admite la transcripción en hindi. Configura un modelo multilingüe de Whisper o WHISPER_HINDI_MODELS.',
      ca: 'El model de veu Whisper configurat no admet la transcripció en hindi. Configureu un model multilingüe de Whisper o WHISPER_HINDI_MODELS.',
      hi: 'कॉन्फ़िगर किया गया Whisper स्पीच मॉडल हिन्दी लिप्यंतरण का समर्थन नहीं करता। कृपया बहुभाषी Whisper मॉडल (जैसे small या medium) या WHISPER_HINDI_MODELS सेट करें।',
    }
    return cleanDetail ? `${prefix[lang]} (${cleanDetail})` : prefix[lang]
  }

  if (code === 'UNSUPPORTED_LANGUAGE') {
    return formatLanguageCompatibilityMessage(code, cleanDetail, lang)
  }

  if (code === 'STT_UNAVAILABLE' || code === 'WHISPER_UNAVAILABLE') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'Speech transcription service is unavailable. Ensure Whisper is running.',
      es: 'El servicio de transcripción de voz no está disponible. Asegúrate de que Whisper esté ejecutándose.',
      ca: 'El servei de transcripció de veu no està disponible. Assegureu-vos que Whisper estigui en marxa.',
      hi: 'वॉइस लिप्यंतरण सेवा उपलब्ध नहीं है। कृपया सुनिश्चित करें कि Whisper सेवा चल रही है।',
    }
    return cleanDetail ? `${prefix[lang]} (${cleanDetail})` : prefix[lang]
  }

  return cleanDetail || (lang === 'hi' ? 'वॉइस लिप्यंतरण विफल रहा।' : 'Transcription failed.')
}

export function getCompatibilityBadgeText(
  status: ModelLanguageCompatibility,
  language: SupportedLanguage
): string {
  const labels: Record<ModelLanguageCompatibility, Record<SupportedLanguage, string>> = {
    compatible: {
      en: 'Hindi compatible',
      es: 'Compatible con hindi',
      ca: 'Compatible amb hindi',
      hi: 'हिन्दी समर्थित',
    },
    incompatible: {
      en: 'Unsupported for Hindi',
      es: 'No compatible con hindi',
      ca: 'No compatible amb hindi',
      hi: 'हिन्दी असमर्थित',
    },
    unverified: {
      en: 'Unverified for Hindi',
      es: 'Sin verificar para hindi',
      ca: 'Sense verificar per a hindi',
      hi: 'हिन्दी असत्यापित',
    },
  }
  return labels[status][language]
}

export function formatUnverifiedModelNotice(language: SupportedLanguage): string {
  const messages: Record<SupportedLanguage, string> = {
    en: 'This model has not been verified for Hindi. Test it or select a Hindi-compatible model.',
    es: 'Este modelo no se ha verificado para hindi. Pruébalo o selecciona un modelo compatible.',
    ca: 'Aquest model no s’ha verificat per a hindi. Proveu-lo o seleccioneu un model compatible.',
    hi: 'यह मॉडल हिन्दी के लिए सत्यापित नहीं है। कृपया इसका परीक्षण करें या हिन्दी-समर्थित मॉडल चुनें।',
  }
  return messages[language]
}

export function getModelTestButtonLabel(
  language: SupportedLanguage,
  testing: boolean
): string {
  if (testing) {
    const busy: Record<SupportedLanguage, string> = {
      en: 'Testing…',
      es: 'Probando…',
      ca: 'Provant…',
      hi: 'परीक्षण जारी…',
    }
    return busy[language]
  }
  if (language === 'hi') return 'हिन्दी परीक्षण'
  const idle: Record<SupportedLanguage, string> = {
    en: 'Test',
    es: 'Probar',
    ca: 'Prova',
    hi: 'परीक्षण',
  }
  return idle[language]
}

export function formatModelTestResultMessage(
  result: Pick<LLMTestResult, 'model' | 'ok' | 'latency_ms' | 'detail' | 'error_code'>,
  language: SupportedLanguage
): string {
  const latency =
    result.latency_ms != null && Number.isFinite(result.latency_ms)
      ? ` (${Math.round(result.latency_ms)} ms)`
      : ''

  if (result.ok) {
    const okMessages: Record<SupportedLanguage, string> = {
      en: `${result.model} passed model test${latency}.`,
      es: `${result.model} superó la prueba del modelo${latency}.`,
      ca: `${result.model} ha superat la prova del model${latency}.`,
      hi: `${result.model} मॉडल परीक्षण सफल रहा${latency}।`,
    }
    return okMessages[language]
  }

  if (result.error_code === 'UNSUPPORTED_LANGUAGE_MODEL' || result.error_code === 'UNSUPPORTED_LANGUAGE') {
    return formatLanguageCompatibilityMessage(result.error_code, result.detail ?? undefined, language)
  }

  const cleanDetail = (result.detail || '').trim()
  if (cleanDetail) return cleanDetail

  const fallbackError: Record<SupportedLanguage, string> = {
    en: `${result.model} failed model test.`,
    es: `${result.model} falló la prueba del modelo.`,
    ca: `${result.model} ha fallat la prova del model.`,
    hi: `${result.model} मॉडल परीक्षण विफल रहा।`,
  }
  return fallbackError[language]
}

export interface ModelTestFeedback {
  provider: LLMProviderName
  model: string
  language: SupportedLanguage
  ok: boolean
  text: string
}

export async function runModelCompatibilityCheck(params: {
  provider: LLMProviderName
  model: string
  language: SupportedLanguage
  testModel: (request: {
    provider?: LLMProviderName
    model?: string
    language?: SupportedLanguage
  }) => Promise<LLMTestResult>
  describeError: (error: unknown) => string
}): Promise<ModelTestFeedback> {
  const { provider, model, language, testModel, describeError } = params
  try {
    const result = await testModel({ provider, model, language })
    return {
      provider,
      model,
      language,
      ok: result.ok,
      text: formatModelTestResultMessage(result, language),
    }
  } catch (err) {
    const code =
      typeof (err as { code?: unknown })?.code === 'string'
        ? (err as { code: string }).code
        : undefined
    const message = err instanceof Error ? err.message : ''
    const text =
      code === 'UNSUPPORTED_LANGUAGE_MODEL' || code === 'UNSUPPORTED_LANGUAGE'
        ? formatLanguageCompatibilityMessage(code, message, language)
        : describeError(err)
    return {
      provider,
      model,
      language,
      ok: false,
      text,
    }
  }
}
