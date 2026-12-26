import { en, type Translations } from './locales/en'
import { es } from './locales/es'
import { ca } from './locales/ca'
import { hi } from './locales/hi'
import type { SupportedLanguage } from '../storage'
import { useStore } from '../../store'

export const translations: Record<SupportedLanguage, Translations> = {
  en,
  es,
  ca,
  hi,
}

export function useTranslation() {
  const language = useStore(state => state.language)
  const t = translations[language] || en
  return { t, language }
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
}

export function localeFor(language: SupportedLanguage): string | undefined {
  return LOCALES[language]
}

export type { Translations }
