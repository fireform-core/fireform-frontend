import { app } from 'electron'
import { appendFileSync, existsSync, mkdirSync, openSync, renameSync, statSync } from 'fs'
import { open, readFile, writeFile } from 'fs/promises'
import { release } from 'os'
import { join } from 'path'
import { createZip, type ZipEntry } from './zip'

// Each log keeps one previous copy (name.log.1), so the folder tops out around 2 x MAX_BYTES per file.
const MAX_BYTES = 5 * 1024 * 1024

// Settings shows only the end of a log, because each one can grow to a few MB.
const RECENT_BYTES = 256 * 1024
const RECENT_LINES = 500

const LOG_FILES = new Map([
  ['app', 'app.log'],
  ['backend', 'backend.log'],
  ['llm', 'llama-cpp.log'],
])

export function getLogDir(): string {
  const dir = join(app.getPath('userData'), 'logs')
  mkdirSync(dir, { recursive: true })
  return dir
}

function rotate(file: string): void {
  try {
    if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`)
  } catch {
    // A log we cannot rotate is still worth appending to.
  }
}

/** Open a log for appending and return its file descriptor, for a child process's stdout/stderr. */
export function openLogFile(name: string): number | null {
  try {
    const file = join(getLogDir(), name)
    rotate(file)
    return openSync(file, 'a')
  } catch {
    return null
  }
}

/** Copy the main process's console output into app.log; an installed app has no console to read. */
export function captureAppLog(): void {
  let file: string
  try {
    file = join(getLogDir(), 'app.log')
    rotate(file)
  } catch {
    return
  }
  const write = (level: string, args: unknown[]): void => {
    const text = args
      .map(a => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a)))
      .join(' ')
    try {
      appendFileSync(file, `${new Date().toISOString()} ${level} ${text}\n`)
    } catch {
      // Logging must never take the app down.
    }
  }
  for (const level of ['log', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      original(...args)
      write(level.toUpperCase(), args)
    }
  }
  write('LOG', [`FireForm ${app.getVersion()} starting on ${process.platform} ${process.arch}`])
}

/** Return the last lines of one log. The UI sends a short id, never a file path. */
export async function readRecentLog(id: string): Promise<string> {
  const name = LOG_FILES.get(id)
  if (!name) throw new Error(`Unknown log: ${id}`)
  const file = join(getLogDir(), name)
  if (!existsSync(file)) return ''

  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, size - RECENT_BYTES)
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(size - start), 0, size - start, start)
    const lines = buffer.toString('utf8', 0, bytesRead).trimEnd().split(/\r?\n/)
    // Reading from the middle of the file can cut the first line in half.
    if (start > 0 && lines.length > 1) lines.shift()
    return lines.slice(-RECENT_LINES).join('\n')
  } finally {
    await handle.close()
  }
}

/** Save every log, its previous copy and the version info as one zip. */
export async function exportLogs(target: string): Promise<void> {
  const info = [
    `FireForm ${app.getVersion()}`,
    `OS: ${process.platform} ${release()}`,
    `Architecture: ${process.arch}`,
    `Exported: ${new Date().toISOString()}`,
  ]
  const entries: ZipEntry[] = [{ name: 'info.txt', data: Buffer.from(`${info.join('\n')}\n`) }]
  for (const name of LOG_FILES.values()) {
    for (const copy of [name, `${name}.1`]) {
      const file = join(getLogDir(), copy)
      if (existsSync(file)) entries.push({ name: copy, data: await readFile(file) })
    }
  }
  await writeFile(target, await createZip(entries))
}
