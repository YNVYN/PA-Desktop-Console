import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CircleAlert,
  KeyRound,
  Loader2,
  PanelsTopLeft,
  RefreshCw
} from 'lucide-react'
import type { SessionProfile, WebUiStatus } from '@shared/types'

interface WebUiModeProps {
  session: SessionProfile
  status: WebUiStatus
  onBack: () => void
  onReload: () => void
}

export function WebUiMode({ session, status, onBack, onReload }: WebUiModeProps): JSX.Element {
  const [saveCredentials, setSaveCredentials] = useState(() => {
    try {
      return window.localStorage.getItem('pa.webui.saveCredentials') === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    document.title = 'PA Desktop Console · Web UI'
    // The embedded view is owned by the main process. If this React tree
    // unmounts because the API session ended, make sure the view is hidden.
    return () => {
      void window.pa.hideWebUi().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    void window.pa.setWebUiSaveCredentials(saveCredentials).catch(() => undefined)
  }, [saveCredentials])

  const toggleSaveCredentials = (enabled: boolean): void => {
    setSaveCredentials(enabled)
    try {
      window.localStorage.setItem('pa.webui.saveCredentials', enabled ? '1' : '0')
    } catch {
      // Preferences are optional; the checkbox still works for this session.
    }
  }

  return (
    <div className="webui-shell">
      <header className="topbar webui-topbar">
        <div className="topbar-device">
          <div className="topbar-device-mark">
            <PanelsTopLeft size={18} />
          </div>
          <div>
            <div className="topbar-device-name webui-title">
              原版 Web UI
              <span className="webui-badge">与设备版本一致</span>
            </div>
            <div className="topbar-device-meta">
              {session.host}:{session.port}
              {status.state === 'loading'
                ? ' · 正在加载设备页面…'
                : status.state === 'failed'
                  ? ' · 加载失败'
                  : ' · 由设备直接提供'}
            </div>
          </div>
        </div>

        <div className="topbar-actions webui-actions">
          {status.state === 'loading' ? (
            <span className="webui-status">
              <Loader2 size={14} className="spin" /> 加载中
            </span>
          ) : null}
          {status.state === 'failed' ? (
            <span className="webui-status webui-status-error" title={status.message}>
              <CircleAlert size={14} /> {status.message || 'Web UI 加载失败'}
            </span>
          ) : null}
          <label
            className="login-check webui-save-check"
            title="勾选后，在下方 WebUI 登录页提交的账号密码将使用系统加密保存，并在下次登录页自动填充。"
          >
            <input
              type="checkbox"
              checked={saveCredentials}
              onChange={(event) => toggleSaveCredentials(event.target.checked)}
            />
            <span className="login-check-box" />
            <span>保存加密 Web UI 账号密码</span>
          </label>
          <span className="webui-login-hint" title="Web UI 使用独立会话；保存的账号密码使用系统加密，仅用于登录页自动填充。">
            <KeyRound size={14} />
            {session.hasSavedWebUiCredential ? '已保存 Web UI 登录凭据，将在登录页自动填充。' : '请在下方使用设备管理员账号登录。'}</span>
          <button
            type="button"
            className="topbar-icon-button"
            title="刷新 Web UI"
            aria-label="刷新 Web UI"
            onClick={onReload}
            disabled={status.state === 'loading'}
          >
            <RefreshCw size={18} className={status.state === 'loading' ? 'spin' : ''} />
          </button>
          <button type="button" className="topbar-webui-button" onClick={onBack}>
            <ArrowLeft size={17} />
            <span>返回原生界面</span>
          </button>
        </div>
      </header>
      <div className="webui-surface" aria-hidden="true" />
    </div>
  )
}
