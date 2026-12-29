import type { JSX } from 'react'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  CloudDownload,
  ExternalLink,
  FileUp,
  RefreshCw,
  Search,
  Settings2,
  Upload
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  CONTENT_CHECK_COMMAND,
  CONTENT_INFO_COMMAND,
  parseContentUpdates,
  runPanosOperation,
  type ContentUpdateEntry
} from '../lib/panosOperations'
import type { UpdateScheduleTypeMeta } from '../lib/updateSchedule'
import {
  Badge,
  Button,
  EmptyState,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows
} from '../components/ui'
import { UpdateSchedulePicker } from './UpdateSchedulePicker'
import { UpdateScheduleDialog } from './UpdateScheduleDialog'
import './DynamicUpdatesPage.css'

const GROUP_META = [
  { key: 'content' as const, en: 'Applications and Threats', zh: '应用程序和威胁' },
  { key: 'iot' as const, en: 'Device Dictionary', zh: '设备字典' }
]

interface GroupRow {
  key: 'content' | 'iot'
  en: string
  zh: string
  entries: ContentUpdateEntry[]
}

/**
 * Native Dynamic Updates page. It mirrors the WebUI's grouped content grid,
 * supports the real content-update check operation and opens native per-type
 * schedule editors from the WebUI-aligned schedule metadata.
 */
