export interface DesktopDownloadProgress {
  status: 'downloading' | 'verifying' | 'starting' | 'ready' | 'error'
  modelName: string
  downloadedBytes: number
  totalBytes: number | null
  percent: number | null
  detail?: string
}

export interface DesktopGgufModel {
  id: string
  filename: string
  path: string
  sizeGb?: number
  quantization?: string
  active?: boolean
}

export interface DesktopCatalogEntry {
  id: string
  filename: string
  url: string
  sizeGb: number
  quantization: string
}

export interface DesktopSetupStatus {
  isDesktop: boolean
  hasLlamaBinary: boolean
  models: DesktopGgufModel[]
  activeLlama: {
    port: number
    baseUrl: string
    modelId: string
    modelPath: string
  } | null
}

export interface DesktopActionResult {
  ok: boolean
  modelId?: string
  baseUrl?: string
  port?: number
  error?: string
}

export interface DesktopLlamaCatalog {
  installed: DesktopGgufModel[]
  downloadable: DesktopCatalogEntry[]
}

export type DesktopLogId = 'app' | 'backend' | 'llm'

export interface DesktopLogResult {
  ok: boolean
  text?: string
  error?: string
}

export interface FireFormDesktopBridge {
  getSetupStatus: () => Promise<DesktopSetupStatus>
  listLlamaModels: () => Promise<DesktopLlamaCatalog>
  downloadDefaultModel: () => Promise<DesktopActionResult>
  downloadGgufModel: (modelId: string) => Promise<DesktopActionResult>
  cancelGgufDownload: () => Promise<boolean>
  deleteGgufModel: (modelId: string) => Promise<DesktopActionResult>
  switchLlamaModel: (modelId: string) => Promise<DesktopActionResult>
  importGgufModel: () => Promise<DesktopActionResult>
  readLog: (id: DesktopLogId) => Promise<DesktopLogResult>
  exportLogs: () => Promise<DesktopActionResult>
  onModelProgress: (callback: (progress: DesktopDownloadProgress) => void) => () => void
}

declare global {
  interface Window {
    fireformDesktop?: FireFormDesktopBridge
  }
}

export {}
