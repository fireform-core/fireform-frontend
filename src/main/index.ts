import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import type { ChildProcess } from 'child_process'
import { spawn } from 'child_process'
import {
  cancelGgufDownload,
  deleteGgufModel,
  downloadDefaultGgufModel,
  downloadGgufModel,
  ensureBundledLlamaServer,
  findLlamaServerExecutable,
  getActiveLlamaServer,
  getLlamaModelsCatalog,
  importLocalGgufModel,
  listLocalGgufModels,
  startLlamaServer,
  stopOwnedLlamaServer,
  type ActiveLlamaServer,
  type LlamaDownloadProgress,
} from './llamaCpp'
import { captureAppLog, exportLogs, getLogDir, openLogFile, readRecentLog } from './logs'

app.setName('FireForm')

// Two copies would need the same port and database, so a second one closes and shows the first.
const isFirstCopy = app.requestSingleInstanceLock()
if (!isFirstCopy) app.quit()

let backendProcess: ChildProcess | null = null
let mainWindow: BrowserWindow | null = null
let quitting = false
let restartingBackend = false

function resolveBackendPath(): string | null {
  const ext = process.platform === 'win32' ? '.exe' : ''
  const packagedPath = join(process.resourcesPath, 'bin', `api-backend${ext}`)
  const devBinPath = join(__dirname, '../../bin', `api-backend${ext}`)

  if (app.isPackaged) return existsSync(packagedPath) ? packagedPath : null
  return existsSync(devBinPath) ? devBinPath : null
}

function stopBackendProcess(): Promise<void> {
  return new Promise(resolve => {
    if (!backendProcess || !backendProcess.pid) {
      backendProcess = null
      resolve()
      return
    }
    const proc = backendProcess
    backendProcess = null
    restartingBackend = true

    const finish = () => {
      restartingBackend = false
      resolve()
    }
    proc.once('exit', finish)
    setTimeout(finish, 3000)

    if (process.platform === 'win32' && proc.pid) {
      try {
        spawn('taskkill', ['/pid', proc.pid.toString(), '/T', '/F'], { windowsHide: true })
      } catch {
        proc.kill()
      }
    } else {
      proc.kill('SIGTERM')
    }
  })
}

function startBackend(llamaServer: ActiveLlamaServer | null = getActiveLlamaServer()): void {
  const backendPath = resolveBackendPath()

  if (backendPath && existsSync(backendPath)) {
    const userDataPath = app.getPath('userData')
    const dataDir = join(userDataPath, 'data')
    const secretsDir = join(userDataPath, 'secrets')
    const dbPath = join(dataDir, 'fireform.db')
    const secretKeyFile = join(secretsDir, 'llm_secret.key')

    mkdirSync(dataDir, { recursive: true })
    mkdirSync(secretsDir, { recursive: true })

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      FIREFORM_DESKTOP: 'true',
      FIREFORM_DATA_DIR: dataDir,
      FIREFORM_TEMPLATE_DIR: join(dataDir, 'inputs'),
      DATABASE_URL: `sqlite:///${dbPath}`,
      LLM_SECRET_KEY_FILE: secretKeyFile,
      PORT: '8000',
      ...(llamaServer
        ? {
            LLM_PROVIDER: 'llama_cpp',
            LLAMA_CPP_BASE_URL: llamaServer.baseUrl,
            LLAMA_CPP_MODELS: '*',
            LLM_MODEL: llamaServer.modelId,
          }
        : {}),
    }

    console.log(`Starting FireForm API backend from ${backendPath}...`)
    // The backend's own output is the only record of why it failed to start, so keep it.
    const logFd = openLogFile('backend.log')
    backendProcess = spawn(backendPath, [], {
      env,
      windowsHide: true,
      stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
    })
    backendProcess.on('error', err => {
      console.error('Failed to start backend process.', err)
      reportBackendFailure('FireForm could not start its backend.')
    })
    backendProcess.on('exit', (code, signal) => {
      console.log(`Backend process exited with code ${code}, signal ${signal}`)
      if (!quitting && !restartingBackend) {
        reportBackendFailure('The FireForm backend stopped unexpectedly.')
      }
    })
  } else {
    console.log('No bundled binary found; assuming backend running via Docker or local uvicorn.')
  }
}

