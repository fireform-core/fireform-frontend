import { en, type Translations } from './locales/en'
import { es } from './locales/es'
import { ca } from './locales/ca'
import { hi } from './locales/hi'
import { zhHans } from './locales/zh-Hans'
import { fr } from './locales/fr'
import { ptBR } from './locales/pt-BR'
import type { SupportedLanguage } from '../storage'
import { useStore } from '../../store'

export const translations: Record<SupportedLanguage, Translations> = {
  en,
  es,
  ca,
  hi,
  'zh-Hans': zhHans,
  fr,
  'pt-BR': ptBR,
}

export function useTranslation() {
  const language = useStore(state => state.language)
  const t = translations[language] || en
  const locale = localeFor(language)
  return { t, language, locale }
}

export function getTranslation(language: SupportedLanguage): Translations {
  return translations[language] || en
}

// BCP 47 locale for dates and numbers; undefined keeps the system default.
const LOCALES: Record<SupportedLanguage, string | undefined> = {
  en: undefined,
  es: 'es-ES',
  ca: 'ca-ES',
  hi: 'hi-IN',
  'zh-Hans': 'zh-CN',
  fr: 'fr-FR',
  'pt-BR': 'pt-BR',
}

export function localeFor(language: SupportedLanguage, override?: string): string | undefined {
  const candidate = override?.trim()
  return candidate || LOCALES[language]
}

export type { Translations }
