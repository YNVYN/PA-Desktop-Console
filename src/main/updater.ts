import { app } from 'electron'
import {
  autoUpdater,
  CancellationToken,
  type ProgressInfo,
  type UpdateDownloadedEvent,
  type UpdateInfo
} from 'electron-updater'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { UpdateSettings, UpdateState } from '../shared/types'
import { PaError } from './errors'
import type { DataStore } from './store'

const INITIAL_CHECK_DELAY_MS = 8_000
const REENABLE_CHECK_DELAY_MS = 3_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
const RELEASES_URL = 'https://github.com/YNVYN/PA-Desktop-Console/releases/tag'

function errorMessage(error: unknown): string {
  if (error instanceof PaError) return error.message
  if (error instanceof Error && error.message) return error.message
  return '更新失败'
}

function hasNsisUninstaller(): boolean {
  if (!app.isPackaged || process.platform !== 'win32') return false
  try {
    return fs
      .readdirSync(path.dirname(app.getPath('exe')))
      .some((name) => /^Uninstall .+\.exe$/i.test(name))
  } catch {
    return false
  }
}

/**
 * GitHub Releases updater backed by electron-updater / NSIS.
 *
 * NSIS installs (created by electron-builder) use electron-updater's
 * quitAndInstall flow, which exits the app and starts the installer elevated
 * when required. MSI and portable builds are manual-download editions and do
 * not expose in-app download/install; they can still check for a newer release.
 */
export class UpdateManager extends EventEmitter {
  private state: UpdateState
  private timer: NodeJS.Timeout | null = null
  private checkInFlight: Promise<UpdateState> | null = null
  private downloadInFlight: Promise<void> | null = null
  private downloadToken: CancellationToken | null = null
  private cancelling = false
  private readonly manualOnly: boolean

