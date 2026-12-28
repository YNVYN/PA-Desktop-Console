import { app, BrowserWindow, WebContentsView, session, shell, type WebContents } from 'electron'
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

  constructor(private readonly service: PaService) {}

  private sendStatus(win: BrowserWindow, status: WebUiStatus): void {
    if (!win.isDestroyed()) win.webContents.send('webui:status', status)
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
    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        devTools: !app.isPackaged
      }
    })
    const contents = view.webContents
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
    contents.on('did-start-loading', () => {
      if (win.isDestroyed()) return
      this.sendStatus(win, { state: 'loading', url: contents.getURL() })
    })
    contents.on('did-stop-loading', () => {
      if (win.isDestroyed()) return
      this.sendStatus(win, { state: 'ready', url: contents.getURL() })
    })
    contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return
      this.sendStatus(win, {
        state: 'failed',
        url: validatedURL,
        message: `${errorDescription}（${errorCode}）`
      })
    })
    contents.on('dom-ready', () => {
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
      this.sendStatus(win, {
        state: 'failed',
        url: contents.getURL(),
        message: `Web UI 渲染进程退出：${details.reason}`
      })
    })

    const targetUrl = `https://${target.host}:${target.port}/`
    win.contentView.addChildView(view)
    const entry: WebUiEntry = {
      view,
      target,
      onResize: () => {
        if (this.entries.get(win.id) === entry) this.layout(win, entry)
      }
    }
    win.on('resize', entry.onResize)
    win.once('closed', () => this.disposeWindow(win.id))
    this.layout(win, entry)
    this.sendStatus(win, { state: 'loading', url: targetUrl })
    void this.configureSessionProxy(webSession, target)
      .catch((error: unknown) => {
        console.error('Failed to apply Web UI proxy', error)
      })
      .finally(() => {
        if (contents.isDestroyed()) return
        void contents.loadURL(targetUrl).catch((error: unknown) => {
          if (win.isDestroyed()) return
          this.sendStatus(win, {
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
  }

  hide(win: BrowserWindow): void {
    const entry = this.entries.get(win.id)
    if (entry) entry.view.setVisible(false)
    this.sendStatus(win, { state: 'hidden' })
    if (!win.isDestroyed()) win.webContents.focus()
  }

  reload(win: BrowserWindow): void {
    const entry = this.entries.get(win.id)
    if (entry) entry.view.webContents.reload()
    else this.show(win)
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
