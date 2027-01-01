import { app } from 'electron'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'fs'
import { basename, join } from 'path'
import type { ChildProcess } from 'child_process'
import { execSync, spawn } from 'child_process'
import { get as httpsGet } from 'https'
import { createServer } from 'net'
import { openLogFile } from './logs'

export interface LlamaCatalogEntry {
  id: string
  filename: string
  url: string
  sizeGb: number
  quantization: string
}

export const LLAMA_CATALOG_MODELS: LlamaCatalogEntry[] = [
  {
    id: 'Qwen2.5-1.5B-Instruct-Q4_K_M',
    filename: 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sizeGb: 1.0,
    quantization: 'Q4_K_M',
  },
  {
    id: 'Qwen2.5-3B-Instruct-Q4_K_M',
    filename: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    sizeGb: 2.0,
    quantization: 'Q4_K_M',
  },
  {
    id: 'Llama-3.2-3B-Instruct-Q4_K_M',
    filename: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    sizeGb: 2.0,
    quantization: 'Q4_K_M',
  },
]

export const DEFAULT_LLAMA_MODEL_ID = 'Qwen2.5-1.5B-Instruct-Q4_K_M'
export const DEFAULT_LLAMA_MODEL_FILENAME = 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf'
export const DEFAULT_LLAMA_MODEL_URL =
  'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf'

export interface LlamaDownloadProgress {
  status: 'downloading' | 'verifying' | 'starting' | 'ready' | 'error'
  modelName: string
  downloadedBytes: number
  totalBytes: number | null
  percent: number | null
  detail?: string
}

export interface ActiveLlamaServer {
  port: number
  baseUrl: string
  modelId: string
  modelPath: string
}

const DOWNLOAD_STALL_MS = 30000

let ownedLlamaProcess: ChildProcess | null = null
let activeServer: ActiveLlamaServer | null = null
let activeDownloadController: AbortController | null = null

export function getModelsDir(): string {
  const dir = join(app.getPath('userData'), 'models')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function listLocalGgufModels(): Array<{
  id: string
  filename: string
  path: string
  sizeGb?: number
  quantization?: string
}> {
  const dir = getModelsDir()
  try {
    return readdirSync(dir)
      .filter(name => name.toLowerCase().endsWith('.gguf'))
      .sort()
      .map(filename => {
        const fullPath = join(dir, filename)
        const id = filename.replace(/\.gguf$/i, '')
        const catalogMatch = LLAMA_CATALOG_MODELS.find(c => c.id === id || c.filename === filename)
        let sizeGb = catalogMatch?.sizeGb
        try {
          const bytes = statSync(fullPath).size
          sizeGb = Number((bytes / (1024 ** 3)).toFixed(2))
        } catch {
          // ignore stat errors
        }
        return {
          id,
          filename,
          path: fullPath,
          sizeGb,
          quantization: catalogMatch?.quantization,
        }
      })
  } catch {
    return []
  }
}

export function getLlamaModelsCatalog(): {
  installed: Array<{ id: string; filename: string; path: string; sizeGb?: number; quantization?: string; active: boolean }>
  downloadable: LlamaCatalogEntry[]
} {
  const installedRaw = listLocalGgufModels()
  const activeId = activeServer?.modelId ?? null
  const installed = installedRaw.map(m => ({ ...m, active: m.id === activeId }))
  const installedIds = new Set(installed.map(m => m.id))
  const downloadable = LLAMA_CATALOG_MODELS.filter(c => !installedIds.has(c.id))
  return { installed, downloadable }
}

export function findLlamaServerExecutable(): string | null {
  const ext = process.platform === 'win32' ? '.exe' : ''
  const binaryName = `llama-server${ext}`

  const packagedPath = join(process.resourcesPath, 'bin', binaryName)
  if (app.isPackaged && existsSync(packagedPath)) return packagedPath

  const devBinPath = join(__dirname, '../../bin', binaryName)
  if (existsSync(devBinPath)) return devBinPath

  if (process.platform === 'darwin') {
    for (const candidate of ['/opt/homebrew/bin/llama-server', '/usr/local/bin/llama-server']) {
      if (existsSync(candidate)) return candidate
    }
  } else if (process.platform === 'linux') {
    for (const candidate of ['/usr/local/bin/llama-server', '/usr/bin/llama-server']) {
      if (existsSync(candidate)) return candidate
    }
  }

  try {
    const cmd = process.platform === 'win32' ? 'where llama-server' : 'which llama-server'
    const out = execSync(cmd, { stdio: 'pipe', windowsHide: true }).toString().trim().split(/\r?\n/)[0]
    if (out && existsSync(out)) return out
  } catch {
    // not in PATH
  }

  return null
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const srv = createServer()
    srv.unref()
    srv.once('error', () => resolve(false))
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true))
    })
  })
}

