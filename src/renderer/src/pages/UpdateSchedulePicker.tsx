import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { Pencil, RefreshCw } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  UPDATE_SCHEDULE_TYPES,
  fetchUpdateScheduleRoot,
  scheduleSummary,
  scheduleTypeMenuLabel,
  scheduleTypeTitle,
  updateScheduleDraftFor,
  type UpdateScheduleTypeMeta
} from '../lib/updateSchedule'
import { Button, EmptyState, IconButton, Modal, Notice, SkeletonRows } from '../components/ui'
import './UpdateSchedulePicker.css'

interface UpdateSchedulePickerProps {
  open: boolean
  refreshKey: number
  onClose: () => void
  onEdit: (meta: UpdateScheduleTypeMeta) => void
}

/**
 * Native replacement for the classic "Update Schedule" dropdown. It lists every
 * content type whose schedule the WebUI exposes and opens the per-type native
 * editor, matching the real WebUI's per-content schedule dialogs.
 */
export function UpdateSchedulePicker({ open, refreshKey, onClose, onEdit }: UpdateSchedulePickerProps): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const [summaries, setSummaries] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError('')
    void fetchUpdateScheduleRoot()
      .then((root) => {
        if (cancelled) return
        const next: Record<string, string> = {}
        for (const meta of UPDATE_SCHEDULE_TYPES) {
          next[meta.type] = scheduleSummary(meta, updateScheduleDraftFor(root, meta), isEnglish)
        }
        setSummaries(next)
      })
      .catch((readError: unknown) => {
        if (!cancelled) setError(messageOf(readError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isEnglish, open, refreshKey])

  return (
    <Modal
      open={open}
      title={isEnglish ? 'Update Schedules' : '更新调度'}
      width={640}
      onClose={onClose}
      footer={(
        <Button variant="secondary" onClick={onClose}>
          {isEnglish ? 'Close' : '关闭'}
        </Button>
      )}
    >
      <div className="update-schedule-picker">
        <p className="update-schedule-picker-note">
          {isEnglish
            ? 'Select a content type to edit its schedule. The choices are the same as the PAN-OS WebUI.'
            : '选择要编辑的内容类型。选项与 PAN-OS WebUI 保持一致。'}
        </p>
        {error ? (
          <Notice tone="danger">
            {isEnglish ? `Failed to load schedules: ${error}` : `读取更新调度失败：${error}`}
          </Notice>
        ) : null}
        {loading ? (
          <SkeletonRows rows={4} />
        ) : Object.keys(summaries).length === 0 && !error ? (
          <EmptyState
            icon={<RefreshCw size={24} />}
            title={isEnglish ? 'No schedules available' : '没有可用的更新调度'}
            description={
              isEnglish
                ? 'The firewall did not return update-schedule configuration.'
                : '防火墙未返回更新调度配置。'
            }
          />
        ) : (
          <ul className="update-schedule-picker-list">
            {UPDATE_SCHEDULE_TYPES.map((meta) => (
              <li key={meta.type}>
                <div className="update-schedule-picker-item">
                  <div>
                    <strong>{scheduleTypeTitle(meta, isEnglish)}</strong>
                    <span className="update-schedule-picker-name">
                      {scheduleTypeMenuLabel(meta, isEnglish)}
                    </span>
                    <span className="update-schedule-picker-summary">
                      {isEnglish ? 'Schedule: ' : '计划：'}
                      {summaries[meta.type] ?? (isEnglish ? 'None' : '无')}
                    </span>
                  </div>
                  <IconButton
                    label={isEnglish ? `Edit ${scheduleTypeMenuLabel(meta, true)} schedule` : `编辑${scheduleTypeMenuLabel(meta, false)}调度`}
                    onClick={() => onEdit(meta)}
                  >
                    <Pencil size={15} />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
