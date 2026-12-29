import { app, BrowserWindow, WebContentsView, session, shell, type WebContents } from 'electron'
import { join } from 'node:path'
import type { WebUiStatus } from '../shared/types'
import { PaError } from './errors'
import type { PaService } from './service'
import type { ProxyRuntime } from './proxy'

export const WEBUI_TOPBAR_HEIGHT = 66

interface WebUiTarget {
  profileId: string
  host: string
  port: number
  tlsVerify: boolean
  proxy: ProxyRuntime | null
}

interface WebUiEntry {
  view: WebContentsView
  target: WebUiTarget
  captureCredentials: boolean
  pendingCredentials: { username: string; password: string } | null
  status: WebUiStatus
  onResize: () => void
}

/**
 * Embeds the firewall's own Web UI in a WebContentsView packaged inside the
 * PA Console window. This mode is intentionally separate from the XML API
 * client: it exists so users who prefer the familiar device layout (and need
 * every device-version-specific page) can switch without giving up the fast
 * native API client.
 *
 * Each device gets a persistent Chromium partition so the Web UI's static
 * assets, HTTP cache and login session can be reused across app restarts.
 * Switching between native and Web UI modes during a session preserves the
 * embedded page and its login. Saved login credentials are filled into the
 * device login form from encrypted storage and are never sent to the renderer.
 */
export class WebUiController {
  private entries = new Map<number, WebUiEntry>()
  private capturePreferences = new Map<number, boolean>()

  constructor(private readonly service: PaService) {}

  private sendStatus(win: BrowserWindow, status: WebUiStatus): void {
    if (!win.isDestroyed()) win.webContents.send('webui:status', status)
  }

  private updateStatus(win: BrowserWindow, entry: WebUiEntry, status: WebUiStatus): void {
    entry.status = status
    this.sendStatus(win, status)
  }

  private bounds(win: BrowserWindow): { x: number; y: number; width: number; height: number } {
    const [width, height] = win.getContentSize()
    return {
      x: 0,
      y: WEBUI_TOPBAR_HEIGHT,
      width,
      height: Math.max(0, height - WEBUI_TOPBAR_HEIGHT)
    }
  }