async function findAvailablePort(preferred = 8080): Promise<number> {
  if (await isPortAvailable(preferred)) return preferred
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address()
      const port = typeof address === 'object' && address ? address.port : preferred + 1
      srv.close(() => resolve(port))
    })
  })
}

export async function isLlamaReachable(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      signal: AbortSignal.timeout(2000),
    })
    return res.ok
  } catch {
    return false
  }
}

async function waitForLlamaServer(baseUrl: string, timeoutMs = 45000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (ownedLlamaProcess === null) return false
    if (await isLlamaReachable(baseUrl)) return true
    await new Promise(r => setTimeout(r, 500))
  }
  return false
}

export function getActiveLlamaServer(): ActiveLlamaServer | null {
  return activeServer
}

export async function startLlamaServer(
  modelPath: string,
  modelId: string
): Promise<ActiveLlamaServer | null> {
  if (activeServer && activeServer.modelPath === modelPath && (await isLlamaReachable(activeServer.baseUrl))) {
    return activeServer
  }

  stopOwnedLlamaServer()

  const exe = findLlamaServerExecutable()
  if (!exe || !existsSync(modelPath)) return null

  const port = await findAvailablePort(8080)
  const baseUrl = `http://127.0.0.1:${port}/v1`
  const logFd = openLogFile('llama-cpp.log')

  const args = [
    '--model',
    modelPath,
    '--alias',
    modelId,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--ctx-size',
    '32768',
    '--n-gpu-layers',
    '-1',
  ]

  console.log(`Starting bundled llama-server (${exe}) on ${baseUrl} with model ${modelId}...`)
  const child = spawn(exe, args, {
    windowsHide: true,
    stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
  })
  ownedLlamaProcess = child

  child.on('error', err => {
    console.error('Failed to start llama-server process.', err)
  })
  child.on('exit', (code, signal) => {
    console.log(`llama-server exited with code ${code}, signal ${signal}`)
    if (ownedLlamaProcess === child) {
      ownedLlamaProcess = null
      activeServer = null
    }
  })

  const ready = await waitForLlamaServer(baseUrl, 45000)
  if (!ready) {
    console.error('llama-server did not become ready in time.')
    stopOwnedLlamaServer()
    return null
  }

  activeServer = { port, baseUrl, modelId, modelPath }
  return activeServer
}

export function stopOwnedLlamaServer(): void {
  if (!ownedLlamaProcess) return
  console.log('Stopping FireForm-owned llama-server...')
  const proc = ownedLlamaProcess
  ownedLlamaProcess = null
  activeServer = null
  if (process.platform === 'win32' && proc.pid) {
    try {
      spawn('taskkill', ['/pid', proc.pid.toString(), '/T', '/F'], { windowsHide: true })
    } catch {
      proc.kill()
    }
  } else {
    proc.kill('SIGTERM')
  }
}

export async function ensureBundledLlamaServer(): Promise<ActiveLlamaServer | null> {
  if (activeServer && (await isLlamaReachable(activeServer.baseUrl))) {
    return activeServer
  }
  const models = listLocalGgufModels()
  if (models.length === 0) return null
  const preferred =
    models.find(m => m.id === DEFAULT_LLAMA_MODEL_ID) ?? models[0]
  return startLlamaServer(preferred.path, preferred.id)
}

