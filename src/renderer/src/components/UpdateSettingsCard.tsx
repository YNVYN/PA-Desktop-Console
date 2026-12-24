import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { CloudDownload, Download, ExternalLink, RefreshCw, X } from 'lucide-react'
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
  error: '更新失败'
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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export function UpdateSettingsCard(): JSX.Element {
  const { appVersion, notify } = useApp()
  const [state, setState] = useState<UpdateState | null>(null)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [startingDownload, setStartingDownload] = useState(false)
  const [cancelling, setCancelling] = useState(false)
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

  const startDownload = async (): Promise<void> => {
    setStartingDownload(true)
    setLocalError('')
    try {
      const next = await unwrap(window.pa.downloadUpdate())
      setState(next)
    } catch (error) {
      setLocalError(messageOf(error))
    } finally {
      setStartingDownload(false)
    }
  }

  const cancelDownload = async (): Promise<void> => {
    setCancelling(true)
    setLocalError('')
    try {
      const next = await unwrap(window.pa.cancelUpdateDownload())
      setState(next)
    } catch (error) {
      setLocalError(messageOf(error))
    } finally {
      setCancelling(false)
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
  const progress = Math.max(0, Math.min(100, state?.progress ?? 0))
  const downloadedBytes = state?.downloadedBytes ?? 0
  const totalBytes = state?.totalBytes
  const error = localError || state?.error || ''
  const manualOnly = state?.manualOnly === true

  return (
    <section className="card settings-card update-settings-card">
      <div className="card-heading">
        <div>
          <h3>应用更新</h3>
          <p>通过 GitHub Releases 检查更新。</p>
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
        </div>
      ) : null}

      {manualOnly ? (
        <Notice tone="info">
          当前为 MSI 或便携手动安装版，不支持应用内下载和安装。请使用“下载页面”手动获取新版本。
        </Notice>
      ) : null}

      {status === 'downloading' ? (
        <div className="update-download-progress">
          <div
            className="update-progress"
            role="progressbar"
            aria-label="更新下载进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="update-progress-meta">
            <span>{progress}%</span>
            <span>
              {formatBytes(downloadedBytes)}
              {totalBytes && totalBytes > 0 ? ` / ${formatBytes(totalBytes)}` : ''}
            </span>
          </div>
        </div>
      ) : null}
      {status === 'ready' && !manualOnly ? (
        <div className="settings-hint">更新已下载并通过完整性校验，可安装并重启。</div>
      ) : null}
      {status === 'installing' ? <div className="settings-hint">正在启动安装程序…</div> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <div className="settings-checks">
        <Checkbox
          checked={autoCheck}
          onChange={(event) => void toggleAutoCheck(event.target.checked)}
          disabled={savingToggle || status === 'installing' || status === 'downloading'}
          label="自动检查更新"
        />
      </div>
      <div className="settings-hint">
        {manualOnly
          ? '当前版本不参与应用内安装；仍可检查新版本，并通过下载页面手动获取。'
          : '启动时及每 6 小时检查；发现新版本后可手动下载，下载完成并校验后确认安装。'}
      </div>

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
        {status === 'available' && !manualOnly ? (
          <Button
            variant="primary"
            icon={<Download size={16} />}
            loading={startingDownload}
            disabled={startingDownload || statusBusy}
            onClick={() => void startDownload()}
          >
            下载更新
          </Button>
        ) : null}
        {status === 'downloading' ? (
          <Button
            variant="secondary"
            icon={<X size={16} />}
            loading={cancelling}
            disabled={cancelling}
            onClick={() => void cancelDownload()}
          >
            取消下载
          </Button>
        ) : null}
        {status === 'ready' && !manualOnly ? (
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
            {manualOnly ? '下载页面' : 'Release 页面'}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
