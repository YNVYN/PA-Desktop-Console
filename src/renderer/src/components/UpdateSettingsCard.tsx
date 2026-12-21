import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { CloudDownload, Download, ExternalLink, RefreshCw } from 'lucide-react'
import type { UpdateState, UpdateStatus } from '@shared/types'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { Badge, Button, Checkbox, Notice } from './ui'

const STATUS_LABELS: Record<UpdateStatus, string> = {
  idle: '尚未检查',
  checking: '正在检查',
  'up-to-date': '已是最新版本',
  available: '发现新版本',
  downloading: '正在下载更新',
  ready: '更新已就绪',
  installing: '正在安装',
  error: '检查失败'
}

const STATUS_TONES: Record<UpdateStatus, 'neutral' | 'blue' | 'green' | 'amber' | 'red'> = {
  idle: 'neutral',
  checking: 'blue',
  'up-to-date': 'green',
  available: 'amber',
  downloading: 'blue',
  ready: 'green',
  installing: 'amber',
  error: 'red'
}

export function UpdateSettingsCard(): JSX.Element {
  const { appVersion, notify } = useApp()
  const [state, setState] = useState<UpdateState | null>(null)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [savingToggle, setSavingToggle] = useState(false)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    let active = true
    void unwrap(window.pa.getUpdateState())
      .then((next) => {
        if (active) setState(next)
      })
      .catch((error: unknown) => {
        if (active) setLocalError(messageOf(error))
      })
    const off = window.pa.onUpdateState((next) => {
      if (active) setState(next)
    })
    return () => {
      active = false
      off()
    }
  }, [])

  const toggleAutoCheck = async (enabled: boolean): Promise<void> => {
    setSavingToggle(true)
    setLocalError('')
    try {
      const settings = await unwrap(window.pa.setUpdateAutoCheck(enabled))
      setState((current) => (current ? { ...current, autoCheck: settings.autoCheck } : current))
    } catch (error) {
      notify(messageOf(error), 'error')
    } finally {
      setSavingToggle(false)
    }
  }

  const check = async (): Promise<void> => {
    setChecking(true)
    setLocalError('')
    try {
      const next = await unwrap(window.pa.checkForUpdates())
      setState(next)
    } catch (error) {
      setLocalError(messageOf(error))
    } finally {
      setChecking(false)
    }
  }

  const install = async (): Promise<void> => {
    setInstalling(true)
    setLocalError('')
    try {
      await unwrap(window.pa.installUpdate())
    } catch (error) {
      setLocalError(messageOf(error))
      setInstalling(false)
    }
  }

  const status = state?.status ?? 'idle'
  const statusBusy = status === 'checking' || status === 'downloading' || status === 'installing'
  const autoCheck = state?.autoCheck ?? true
  const progress = state?.progress ?? 0
  const error = localError || state?.error || ''

  return (
    <section className="card settings-card update-settings-card">
      <div className="card-heading">
        <div>
          <h3>应用更新</h3>
          <p>通过 GitHub Releases 检查并下载更新。</p>
        </div>
        <CloudDownload size={20} />
      </div>

      <div className="update-meta">
        <span>当前版本</span>
        <strong>v{state?.currentVersion ?? appVersion}</strong>
        <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
      </div>

      {state?.latestVersion ? (
        <div className="update-meta">
          <span>最新版本</span>
          <strong>v{state.latestVersion}</strong>
          {state.status === 'downloading' ? <span>{progress}%</span> : null}
        </div>
      ) : null}

      {status === 'ready' ? <div className="settings-hint">更新已下载，重启后安装。</div> : null}
      {status === 'installing' ? <div className="settings-hint">正在启动安装程序…</div> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <div className="settings-checks">
        <Checkbox
          checked={autoCheck}
          onChange={(event) => void toggleAutoCheck(event.target.checked)}
          disabled={savingToggle || status === 'installing'}
          label="自动检查更新"
        />
      </div>
      <div className="settings-hint">启动时及每 6 小时检查；发现更新后自动下载，确认后安装。</div>

      <div className="settings-actions">
        <Button
          variant="secondary"
          icon={<RefreshCw size={16} />}
          loading={checking || status === 'checking'}
          disabled={savingToggle || statusBusy || status === 'ready'}
          onClick={() => void check()}
        >
          检查更新
        </Button>
        {status === 'ready' ? (
          <Button
            variant="primary"
            icon={<Download size={16} />}
            loading={installing}
            disabled={installing}
            onClick={() => void install()}
          >
            安装并重启
          </Button>
        ) : null}
        {state?.releaseUrl ? (
          <Button
            variant="ghost"
            icon={<ExternalLink size={16} />}
            onClick={() => void window.pa.openExternal(state.releaseUrl as string)}
          >
            Release 页面
          </Button>
        ) : null}
      </div>
    </section>
  )
}
