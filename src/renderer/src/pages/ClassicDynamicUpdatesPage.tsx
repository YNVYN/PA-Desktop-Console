import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import { ChevronDown, FileUp, RefreshCw, Upload } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import { CwActionBar, CwDialog, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'

const PAGE_ID = 'device/dynamic-updates'

/**
 * The real Dynamic Updates page is a grouped operational grid, not the raw
 * update-schedule schema form. Keep the schedule editor behind the group
 * schedule link and present the same top-level content groups as the WebUI.
 */
export function ClassicDynamicUpdatesPage(): JSX.Element {
  const { language, session, notify } = useApp()
  const isEnglish = language === 'en'
  const [query, setQuery] = useState('')
  const [scheduleOpen, setScheduleOpen] = useState(false)

  const scheduleSteps = useMemo(() => {
    const page = findWebUiPage(PAGE_ID)
    const scope = page?.scopes?.find((item) => item.schema.endsWith('update-schedule')) ?? page?.scopes?.[0]
    const vsys = (session.vsys ?? '').trim() || 'vsys1'
    return scope ? schemaPathToSteps(scope.schema, vsys) : null
  }, [session.vsys])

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
  const visibleGroups = groups.filter((group) => !needle || `${group.en} ${group.zh}`.toLowerCase().includes(needle))
  const unavailable = (label: string): void => {
    notify(
      isEnglish
        ? `${label} is a device operation. Check, upload and install content from the original Web UI for now.`
        : `${label} 属于设备运行操作，检查、上传和安装动态更新请暂时使用原版 Web UI。`,
      'info'
    )
  }

  return (
    <div className="cwui-page cwui-du-page">
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={visibleGroups.length} isEnglish={isEnglish} />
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
                <tr key={group.key} className="cwui-du-group-row">
                  <td colSpan={columns.length}>
                    <div className="cwui-du-group-inner">
                      <ChevronDown size={13} className="cwui-du-group-chevron" aria-hidden="true" />
                      <span className="cwui-du-group-name">{isEnglish ? group.en : group.zh}</span>
                      {scheduleSteps ? (
                        <button
                          type="button"
                          className="cwui-link cwui-du-schedule-link"
                          onClick={() => setScheduleOpen(true)}
                        >
                          {isEnglish ? 'Update Schedule' : '更新调度'}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <CwActionBar actions={[
        { key: 'check', label: isEnglish ? 'Check Now' : '立即检查', icon: <RefreshCw size={14} />, onClick: () => unavailable(isEnglish ? 'Check Now' : '立即检查') },
        { key: 'upload', label: isEnglish ? 'Upload' : '上传', icon: <Upload size={14} />, onClick: () => unavailable(isEnglish ? 'Upload' : '上传') },
        { key: 'install', label: isEnglish ? 'Install From File' : '从文件安装', icon: <FileUp size={14} />, onClick: () => unavailable(isEnglish ? 'Install From File' : '从文件安装') }
      ]} />
      {scheduleOpen && scheduleSteps ? (
        <CwDialog
          title={isEnglish ? 'Dynamic Updates - Update Schedule' : '动态更新 - 更新调度'}
          width={900}
          isEnglish={isEnglish}
          className="cwui-du-schedule-dialog"
          onCancel={() => setScheduleOpen(false)}
          onConfirm={() => setScheduleOpen(false)}
          footer={(
            <button type="button" className="cwui-btn" onClick={() => setScheduleOpen(false)}>
              {isEnglish ? 'Close' : '关闭'}
            </button>
          )}
        >
          <ConfigSchemaPage
            initialSteps={scheduleSteps}
            rootLabel={isEnglish ? 'Update Schedule' : '更新调度'}
            embedded
            onSaved={() => setScheduleOpen(false)}
          />
        </CwDialog>
      ) : null}
    </div>
  )
}
