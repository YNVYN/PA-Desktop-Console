import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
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
import {
  Button,
  Checkbox,
  Field,
  Modal,
  Notice,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './UpdateScheduleDialog.css'

interface UpdateScheduleDialogProps {
  meta: UpdateScheduleTypeMeta
  onClose: () => void
  onSaved?: () => void
}

/**
 * Native update-schedule editor. The recurrence choices, conditional fields and
 * ranges come from the same metadata that drives the classic WebUI-aligned
 * dialog, so both modes expose identical PAN-OS options.
 */
export function UpdateScheduleDialog({ meta, onClose, onSaved }: UpdateScheduleDialogProps): JSX.Element {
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
  const minuteField = branchMeta?.minuteField

  const updateDraft = (patch: Partial<UpdateScheduleDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setError('')
  }

  const setBranch = (branch: UpdateScheduleBranch): void => {
    setDraft((current) => ({ ...current, branch }))
    setError('')
  }

  const saveDraft = async (value: UpdateScheduleDraft): Promise<boolean> => {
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
          ? `Update schedule for ${scheduleTypeTitle(meta, true)} saved to the candidate configuration.`
          : `${scheduleTypeTitle(meta, false)}已写入候选配置。`,
        'success'
      )
      onSaved?.()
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
    if (await saveDraft(draft)) onClose()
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
    if (await saveDraft(emptyUpdateScheduleDraft(meta))) onClose()
  }

  const showDisableNewContent = Boolean(branchMeta?.disableNewContent && draft.action === 'download-and-install')

  return (
    <Modal
      open
      title={scheduleTypeTitle(meta, isEnglish)}
      width={560}
      onClose={() => {
        if (!saving) onClose()
      }}
      footer={(
        <>
          <Button
            variant="danger"
            icon={<Trash2 size={15} />}
            style={{ marginRight: 'auto' }}
            disabled={loading || saving || offline || Boolean(loadError) || initial.branch === 'none'}
            onClick={() => void handleDelete()}
          >
            {isEnglish ? 'Delete Schedule' : '删除计划'}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {isEnglish ? 'Cancel' : '取消'}
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={loading || saving || offline || Boolean(loadError)}
            onClick={() => void handleSave()}
          >
            {isEnglish ? 'Save' : '保存'}
          </Button>
        </>
      )}
    >
      <div className="update-schedule-form">
        <p className="update-schedule-description">
          {isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '修改将写入候选配置，提交后生效。'}
        </p>
        {offline ? (
          <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</Notice>
        ) : null}
        {loading ? (
          <SkeletonRows rows={3} />
        ) : loadError ? (
          <Notice tone="danger">
            {isEnglish ? `Failed to load update schedule: ${loadError}` : `读取更新调度失败：${loadError}`}
          </Notice>
        ) : (
          <>
            <Field label={isEnglish ? 'Recurrence' : '重复'}>
              <SelectInput
                value={draft.branch}
                disabled={saving}
                onChange={(event) => setBranch(event.target.value as UpdateScheduleBranch)}
              >
                {meta.branches.map((branch) => (
                  <option key={branch.key} value={branch.key}>
                    {isEnglish ? branch.en : branch.zh}
                  </option>
                ))}
              </SelectInput>
            </Field>

            {branchMeta?.dayField ? (
              <Field label={isEnglish ? 'Day' : '天'}>
                <SelectInput
                  value={draft.day}
                  disabled={saving}
                  onChange={(event) => updateDraft({ day: event.target.value })}
                >
                  {UPDATE_SCHEDULE_DAY_OPTIONS.map((day) => (
                    <option key={day.value} value={day.value}>
                      {isEnglish ? day.en : day.zh}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            ) : null}

            {branchMeta?.timeField ? (
              <Field label={isEnglish ? 'Time' : '时间'}>
                <TextInput
                  type="time"
                  value={draft.time}
                  disabled={saving}
                  onChange={(event) => updateDraft({ time: event.target.value })}
                />
              </Field>
            ) : null}

            {minuteField ? (
              <Field label={isEnglish ? minuteField.en : minuteField.zh}>
                <TextInput
                  type="number"
                  min={minuteField.min}
                  max={minuteField.max}
                  value={draft.minute}
                  disabled={saving}
                  placeholder={`${minuteField.min}–${minuteField.max}`}
                  onChange={(event) => updateDraft({ minute: event.target.value.replace(/[^\d]/g, '') })}
                />
              </Field>
            ) : null}

            {branchMeta?.actionField ? (
              <Field label={isEnglish ? 'Action' : '操作'}>
                <SelectInput
                  value={draft.action}
                  disabled={saving}
                  onChange={(event) => updateDraft({ action: event.target.value })}
                >
                  {meta.actionOrder.map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </SelectInput>
              </Field>
            ) : null}

            {showDisableNewContent ? (
              <Checkbox
                label={isEnglish ? 'Disable new apps in content update' : '在内容更新中禁用新应用程序'}
                checked={draft.disableNewContent}
                disabled={saving}
                onChange={(event) => updateDraft({ disableNewContent: event.target.checked })}
              />
            ) : null}

            {meta.threshold ? (
              <Field
                label={isEnglish ? 'Threshold (hours)' : '阈值 (小时)'}
                hint={
                  isEnglish
                    ? 'A content update must be at least this many hours old for the action to be taken.'
                    : '要执行操作，内容更新必须至少已存在这么多小时。'
                }
              >
                <TextInput
                  type="number"
                  min={1}
                  max={336}
                  value={draft.threshold}
                  disabled={saving}
                  placeholder="1–336"
                  onChange={(event) => updateDraft({ threshold: event.target.value.replace(/[^\d]/g, '') })}
                />
              </Field>
            ) : null}

            {meta.newAppThreshold ? (
              <Field
                label={isEnglish ? 'New App-ID Threshold (hours)' : '新 App-ID 阈值 (小时)'}
                hint={
                  isEnglish
                    ? 'New App-IDs released within this period are ignored by the schedule.'
                    : '在此时间范围内发布的新 App-ID 会被该计划忽略。'
                }
              >
                <TextInput
                  type="number"
                  min={1}
                  max={336}
                  value={draft.newAppThreshold}
                  disabled={saving}
                  placeholder="1–336"
                  onChange={(event) => updateDraft({ newAppThreshold: event.target.value.replace(/[^\d]/g, '') })}
                />
              </Field>
            ) : null}

            {error ? <Notice tone="danger">{error}</Notice> : null}
          </>
        )}
      </div>
    </Modal>
  )
}
