import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  UPDATE_SCHEDULE_DAY_OPTIONS,
  draftBranchMeta,
  emptyUpdateScheduleDraft,
  fetchUpdateScheduleRoot,
  saveUpdateScheduleDraft,
  scheduleTypeTitle,
  updateScheduleDraftFor,
  validateUpdateScheduleDraft,
  type UpdateScheduleBranch,
  type UpdateScheduleDraft,
  type UpdateScheduleTypeMeta
} from '../lib/updateSchedule'
import { CwDialog, CwFormRow } from './classic/CwKit'

interface ClassicUpdateScheduleDialogProps {
  meta: UpdateScheduleTypeMeta
  onClose: () => void
}

export function ClassicUpdateScheduleDialog({
  meta,
  onClose
}: ClassicUpdateScheduleDialogProps): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [initial, setInitial] = useState<UpdateScheduleDraft>(() => emptyUpdateScheduleDraft(meta))
  const [draft, setDraft] = useState<UpdateScheduleDraft>(() => emptyUpdateScheduleDraft(meta))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    void fetchUpdateScheduleRoot()
      .then((root) => {
        if (cancelled) return
        const loaded = updateScheduleDraftFor(root, meta)
        setInitial(loaded)
        setDraft(loaded)
      })
      .catch((readError: unknown) => {
        if (!cancelled) setLoadError(messageOf(readError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [meta])

  const branchMeta = draftBranchMeta(meta, draft.branch)
  const dirty = useMemo(() => JSON.stringify(initial) !== JSON.stringify(draft), [initial, draft])

  const updateDraft = (patch: Partial<UpdateScheduleDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setError('')
  }

  const setBranch = (branch: UpdateScheduleBranch): void => {
    setDraft((current) => {
      const next = { ...current, branch }
      if (branch !== 'none' && branch !== 'real-time' && current.action === 'None') {
        next.action = 'None'
      }
      return next
    })
    setError('')
  }

  const saveDraft = async (value: UpdateScheduleDraft, closeAfter: boolean): Promise<boolean> => {
    const validation = validateUpdateScheduleDraft(meta, value, isEnglish)
    if (validation) {
      setError(validation.message)
      return false
    }
    setSaving(true)
    setError('')
    try {
      await saveUpdateScheduleDraft(meta, value)
      notify(
        isEnglish
          ? `${scheduleTypeTitle(meta, true)} saved to the candidate configuration.`
          : `已将“${scheduleTypeTitle(meta, false)}”写入候选配置。`,
        'success'
      )
      if (closeAfter) onClose()
      return true
    } catch (saveError) {
      const message = messageOf(saveError)
      setError(isEnglish ? `Save failed: ${message}` : `保存失败：${message}`)
      notify(isEnglish ? `Save failed: ${message}` : `保存失败：${message}`, 'error')
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async (): Promise<void> => {
    if (saving || loading || loadError || offline) return
    if (!dirty) {
      onClose()
      return
    }
    await saveDraft(draft, true)
  }

  const handleDelete = async (): Promise<void> => {
    if (saving || loading || loadError || offline || initial.branch === 'none') return
    const ok = await confirm({
      title: isEnglish ? 'Delete Schedule' : '删除计划',
      message: isEnglish
        ? `Remove the update schedule for ${scheduleTypeTitle(meta, true)}?`
        : `确定删除“${scheduleTypeTitle(meta, false)}”的更新计划吗？`,
      details: isEnglish
        ? ['The schedule is cleared in the candidate configuration; commit to apply it.']
        : ['计划会在候选配置中清除，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete Schedule' : '删除计划',
      danger: true
    })
    if (!ok) return
    await saveDraft(emptyUpdateScheduleDraft(meta), true)
  }

  const minuteField = branchMeta?.minuteField
  const showDisableNewContent = Boolean(branchMeta?.disableNewContent && draft.action === 'download-and-install')
  const description = isEnglish
    ? 'Changes are written to the candidate configuration and take effect after commit.'
    : '修改将写入候选配置，提交后生效。'

  return (
    <CwDialog
      title={scheduleTypeTitle(meta, isEnglish)}
      isEnglish={isEnglish}
      width={560}
      className="cwui-update-schedule-dialog"
      onCancel={() => {
        if (!saving) onClose()
      }}
      onConfirm={() => void handleSave()}
      confirmDisabled={loading || saving || offline || Boolean(loadError)}
      confirmLabel={isEnglish ? 'Save' : '保存'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={(
        <>
          <button
            type="button"
            className="cwui-btn"
            style={{ marginRight: 'auto' }}
            disabled={loading || saving || offline || Boolean(loadError) || initial.branch === 'none'}
            onClick={() => void handleDelete()}
          >
            {isEnglish ? 'Delete Schedule' : '删除计划'}
          </button>
          <button
            type="button"
            className="cwui-btn cwui-btn-primary"
            disabled={loading || saving || offline || Boolean(loadError)}
            onClick={() => void handleSave()}
          >
            {saving ? (isEnglish ? 'Saving…' : '正在保存…') : isEnglish ? 'Save' : '保存'}
          </button>
          <button
            type="button"
            className="cwui-btn"
            disabled={saving}
            onClick={onClose}
          >
            {isEnglish ? 'Cancel' : '取消'}
          </button>
        </>
      )}
    >
      <div className="cwui-form">
        <div className="cwui-form-note">{description}</div>
        {offline ? (
          <div className="cwui-banner cwui-banner-warn">
            {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
          </div>
        ) : null}
        {loading ? (
          <div className="cwui-form-note">{isEnglish ? 'Loading update schedule…' : '正在读取更新调度…'}</div>
        ) : loadError ? (
          <div className="cwui-form-error">
            {isEnglish ? `Failed to load update schedule: ${loadError}` : `读取更新调度失败：${loadError}`}
          </div>
        ) : (
          <>
            <CwFormRow label={isEnglish ? 'Recurrence' : '重复'}>
              <select
                className="cwui-select"
                value={draft.branch}
                disabled={saving}
                onChange={(event) => setBranch(event.target.value as UpdateScheduleBranch)}
              >
                {meta.branches.map((branch) => (
                  <option key={branch.key} value={branch.key}>
                    {isEnglish ? branch.en : branch.zh}
                  </option>
                ))}
              </select>
            </CwFormRow>

            {branchMeta?.dayField ? (
              <CwFormRow label={isEnglish ? 'Day' : '天'}>
                <select
                  className="cwui-select"
                  value={draft.day}
                  disabled={saving}
                  onChange={(event) => updateDraft({ day: event.target.value })}
                >
                  {UPDATE_SCHEDULE_DAY_OPTIONS.map((day) => (
                    <option key={day.value} value={day.value}>
                      {isEnglish ? day.en : day.zh}
                    </option>
                  ))}
                </select>
              </CwFormRow>
            ) : null}

            {branchMeta?.timeField ? (
              <CwFormRow label={isEnglish ? 'Time' : '时间'}>
                <input
                  type="time"
                  className="cwui-input"
                  value={draft.time}
                  disabled={saving}
                  onChange={(event) => updateDraft({ time: event.target.value })}
                />
              </CwFormRow>
            ) : null}

            {minuteField ? (
              <CwFormRow label={isEnglish ? minuteField.en : minuteField.zh}>
                <input
                  className="cwui-input"
                  type="number"
                  min={minuteField.min}
                  max={minuteField.max}
                  value={draft.minute}
                  disabled={saving}
                  placeholder={`${minuteField.min}–${minuteField.max}`}
                  onChange={(event) => updateDraft({ minute: event.target.value.replace(/[^\d]/g, '') })}
                />
              </CwFormRow>
            ) : null}

            {branchMeta?.actionField ? (
              <CwFormRow label={isEnglish ? 'Action' : '操作'}>
                <select
                  className="cwui-select"
                  value={draft.action}
                  disabled={saving}
                  onChange={(event) => updateDraft({ action: event.target.value })}
                >
                  {meta.actionOrder.map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
              </CwFormRow>
            ) : null}

            {showDisableNewContent ? (
              <CwFormRow label="">
                <label className="cwui-check">
                  <input
                    type="checkbox"
                    checked={draft.disableNewContent}
                    disabled={saving}
                    onChange={(event) => updateDraft({ disableNewContent: event.target.checked })}
                  />
                  <span>{isEnglish ? 'Disable new apps in content update' : '在内容更新中禁用新应用程序'}</span>
                </label>
              </CwFormRow>
            ) : null}

            {meta.threshold ? (
              <CwFormRow label={isEnglish ? 'Threshold (hours)' : '阈值 (小时)'}>
                <input
                  className="cwui-input"
                  type="number"
                  min={1}
                  max={336}
                  value={draft.threshold}
                  disabled={saving}
                  placeholder="1–336"
                  onChange={(event) => updateDraft({ threshold: event.target.value.replace(/[^\d]/g, '') })}
                />
                <div className="cwui-form-note">
                  {isEnglish
                    ? 'A content update must be at least this many hours old for the action to be taken.'
                    : '要执行操作，内容更新必须至少已存在这么多小时。'}
                </div>
              </CwFormRow>
            ) : null}

            {meta.newAppThreshold ? (
              <CwFormRow label={isEnglish ? 'New App-ID Threshold (hours)' : '新 App-ID 阈值 (小时)'}>
                <input
                  className="cwui-input"
                  type="number"
                  min={1}
                  max={336}
                  value={draft.newAppThreshold}
                  disabled={saving}
                  placeholder="1–336"
                  onChange={(event) => updateDraft({ newAppThreshold: event.target.value.replace(/[^\d]/g, '') })}
                />
                <div className="cwui-form-note">
                  {isEnglish
                    ? 'New App-IDs released within this period are ignored by the schedule.'
                    : '在此时间范围内发布的新 App-ID 会被该计划忽略。'}
                </div>
              </CwFormRow>
            ) : null}

            {error ? <div className="cwui-form-error">{error}</div> : null}
          </>
        )}
      </div>
    </CwDialog>
  )
}
