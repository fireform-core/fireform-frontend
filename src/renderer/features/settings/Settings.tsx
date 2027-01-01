import React, { useEffect, useRef, useState } from 'react'
import { Activity, CheckCircle2, Cpu, Globe, Loader2, Plus, RefreshCw, Save, Scale, ShieldCheck, Sparkles, Trash2, User } from 'lucide-react'
import { LegalModal } from './LegalSection'
import { LogsPanel } from './LogsPanel'
import { ServiceStatusModal } from './ServiceStatusModal'
import { ModelSelector } from '../../components/ModelSelector'
import { Button } from '../../components/ui/button'
import {
  deleteSigningCertificate,
  describeLLMError,
  fetchOSCertificates,
  fetchProfile,
  fetchSigningCertificateStatus,
  saveProfile,
  selectOSCertificate,
  type LLMProviderName,
  type OSCertificateItem,
  type SigningCertificateStatus,
} from '../../lib/api'
import { cn } from '../../lib/utils'
import { useStore } from '../../store'
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '../../lib/storage'
import { localeFor, useTranslation } from '../../lib/i18n'
import { ProviderConfigModal } from './ProviderConfigModal'

function SettingRow({
  label,
  description,
  children,
  disabled,
  badge,
}: {
  label: string
  description: string
  children: React.ReactNode
  disabled?: boolean
  badge?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6 py-4 border-b border-zinc-100 last:border-0',
        disabled && 'opacity-50 pointer-events-none select-none'
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-zinc-800">{label}</span>
          {badge && (
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-500 border border-zinc-200">
              {badge}
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
      </div>
      <div className="w-full sm:w-auto sm:max-w-lg sm:flex-shrink-0">{children}</div>
    </div>
  )
}

function SectionHeader({ icon: Icon, title }: { icon: React.ElementType; title: string }) {
  return (
    <div className="flex items-center gap-2 mb-2 mt-8 first:mt-0">
      <Icon className="w-4 h-4 text-zinc-400" />
      <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">{title}</span>
    </div>
  )
}

interface CustomFieldRow {
  key: string
  value: string
}

interface ProfileState {
  profile_id?: string
  name: string
  profession: string
  role: string
  description: string
  customFields: CustomFieldRow[]
}

export function Settings() {
  const { t, language } = useTranslation()
  const setLanguage = useStore(state => state.setLanguage)
  const languageLabels: Record<SupportedLanguage, string> = {
    en: t.settings.languageEnglish,
    es: t.settings.languageSpanish,
    ca: t.settings.languageCatalan,
    hi: t.settings.languageHindi,
    'zh-Hans': t.settings.languageChinese,
    fr: t.settings.languageFrench,
    'pt-BR': t.settings.languagePortuguese,
  }
  const refreshLLMModels = useStore(state => state.refreshLLMModels)
  const [providersOpen, setProvidersOpen] = useState(false)
  const [legalOpen, setLegalOpen] = useState(false)
  const [analyzerOpen, setAnalyzerOpen] = useState(false)
  const [initialProvider, setInitialProvider] = useState<LLMProviderName>('llama_cpp')
  const [catalogError, setCatalogError] = useState('')
  const manageProvidersRef = useRef<HTMLButtonElement>(null)
  const legalButtonRef = useRef<HTMLButtonElement>(null)
  const analyzerButtonRef = useRef<HTMLButtonElement>(null)
  const modalOpenerRef = useRef<HTMLElement | null>(null)

  const [profile, setProfile] = useState<ProfileState>({
    name: '',
    profession: '',
    role: '',
    description: '',
    customFields: [],
  })
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [certStatus, setCertStatus] = useState<SigningCertificateStatus | null>(null)
  const [osCerts, setOsCerts] = useState<OSCertificateItem[]>([])
  const [osStoreSupported, setOsStoreSupported] = useState(false)
  const [selectedOsFingerprint, setSelectedOsFingerprint] = useState('')
  const [certBusy, setCertBusy] = useState(false)
  const [certFeedback, setCertFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('ff-animations') !== 'off'
    } catch {
      return true
    }
  })

  const handleAnimationsChange = (next: boolean) => {
    setAnimationsEnabled(next)
    try {
      window.localStorage.setItem('ff-animations', next ? 'on' : 'off')
    } catch { }
  }
  useEffect(() => {
    refreshLLMModels()
      .then(() => setCatalogError(''))
      .catch(error => setCatalogError(describeLLMError(error)))

    fetchProfile()
      .then(data => {
        if (data) {
          const customFields: CustomFieldRow[] =
            data.custom_fields && typeof data.custom_fields === 'object'
              ? Object.entries(data.custom_fields).map(([key, value]) => ({
                key,
                value: String(value ?? ''),
              }))
              : []
          setProfile({
            profile_id: data.profile_id,
            name: data.name || '',
            profession: data.profession || '',
            role: data.role || '',
            description: data.description || '',
            customFields,
          })
        }
      })
      .catch(() => {
        // Keep the empty profile form available if no profile is configured yet.
      })

    fetchSigningCertificateStatus()
      .then(status => setCertStatus(status))
      .catch(() => {
        // Backend may still be starting.
      })

    fetchOSCertificates()
      .then(res => {
        setOsStoreSupported(res.supported)
        setOsCerts(res.certificates)
        if (res.certificates[0]) setSelectedOsFingerprint(res.certificates[0].fingerprint)
      })
      .catch(() => {
        // Backend may still be starting.
      })
  }, [refreshLLMModels])

  function openProviders(provider: LLMProviderName = 'llama_cpp', trigger?: HTMLElement) {
    modalOpenerRef.current = trigger || manageProvidersRef.current
    setInitialProvider(provider)
    setProvidersOpen(true)
  }

  function closeProviders() {
    setProvidersOpen(false)
    requestAnimationFrame(() => modalOpenerRef.current?.focus())
  }

  function closeLegal() {
    setLegalOpen(false)
    requestAnimationFrame(() => legalButtonRef.current?.focus())
  }

  function closeAnalyzer() {
    setAnalyzerOpen(false)
    requestAnimationFrame(() => analyzerButtonRef.current?.focus())
  }

  const handleAddCustomField = () => {
    setProfile(prev => ({
      ...prev,
      customFields: [...prev.customFields, { key: '', value: '' }],
    }))
  }

  const handleCustomFieldChange = (index: number, field: 'key' | 'value', value: string) => {
    setProfile(prev => {
      const customFields = [...prev.customFields]
      if (customFields[index]) {
        customFields[index] = { ...customFields[index], [field]: value }
      }
      return { ...prev, customFields }
    })
  }

  const handleRemoveCustomField = (index: number) => {
    setProfile(prev => ({
      ...prev,
      customFields: prev.customFields.filter((_, currentIndex) => currentIndex !== index),
    }))
  }

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    setSavingProfile(true)
    setProfileFeedback(null)

    try {
      const custom_fields: Record<string, string> = {}
      for (const item of profile.customFields) {
        if (item.key.trim()) custom_fields[item.key.trim()] = item.value
      }

      const result = await saveProfile({
        profile_id: profile.profile_id,
        name: profile.name,
        profession: profile.profession,
        role: profile.role,
        description: profile.description,
        custom_fields,
      })

      if (result.profile_id) {
        setProfile(prev => ({ ...prev, profile_id: result.profile_id }))
      }
      setProfileFeedback({ type: 'success', text: t.settings.profileSaved })
      setTimeout(() => setProfileFeedback(null), 4000)
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t.settings.profileFailed
      setProfileFeedback({ type: 'error', text: message })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleRefreshOsCerts = async () => {
    setCertBusy(true)
    setCertFeedback(null)
    try {
      const res = await fetchOSCertificates()
      setOsStoreSupported(res.supported)
      setOsCerts(res.certificates)
      if (res.certificates.length > 0 && !res.certificates.some(c => c.fingerprint === selectedOsFingerprint)) {
        setSelectedOsFingerprint(res.certificates[0].fingerprint)
      }
    } catch (err) {
      setCertFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to list system certificates.',
      })
    } finally {
      setCertBusy(false)
    }
  }

  const handleSelectOsCert = async () => {
    if (!selectedOsFingerprint) return
    setCertBusy(true)
    setCertFeedback(null)
    try {
      const next = await selectOSCertificate(selectedOsFingerprint)
      setCertStatus(next)
      setCertFeedback({
        type: 'success',
        text: `Using system certificate (${next.subject_cn || 'OS store'}) — no password needed.`,
      })
    } catch (err) {
      setCertFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to select system certificate.',
      })
    } finally {
      setCertBusy(false)
    }
  }

  const handleDeleteCertificate = async () => {
    setCertBusy(true)
    setCertFeedback(null)
    try {
      await deleteSigningCertificate()
      setCertStatus({ configured: false })
      setCertFeedback({ type: 'success', text: 'Signing certificate removed.' })
    } catch (err) {
      setCertFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove certificate.',
      })
    } finally {
      setCertBusy(false)
    }
  }

  return (
    <div className="flex-1 overflow-auto bg-zinc-50 p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="mb-6">
          <h1 className="text-xl font-bold text-zinc-900 tracking-tight">{t.settings.title}</h1>
        </div>

        <div>
          <div className="flex items-center justify-between gap-3">
            <SectionHeader icon={Cpu} title={t.settings.aiModelSection} />
          </div>
          <div className="bg-white border border-zinc-200 rounded-xl px-5">
            <SettingRow
              label={t.settings.llmProvider}
              description={t.settings.llmProviderDesc}
            >
              <ModelSelector
                onConfigure={(provider, trigger) => openProviders(provider, trigger)}
              />
              <Button
                ref={manageProvidersRef}
                type="button"
                variant="outline"
                className="mt-3"
                onClick={event => openProviders('llama_cpp', event.currentTarget)}
              >
                {t.settings.configureProviders}
              </Button>
            </SettingRow>
            {catalogError && (
              <p className="pb-3 text-xs text-red-600" role="alert">
                {catalogError}
              </p>
            )}
          </div>
        </div>

        <div>
          <SectionHeader icon={User} title={t.settings.userProfileSection} />
          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm">
            <div className="mb-4">
              <p className="text-xs text-zinc-500">
                {t.settings.userProfileDesc}
              </p>
            </div>

            {profileFeedback && (
              <div
                className={cn(
                  'mb-4 p-3 rounded-lg text-xs font-medium border flex items-center gap-2',
                  profileFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                )}
              >
                {profileFeedback.type === 'success' && (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{profileFeedback.text}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                    {t.settings.fullName}
                  </label>
                  <input
                    type="text"
                    value={profile.name}
                    onChange={event => setProfile({ ...profile, name: event.target.value })}
                    placeholder={t.settings.fullNamePlaceholder}
                    className="w-full bg-white border border-zinc-200 rounded-lg px-3 py-2 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-1 focus:ring-zinc-400 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                    {t.settings.profession}
                  </label>
                  <input
                    type="text"
                    value={profile.profession}
                    onChange={event => setProfile({ ...profile, profession: event.target.value })}
                    placeholder={t.settings.professionPlaceholder}
                    className="w-full bg-white border border-zinc-200 rounded-lg px-3 py-2 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-1 focus:ring-zinc-400 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  {t.settings.role}
                </label>
                <input
                  type="text"
                  value={profile.role}
                  onChange={event => setProfile({ ...profile, role: event.target.value })}
                  placeholder={t.settings.rolePlaceholder}
                  className="w-full bg-white border border-zinc-200 rounded-lg px-3 py-2 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-1 focus:ring-zinc-400 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  {t.settings.description}
                </label>
                <textarea
                  rows={2}
                  value={profile.description}
                  onChange={event => setProfile({ ...profile, description: event.target.value })}
                  placeholder={t.settings.descriptionPlaceholder}
                  className="w-full bg-white border border-zinc-200 rounded-lg px-3 py-2 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 focus:ring-1 focus:ring-zinc-400 transition-colors"
                />
              </div>

              <div className="border-t border-zinc-100 pt-4">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    {t.settings.customAttributes}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddCustomField}
                    className="flex items-center gap-1 text-xs font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 px-2.5 py-1 rounded-md transition border border-zinc-200"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t.settings.addAttribute}
                  </button>
                </div>

                {profile.customFields.length === 0 && (
                  <p className="text-xs text-zinc-400 italic py-2">
                    {t.settings.noCustomFields}
                  </p>
                )}

                <div className="space-y-2">
                  {profile.customFields.map((field, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder={t.settings.key}
                        value={field.key}
                        onChange={event =>
                          handleCustomFieldChange(index, 'key', event.target.value)
                        }
                        className="flex-1 bg-white border border-zinc-200 rounded-lg px-3 py-1.5 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
                      />
                      <input
                        type="text"
                        placeholder={t.settings.value}
                        value={field.value}
                        onChange={event =>
                          handleCustomFieldChange(index, 'value', event.target.value)
                        }
                        className="flex-1 bg-white border border-zinc-200 rounded-lg px-3 py-1.5 text-sm text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomField(index)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                        title="Remove field"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-100 flex justify-end">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-white py-2 px-4 rounded-lg text-sm font-medium transition shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {savingProfile ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> {t.settings.saving}
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" /> {t.settings.saveProfile}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div>
          <SectionHeader icon={ShieldCheck} title="Digital Signature" />
          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-sm space-y-4">
            <p className="text-xs text-zinc-500 leading-relaxed">
              Automatically sign generated PDFs cryptographically using your{' '}
              <strong className="font-medium text-zinc-700">system certificate store</strong> (macOS Keychain / Windows CertStore, without storing any password in FireForm).
            </p>

            {certFeedback && (
              <div
                className={cn(
                  'p-3 rounded-lg text-xs font-medium border flex items-center gap-2',
                  certFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                )}
              >
                {certFeedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{certFeedback.text}</span>
              </div>
            )}

            {certStatus?.configured ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-900">
                    Active certificate: {certStatus.subject_cn || certStatus.filename}
                  </span>
                  <button
                    type="button"
                    disabled={certBusy}
                    onClick={() => void handleDeleteCertificate()}
                    className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
                <p className="text-emerald-800/80">
                  Issuer: {certStatus.issuer_cn || 'Unknown'} · Valid until:{' '}
                  {certStatus.valid_until ? new Date(certStatus.valid_until).toLocaleDateString(localeFor(language)) : '—'}
                </p>
                {certStatus.filename && (
                  <p className="font-mono text-[11px] text-emerald-700/80">{certStatus.filename}</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-400 italic">
                No signing certificate configured. Generated PDFs will not be cryptographically signed.
              </p>
            )}

            {osStoreSupported && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-800">
                    System Certificate Store (no password stored)
                  </span>
                  <button
                    type="button"
                    disabled={certBusy}
                    onClick={() => void handleRefreshOsCerts()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={cn('w-3 h-3', certBusy && 'animate-spin')} />
                    Refresh
                  </button>
                </div>
                {osCerts.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedOsFingerprint}
                      onChange={e => setSelectedOsFingerprint(e.target.value)}
                      className="flex-1 min-w-[220px] bg-white border border-zinc-200 rounded-lg px-3 py-1.5 text-xs text-zinc-800 focus:outline-none focus:border-zinc-400"
                    >
                      {osCerts.map(c => (
                        <option key={c.fingerprint} value={c.fingerprint}>
                          {c.subject_cn || c.fingerprint.slice(0, 12)} ({c.issuer_cn || 'Unknown issuer'})
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={certBusy || !selectedOsFingerprint}
                      onClick={() => void handleSelectOsCert()}
                    >
                      {certBusy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                      Use system certificate
                    </Button>
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    No signing certificates found in your system store. Import your certificate into Keychain Access (macOS) or Windows Certificate Manager, then click Refresh.
                  </p>
                )}
              </div>
            )}

            {!osStoreSupported && (
              <p className="text-[11px] text-zinc-500">
                System certificate store signing is currently supported on macOS and Windows.
              </p>
            )}
          </div>
        </div>

        <div>
          <SectionHeader icon={Globe} title={t.settings.languageRegion} />
          <div className="bg-white border border-zinc-200 rounded-xl px-5">
            <SettingRow
              label={t.settings.uiLanguage}
              description={t.settings.uiLanguageDesc}
            >
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {SUPPORTED_LANGUAGES.map(code => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={language === code}
                    onClick={() => setLanguage(code)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer',
                      language === code
                        ? 'bg-zinc-900 text-white border-zinc-900 shadow-xs'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                    )}
                  >
                    {languageLabels[code]}
                  </button>
                ))}
              </div>
            </SettingRow>
          </div>
        </div>

        <div>
          <SectionHeader icon={Sparkles} title={t.settings.displaySection} />
          <div className="bg-white border border-zinc-200 rounded-xl px-5">
            <SettingRow
              label={t.settings.fillAnimations}
              description={t.settings.fillAnimationsDesc}
            >
              <button
                onClick={() => handleAnimationsChange(!animationsEnabled)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer',
                  animationsEnabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-500'
                )}
              >
                {animationsEnabled ? t.settings.on : t.settings.off}
              </button>
            </SettingRow>
          </div>
        </div>

        <div>
          <SectionHeader icon={Activity} title={t.settings.advancedSection} />
          <div className="bg-white border border-zinc-200 rounded-xl px-5">
            <SettingRow
              label={t.settings.serviceStatusAnalyzer}
              description={t.settings.serviceStatusAnalyzerDesc}
            >
              <div className="flex justify-end">
                <Button
                  ref={analyzerButtonRef}
                  type="button"
                  variant="outline"
                  onClick={() => setAnalyzerOpen(true)}
                >
                  {t.settings.openAnalyzer}
                </Button>
              </div>
            </SettingRow>
            {window.fireformDesktop && <LogsPanel bridge={window.fireformDesktop} />}
          </div>
        </div>

        <div>
          <SectionHeader icon={Scale} title={t.settings.legalSection} />
          <div className="bg-white border border-zinc-200 rounded-xl px-5">
            <SettingRow
              label={t.settings.legalInfo}
              description={t.settings.legalInfoDesc}
            >
              <div className="flex justify-end">
                <Button
                  ref={legalButtonRef}
                  type="button"
                  variant="outline"
                  onClick={() => setLegalOpen(true)}
                >
                  {t.settings.viewLegal}
                </Button>
              </div>
            </SettingRow>
          </div>
        </div>
      </div>
      {providersOpen && (
        <ProviderConfigModal initialProvider={initialProvider} onClose={closeProviders} />
      )}
      {legalOpen && (
        <LegalModal onClose={closeLegal} />
      )}
      {analyzerOpen && (
        <ServiceStatusModal onClose={closeAnalyzer} />
      )}
    </div>
  )
}

export default Settings
