import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import type { LogRecord, LogType } from '@shared/types'
import {
  classicLogFieldLabel,
  classicLogMenuEntry,
  getClassicLogColumns,
  hasClassicLogFieldDefinition,
  type ClassicLogColumn,
  type ClassicMonitorLogType
} from '@shared/classicLogs'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwDialog } from './classic/CwKit'
import detailsIcon from '../assets/images/webui-details.png'
import './ClassicLogsPage.css'

const PAGE_SIZES = [20, 50, 100, 200, 500] as const
const DETAILS_COLUMN_WIDTH = 28

/** WebUI field definitions carry widths for a few columns; the rest use sane defaults. */
const DEFAULT_COLUMN_WIDTHS: Record<string, number> = {
  receive_time: 128,
  time_generated: 128,
  url: 210,
  file_url: 210,
  opaque: 260,
  description: 260,
  cmd: 220,
  filename: 150,
  http_headers: 200,
  app: 110,
  category: 130,
  rule: 120,
  src: 115,
  dst: 115,
  srcipv6: 180,
  srcuser: 115,
  dstuser: 115,
  ip: 110,
  user: 110,
  severity: 84,
  action: 92,
  eventid: 120,
  threatid: 150,
  dport: 62,
  sport: 62,
  bytes: 90,
  machinename: 140,
  tag_name: 120,
  event: 160,
  desc: 220,
  authpolicy: 130,
  serverprofile: 140,
  clienttype: 110,
  subtype: 100,
  from: 100,
  to: 100
}

function columnWidth(column: ClassicLogColumn): number {
  return column.width ?? DEFAULT_COLUMN_WIDTHS[column.key] ?? 110
}

function severityTone(value: string): string {
  const severity = value.trim().toLowerCase()
  if (severity === 'critical' || severity === 'high' || severity === '5' || severity === '4') return 'critical'
  if (severity === 'medium' || severity === '3') return 'medium'
  if (severity === 'low' || severity === '2') return 'low'
  if (severity === 'informational' || severity === 'info' || severity === '1') return 'info'
  return 'unknown'
}

function detailFieldLabel(
  field: { label: string; key?: string },
  logType: ClassicMonitorLogType,
  language: 'en' | 'zh-CN'
): string {
  if (field.key && hasClassicLogFieldDefinition(field.key, logType)) {
    return classicLogFieldLabel(field.key, logType, language)
  }
  if (language === 'en' && field.key) {
    return field.key
      .split('.')
      .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1).replace(/-/g, ' '))
      .join(' / ')
  }
  return field.label || field.key || ''
}

