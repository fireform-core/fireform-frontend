import type { LLMModelInfo, LLMProviderName, LLMTestResult } from './api'
import { isSupportedLanguage, type SupportedLanguage } from './storage'

export type ModelLanguageCompatibility = 'compatible' | 'incompatible' | 'unverified'

// Languages whose backends require explicit model allowlist verification so
// unverified models are never advertised as compatible.
const EXPLICIT_COMPATIBILITY_LANGUAGES = new Set<SupportedLanguage>(['hi'])

const LANGUAGE_NAMES: Record<SupportedLanguage, Record<SupportedLanguage, string>> = {
  en: { en: 'English', es: 'Spanish', ca: 'Catalan', hi: 'Hindi', 'zh-Hans': 'Simplified Chinese', fr: 'French', 'pt-BR': 'Brazilian Portuguese' },
  es: { en: 'inglés', es: 'español', ca: 'catalán', hi: 'hindi', 'zh-Hans': 'chino simplificado', fr: 'francés', 'pt-BR': 'portugués de Brasil' },
  ca: { en: 'anglès', es: 'castellà', ca: 'català', hi: 'hindi', 'zh-Hans': 'xinès simplificat', fr: 'francès', 'pt-BR': 'portuguès del Brasil' },
  hi: { en: 'अंग्रेज़ी', es: 'स्पेनिश', ca: 'कैटलन', hi: 'हिन्दी', 'zh-Hans': 'सरलीकृत चीनी', fr: 'फ़्रेंच', 'pt-BR': 'ब्राज़ीलियाई पुर्तगाली' },
  'zh-Hans': { en: '英语', es: '西班牙语', ca: '加泰罗尼亚语', hi: '印地语', 'zh-Hans': '简体中文', fr: '法语', 'pt-BR': '巴西葡萄牙语' },
  fr: { en: 'anglais', es: 'espagnol', ca: 'catalan', hi: 'hindi', 'zh-Hans': 'chinois simplifié', fr: 'français', 'pt-BR': 'portugais brésilien' },
  'pt-BR': { en: 'inglês', es: 'espanhol', ca: 'catalão', hi: 'hindi', 'zh-Hans': 'chinês simplificado', fr: 'francês', 'pt-BR': 'português do Brasil' },
}

export function requiresExplicitModelCompatibility(language: SupportedLanguage): boolean {
  return EXPLICIT_COMPATIBILITY_LANGUAGES.has(language)
}

export function shouldShowCompatibilityBadge(
  language: SupportedLanguage,
  status: ModelLanguageCompatibility | null | undefined
): boolean {
  return Boolean(status && (requiresExplicitModelCompatibility(language) || status === 'incompatible'))
}

/**
 * Derive backend-backed compatibility status for a model under the given language.
 * Unverified models are never marked compatible for languages that require explicit verification.
 */
export function getModelCompatibilityStatus(
  model: Pick<LLMModelInfo, 'language_compatible'> | undefined,
  language: SupportedLanguage
): ModelLanguageCompatibility {
  if (model?.language_compatible === false) return 'incompatible'
  if (model?.language_compatible === true) return 'compatible'
  if (!requiresExplicitModelCompatibility(language)) return 'compatible'
  return 'unverified'
}

