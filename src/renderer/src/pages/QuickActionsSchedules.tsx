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
import {
  Button,
  EmptyState,
  Notice,
  SkeletonRows
} from '../components/ui'
import { UpdateScheduleDialog } from './UpdateScheduleDialog'
import './QuickActionsPage.css'

/**
 * All six WebUI Dynamic Updates schedule types on the Quick Actions page.
 * Each row opens the existing native per-type editor, which writes to the
 * candidate configuration and preserves unknown XML.
 */
export function QuickActionsSchedules(): JSX.Element {
  const { language, offline } = useApp()
  const isEnglish = language === 'en'
  const [summaries, setSummaries] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState<UpdateScheduleTypeMeta | null>(null)

  useEffect(() => {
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
      .catch((loadError: unknown) => {
        if (!cancelled) setError(messageOf(loadError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isEnglish, reloadKey])

  return (
    <section className="card qa-card qa-schedules-card">
      <div className="card-heading">
        <div>
          <h3>{isEnglish ? 'Update Schedules' : '更新计划'}</h3>
          <p>
            {isEnglish
              ? 'Click a schedule to edit it. Changes are written to the candidate configuration.'
              : '点击任意计划即可编辑，修改会写入候选配置。'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />}
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading}
        >
          {isEnglish ? 'Refresh' : '刷新'}
        </Button>
      </div>

      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load update schedules: ' : '读取更新计划失败：'}
          {error}
        </Notice>
      ) : null}
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: schedules cannot be edited.' : '当前离线，无法编辑更新计划。'}
        </Notice>
      ) : null}

      {loading ? (
        <SkeletonRows rows={2} />
      ) : Object.keys(summaries).length === 0 && !error ? (
        <EmptyState
          icon={<RefreshCw size={24} />}
          title={isEnglish ? 'No schedules available' : '没有可用的更新计划'}
          description={
            isEnglish
              ? 'The firewall did not return update-schedule configuration.'
              : '防火墙未返回更新计划配置。'
          }
        />
      ) : (
        <div className="qa-schedule-grid">
          {UPDATE_SCHEDULE_TYPES.map((meta) => {
            const summary = summaries[meta.type] ?? (isEnglish ? 'None' : '无')
            return (
              <button
                type="button"
                className="qa-schedule-tile"
                key={meta.type}
                title={`${scheduleTypeTitle(meta, isEnglish)} · ${summary}`}
                aria-label={
                  isEnglish
                    ? `Edit ${scheduleTypeTitle(meta, true)}`
                    : `编辑${scheduleTypeTitle(meta, false)}`
                }
                disabled={offline || loading}
                onClick={() => setEditing(meta)}
              >
                <span className="qa-schedule-tile-top">
                  <strong>{scheduleTypeMenuLabel(meta, isEnglish)}</strong>
                  <Pencil size={13} aria-hidden="true" />
                </span>
                <span className="qa-schedule-tile-summary">{summary}</span>
              </button>
            )
          })}
        </div>
      )}

      {editing ? (
        <UpdateScheduleDialog
          key={editing.type}
          meta={editing}
          onClose={() => setEditing(null)}
          onSaved={() => setReloadKey((value) => value + 1)}
        />
      ) : null}
    </section>
  )
}