export function DynamicUpdatesPage(): JSX.Element {
  const { language, notify, offline } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<ContentUpdateEntry[]>([])
  const [lastUpdatedAt, setLastUpdatedAt] = useState('')
  const [updateMessage, setUpdateMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [scheduleMeta, setScheduleMeta] = useState<UpdateScheduleTypeMeta | null>(null)
  const [scheduleRefresh, setScheduleRefresh] = useState(0)

  const applyInfo = useCallback((raw: string): void => {
    const info = parseContentUpdates(raw)
    setEntries(info.entries)
    setLastUpdatedAt(info.lastUpdatedAt)
    setUpdateMessage(info.message)
  }, [])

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
  }, [applyInfo])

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

  const visibleGroups = useMemo<GroupRow[]>(() => {
    const needle = query.trim().toLowerCase()
    const groupMatches = (group: (typeof GROUP_META)[number]): boolean =>
      !needle || `${group.en} ${group.zh}`.toLowerCase().includes(needle)
    return GROUP_META.map((group) => ({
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
    })).filter((group) => groupMatches(group) || group.entries.length > 0)
  }, [entries, query])

  const unavailable = (label: string): void => {
    notify(
      isEnglish
        ? `${label} is a device operation. Check, upload and install content from the original Web UI for now.`
        : `${label} 属于设备运行操作，上传和从文件安装动态更新请暂时使用原版 Web UI。`,
      'info'
    )
  }

  const yesNo = (value: string, yesLabel: string, noLabel: string): JSX.Element => {
    const lower = value.toLowerCase()
    if (lower === 'yes') return <Badge tone="green">{yesLabel}</Badge>
    if (lower === 'no') return <Badge tone="neutral">{noLabel}</Badge>
    return <span className="muted">{value || '—'}</span>
  }

  const statusBadge = (entry: ContentUpdateEntry): JSX.Element => {
    const current = entry.current.toLowerCase() === 'yes'
    const latest = entry.latest.toLowerCase() === 'yes'
    const downloaded = entry.downloaded.toLowerCase() === 'yes'
    if (current) return <Badge tone="green">{isEnglish ? 'Installed' : '已安装'}</Badge>
    if (latest) return <Badge tone="blue">{isEnglish ? 'Available' : '可安装'}</Badge>
    if (downloaded) return <Badge tone="amber">{isEnglish ? 'Downloaded' : '已下载'}</Badge>
    return <span className="muted">—</span>
  }

  const columns: Array<{ key: string; en: string; zh: string; width: number }> = [
    { key: 'version', en: 'Version', zh: '版本', width: 105 },
    { key: 'filename', en: 'File Name', zh: '文件名', width: 220 },
    { key: 'features', en: 'Features', zh: '功能', width: 120 },
    { key: 'type', en: 'Type', zh: '类型', width: 74 },
    { key: 'size', en: 'Size', zh: '大小', width: 74 },
    { key: 'sha256', en: 'SHA256', zh: 'SHA256', width: 110 },
    { key: 'released', en: 'Release Date', zh: '发布日期', width: 160 },
    { key: 'downloaded', en: 'Downloaded', zh: '已下载', width: 100 },
    { key: 'current', en: 'Installed', zh: '当前已安装', width: 100 },
    { key: 'status', en: 'Status', zh: '状态', width: 100 },
    { key: 'docs', en: 'Documentation', zh: '文档', width: 92 }
  ]

  return (
    <div className="page dynamic-updates-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Dynamic Updates' : '设备 > 动态更新'}
        title={isEnglish ? 'Dynamic Updates' : '动态更新'}
        description={
          isEnglish
            ? 'Content updates reported by the firewall. Schedules match the PAN-OS WebUI per content type.'
            : '防火墙报告的内容更新。更新调度选项与 PAN-OS WebUI 的各内容类型保持一致。'
        }
        actions={(
          <>
            <Button
              variant="secondary"
              icon={<Settings2 size={15} />}
              onClick={() => setPickerOpen(true)}
            >
              {isEnglish ? 'Update Schedules' : '更新调度'}
            </Button>
            <Button
              variant="primary"
              icon={<RefreshCw size={15} className={checking ? 'spin' : ''} />}
              loading={checking}
              disabled={checking || offline}
              onClick={() => void checkNow()}
            >
              {isEnglish ? 'Check Now' : '立即检查'}
            </Button>
          </>
        )}
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: device operations are disabled.' : '当前离线：设备操作已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Dynamic updates failed: ' : '动态更新失败：'}
          {error}
        </Notice>
      ) : null}
      {updateMessage ? <Notice tone="warning">{updateMessage}</Notice> : null}

      <section className="panel">
        <div className="panel-toolbar du-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search versions, file names or features...' : '搜索版本、文件名或功能...'}
          />
          <div className="toolbar-meta du-toolbar-meta">
            <span>
              {loading
                ? isEnglish ? 'Reading content versions...' : '正在读取内容版本...'
                : isEnglish ? `${entries.length} item(s)` : `共 ${entries.length} 项`}
            </span>
            <span className="du-last-checked">
              {isEnglish ? 'Last checked: ' : '上次检查：'}
              {lastUpdatedAt || (isEnglish ? 'Not checked yet' : '尚未检查')}
            </span>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />}
              onClick={() => void loadInfo()}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Upload size={14} />}
              onClick={() => unavailable(isEnglish ? 'Upload' : '上传')}
            >
              {isEnglish ? 'Upload' : '上传'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<FileUp size={14} />}
              onClick={() => unavailable(isEnglish ? 'Install From File' : '从文件安装')}
            >
              {isEnglish ? 'Install From File' : '从文件安装'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={25} /> : <CloudDownload size={25} />}
            title={
              query
                ? isEnglish ? 'No matching content versions' : '没有匹配的内容版本'
                : isEnglish ? 'No content versions reported' : '尚未报告内容版本'
            }
            description={
              query
                ? isEnglish ? 'Try adjusting your search.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Use Check Now to query the update servers, or inspect the device in the original Web UI.'
                  : '点击“立即检查”向更新服务器查询，或使用原版 Web UI 检查设备。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<RefreshCw size={15} />}
                  onClick={() => void checkNow()}
                  disabled={checking || offline}
                >
                  {isEnglish ? 'Check Now' : '立即检查'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table du-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.key} style={{ width: column.width }}>
                      {isEnglish ? column.en : column.zh}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleGroups.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length}>
                      <div className="du-no-results">
                        {isEnglish ? 'No content groups match your search.' : '没有内容分组匹配搜索条件。'}
                      </div>
                    </td>
                  </tr>
                ) : visibleGroups.map((group) => (
                  <Fragment key={group.key}>
                    <tr className="du-group-row">
                      <td colSpan={columns.length}>
                        <div className="du-group-inner">
                          <ChevronDown size={14} aria-hidden="true" />
                          <strong>{isEnglish ? group.en : group.zh}</strong>
                          {group.entries.length > 0 ? <span>({group.entries.length})</span> : null}
                        </div>
                      </td>
                    </tr>
                    {group.entries.map((entry) => (
                      <tr key={`${group.key}:${entry.version}:${entry.filename}`}>
                        <td title={entry.version}>{entry.version || '—'}</td>
                        <td className="du-filename" title={entry.filename}>{entry.filename || '—'}</td>
                        <td title={entry.features}>{entry.features || '—'}</td>
                        <td>{entry.type || '—'}</td>
                        <td>{entry.size || '—'}</td>
                        <td className="du-sha" title={entry.sha256}>{entry.sha256 ? entry.sha256.slice(0, 12) : '—'}</td>
                        <td title={entry.releasedOn}>{entry.releasedOn || '—'}</td>
                        <td>{yesNo(entry.downloaded, isEnglish ? 'Yes' : '是', isEnglish ? 'No' : '否')}</td>
                        <td>{yesNo(entry.current, isEnglish ? 'Yes' : '是', isEnglish ? 'No' : '否')}</td>
                        <td>{statusBadge(entry)}</td>
                        <td>
                          {entry.releaseNotes ? (
                            <a
                              className="text-link du-doc-link"
                              href={entry.releaseNotes}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {isEnglish ? 'Docs' : '文档'}
                              <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <UpdateSchedulePicker
        open={pickerOpen}
        refreshKey={scheduleRefresh}
        onClose={() => setPickerOpen(false)}
        onEdit={(meta) => setScheduleMeta(meta)}
      />
      {scheduleMeta ? (
        <UpdateScheduleDialog
          key={scheduleMeta.type}
          meta={scheduleMeta}
          onClose={() => setScheduleMeta(null)}
          onSaved={() => setScheduleRefresh((value) => value + 1)}
        />
      ) : null}
    </div>
  )
}