  constructor(
    private readonly store: DataStore,
    private readonly currentVersion: string
  ) {
    super()
    this.manualOnly = !hasNsisUninstaller()
    this.state = {
      status: 'idle',
      currentVersion,
      autoCheck: store.getUpdateSettings().autoCheck,
      manualOnly: this.manualOnly
    }

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false
    autoUpdater.autoRunAppAfterInstall = true

    autoUpdater.on('checking-for-update', () => {
      this.update({ status: 'checking', error: undefined, checkedAt: new Date().toISOString() })
    })
    autoUpdater.on('update-available', (info) => {
      this.update(this.availableState(info))
    })
    autoUpdater.on('update-not-available', (info) => {
      this.update({
        status: 'up-to-date',
        latestVersion: info.version,
        releaseName: info.releaseName ?? undefined,
        releaseUrl: this.releaseUrl(info.version),
        publishedAt: info.releaseDate,
        checkedAt: new Date().toISOString()
      })
    })
    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      if (this.cancelling) return
      this.update({
        status: 'downloading',
        downloadedBytes: progress.transferred,
        totalBytes: progress.total,
        progress: Math.round(progress.percent),
        error: undefined
      })
    })
    autoUpdater.on('update-downloaded', (info: UpdateDownloadedEvent) => {
      this.update({
        status: 'ready',
        latestVersion: info.version,
        releaseName: info.releaseName ?? undefined,
        releaseUrl: this.releaseUrl(info.version),
        publishedAt: info.releaseDate,
        downloadedBytes: info.files[0]?.size,
        totalBytes: info.files[0]?.size,
        progress: 100,
        error: undefined
      })
    })
    autoUpdater.on('update-cancelled', (info) => {
      this.update({
        status: 'available',
        latestVersion: info.version,
        downloadedBytes: 0,
        totalBytes: info.files[0]?.size,
        progress: 0,
        error: undefined
      })
    })
    autoUpdater.on('error', (error) => {
      if (this.cancelling) return
      this.update({ status: 'error', error: errorMessage(error) })
    })
    autoUpdater.on('login', (authInfo, callback) => {
      if (!authInfo.isProxy) {
        callback('', '')
        return
      }
      const proxy = this.store.getProxyRuntime('updates')
      if (proxy?.username) callback(proxy.username, proxy.password ?? '')
      else callback('', '')
    })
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
    if (!app.isPackaged || !this.store.getUpdateSettings().autoCheck) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (!app.isPackaged || !this.store.getUpdateSettings().autoCheck) return
      void this.check(false).finally(() => {
        if (app.isPackaged && this.store.getUpdateSettings().autoCheck) this.scheduleNext(CHECK_INTERVAL_MS)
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
    if (enabled && !this.downloadInFlight && this.state.status !== 'ready' && this.state.status !== 'installing') {
      this.scheduleNext(REENABLE_CHECK_DELAY_MS)
    }
    return settings
  }

  private releaseUrl(version: string): string {
    return this.manualOnly ? `${RELEASES_URL}/manual-v${version}` : `${RELEASES_URL}/v${version}`
  }

  private availableState(info: UpdateInfo): Partial<UpdateState> {
    return {
      status: 'available',
      latestVersion: info.version,
      releaseName: info.releaseName ?? undefined,
      releaseUrl: this.releaseUrl(info.version),
      publishedAt: info.releaseDate,
      assetName: info.files[0]?.url ? path.basename(info.files[0].url) : undefined,
      downloadedBytes: 0,
      totalBytes: info.files[0]?.size,
      progress: 0,
      checkedAt: new Date().toISOString(),
      error: undefined
    }
  }

  private async applyProxy(): Promise<void> {
    const proxy = this.store.getProxyRuntime('updates')
    const netSession = autoUpdater.netSession
    if (!proxy) {
      await netSession.setProxy({ mode: 'direct' })
      return
    }
    const host = proxy.host.includes(':') && !proxy.host.startsWith('[') ? `[${proxy.host}]` : proxy.host
    await netSession.setProxy({
      mode: 'fixed_servers',
      proxyRules: `${proxy.protocol}://${host}:${proxy.port}`,
      proxyBypassRules: '<local>'
    })
  }

  async check(_manual = true): Promise<UpdateState> {
    if (!app.isPackaged) {
      this.update({ status: 'error', error: '开发模式不支持检查更新' })
      return this.getState()
    }
    if (this.checkInFlight) return this.checkInFlight
    if (this.downloadInFlight || this.state.status === 'ready' || this.state.status === 'installing') {
      return this.getState()
    }
    this.update({ status: 'checking', error: undefined, checkedAt: new Date().toISOString() })
    this.checkInFlight = (async () => {
      try {
        await this.applyProxy()
        await autoUpdater.checkForUpdates()
      } catch (error) {
        this.update({ status: 'error', error: errorMessage(error) })
      } finally {
        this.checkInFlight = null
        if (this.state.status === 'checking') {
          this.update({ status: 'up-to-date', checkedAt: new Date().toISOString() })
        }
      }
      return this.getState()
    })()
    return this.checkInFlight
  }

  startDownload(): UpdateState {
    if (this.manualOnly) {
      throw new PaError('VALIDATION', '当前为 MSI/便携手动安装版，请从 Release 页面手动下载新版本')
    }
    if (this.downloadInFlight) return this.getState()
    if (this.state.status !== 'available') {
      throw new PaError('VALIDATION', '当前没有可下载的更新，请先检查更新')
    }
    const token = new CancellationToken()
    this.downloadToken = token
    this.cancelling = false
    this.update({ status: 'downloading', downloadedBytes: 0, progress: 0, error: undefined })
    this.downloadInFlight = this.applyProxy()
      .then(() => autoUpdater.downloadUpdate(token))
      .then(() => undefined)
      .catch((error) => {
        if (this.cancelling || token.cancelled) {
          this.update({ status: 'available', downloadedBytes: 0, progress: 0, error: undefined })
          return
        }
        this.update({ status: 'error', error: errorMessage(error) })
      })
      .finally(() => {
        if (this.downloadToken === token) this.downloadToken = null
        this.downloadInFlight = null
        this.cancelling = false
      })
    return this.getState()
  }

  async cancelDownload(): Promise<UpdateState> {
    const token = this.downloadToken
    const active = this.downloadInFlight
    if (!token || !active) return this.getState()
    this.cancelling = true
    token.cancel()
    await active
    if (this.state.status === 'downloading') {
      this.update({ status: 'available', downloadedBytes: 0, progress: 0, error: undefined })
    }
    return this.getState()
  }

  async install(): Promise<void> {
    if (this.manualOnly) {
      throw new PaError('VALIDATION', '当前为 MSI/便携手动安装版，请从 Release 页面手动下载新版本')
    }
    if (this.state.status !== 'ready') {
      throw new PaError('VALIDATION', '更新尚未准备完成')
    }
    this.update({ status: 'installing', error: undefined })
    autoUpdater.quitAndInstall(false, true)
  }
}