function reportBackendFailure(message: string): void {
  const choice = dialog.showMessageBoxSync({
    type: 'error',
    buttons: ['Open Logs Folder', 'Close'],
    defaultId: 0,
    cancelId: 1,
    message,
    detail:
      'Quit and reopen FireForm. If it keeps happening, something else may be using port 8000. ' +
      'The logs folder has backend.log and app.log, which show what went wrong.',
  })
  if (choice === 0) void shell.openPath(getLogDir())
}

// Adds Help > Open Logs Folder to the standard menus.
function buildMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
      {
        role: 'help',
        submenu: [{ label: 'Open Logs Folder', click: () => void shell.openPath(getLogDir()) }],
      },
    ])
  )
}

async function startLocalInference(): Promise<ActiveLlamaServer | null> {
  if (findLlamaServerExecutable()) {
    const llama = await ensureBundledLlamaServer()
    if (llama) return llama
    // Bundled llama-server is present, but no .gguf model is downloaded yet;
    // the First-Run setup UI in the renderer will guide the user.
    return null
  }

  // Fallback is always llama.cpp; no bundled Ollama auto-start or silent install.
  // Users running in dev or with an external server (llama.cpp or Ollama) configure it via backend/Settings.
  return null
}

function emitDownloadProgress(progress: LlamaDownloadProgress): void {
  mainWindow?.webContents.send('llama-cpp:download-progress', progress)
}

async function activateLlamaModelInBackend(server: ActiveLlamaServer): Promise<void> {
  if (resolveBackendPath()) {
    await stopBackendProcess()
    startBackend(server)
    return
  }
  // Dev mode without bundled binary: register the model on the running backend's
  // llama_cpp provider so GET /api/v1/system/llm/models exposes it immediately.
  try {
    const res = await fetch(
      'http://127.0.0.1:8000/api/v1/system/llm/providers/config/llama_cpp/models',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: server.modelId }),
      }
    )
    if (!res.ok) {
      console.warn('Could not register llama_cpp model in dev backend:', res.status, await res.text())
    }
  } catch (err) {
    console.warn('Backend unreachable when registering llama_cpp model:', err)
  }
}

function registerDesktopIpcHandlers(): void {
  ipcMain.handle('desktop:get-setup-status', () => ({
    isDesktop: true,
    hasLlamaBinary: Boolean(findLlamaServerExecutable()),
    models: listLocalGgufModels(),
    activeLlama: getActiveLlamaServer(),
  }))

  ipcMain.handle('desktop:list-llama-models', () => getLlamaModelsCatalog())

  const runModelDownload = async (modelId?: string) => {
    try {
      const model = modelId
        ? await downloadGgufModel(modelId, emitDownloadProgress)
        : await downloadDefaultGgufModel(emitDownloadProgress)
      emitDownloadProgress({
        status: 'starting',
        modelName: model.id,
        downloadedBytes: 0,
        totalBytes: null,
        percent: 100,
      })
      const server = await startLlamaServer(model.path, model.id)
      if (!server) {
        throw new Error('Downloaded model, but llama-server failed to start. Check llama-cpp.log.')
      }
      await activateLlamaModelInBackend(server)
      emitDownloadProgress({
        status: 'ready',
        modelName: model.id,
        downloadedBytes: 0,
        totalBytes: null,
        percent: 100,
      })
      return { ok: true, modelId: server.modelId, baseUrl: server.baseUrl, port: server.port }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to download model.'
      emitDownloadProgress({
        status: 'error',
        modelName: modelId || 'Qwen2.5-3B-Instruct-Q4_K_M',
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        detail: message,
      })
      return { ok: false, error: message }
    }
  }

  ipcMain.handle('desktop:download-default-model', () => runModelDownload())
  ipcMain.handle('desktop:download-gguf-model', (_event, modelId: string) => runModelDownload(modelId))
  ipcMain.handle('desktop:cancel-gguf-download', () => cancelGgufDownload())

  ipcMain.handle('desktop:delete-gguf-model', (_event, modelId: string) => {
    try {
      deleteGgufModel(modelId)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to delete model.' }
    }
  })

  ipcMain.handle('desktop:switch-llama-model', async (_event, modelId: string) => {
    try {
      const local = listLocalGgufModels().find(m => m.id === modelId)
      if (!local) {
        return { ok: false, error: `Model ${modelId} not found on disk.` }
      }
      const server = await startLlamaServer(local.path, local.id)
      if (!server) {
        return { ok: false, error: 'Failed to start llama-server with selected model.' }
      }
      await activateLlamaModelInBackend(server)
      return { ok: true, modelId: server.modelId, baseUrl: server.baseUrl, port: server.port }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to switch model.' }
    }
  })

  ipcMain.handle('desktop:import-gguf-model', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select a GGUF model file',
        properties: ['openFile'],
        filters: [{ name: 'GGUF Models', extensions: ['gguf'] }],
      })
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, error: 'cancelled' }
      }
      const imported = importLocalGgufModel(result.filePaths[0])
      const server = await startLlamaServer(imported.path, imported.id)
      if (!server) {
        throw new Error('Imported model, but llama-server failed to start. Check llama-cpp.log.')
      }
      await activateLlamaModelInBackend(server)
      return { ok: true, modelId: server.modelId, baseUrl: server.baseUrl, port: server.port }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import model.'
      return { ok: false, error: message }
    }
  })

  ipcMain.handle('desktop:read-log', async (_event, id: string) => {
    try {
      return { ok: true, text: await readRecentLog(id) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to read log.' }
    }
  })

  ipcMain.handle('desktop:export-logs', async () => {
    try {
      const options = {
        defaultPath: join(app.getPath('downloads'), 'fireform-logs.zip'),
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
      }
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false, error: 'cancelled' }
      await exportLogs(result.filePath)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to export logs.' }
    }
  })
}