  private isDeviceUrl(url: string, target: WebUiTarget): boolean {
    try {
      const parsed = new URL(url)
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === target.host &&
        Number(parsed.port || 443) === target.port
      )
    } catch {
      return false
    }
  }

  private isLoginPage(url: string): boolean {
    try {
      return /\/login(?:\.php)?$/i.test(new URL(url).pathname)
    } catch {
      return false
    }
  }

  private webUiPartition(profileId: string): string {
    return `persist:pa-webui-${profileId}`
  }

  private fillLogin(contents: WebContents): void {
    if (contents.isDestroyed()) return
    const credential = this.service.getWebUiCredential()
    if (!credential) return
    const payload = JSON.stringify({ username: credential.username, password: credential.password })
    const script = `(() => {
      const credential = ${payload};
      const apply = () => {
        const user = document.getElementById('user');
        const pass = document.getElementById('passwd');
        if (!(user instanceof HTMLInputElement) || !(pass instanceof HTMLInputElement)) return false;
        const setValue = (input, value) => {
          if (input.value) return;
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
          if (setter) setter.call(input, value); else input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        };
        setValue(user, credential.username);
        setValue(pass, credential.password);
        return true;
      };
      if (!apply()) {
        let attempts = 0;
        const timer = setInterval(() => {
          if (apply() || ++attempts >= 40) clearInterval(timer);
        }, 250);
      }
    })()`
    void contents.executeJavaScript(script, false).catch(() => undefined)
  }

  private async configureSessionProxy(
    webSession: Electron.Session,
    target: WebUiTarget
  ): Promise<void> {
    if (!target.proxy) {
      await webSession.setProxy({ mode: 'direct' })
      return
    }
    const host = target.proxy.host.includes(':') && !target.proxy.host.startsWith('[')
      ? `[${target.proxy.host}]`
      : target.proxy.host
    await webSession.setProxy({
      proxyRules: `${target.proxy.protocol}://${host}:${target.proxy.port}`,
      proxyBypassRules: ''
    })
  }

  private layout(win: BrowserWindow, entry: WebUiEntry): void {
    if (win.isDestroyed()) return
    entry.view.setBounds(this.bounds(win))
  }

  private createEntry(win: BrowserWindow, target: WebUiTarget): WebUiEntry {
    const partition = this.webUiPartition(target.profileId)
    const targetUrl = `https://${target.host}:${target.port}/`
    const view = new WebContentsView({
      webPreferences: {
        partition,
        preload: join(__dirname, '../preload/webUi.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        devTools: !app.isPackaged
      }
    })
    const contents = view.webContents
    const entry: WebUiEntry = {
      view,
      target,
      captureCredentials: this.capturePreferences.get(win.id) ?? false,
      pendingCredentials: null,
      status: { state: 'loading', url: targetUrl },
      onResize: () => {
        if (this.entries.get(win.id) === entry) this.layout(win, entry)
      }
    }
    const webSession = contents.session
    webSession.setCertificateVerifyProc((request, callback) => {
      const trustedTarget = !target.tlsVerify && request.hostname === target.host
      const trustedProxy =
        Boolean(target.proxy) &&
        !target.proxy?.verifyTls &&
        request.hostname === target.proxy?.host
      if (trustedTarget || trustedProxy) {
        callback(0)
      } else {
        callback(-3)
      }
    })
    contents.setWindowOpenHandler(({ url }) => {
      if (this.isDeviceUrl(url, target)) {
        void contents.loadURL(url)
      } else if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url)
      }
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      if (this.isDeviceUrl(url, target) || url === 'about:blank') return
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    })
    contents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
      if (!isMainFrame || isInPlace || win.isDestroyed()) return
      this.updateStatus(win, entry, { state: 'loading', url })
    })
    contents.on('did-navigate', (_event, url) => {
      if (win.isDestroyed()) return
      this.updateStatus(win, entry, { state: 'ready', url })
      const pending = entry.pendingCredentials
      if (!pending || this.isLoginPage(url)) return
      entry.pendingCredentials = null
      void this.saveCapturedCredentials(win, entry, pending)
    })
    contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      this.updateStatus(win, entry, {
        state: 'failed',
        url: validatedURL,
        message: `${errorDescription}（${errorCode}）`
      })
    })
    contents.on('dom-ready', () => {
      this.updateStatus(win, entry, { state: 'ready', url: contents.getURL() })
      this.fillLogin(contents)
    })
    contents.on('login', (event, _details, authInfo, callback) => {
      if (authInfo.isProxy && target.proxy?.username) {
        event.preventDefault()
        callback(target.proxy.username, target.proxy.password ?? '')
      }
    })
    contents.on('render-process-gone', (_event, details) => {
      if (win.isDestroyed()) return
      this.updateStatus(win, entry, {
        state: 'failed',
        url: contents.getURL(),
        message: `Web UI 渲染进程退出：${details.reason}`
      })
    })

    win.contentView.addChildView(view)
    win.on('resize', entry.onResize)
    win.once('closed', () => this.disposeWindow(win.id))
    this.layout(win, entry)
    this.sendStatus(win, entry.status)
    void this.configureSessionProxy(webSession, target)
      .catch((error: unknown) => {
        console.error('Failed to apply Web UI proxy', error)
      })
      .finally(() => {
        if (contents.isDestroyed()) return
        void contents.loadURL(targetUrl).catch((error: unknown) => {
          if (win.isDestroyed()) return
          this.updateStatus(win, entry, {
            state: 'failed',
            url: targetUrl,
            message: error instanceof Error ? error.message : 'Web UI 加载失败'
          })
        })
      })
    return entry
  }

  show(win: BrowserWindow): void {
    const target = this.service.getWebUiTarget()
    if (!target) throw new PaError('OFFLINE', '尚未连接到防火墙，无法打开 Web UI')
    let entry = this.entries.get(win.id)
    if (
      entry &&
      (entry.target.profileId !== target.profileId ||
        entry.target.host !== target.host ||
        entry.target.port !== target.port ||
        entry.target.tlsVerify !== target.tlsVerify ||
        JSON.stringify(entry.target.proxy ?? null) !== JSON.stringify(target.proxy ?? null))
    ) {
      this.disposeWindow(win.id)
      entry = undefined
    }
    if (!entry) {
      entry = this.createEntry(win, target)
      this.entries.set(win.id, entry)
    }
    this.layout(win, entry)
    entry.view.setVisible(true)
    entry.view.webContents.focus()
    this.fillLogin(entry.view.webContents)
    this.sendStatus(win, entry.status)
  }

  hide(win: BrowserWindow): void {
    const entry = this.entries.get(win.id)
    if (entry) {
      entry.view.setVisible(false)
      entry.pendingCredentials = null
    }
    this.sendStatus(win, { state: 'hidden' })
    if (!win.isDestroyed()) win.webContents.focus()
  }

  reload(win: BrowserWindow): void {
    const entry = this.entries.get(win.id)
    if (entry) {
      this.updateStatus(win, entry, {
        state: 'loading',
        url: entry.view.webContents.getURL()
      })
      entry.view.webContents.reload()
    } else this.show(win)
  }

  setCaptureCredentials(win: BrowserWindow, enabled: boolean): void {
    this.capturePreferences.set(win.id, enabled)
    const entry = this.entries.get(win.id)
    if (entry) entry.captureCredentials = enabled
  }

  captureLoginCredentials(sender: WebContents, payload: unknown): void {
    let entry: WebUiEntry | null = null
    for (const candidate of this.entries.values()) {
      if (candidate.view.webContents === sender) {
        entry = candidate
        break
      }
    }
    if (!entry || !entry.captureCredentials) return
    if (!payload || typeof payload !== 'object') return
    const { username, password } = payload as { username?: unknown; password?: unknown }
    if (typeof username !== 'string' || typeof password !== 'string') return
    const name = username.trim()
    if (!name || !password || name.length > 256 || password.length > 1024) return
    entry.pendingCredentials = { username: name, password }
  }

  private async saveCapturedCredentials(
    win: BrowserWindow,
    entry: WebUiEntry,
    credentials: { username: string; password: string }
  ): Promise<void> {
    try {
      const profile = await this.service.saveWebUiCredentialFromLogin(
        entry.target.profileId,
        credentials.username,
        credentials.password
      )
      if (!win.isDestroyed()) {
        win.webContents.send('webui:credentials-updated', profile)
      }
    } catch {
      console.error('Failed to save Web UI login credential')
    }
  }

  private disposeEntry(win: BrowserWindow, entry: WebUiEntry): void {
    if (!win.isDestroyed()) {
      win.removeListener('resize', entry.onResize)
      try {
        win.contentView.removeChildView(entry.view)
      } catch {
        // The view may already have been detached while the window closes.
      }
    }
    try {
      entry.view.webContents.close()
    } catch {
      // Closing web contents is best-effort during shutdown.
    }
  }

  disposeWindow(windowId: number): void {
    this.capturePreferences.delete(windowId)
    const entry = this.entries.get(windowId)
    if (!entry) return
    this.entries.delete(windowId)
    const win = BrowserWindow.fromId(windowId)
    if (win) this.disposeEntry(win, entry)
    else {
      try {
        entry.view.webContents.close()
      } catch {
        // Ignore shutdown races.
      }
    }
  }

  async clearSession(profileId: string): Promise<void> {
    for (const [windowId, entry] of [...this.entries]) {
      if (entry.target.profileId !== profileId) continue
      this.entries.delete(windowId)
      const win = BrowserWindow.fromId(windowId)
      if (win) this.disposeEntry(win, entry)
    }
    try {
      const webSession = session.fromPartition(this.webUiPartition(profileId))
      await webSession.clearStorageData()
      await webSession.clearCache()
    } catch {
      // Clearing an unused partition is a no-op.
    }
  }
}