export function formatLanguageCompatibilityMessage(
  code: string | undefined,
  detail: string | undefined,
  language: SupportedLanguage
): string {
  const cleanDetail = (detail || '').trim()

  if (code === 'UNSUPPORTED_LANGUAGE_MODEL') {
    const name = LANGUAGE_NAMES[language][language]
    const prefix: Record<SupportedLanguage, string> = {
      en: `The selected model does not support ${name} (${language}). Select a compatible model in Settings or configure the server language model allowlist.`,
      es: `El modelo seleccionado no es compatible con ${name} (${language}). Elige un modelo compatible en Configuración o configura la lista de modelos del servidor.`,
      ca: `El model seleccionat no és compatible amb ${name} (${language}). Trieu un model compatible a Configuració o configureu la llista de models del servidor.`,
      hi: 'चयनित मॉडल हिन्दी (hi) के लिए समर्थित नहीं है। कृपया सेटिंग्स में हिन्दी-समर्थित मॉडल चुनें या सर्वर पर LLM_HINDI_MODELS कॉन्फ़िगर करें।',
      'zh-Hans': `所选模型不支持${name} (${language})。请在设置中选择兼容的模型，或在服务器上配置该语言的模型允许列表。`,
      fr: `Le modèle sélectionné ne prend pas en charge le ${name} (${language}). Choisissez un modèle compatible dans les Paramètres ou configurez la liste des modèles autorisés sur le serveur.`,
      'pt-BR': `O modelo selecionado não oferece suporte para ${name} (${language}). Selecione um modelo compatível em Configurações ou configure a lista de modelos permitidos no servidor.`,
    }
    return cleanDetail ? `${prefix[language]} (${cleanDetail})` : prefix[language]
  }

  if (code === 'UNSUPPORTED_LANGUAGE') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'The selected language is not supported by the server.',
      es: 'El idioma seleccionado no es compatible con el servidor.',
      ca: 'L’idioma seleccionat no és compatible amb el servidor.',
      hi: 'चयनित भाषा सर्वर द्वारा समर्थित नहीं है।',
      'zh-Hans': '服务器不支持所选语言。',
      fr: 'La langue sélectionnée n’est pas prise en charge par le serveur.',
      'pt-BR': 'O idioma selecionado não é compatível com o servidor.',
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
  const lang: SupportedLanguage = isSupportedLanguage(language) ? language : 'en'

  if (code === 'HINDI_STT_UNAVAILABLE') {
    const prefix: Record<SupportedLanguage, string> = {
      en: 'Hindi speech transcription is unavailable. Ensure Whisper is running with a Hindi-capable multilingual model.',
      es: 'La transcripción de voz en hindi no está disponible. Asegúrate de que Whisper esté ejecutándose con un modelo multilingüe compatible con hindi.',
      ca: 'La transcripció de veu en hindi no està disponible. Assegureu-vos que Whisper funcioni amb un model multilingüe compatible amb hindi.',
      hi: 'हिन्दी वॉइस लिप्यंतरण सेवा उपलब्ध नहीं है। सुनिश्चित करें कि Whisper सेवा हिन्दी-समर्थित बहुभाषी मॉडल के साथ चल रही है।',
      'zh-Hans': '印地语语音转写不可用。请确保 Whisper 正在运行并加载了支持印地语的多语言模型。',
      fr: 'La transcription vocale en hindi est indisponible. Vérifiez que Whisper fonctionne avec un modèle multilingue compatible avec le hindi.',
      'pt-BR': 'A transcrição de voz em hindi está indisponível. Verifique se o Whisper está em execução com um modelo multilíngue compatível com hindi.',
    }
    return cleanDetail ? `${prefix[lang]} (${cleanDetail})` : prefix[lang]
  }

  if (code === 'UNSUPPORTED_LANGUAGE_MODEL') {
    const name = LANGUAGE_NAMES[lang][lang]
    const prefix: Record<SupportedLanguage, string> = {
      en: `The configured Whisper speech model does not support ${name} transcription. Configure a multilingual Whisper model (e.g. small or medium) or the server language allowlist.`,
      es: `El modelo de voz Whisper configurado no admite la transcripción en ${name}. Configura un modelo multilingüe de Whisper o la lista de idiomas del servidor.`,
      ca: `El model de veu Whisper configurat no admet la transcripció en ${name}. Configureu un model multilingüe de Whisper o la llista d’idiomes del servidor.`,
      hi: 'कॉन्फ़िगर किया गया Whisper स्पीच मॉडल हिन्दी लिप्यंतरण का समर्थन नहीं करता। कृपया बहुभाषी Whisper मॉडल (जैसे small या medium) या WHISPER_HINDI_MODELS सेट करें।',
      'zh-Hans': `当前配置的 Whisper 语音模型不支持${name}转写。请配置多语言 Whisper 模型（例如 small 或 medium）或服务器允许列表。`,
      fr: `Le modèle vocal Whisper configuré ne prend pas en charge la transcription en ${name}. Configurez un modèle Whisper multilingue (par ex. small ou medium) ou la liste autorisée sur le serveur.`,
      'pt-BR': `O modelo de voz Whisper configurado não oferece suporte à transcrição em ${name}. Configure um modelo Whisper multilíngue (ex. small ou medium) ou a lista de idiomas permitidos no servidor.`,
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
      'zh-Hans': '语音转写服务不可用。请确保 Whisper 正在运行。',
      fr: 'Le service de transcription vocale est indisponible. Vérifiez que Whisper est en cours d’exécution.',
      'pt-BR': 'O serviço de transcrição de voz está indisponível. Verifique se o Whisper está em execução.',
    }
    return cleanDetail ? `${prefix[lang]} (${cleanDetail})` : prefix[lang]
  }

  const fallback: Record<SupportedLanguage, string> = {
    en: 'Transcription failed.',
    es: 'La transcripción falló.',
    ca: 'La transcripció ha fallat.',
    hi: 'वॉइस लिप्यंतरण विफल रहा।',
    'zh-Hans': '转写失败。',
    fr: 'Échec de la transcription.',
    'pt-BR': 'Falha na transcrição.',
  }
  return cleanDetail || fallback[lang]
}

