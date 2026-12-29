import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, FileUp, RefreshCw, Settings2, Upload } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { schemaPathToSteps } from '../lib/webuiConfig'
import {
  CONTENT_CHECK_COMMAND,
  CONTENT_INFO_COMMAND,
  parseContentUpdates,
  runPanosOperation,
  type ContentUpdateEntry
} from '../lib/panosOperations'
import { CwActionBar, CwSearchBar } from './classic/CwKit'
import { ClassicSetupEditDialog } from './ClassicDeviceSetupEditor'
import type { ClassicSetupCardData } from './ClassicDeviceSetupCards'
import './classic/cwui.css'
import './ClassicDeviceSetup.css'

/**
 * The real Dynamic Updates page is a grouped operational grid. Content groups
 * mirror the WebUI; the update-schedule schema is preserved untouched. Check
 * Now triggers the device's content-update check and displays the versions it
 * reports (including device/network errors such as an unreachable update
 * server).
 */
export function ClassicDynamicUpdatesPage(): JSX.Element {
  const { language, notify, offline, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<ContentUpdateEntry[]>([])
  const [lastUpdatedAt, setLastUpdatedAt] = useState('')
  const [updateMessage, setUpdateMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [scheduleOpen, setScheduleOpen] = useState(false)

  const updateScheduleCard = useMemo<ClassicSetupCardData | null>(() => {
    const steps = schemaPathToSteps('devices.entry.deviceconfig.system.update-schedule', vsys)
    if (!steps) return null
    const label = isEnglish ? 'Update Schedule' : '更新调度'
    return {
      key: 'update-schedule',
      label,
      scopes: [
        {
          schema: 'devices.entry.deviceconfig.system.update-schedule',
          steps,
          label,
          displayLabel: label,
          showRootLeaves: true,
          checkboxBooleans: true,
          inlineRootLabels: true
        }
      ]
    }
  }, [isEnglish, vsys])

  const applyInfo = (raw: string): void => {
    const info = parseContentUpdates(raw)
    setEntries(info.entries)
    setLastUpdatedAt(info.lastUpdatedAt)
    setUpdateMessage(info.message)
  }

  const loadInfo = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      applyInfo(await runPanosOperation(CONTENT_INFO_COMMAND))
    } catch (loadError) {
      setError(messageOf(loadError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadInfo()
  }, [loadInfo])

  const checkNow = async (): Promise<void> => {
    if (checking || offline) return
    setChecking(true)
    setError('')
    try {
      applyInfo(await runPanosOperation(CONTENT_CHECK_COMMAND, { timeoutMs: 90_000 }))
      const checked = parseContentUpdates(
        await runPanosOperation(CONTENT_INFO_COMMAND).catch(() => '')
      )
      if (checked.entries.length > 0) {
        setEntries(checked.entries)
        if (checked.lastUpdatedAt) setLastUpdatedAt(checked.lastUpdatedAt)
        if (checked.message) setUpdateMessage(checked.message)
      }
      notify(isEnglish ? 'Content update check completed.' : '动态更新检查完成。', 'success')
    } catch (checkError) {
      const message = messageOf(checkError)
      setError(isEnglish ? `Check Now failed: ${message}` : `立即检查失败：${message}`)
      notify(isEnglish ? `Content update check failed: ${message}` : `动态更新检查失败：${message}`, 'error')
    } finally {
      setChecking(false)
    }
  }

  const groups = [
    { key: 'content', en: 'Applications and Threats', zh: '应用程序和威胁' },
    { key: 'iot', en: 'Device Dictionary', zh: '设备字典' }
  ]
  const columns = [
    { key: 'version', en: 'VERSION', zh: '版本', width: 100 },
    { key: 'filename', en: 'FILE NAME', zh: '文件名', width: 205 },
    { key: 'features', en: 'FEATURES', zh: '功能', width: 100 },
    { key: 'type', en: 'TYPE', zh: '类型', width: 74 },
    { key: 'size', en: 'SIZE', zh: '大小', width: 76 },
    { key: 'sha256', en: 'SHA256', zh: 'SHA256', width: 84 },
    { key: 'released', en: 'RELEASE DATE', zh: '发布日期', width: 140 },
    { key: 'downloaded', en: 'DOWNLOADED', zh: '已下载', width: 120 },
    { key: 'current', en: 'CURRENTLY INSTALLED', zh: '当前已安装', width: 145 },
    { key: 'action', en: 'ACTION', zh: '操作', width: 80 },
    { key: 'docs', en: 'DOCUMENTATION', zh: '文档', width: 112 }
  ]
  const needle = query.trim().toLowerCase()
  const groupMatches = (group: (typeof groups)[number]): boolean =>
    !needle || `${group.en} ${group.zh}`.toLowerCase().includes(needle)
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      entries: entries.filter((entry) => {
        if (entry.groupKey !== group.key) return false
        if (!needle || groupMatches(group)) return true
        return [
          entry.version,
          entry.filename,
          entry.features,
          entry.type,
          entry.size,
          entry.sha256,
          entry.releasedOn,
          entry.downloaded,
          entry.current
        ].some((value) => value.toLowerCase().includes(needle))
      })
    }))
    .filter((group) => groupMatches(group) || group.entries.length > 0)
  const unavailable = (label: string): void => {
    notify(
      isEnglish
        ? `${label} is a device operation. Check, upload and install content from the original Web UI for now.`
        : `${label} 属于设备运行操作，上传和从文件安装动态更新请暂时使用原版 Web UI。`,
      'info'
    )
  }

  const yesNo = (value: string): string =>
    value.toLowerCase() === 'yes'
      ? isEnglish ? 'Yes' : '是'
      : value.toLowerCase() === 'no'
        ? isEnglish ? 'No' : '否'
        : value || '—'

  const statusOf = (entry: ContentUpdateEntry): string => {
    if (entry.current.toLowerCase() === 'yes') return isEnglish ? 'Installed' : '已安装'
    if (entry.latest.toLowerCase() === 'yes') return isEnglish ? 'Available' : '可安装'
    if (entry.downloaded.toLowerCase() === 'yes') return isEnglish ? 'Downloaded' : '已下载'
    return '—'
  }

  return (
    <div className="cwui-page cwui-du-page">
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={entries.length} isEnglish={isEnglish} />
        <div className="cwui-du-meta">
          <span>
            {isEnglish ? 'Last checked: ' : '上次检查：'}
            {lastUpdatedAt || (loading ? (isEnglish ? 'Loading...' : '正在读取...') : isEnglish ? 'Not checked yet' : '尚未检查')}
          </span>
          {checking ? <span>{isEnglish ? 'Checking update servers...' : '正在检查更新服务器...'}</span> : null}
          {updateMessage ? <span>{updateMessage}</span> : null}
          {error ? <span className="cwui-du-error">{error}</span> : null}
        </div>
      </div>
      <div className="cwui-grid-wrap">
        <div className="cwui-grid-scroll">
          <table className="cwui-grid cwui-du-grid">
            <colgroup>
              {columns.map((column) => <col key={column.key} style={{ width: column.width }} />)}
            </colgroup>
            <thead>
              <tr>
                {columns.map((column) => <th key={column.key}>{isEnglish ? column.en : column.zh}</th>)}
              </tr>
            </thead>
            <tbody>
              {visibleGroups.length === 0 ? (
                <tr><td colSpan={columns.length} className="cwui-grid-empty" /></tr>
              ) : visibleGroups.map((group) => (
                <FragmentRows key={group.key} group={group} isEnglish={isEnglish} yesNo={yesNo} statusOf={statusOf} />
              ))}
              {visibleGroups.length > 0 && entries.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="cwui-du-empty">
                    {loading
                      ? isEnglish ? 'Reading content versions from the device...' : '正在从设备读取内容版本...'
                      : isEnglish
                        ? 'No content versions reported yet. Use Check Now to query the update servers.'
                        : '设备尚未返回内容版本。点击“立即检查”向更新服务器查询。'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      <CwActionBar actions={[
        {
          key: 'check',
          label: isEnglish ? 'Check Now' : '立即检查',
          icon: <RefreshCw size={14} className={checking ? 'spin' : ''} />,
          onClick: () => void checkNow(),
          disabled: checking || offline
        },
        { key: 'upload', label: isEnglish ? 'Upload' : '上传', icon: <Upload size={14} />, onClick: () => unavailable(isEnglish ? 'Upload' : '上传') },
        { key: 'install', label: isEnglish ? 'Install From File' : '从文件安装', icon: <FileUp size={14} />, onClick: () => unavailable(isEnglish ? 'Install From File' : '从文件安装') },
        { key: 'schedule', label: isEnglish ? 'Update Schedule' : '更新调度', icon: <Settings2 size={14} />, onClick: () => setScheduleOpen(true), disabled: !updateScheduleCard || offline }
      ]} />
      {scheduleOpen && updateScheduleCard ? (
        <ClassicSetupEditDialog
          key={updateScheduleCard.key}
          card={updateScheduleCard}
          isEnglish={isEnglish}
          onClose={() => setScheduleOpen(false)}
        />
      ) : null}
    </div>
  )
}

function FragmentRows({
  group,
  isEnglish,
  yesNo,
  statusOf
}: {
  group: { key: string; en: string; zh: string; entries: ContentUpdateEntry[] }
  isEnglish: boolean
  yesNo: (value: string) => string
  statusOf: (entry: ContentUpdateEntry) => string
}): JSX.Element {
  return (
    <>
      <tr className="cwui-du-group-row">
        <td colSpan={11}>
          <div className="cwui-du-group-inner">
            <ChevronDown size={13} className="cwui-du-group-chevron" aria-hidden="true" />
            <span className="cwui-du-group-name">
              {isEnglish ? group.en : group.zh}
              {group.entries.length > 0 ? ` (${group.entries.length})` : ''}
            </span>
          </div>
        </td>
      </tr>
      {group.entries.map((entry) => (
        <tr key={`${group.key}:${entry.version}:${entry.filename}`} className="cwui-du-entry-row">
          <td title={entry.version}>{entry.version || '—'}</td>
          <td title={entry.filename}>{entry.filename || '—'}</td>
          <td title={entry.features}>{entry.features || '—'}</td>
          <td title={entry.type}>{entry.type || '—'}</td>
          <td title={entry.size}>{entry.size || '—'}</td>
          <td title={entry.sha256}>{entry.sha256 ? entry.sha256.slice(0, 12) : '—'}</td>
          <td title={entry.releasedOn}>{entry.releasedOn || '—'}</td>
          <td>{yesNo(entry.downloaded)}</td>
          <td>{yesNo(entry.current)}</td>
          <td>{statusOf(entry)}</td>
          <td>{entry.releaseNotes ? '—' : '—'}</td>
        </tr>
      ))}
    </>
  )
}
