import { contextBridge, ipcRenderer } from 'electron'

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

contextBridge.exposeInMainWorld('fireformDesktop', {
  getSetupStatus: (): Promise<DesktopSetupStatus> =>
    ipcRenderer.invoke('desktop:get-setup-status'),
  listLlamaModels: (): Promise<DesktopLlamaCatalog> =>
    ipcRenderer.invoke('desktop:list-llama-models'),
  downloadDefaultModel: (): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:download-default-model'),
  downloadGgufModel: (modelId: string): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:download-gguf-model', modelId),
  cancelGgufDownload: (): Promise<boolean> =>
    ipcRenderer.invoke('desktop:cancel-gguf-download'),
  deleteGgufModel: (modelId: string): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:delete-gguf-model', modelId),
  switchLlamaModel: (modelId: string): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:switch-llama-model', modelId),
  importGgufModel: (): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:import-gguf-model'),
  readLog: (id: DesktopLogId): Promise<DesktopLogResult> =>
    ipcRenderer.invoke('desktop:read-log', id),
  exportLogs: (): Promise<DesktopActionResult> =>
    ipcRenderer.invoke('desktop:export-logs'),
  onModelProgress: (callback: (progress: DesktopDownloadProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: DesktopDownloadProgress) => {
      callback(payload)
    }
    ipcRenderer.on('llama-cpp:download-progress', listener)
    return () => {
      ipcRenderer.removeListener('llama-cpp:download-progress', listener)
    }
  },
})
