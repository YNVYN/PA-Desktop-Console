import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { ClassicLogColumn } from '@shared/classicLogs'
import { Search } from 'lucide-react'
import { CwDialog } from './CwKit'

interface ClassicLogColumnsDialogProps {
  columns: ClassicLogColumn[]
  selectedKeys: string[]
  isEnglish: boolean
  onToggle: (key: string) => void
  onReset: () => void
  onClose: () => void
}

export function ClassicLogColumnsDialog({
  columns,
  selectedKeys,
  isEnglish,
  onToggle,
  onReset,
  onClose
}: ClassicLogColumnsDialogProps): JSX.Element {
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const visibleColumns = useMemo(
    () =>
      columns.filter(
        (column) =>
          !query ||
          column.label.toLowerCase().includes(query) ||
          column.key.toLowerCase().includes(query)
      ),
    [columns, query]
  )
  const selectedCount = columns.filter((column) => selectedKeys.includes(column.key)).length

  return (
    <CwDialog
      title={isEnglish ? 'Show/Hide Fields' : '显示/隐藏字段'}
      width={700}
      isEnglish={isEnglish}
      help={false}
      className="cl-log-columns-dialog"
      onCancel={onClose}
      onConfirm={onClose}
      footer={
        <>
          <button type="button" className="cwui-btn" onClick={onReset}>
            {isEnglish ? 'Reset to WebUI defaults' : '恢复 WebUI 默认'}
          </button>
          <button type="button" className="cwui-btn cwui-btn-primary" onClick={onClose}>
            {isEnglish ? 'Done' : '完成'}
          </button>
        </>
      }
    >
      <div className="cl-log-columns">
        <p className="cl-log-columns-hint">
          {isEnglish
            ? 'Choose the fields shown in the log table. Hidden fields remain available in Detailed Log View; at least one field stays visible.'
            : '选择日志表格中显示的字段。隐藏的字段仍会在“详细日志视图”中保留；至少保留一个显示字段。'}
        </p>
        <div className="cl-log-columns-toolbar">
          <label className="cl-log-columns-search">
            <Search size={13} aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={isEnglish ? 'Search fields' : '搜索字段'}
              aria-label={isEnglish ? 'Search fields' : '搜索字段'}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <span className="cl-log-columns-count">
            {isEnglish ? `${selectedCount} of ${columns.length} shown` : `已显示 ${selectedCount} / ${columns.length}`}
          </span>
        </div>
        {visibleColumns.length === 0 ? (
          <div className="cl-log-columns-empty">
            {isEnglish ? 'No matching fields.' : '没有匹配的字段。'}
          </div>
        ) : (
          <div className="cl-log-columns-list">
            {visibleColumns.map((column) => {
              const checked = selectedKeys.includes(column.key)
              return (
                <label className="cl-log-column-check" key={column.key} title={column.key}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={checked && selectedKeys.length <= 1}
                    onChange={() => onToggle(column.key)}
                  />
                  <span>{column.label}</span>
                </label>
              )
            })}
          </div>
        )}
      </div>
    </CwDialog>
  )
}