export function ClassicLogsPage({ logType }: { logType: ClassicMonitorLogType }): JSX.Element {
  const { language, offline } = useApp()
  const isEnglish = language === 'en'
  const typedLogType: LogType = logType
  const menuEntry = classicLogMenuEntry(logType)
  const columns = useMemo(
    () => getClassicLogColumns(logType, isEnglish ? 'en' : 'zh-CN'),
    [isEnglish, logType]
  )
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(20)
  const [reloadKey, setReloadKey] = useState(0)
  const [records, setRecords] = useState<LogRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<LogRecord | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.queryLogs({
            logType: typedLogType,
            query: appliedQuery,
            count: pageSize,
            skip: page * pageSize,
            dir: 'backward'
          })
        )
        if (cancelled) return
        setRecords(result.records)
      } catch (failure) {
        if (cancelled) return
        setRecords([])
        setError(messageOf(failure))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [appliedQuery, page, pageSize, reloadKey, typedLogType])

  const runSearch = useCallback(
    (event?: FormEvent<HTMLFormElement>): void => {
      event?.preventDefault()
      setAppliedQuery(draftQuery.trim())
      setPage(0)
      setReloadKey((value) => value + 1)
    },
    [draftQuery]
  )

  const clearFilter = useCallback((): void => {
    setDraftQuery('')
    setAppliedQuery('')
    setPage(0)
    setReloadKey((value) => value + 1)
  }, [])

  const totalWidth = useMemo(
    () => DETAILS_COLUMN_WIDTH + columns.reduce((sum, column) => sum + columnWidth(column), 0),
    [columns]
  )

  const hasMore = records.length >= pageSize
  const canGoPrevious = page > 0 && !loading
  const canGoNext = hasMore && !loading
  const emptyMessage = isEnglish ? 'No matching logs' : '没有匹配的日志'
  const loadingMessage = isEnglish ? 'Loading logs...' : '正在加载日志...'

  const renderCell = (record: LogRecord, column: ClassicLogColumn): JSX.Element | string => {
    const value = record.values[column.key] ?? (column.key === 'receive_time' ? record.time : '')
    if (!value) return ''
    if (column.key === 'severity') {
      return (
        <span className={`cl-log-severity cl-log-severity-${severityTone(value)}`}>{value}</span>
      )
    }
    return (
      <span className="cl-log-cell-value" title={value}>
        {value}
      </span>
    )
  }

  const closeDetails = (): void => setSelected(null)

  return (
    <div className="cwui-page cl-log-page">
      {error ? (
        <div className="cwui-banner cwui-banner-error cl-log-banner">
          <span>{error}</span>
          <button type="button" className="cwui-link" onClick={() => void runSearch()}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </div>
      ) : null}
      {offline ? (
        <div className="cwui-banner cwui-banner-warn cl-log-banner">
          {isEnglish ? 'Offline: log queries are unavailable until the device reconnects.' : '当前离线，设备重连后才能查询日志。'}
        </div>
      ) : null}

      <form className="cl-log-toolbar" onSubmit={runSearch}>
        <div className="cl-log-query-wrap">
          <Search size={14} className="cl-log-query-icon" aria-hidden="true" />
          <input
            className="cl-log-query-input"
            value={draftQuery}
            onChange={(event) => setDraftQuery(event.target.value)}
            placeholder={isEnglish ? 'Search logs' : '搜索日志'}
            title={
              isEnglish
                ? 'PAN-OS log query, for example (addr.src in 10.0.0.1) or (action eq deny)'
                : 'PAN-OS 日志查询语法，例如 (addr.src in 10.0.0.1) 或 (action eq deny)'
            }
            maxLength={4096}
            spellCheck={false}
            autoComplete="off"
            aria-label={isEnglish ? 'Log query' : '日志查询条件'}
            disabled={offline}
          />
        </div>
        <button
          type="submit"
          className="cl-log-tool cl-log-tool-primary"
          disabled={loading || offline}
        >
          <Search size={13} aria-hidden="true" />
          <span>{isEnglish ? 'Query' : '查询'}</span>
        </button>
        <button
          type="button"
          className="cl-log-tool"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading || offline}
          title={isEnglish ? 'Refresh' : '刷新'}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden="true" />
          <span>{isEnglish ? 'Refresh' : '刷新'}</span>
        </button>
        <button
          type="button"
          className="cl-log-tool"
          onClick={clearFilter}
          disabled={!draftQuery && !appliedQuery}
          title={isEnglish ? 'Clear filter' : '清除查询条件'}
        >
          <X size={13} aria-hidden="true" />
          <span>{isEnglish ? 'Clear' : '清除'}</span>
        </button>
        <span className="cl-log-toolbar-type">{isEnglish ? menuEntry.en : menuEntry.zh}</span>
      </form>

      <div className="cl-log-grid-wrap">
        <table className="cl-log-grid" style={{ minWidth: totalWidth }}>
          <colgroup>
            <col style={{ width: DETAILS_COLUMN_WIDTH }} />
            {columns.map((column) => (
              <col key={column.key} style={{ width: columnWidth(column) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="cl-log-details-head" aria-label={isEnglish ? 'Details' : '详情'} />
              {columns.map((column) => (
                <th key={column.key} title={column.label}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && records.length === 0 ? (
              <tr>
                <td className="cl-log-grid-empty" colSpan={columns.length + 1}>
                  {loadingMessage}
                </td>
              </tr>
            ) : records.length === 0 ? (
              <tr>
                <td className="cl-log-grid-empty" colSpan={columns.length + 1}>
                  {error ? (isEnglish ? 'Unable to load logs' : '日志加载失败') : emptyMessage}
                </td>
              </tr>
            ) : (
              records.map((record) => (
                <tr key={record.id} className="cl-log-row">
                  <td className="cl-log-details-cell">
                    <button
                      type="button"
                      className="cl-log-details-button"
                      onClick={() => setSelected(record)}
                      aria-label={isEnglish ? 'View log details' : '查看日志详情'}
                      title={
                        isEnglish
                          ? 'Detailed Log View'
                          : '详细日志视图'
                      }
                    >
                      <img src={detailsIcon} alt="" />
                    </button>
                  </td>
                  {columns.map((column) => (
                    <td key={column.key} className={column.key === 'severity' ? 'cl-log-severity-cell' : undefined}>
                      {renderCell(record, column)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="cl-log-footer">
        <div className="cl-log-footer-status">
          {loading
            ? loadingMessage
            : records.length > 0
              ? isEnglish
                ? `Showing ${records.length} logs`
                : `显示 ${records.length} 条日志`
              : ''}
        </div>
        <div className="cl-log-footer-controls">
          <label className="cl-log-page-size">
            <span>{isEnglish ? 'Per page' : '每页'}</span>
            <select
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value))
                setPage(0)
              }}
              disabled={loading || offline}
              aria-label={isEnglish ? 'Logs per page' : '每页日志条数'}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            <span>{isEnglish ? 'logs' : '条'}</span>
          </label>
          <button
            type="button"
            className="cl-log-pager"
            onClick={() => setPage((value) => Math.max(0, value - 1))}
            disabled={!canGoPrevious}
          >
            {isEnglish ? 'Previous' : '上一页'}
          </button>
          <span className="cl-log-page-number">
            {isEnglish ? `Page ${page + 1}` : `第 ${page + 1} 页`}
          </span>
          <button
            type="button"
            className="cl-log-pager"
            onClick={() => setPage((value) => value + 1)}
            disabled={!canGoNext}
          >
            {isEnglish ? 'Next' : '下一页'}
          </button>
          <span className="cl-log-sort">{isEnglish ? 'DESC' : '最新优先'}</span>
        </div>
      </div>

      {selected ? (
        <CwDialog
          title={isEnglish ? 'Detailed Log View' : '详细日志视图'}
          width={900}
          isEnglish={isEnglish}
          help={false}
          onCancel={closeDetails}
          onConfirm={closeDetails}
          footer={
            <button type="button" className="cwui-btn cwui-btn-primary" onClick={closeDetails}>
              {isEnglish ? 'Close' : '关闭'}
            </button>
          }
        >
          <div className="cl-log-detail-list">
            {selected.fields.length === 0 ? (
              <div className="cl-log-detail-empty">
                {isEnglish ? 'This log entry has no additional fields.' : '该日志没有更多字段。'}
              </div>
            ) : (
              selected.fields.map((field, index) => (
                <div className="cl-log-detail-row" key={`${field.key ?? field.label}-${index}`}>
                  <span className="cl-log-detail-label">
                    {detailFieldLabel(field, logType, isEnglish ? 'en' : 'zh-CN')}
                  </span>
                  <span className="cl-log-detail-value">{field.value}</span>
                </div>
              ))
            )}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
