import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { CloudDownload, Download, ExternalLink, X } from 'lucide-react'
import type { UpdateState } from '@shared/types'
import { messageOf, unwrap } from '../lib/api'
import { Button } from './ui'

/** Global, low-intrusion update prompt for downloaded or downloading releases. */
export function UpdateCenter(): JSX.Element | null {
  const [state, setState] = useState<UpdateState | null>(null)
  const [dismissedVersion, setDismissedVersion] = useState('')
  const [installing, setInstalling] = useState(false)
  const [localError, setLocalError] = useState('')
  const [startingDownload, setStartingDownload] = useState(false)

  useEffect(() => {
    let active = true
    void unwrap(window.pa.getUpdateState())
      .then((next) => {
        if (active) setState(next)
      })
      .catch(() => {
        // The update panel remains hidden when status cannot be read.
      })
    const off = window.pa.onUpdateState((next) => {
      if (!active) return
      setState(next)
      if (next.status === 'checking' || next.status === 'error') setLocalError('')
    })
    return () => {
      active = false
      off()
    }
  }, [])

  if (!state) return null
  const version = state.latestVersion || ''
  const visibleStatus =
    state.status === 'available' ||
    state.status === 'downloading' ||
    state.status === 'ready' ||
    state.status === 'installing'
  if (!visibleStatus || !version || dismissedVersion === version) return null

  const progress = state.progress ?? 0
  const error = localError || (state.status === 'ready' ? state.error : '') || ''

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

  const download = async (): Promise<void> => {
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

  return (
    <aside className="update-center" aria-live="polite">
      <div className="update-center-head">
        <CloudDownload size={18} />
        <div className="update-center-title">
          <strong>{state.status === 'ready' || state.status === 'installing' ? '更新已就绪' : '发现新版本'}</strong>
          <span>v{version}</span>
        </div>
        {state.status === 'ready' ? (
          <button
            type="button"
            className="update-center-close"
            aria-label="关闭更新提示"
            title="关闭"
            onClick={() => setDismissedVersion(version)}
          >
            <X size={15} />
          </button>
        ) : null}
      </div>

      {state.status === 'available' ? (
        <div className="update-center-row">
          <span>
            {state.manualOnly
              ? '当前为 MSI/便携手动安装版，请前往下载页面获取新版本。'
              : '新版本已发布，可在设置中或此处下载更新。'}
          </span>
        </div>
      ) : null}
      {state.status === 'downloading' ? (
        <>
          <div className="update-center-row">
            <span>正在下载更新</span>
            <strong>{progress}%</strong>
          </div>
          <div className="update-progress">
            <div className="update-progress-bar" style={{ width: `${Math.max(2, progress)}%` }} />
          </div>
        </>
      ) : null}
      {state.status === 'ready' ? (
        <div className="update-center-row">
          <span>更新已下载，重启后安装。</span>
        </div>
      ) : null}
      {state.status === 'installing' ? (
        <div className="update-center-row">
          <span>正在启动安装程序…</span>
        </div>
      ) : null}
      {error ? <div className="update-center-error">{error}</div> : null}
      {state.status === 'available' ? (
        <div className="update-center-actions">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDismissedVersion(version)}
            disabled={startingDownload}
          >
            稍后
          </Button>
          {state.manualOnly ? (
            <Button
              size="sm"
              variant="primary"
              icon={<ExternalLink size={14} />}
              disabled={!state.releaseUrl}
              onClick={() => void window.pa.openExternal(state.releaseUrl as string)}
            >
              下载页面
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              icon={<Download size={14} />}
              loading={startingDownload}
              disabled={startingDownload}
              onClick={() => void download()}
            >
              下载更新
            </Button>
          )}
        </div>
      ) : null}
      {state.status === 'ready' ? (
        <div className="update-center-actions">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDismissedVersion(version)}
            disabled={installing}
          >
            稍后
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={<Download size={14} />}
            loading={installing}
            disabled={installing}
            onClick={() => void install()}
          >
            安装并重启
          </Button>
        </div>
      ) : null}
    </aside>
  )
}
