import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { app } from 'electron'
import type { UpdateSettings, UpdateState } from '../shared/types'
import { PaError } from './errors'
import { createHttpsAgent, type ProxyRuntime } from './proxy'
import type { DataStore } from './store'
import { isNewerVersion, parseChecksum, parseVersion, pickUpdateAsset, type SelectedUpdateAsset } from './updateUtils'
import { buildWindowsUpdateInstallArgs } from './updateInstallArgs'

const INITIAL_CHECK_DELAY_MS = 8_000
const REENABLE_CHECK_DELAY_MS = 3_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 30_000
const PARALLEL_DOWNLOAD_THRESHOLD = 4 * 1024 * 1024
const MAX_DOWNLOAD_CONNECTIONS = 4
const MIN_SEGMENT_BYTES = 1024 * 1024
const GITHUB_LATEST_URL = 'https://api.github.com/repos/YNVYN/PA-Desktop-Console/releases/latest'

interface ReleaseInfo {
  tag: string
  name: string
  url: string
  publishedAt?: string
  assets: unknown
}

interface DownloadedUpdate {
  version: string
  filePath: string
  assetName: string
}

function errorMessage(error: unknown): string {
  if (error instanceof PaError) return error.message
  if (error instanceof Error && error.message) return error.message
  return '更新失败'
}

class RangeUnsupportedError extends Error {}

/**
 * Checks GitHub Releases and downloads the MSI matching the latest stable tag.
 * The downloaded installer is verified against the release's .sha256 asset and
 * only runs after the user confirms "安装并重启更新".
 */
export class UpdateManager extends EventEmitter {
  private state: UpdateState
  private timer: NodeJS.Timeout | null = null
  private activeCheck: Promise<UpdateState> | null = null
  private downloading = false
  private downloaded: DownloadedUpdate | null = null
  private pendingSelection: SelectedUpdateAsset | null = null
  private pendingVersion: string | null = null
  private downloadAbort: AbortController | null = null
  private activeDownload: Promise<void> | null = null

  constructor(
    private readonly store: DataStore,
    private readonly currentVersion: string
  ) {
    super()
    this.state = {
      status: 'idle',
      currentVersion,
      autoCheck: store.getUpdateSettings().autoCheck
    }
  }

  getState(): UpdateState {
    return { ...this.state }
  }