function downloadWithRedirects(
  url: string,
  destPartPath: string,
  onProgress: (downloadedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
  redirectsLeft = 8
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Download cancelled'))
      return
    }
    const req = httpsGet(url, response => {
      const status = response.statusCode ?? 0
      if (status >= 300 && status < 400 && response.headers.location) {
        if (redirectsLeft <= 0) {
          reject(new Error('Too many redirects while downloading model'))
          return
        }
        const nextUrl = new URL(response.headers.location, url).toString()
        response.resume()
        downloadWithRedirects(nextUrl, destPartPath, onProgress, signal, redirectsLeft - 1)
          .then(resolve)
          .catch(reject)
        return
      }

      if (status < 200 || status >= 300) {
        response.resume()
        reject(new Error(`Model download failed with HTTP ${status}`))
        return
      }

      const contentLength = response.headers['content-length']
      const totalBytes = contentLength ? Number(contentLength) : null
      let downloadedBytes = 0
      let lastEmit = 0

      const file = createWriteStream(destPartPath)
      const onAbort = () => {
        response.destroy()
        file.close(() => reject(new Error('Download cancelled')))
      }
      signal.addEventListener('abort', onAbort, { once: true })

      response.on('data', (chunk: Buffer) => {
        downloadedBytes += chunk.length
        const now = Date.now()
        if (now - lastEmit >= 200 || (totalBytes && downloadedBytes >= totalBytes)) {
          lastEmit = now
          onProgress(downloadedBytes, totalBytes)
        }
      })

      response.pipe(file)
      file.on('finish', () => {
        signal.removeEventListener('abort', onAbort)
        file.close(() => {
          onProgress(downloadedBytes, totalBytes)
          resolve()
        })
      })
      file.on('error', err => {
        signal.removeEventListener('abort', onAbort)
        file.close()
        reject(err)
      })
      response.on('error', err => {
        signal.removeEventListener('abort', onAbort)
        file.close()
        reject(err)
      })
    })
    // When the connection drops silently, no error comes, so stop if nothing arrives for a while.
    req.setTimeout(DOWNLOAD_STALL_MS, () =>
      req.destroy(new Error('The download stopped. Check your internet connection and try again.'))
    )
    req.on('error', reject)
  })
}

export function cancelGgufDownload(): boolean {
  if (!activeDownloadController) return false
  activeDownloadController.abort()
  activeDownloadController = null
  return true
}

export async function downloadGgufModel(
  modelId: string,
  onProgress: (progress: LlamaDownloadProgress) => void
): Promise<{ id: string; filename: string; path: string }> {
  const entry =
    LLAMA_CATALOG_MODELS.find(c => c.id === modelId) ?? {
      id: DEFAULT_LLAMA_MODEL_ID,
      filename: DEFAULT_LLAMA_MODEL_FILENAME,
      url: DEFAULT_LLAMA_MODEL_URL,
      sizeGb: 2.0,
      quantization: 'Q4_K_M',
    }

  const modelsDir = getModelsDir()
  const finalPath = join(modelsDir, entry.filename)
  if (existsSync(finalPath)) {
    return { id: entry.id, filename: entry.filename, path: finalPath }
  }

  const partPath = `${finalPath}.part`
  try {
    if (existsSync(partPath)) unlinkSync(partPath)
  } catch {
    // ignore stale part cleanup error
  }

  const controller = new AbortController()
  activeDownloadController = controller

  onProgress({
    status: 'downloading',
    modelName: entry.id,
    downloadedBytes: 0,
    totalBytes: null,
    percent: 0,
  })

  try {
    await downloadWithRedirects(
      entry.url,
      partPath,
      (downloadedBytes, totalBytes) => {
        const percent =
          totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : null
        onProgress({
          status: 'downloading',
          modelName: entry.id,
          downloadedBytes,
          totalBytes,
          percent,
        })
      },
      controller.signal
    )

    onProgress({
      status: 'verifying',
      modelName: entry.id,
      downloadedBytes: 0,
      totalBytes: null,
      percent: 100,
    })

    renameSync(partPath, finalPath)
    return { id: entry.id, filename: entry.filename, path: finalPath }
  } catch (err) {
    try {
      if (existsSync(partPath)) unlinkSync(partPath)
    } catch {
      // ignore cleanup failure
    }
    throw err
  } finally {
    if (activeDownloadController === controller) {
      activeDownloadController = null
    }
  }
}

export async function downloadDefaultGgufModel(
  onProgress: (progress: LlamaDownloadProgress) => void
): Promise<{ id: string; filename: string; path: string }> {
  return downloadGgufModel(DEFAULT_LLAMA_MODEL_ID, onProgress)
}

export function deleteGgufModel(modelId: string): void {
  const local = listLocalGgufModels().find(m => m.id === modelId)
  if (!local) {
    throw new Error(`Model ${modelId} not found on disk.`)
  }
  if (activeServer?.modelId === modelId) {
    throw new Error(`${modelId} is currently active in llama.cpp and cannot be deleted.`)
  }
  unlinkSync(local.path)
}

export function importLocalGgufModel(sourcePath: string): { id: string; filename: string; path: string } {
  const filename = basename(sourcePath)
  if (!filename.toLowerCase().endsWith('.gguf')) {
    throw new Error('Selected file is not a .gguf model.')
  }
  const destPath = join(getModelsDir(), filename)
  if (sourcePath !== destPath) {
    copyFileSync(sourcePath, destPath)
  }
  return {
    id: filename.replace(/\.gguf$/i, ''),
    filename,
    path: destPath,
  }
}