export function getCompatibilityBadgeText(
  status: ModelLanguageCompatibility,
  language: SupportedLanguage
): string {
  const name = LANGUAGE_NAMES[language][language]
  const labels: Record<ModelLanguageCompatibility, Record<SupportedLanguage, string>> = {
    compatible: {
      en: `${name} compatible`,
      es: `Compatible con ${name}`,
      ca: `Compatible amb ${name}`,
      hi: `${name} समर्थित`,
      'zh-Hans': `支持${name}`,
      fr: `Compatible ${name}`,
      'pt-BR': `Compatível com ${name}`,
    },
    incompatible: {
      en: `Unsupported for ${name}`,
      es: `No compatible con ${name}`,
      ca: `No compatible amb ${name}`,
      hi: `${name} असमर्थित`,
      'zh-Hans': `不支持${name}`,
      fr: `Non pris en charge (${name})`,
      'pt-BR': `Incompatível com ${name}`,
    },
    unverified: {
      en: `Unverified for ${name}`,
      es: `Sin verificar para ${name}`,
      ca: `Sense verificar per a ${name}`,
      hi: `${name} असत्यापित`,
      'zh-Hans': `${name}未验证`,
      fr: `Non vérifié (${name})`,
      'pt-BR': `Não verificado para ${name}`,
    },
  }
  return labels[status][language]
}

export function formatUnverifiedModelNotice(language: SupportedLanguage): string {
  const name = LANGUAGE_NAMES[language][language]
  const messages: Record<SupportedLanguage, string> = {
    en: `This model has not been verified for ${name}. Test it or select a compatible model.`,
    es: `Este modelo no se ha verificado para ${name}. Pruébalo o selecciona un modelo compatible.`,
    ca: `Aquest model no s’ha verificat per a ${name}. Proveu-lo o seleccioneu un model compatible.`,
    hi: `यह मॉडल ${name} के लिए सत्यापित नहीं है। कृपया इसका परीक्षण करें या ${name}-समर्थित मॉडल चुनें।`,
    'zh-Hans': `此模型尚未针对${name}进行验证。请先测试或选择兼容的模型。`,
    fr: `Ce modèle n’a pas encore été vérifié pour le ${name}. Testez-le ou choisissez un modèle compatible.`,
    'pt-BR': `Este modelo ainda não foi verificado para ${name}. Teste-o ou selecione um modelo compatível.`,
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
      'zh-Hans': '测试中…',
      fr: 'Test en cours…',
      'pt-BR': 'Testando…',
    }
    return busy[language]
  }
  const idle: Record<SupportedLanguage, string> = {
    en: 'Test',
    es: 'Probar',
    ca: 'Prova',
    hi: 'हिन्दी परीक्षण',
    'zh-Hans': '测试',
    fr: 'Tester',
    'pt-BR': 'Testar',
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
      'zh-Hans': `${result.model} 已通过模型测试${latency}。`,
      fr: `${result.model} a réussi le test du modèle${latency}.`,
      'pt-BR': `${result.model} passou no teste do modelo${latency}.`,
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
    'zh-Hans': `${result.model} 模型测试失败。`,
    fr: `${result.model} a échoué au test du modèle.`,
    'pt-BR': `${result.model} falhou no teste do modelo.`,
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