  private update(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch }
    this.emit('state', this.getState())
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private scheduleNext(delayMs: number): void {
    this.clearTimer()
    if (!this.store.getUpdateSettings().autoCheck) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (!this.store.getUpdateSettings().autoCheck) return
      void this.check(false).finally(() => {
        if (this.store.getUpdateSettings().autoCheck) this.scheduleNext(CHECK_INTERVAL_MS)
      })
    }, delayMs)
    this.timer.unref?.()
  }

  /** Starts the opt-in periodic update check. */
  start(): void {
    if (this.state.autoCheck) this.scheduleNext(INITIAL_CHECK_DELAY_MS)
  }

  stop(): void {
    this.clearTimer()
  }

  async setAutoCheck(enabled: boolean): Promise<UpdateSettings> {
    const settings = await this.store.saveUpdateSettings({ autoCheck: enabled })
    this.update({ autoCheck: enabled })
    this.clearTimer()
    if (enabled && !this.downloading && this.state.status !== 'ready') {
      this.scheduleNext(REENABLE_CHECK_DELAY_MS)
    }
    return settings
  }

  private feedUrl(): string | null {
    if (!app.isPackaged && process.env.PA_UPDATE_FEED_URL) return process.env.PA_UPDATE_FEED_URL
    return GITHUB_LATEST_URL
  }

  private insecureAllowed(): boolean {
    return !app.isPackaged && Boolean(process.env.PA_UPDATE_FEED_URL)
  }

  private checkProtocol(url: string): URL {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new PaError('VALIDATION', '更新地址格式不正确')
    }
    if (parsed.protocol === 'https:') return parsed
    if (parsed.protocol === 'http:' && this.insecureAllowed()) return parsed
    throw new PaError('VALIDATION', '更新地址必须使用 HTTPS')
  }

  private proxyForUpdates(): ProxyRuntime | null {
    return this.store.getProxyRuntime('updates')
  }

  private requestJson(url: string, redirects = 0): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const parsed = this.checkProtocol(url)
      const proxy = this.proxyForUpdates()
      const isHttps = parsed.protocol === 'https:'
      const agent = isHttps ? createHttpsAgent(proxy, true) : null
      const req = (isHttps ? https : http).request(
        parsed,
        {
          method: 'GET',
          ...(agent ? { agent, rejectUnauthorized: true } : {}),
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `PA-Desktop-Console/${this.currentVersion}`,
            'Cache-Control': 'no-cache'
          }
        },
        (res) => {
          const status = res.statusCode ?? 0
          const location = res.headers.location
          if (status >= 300 && status < 400 && location && redirects < 5) {
            res.resume()
            agent?.destroy()
            resolve(this.requestJson(new URL(location, parsed).toString(), redirects + 1))
            return
          }
          if (status < 200 || status >= 300) {
            res.resume()
            agent?.destroy()
            reject(new PaError('NETWORK', `GitHub 更新服务返回 HTTP ${status}`))
            return
          }
          const chunks: Buffer[] = []
          let total = 0
          res.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > 2 * 1024 * 1024) {
              res.destroy()
              agent?.destroy()
              reject(new PaError('API', '更新信息响应过大'))
              return
            }
            chunks.push(chunk)
          })
          res.on('end', () => {
            agent?.destroy()
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
            } catch {
              reject(new PaError('API', '无法解析 GitHub 更新信息'))
            }
          })
          res.on('error', (error) => {
            agent?.destroy()
            reject(new PaError('NETWORK', `读取更新信息失败：${error.message}`))
          })
        }
      )
      const timer = setTimeout(() => {
        req.destroy(new PaError('TIMEOUT', '检查更新超时'))
      }, REQUEST_TIMEOUT_MS)
      req.on('error', (error) => {
        clearTimeout(timer)
        agent?.destroy()
        reject(error instanceof PaError ? error : new PaError('NETWORK', `检查更新失败：${error.message}`))
      })
      req.on('close', () => clearTimeout(timer))
      req.end()
    })
  }

  private async fetchRelease(): Promise<ReleaseInfo> {
    const url = this.feedUrl()
    if (!url) throw new PaError('VALIDATION', '更新地址未配置')
    const data = (await this.requestJson(url)) as Record<string, unknown>
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new PaError('API', 'GitHub 更新信息格式不正确')
    }
    if (data.draft === true || data.prerelease === true) {
      throw new PaError('API', '最新发布为预发布版本，已跳过')
    }
    const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : ''
    if (!tag || !parseVersion(tag)) throw new PaError('API', '最新发布缺少有效版本号')
    return {
      tag,
      name: typeof data.name === 'string' ? data.name : `PA Desktop Console ${tag.replace(/^v/i, '')}`,
      url: typeof data.html_url === 'string' ? data.html_url : '',
      publishedAt: typeof data.published_at === 'string' ? data.published_at : undefined,
      assets: data.assets
    }
  }

  async check(manual = true): Promise<UpdateState> {
    if (this.activeCheck) return this.activeCheck
    if (this.downloading || this.state.status === 'ready') return this.getState()
    this.activeCheck = this.performCheck(manual).finally(() => {
      this.activeCheck = null
    })
    return this.activeCheck
  }

  private async performCheck(_manual: boolean): Promise<UpdateState> {
    const checkedAt = new Date().toISOString()
    this.pendingSelection = null
    this.pendingVersion = null
    this.update({
      status: 'checking',
      error: undefined,
      checkedAt: undefined,
      downloadedBytes: 0,
      totalBytes: undefined,
      progress: 0
    })
    try {
      const release = await this.fetchRelease()
      const latestVersion = release.tag.replace(/^v/i, '')
      if (!parseVersion(latestVersion)) throw new PaError('API', '最新发布缺少有效版本号')
      if (!isNewerVersion(latestVersion, this.currentVersion)) {
        this.update({
          status: 'up-to-date',
          latestVersion,
          releaseName: release.name,
          releaseUrl: release.url || undefined,
          publishedAt: release.publishedAt,
          checkedAt
        })
        return this.getState()
      }
      const selection = pickUpdateAsset(release.assets, latestVersion)
      if (!selection) {
        throw new PaError('API', '发布缺少 Windows MSI 或 SHA-256 校验文件')
      }
      this.pendingSelection = selection
      this.pendingVersion = latestVersion
      this.update({
        status: 'available',
        latestVersion,
        releaseName: release.name,
        releaseUrl: release.url || undefined,
        publishedAt: release.publishedAt,
        assetName: selection.msi.name,
        downloadedBytes: 0,
        totalBytes: selection.msi.size > 0 ? selection.msi.size : undefined,
        progress: 0,
        checkedAt
      })
      return this.getState()
    } catch (error) {
      this.update({
        status: 'error',
        error: errorMessage(error),
        checkedAt
      })
      return this.getState()
    }
  }

  startDownload(): UpdateState {
    if (this.downloading) return this.getState()
    if (this.state.status === 'ready' && this.downloaded) return this.getState()
    const selection = this.pendingSelection
    const version = this.pendingVersion
    if (!selection || !version || this.state.status !== 'available') {
      throw new PaError('VALIDATION', '当前没有可下载的更新，请先检查更新')
    }
    const controller = new AbortController()
    const assetName = path.basename(selection.msi.name)
    this.downloading = true
    this.downloaded = null
    this.downloadAbort = controller
    this.update({
      status: 'downloading',
      assetName,
      downloadedBytes: 0,
      totalBytes: selection.msi.size > 0 ? selection.msi.size : undefined,
      progress: 0,
      error: undefined
    })
    this.activeDownload = this.download(selection, version, this.state.releaseUrl, controller).finally(
      () => {
        if (this.downloadAbort === controller) this.downloadAbort = null
        this.downloading = false
        this.activeDownload = null
      }
    )
    return this.getState()
  }

  async cancelDownload(): Promise<UpdateState> {
    const controller = this.downloadAbort
    const active = this.activeDownload
    if (!controller || !active) return this.getState()
    controller.abort()
    await active.catch(() => undefined)
    if (this.state.status === 'downloading') {
      this.update({
        status: 'available',
        downloadedBytes: 0,
        totalBytes: undefined,
        progress: 0,
        error: undefined
      })
    }
    return this.getState()
  }

  private async download(
    selection: SelectedUpdateAsset,
    version: string,
    releaseUrl: string | undefined,
    controller: AbortController
  ): Promise<void> {
    const proxy = this.proxyForUpdates()
    const isHttps = this.checkProtocol(selection.msi.url).protocol === 'https:'
    const agent = isHttps ? createHttpsAgent(proxy, true) : null
    let partPath = ''
    try {
      const checksumText = await this.fetchChecksum(
        selection.checksum.url,
        0,
        controller.signal
      )
      const expected = parseChecksum(checksumText)
      if (!expected) throw new PaError('VALIDATION', '发布校验文件格式不正确')
      const updateDir = path.join(app.getPath('userData'), 'updates')
      await fsp.mkdir(updateDir, { recursive: true })
      const fileName = path.basename(selection.msi.name)
      const finalPath = path.join(updateDir, fileName)
      partPath = `${finalPath}.part`
      await fsp.rm(partPath, { force: true }).catch(() => undefined)
      await Promise.all(
        Array.from({ length: MAX_DOWNLOAD_CONNECTIONS }, (_, index) =>
          fsp.rm(`${partPath}.seg-${index}`, { force: true }).catch(() => undefined)
        )
      )
      const { bytes, sha256, totalBytes } = await this.downloadAsset(
        selection.msi.url,
        agent,
        partPath,
        selection.msi.size > 0 ? selection.msi.size : undefined,
        controller.signal
      )
      if (controller.signal.aborted) return
      if (sha256 !== expected) {
        throw new PaError('VALIDATION', '更新包 SHA-256 校验失败')
      }
      await fsp.rename(partPath, finalPath)
      this.downloaded = { version, filePath: finalPath, assetName: fileName }
      if (controller.signal.aborted) return
      this.update({
        status: 'ready',
        latestVersion: version,
        assetName: fileName,
        downloadedBytes: bytes,
        totalBytes: totalBytes ?? bytes,
        progress: 100,
        checkedAt: new Date().toISOString(),
        error: undefined
      })
    } catch (error) {
      if (controller.signal.aborted) return
      this.downloaded = null
      this.update({
        status: 'available',
        downloadedBytes: 0,
        progress: 0,
        error: errorMessage(error),
        releaseUrl
      })
    } finally {
      if (partPath) await fsp.rm(partPath, { force: true }).catch(() => undefined)
      agent?.destroy()
    }
  }

  private fetchChecksum(url: string, redirects = 0, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      const parsed = this.checkProtocol(url)
      const isHttps = parsed.protocol === 'https:'
      const agent = isHttps ? createHttpsAgent(this.proxyForUpdates(), true) : null
      const req = (isHttps ? https : http).request(
        parsed,
        {
          method: 'GET',
          ...(agent ? { agent, rejectUnauthorized: true } : {}),
          ...(signal ? { signal } : {}),
          headers: { 'User-Agent': `PA-Desktop-Console/${this.currentVersion}` }
        },
        (res) => {
          const status = res.statusCode ?? 0
          const location = res.headers.location
          if (status >= 300 && status < 400 && location && redirects < 5) {
            res.resume()
            agent?.destroy()
            resolve(this.fetchChecksum(new URL(location, parsed).toString(), redirects + 1, signal))
            return
          }
          if (status < 200 || status >= 300) {
            res.resume()
            agent?.destroy()
            reject(new PaError('NETWORK', `下载校验文件失败（HTTP ${status}）`))
            return
          }
          const chunks: Buffer[] = []
          let total = 0
          res.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > 4096) {
              res.destroy()
              agent?.destroy()
              reject(new PaError('VALIDATION', '发布校验文件过大'))
              return
            }
            chunks.push(chunk)
          })
          res.on('end', () => {
            agent?.destroy()
            resolve(Buffer.concat(chunks).toString('utf8'))
          })
          res.on('error', (error) => {
            agent?.destroy()
            reject(new PaError('NETWORK', `下载校验文件失败：${error.message}`))
          })
        }
      )
      req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new PaError('TIMEOUT', '下载校验文件超时')))
      req.on('error', (error) => {
        agent?.destroy()
        reject(error instanceof PaError ? error : new PaError('NETWORK', `下载校验文件失败：${error.message}`))
      })
      req.end()
    })
  }

  private openDownloadStream(
    url: string,
    agent: http.Agent | null,
    redirects: number,
    extraHeaders: Record<string, string> = {},
    signal?: AbortSignal
  ): Promise<http.IncomingMessage> {
    return new Promise((resolve, reject) => {
      const parsed = this.checkProtocol(url)
      const isHttps = parsed.protocol === 'https:'
      const req = (isHttps ? https : http).request(
        parsed,
        {
          method: 'GET',
          ...(isHttps && agent ? { agent, rejectUnauthorized: true } : {}),
          ...(signal ? { signal } : {}),
          headers: {
            Accept: 'application/octet-stream',
            'User-Agent': `PA-Desktop-Console/${this.currentVersion}`,
            ...extraHeaders
          }
        },
        (res) => {
          const status = res.statusCode ?? 0
          const location = res.headers.location
          if (status >= 300 && status < 400 && location && redirects < 5) {
            res.resume()
            resolve(
              this.openDownloadStream(
                new URL(location, parsed).toString(),
                agent,
                redirects + 1,
                extraHeaders,
                signal
              )
            )
            return
          }
          if (status < 200 || status >= 300) {
            res.resume()
            reject(new PaError('NETWORK', `下载更新失败（HTTP ${status}）`))
            return
          }
          resolve(res)
        }
      )
      req.setTimeout(60_000, () => req.destroy(new PaError('TIMEOUT', '下载更新超时')))
      req.on('error', (error) => {
        if (signal?.aborted) {
          reject(error)
          return
        }
        reject(error instanceof PaError ? error : new PaError('NETWORK', `下载更新失败：${error.message}`))
      })
      req.end()
    })
  }

  /** Probes whether the asset host supports byte ranges and returns the total size. */
  private async probeRangeSupport(
    url: string,
    agent: http.Agent | null,
    signal?: AbortSignal
  ): Promise<{ supported: boolean; totalBytes?: number }> {
    let res: http.IncomingMessage | null = null
    try {
      res = await this.openDownloadStream(
        url,
        agent,
        0,
        {
          Range: 'bytes=0-0',
          'Accept-Encoding': 'identity'
        },
        signal
      )
      if (res.statusCode !== 206) return { supported: false }
      const contentRange = String(res.headers['content-range'] || '')
      const match = /^bytes\s+0-0\/(\d+)$/i.exec(contentRange.trim())
      const total = match ? Number(match[1]) : 0
      if (!Number.isFinite(total) || total <= 0) return { supported: false }
      return { supported: true, totalBytes: total }
    } catch {
      return { supported: false }
    } finally {
      res?.destroy()
    }
  }

  private async downloadAsset(
    url: string,
    agent: http.Agent | null,
    destPath: string,
    expectedSize?: number,
    signal?: AbortSignal
  ): Promise<{ bytes: number; sha256: string; totalBytes?: number }> {
    const probe = await this.probeRangeSupport(url, agent, signal)
    const totalBytes = probe.totalBytes ?? 0
    let connections = Math.min(
      MAX_DOWNLOAD_CONNECTIONS,
      Math.floor(totalBytes / MIN_SEGMENT_BYTES)
    )
    if (probe.supported && totalBytes >= PARALLEL_DOWNLOAD_THRESHOLD && connections >= 2) {
      try {
        return await this.streamSegmentedToFile(
          url,
          agent,
          destPath,
          totalBytes,
          connections,
          signal
        )
      } catch (error) {
        if (!(error instanceof RangeUnsupportedError)) throw error
        await fsp.rm(destPath, { force: true }).catch(() => undefined)
      }
    }
    return this.streamToFile(url, agent, destPath, expectedSize, signal)
  }

  private async streamSegmentedToFile(
    url: string,
    agent: http.Agent | null,
    destPath: string,
    totalBytes: number,
    connections: number,
    signal?: AbortSignal
  ): Promise<{ bytes: number; sha256: string; totalBytes: number }> {
    const segmentSize = Math.ceil(totalBytes / connections)
    const segments = Array.from({ length: connections }, (_, index) => {
      const start = index * segmentSize
      const end = Math.min(totalBytes - 1, start + segmentSize - 1)
      return { start, end, path: `${destPath}.seg-${index}` }
    }).filter((segment) => segment.start <= segment.end)
    const controller = new AbortController()
    const abortFromCaller = (): void => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', abortFromCaller, { once: true })
    }
    let firstError: unknown = null
    let downloaded = 0
    let lastProgress = 0

    const reportProgress = (): void => {
      if (controller.signal.aborted) return
      const now = Date.now()
      if (now - lastProgress < 200) return
      lastProgress = now
      this.update({
        downloadedBytes: downloaded,
        totalBytes,
        progress: Math.min(99, Math.round((downloaded / totalBytes) * 100))
      })
    }

    const downloadSegment = (segment: { start: number; end: number; path: string }): Promise<void> =>
      new Promise((resolve, reject) => {
        void (async () => {
          const res = await this.openDownloadStream(
            url,
            agent,
            0,
            {
              Range: `bytes=${segment.start}-${segment.end}`,
              'Accept-Encoding': 'identity'
            },
            controller.signal
          )
          if (res.statusCode !== 206) {
            res.destroy()
            reject(new RangeUnsupportedError('Range not supported'))
            return
          }
          const expected = segment.end - segment.start + 1
          let received = 0
          const out = fs.createWriteStream(segment.path, { mode: 0o600 })
          let finished = false
          const fail = (error: unknown): void => {
            if (finished) return
            finished = true
            res.destroy()
            out.destroy()
            reject(error instanceof PaError ? error : new PaError('NETWORK', `下载更新失败：${errorMessage(error)}`))
          }
          res.on('data', (chunk: Buffer) => {
            received += chunk.length
            downloaded += chunk.length
            if (!out.write(chunk)) res.pause()
            reportProgress()
          })
          out.on('drain', () => res.resume())
          res.on('end', () => out.end())
          res.on('aborted', () => fail(new PaError('NETWORK', '更新包下载已中断')))
          res.on('error', (error) => fail(error))
          out.on('error', (error) => fail(error))
          out.on('finish', () => {
            if (finished) return
            if (received !== expected) {
              fail(new PaError('NETWORK', '更新包分段大小不一致'))
              return
            }
            finished = true
            resolve()
          })
        })().catch((error: unknown) => reject(error))
      })

    try {
      const results = await Promise.allSettled(
        segments.map(async (segment) => {
          try {
            await downloadSegment(segment)
          } catch (error) {
            if (controller.signal.aborted) throw error
            if (!firstError) firstError = error
            controller.abort()
            throw error
          }
        })
      )
      if (firstError) throw firstError
      const failed = results.find((result) => result.status === 'rejected')
      if (failed && failed.status === 'rejected') throw failed.reason

      const hash = crypto.createHash('sha256')
      const out = fs.createWriteStream(destPath, { mode: 0o600 })
      try {
        for (const segment of segments) {
          for await (const chunk of fs.createReadStream(segment.path)) {
            hash.update(chunk as Buffer)
            if (!out.write(chunk)) {
              await new Promise<void>((resolve, reject) => {
                out.once('drain', () => resolve())
                out.once('error', reject)
              })
            }
          }
        }
        await new Promise<void>((resolve, reject) => {
          out.once('error', reject)
          out.end(() => resolve())
        })
      } catch (error) {
        out.destroy()
        throw error
      }
      return { bytes: totalBytes, sha256: hash.digest('hex'), totalBytes }
    } finally {
      signal?.removeEventListener('abort', abortFromCaller)
      await Promise.all(segments.map((segment) => fsp.rm(segment.path, { force: true }).catch(() => undefined)))
    }
  }

  private async streamToFile(
    url: string,
    agent: http.Agent | null,
    destPath: string,
    expectedSize?: number,
    signal?: AbortSignal
  ): Promise<{ bytes: number; sha256: string; totalBytes?: number }> {
    const res = await this.openDownloadStream(url, agent, 0, {}, signal)
    const totalHeader = Number(res.headers['content-length'])
    const totalBytes =
      Number.isFinite(totalHeader) && totalHeader > 0
        ? totalHeader
        : expectedSize && expectedSize > 0
          ? expectedSize
          : undefined
    const hash = crypto.createHash('sha256')
    const out = fs.createWriteStream(destPath, { mode: 0o600 })
    let bytes = 0
    let lastProgress = 0
    return new Promise((resolve, reject) => {
      let finished = false
      const removeAbortListener = (): void => signal?.removeEventListener('abort', onAbort)
      const fail = (error: unknown): void => {
        if (finished) return
        finished = true
        removeAbortListener()
        res.destroy()
        out.destroy()
        reject(error instanceof PaError ? error : new PaError('NETWORK', `下载更新失败：${errorMessage(error)}`))
      }
      const onAbort = (): void => fail(new PaError('NETWORK', '下载已取消'))
      if (signal) {
        if (signal.aborted) {
          fail(new PaError('NETWORK', '下载已取消'))
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      res.on('data', (chunk: Buffer) => {
        hash.update(chunk)
        bytes += chunk.length
        if (!out.write(chunk)) res.pause()
        const now = Date.now()
        if (totalBytes && now - lastProgress >= 200) {
          lastProgress = now
          this.update({
            downloadedBytes: bytes,
            totalBytes,
            progress: Math.min(99, Math.round((bytes / totalBytes) * 100))
          })
        }
      })
      out.on('drain', () => res.resume())
      res.on('end', () => out.end())
      res.on('aborted', () => fail(new PaError('NETWORK', '更新包下载已中断')))
      res.on('error', (error) => fail(error))
      out.on('error', (error) => fail(error))
      out.on('finish', () => {
        if (finished) return
        finished = true
        removeAbortListener()
        resolve({ bytes, sha256: hash.digest('hex'), totalBytes })
      })
    })
  }

  async install(): Promise<void> {
    if (process.platform !== 'win32' || !app.isPackaged) {
      throw new PaError('VALIDATION', '仅 Windows 安装版支持自动安装更新')
    }
    const record = this.downloaded
    if (this.state.status !== 'ready' || !record) {
      throw new PaError('VALIDATION', '更新尚未准备完成')
    }
    try {
      await fsp.access(record.filePath)
    } catch {
      this.downloaded = null
      this.update({ status: 'error', error: '更新文件不存在，请重新检查更新' })
      throw new PaError('VALIDATION', '更新文件不存在，请重新检查更新')
    }
    this.update({ status: 'installing', error: undefined })
    try {
      const installDir = path.dirname(app.getPath('exe'))
      const args = buildWindowsUpdateInstallArgs(record.filePath, installDir)
      const child = spawn('msiexec.exe', args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      })
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', () => resolve())
        child.once('error', (error) => reject(error))
      })
      child.unref()
      setTimeout(() => app.quit(), 800)
    } catch (error) {
      this.update({ status: 'ready', error: `启动安装程序失败：${errorMessage(error)}` })
      throw new PaError('UNKNOWN', `启动安装程序失败：${errorMessage(error)}`)
    }
  }
}