function createWindow(): void {
  const iconPath = join(__dirname, '../../resources/icon.png')
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    show: false,
    autoHideMenuBar: true,
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
    },
  })
  mainWindow = win
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  // The renderer cancels unload (beforeunload) when Studio has unsaved work; Electron would
  // then silently ignore the close/reload/quit, so ask the user instead.
  win.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Leave', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      message: 'You have unsaved changes in FireForm.',
      detail: 'Leave and discard them?',
    })
    if (choice === 0) event.preventDefault()
  })

  win.webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(permission === 'media')
    }
  )

  // Control how window.open(url, '_blank') calls from the renderer are handled.
  //
  // Three cases:
  //   1. Approved HTTPS origins used by the Legal settings page
  //      → open in the system browser via shell.openExternal; deny the child window.
  //   2. blob: URLs and http://localhost (PDF pop-outs in DocumentViewer / PdfPreviewer)
  //      → allow as a child BrowserWindow (existing behaviour, unchanged).
  //   3. Everything else (unexpected schemes or origins)
  //      → deny silently.
  //
  // No contextBridge IPC is needed: the renderer still calls window.open() unchanged;
  // routing is decided entirely here in the main process.
  win.webContents.setWindowOpenHandler(({ url }) => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return { action: 'deny' }
    }

    if (parsed.protocol === 'https:') {
      const approvedHosts = [
        'github.com',
        'www.github.com',
        'contributor-covenant.org',
        'www.contributor-covenant.org',
      ]
      if (approvedHosts.includes(parsed.hostname)) {
        shell.openExternal(url).catch(err => {
          console.error('Failed to open external URL:', err)
        })
      }
      // Deny the child BrowserWindow in all HTTPS cases — either shell.openExternal
      // was called above, or the origin is not approved and should be blocked.
      return { action: 'deny' }
    }

    // blob: URLs are created by URL.createObjectURL() for local PDF uploads;
    // http://localhost and http://127.0.0.1 are used by resolvePreviewUrl() and dev servers.
    // Both should open as child BrowserWindows (Electron's PDF viewer).
    if (
      parsed.protocol === 'blob:' ||
      (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    ) {
      return { action: 'allow' }
    }

    return { action: 'deny' }
  })

  if (app.isPackaged) {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  } else if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    // win.webContents.openDevTools()
  }
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.whenReady().then(async () => {
  if (!isFirstCopy) return
  captureAppLog()
  buildMenu()
  registerDesktopIpcHandlers()
  if (process.platform === 'darwin' && app.dock) {
    const dockIconPath = join(__dirname, '../../resources/icon.png')
    if (existsSync(dockIconPath)) {
      app.dock.setIcon(dockIconPath)
    }
  }
  const llamaServer = await startLocalInference()
  startBackend(llamaServer)
  createWindow()
})

app.on('before-quit', () => {
  quitting = true
})

app.on('will-quit', () => {
  if (backendProcess && backendProcess.pid) {
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', backendProcess.pid.toString(), '/T', '/F'], { windowsHide: true })
      } catch {
        backendProcess.kill()
      }
    } else {
      backendProcess.kill('SIGTERM')
    }
    backendProcess = null
  }
  stopOwnedLlamaServer()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
