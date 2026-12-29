import type { JSX } from 'react'
import { useState } from 'react'
import { RefreshCcw } from 'lucide-react'
import { emptyElement, type XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { Field, SelectInput, TextInput } from '../components/ui'
import {
  SdwanProfileDrawer,
  SdwanProfileListPage,
  SdwanProfileNameField,
  ensureChild,
  entryChild,
  entryText,
  saveSdwanProfileEntry,
  sdwanLocationValue,
  setLeafText,
  type SdwanProfileColumn,
  type SdwanProfileDetailProps
} from './SdwanProfilesShared'

type ErrorCorrectionMode = 'forward-error-correction' | 'packet-duplication'

interface ErrorCorrectionDraft {
  activationThreshold: string
  mode: ErrorCorrectionMode
  ratio: string
  fecRecovery: string
  pdRecovery: string
}

const FEC_RATIOS = [
  '10% (20:2)',
  '20% (20:4)',
  '30% (20:6)',
  '40% (20:8)',
  '50% (20:10)'
] as const

function correctionMode(entry: XmlElement, isEnglish: boolean): string {
  if (entryChild(entry, 'mode', 'choice', 'forward-error-correction')) {
    return isEnglish ? 'Forward Error Correction' : '前向纠错'
  }
  if (entryChild(entry, 'mode', 'choice', 'packet-duplication')) {
    return isEnglish ? 'Packet Duplication' : '数据包复制'
  }
  return '—'
}

function fecRatio(entry: XmlElement): string {
  return entryText(entry, 'mode', 'choice', 'forward-error-correction', 'ratio') || '—'
}

function recoveryDuration(entry: XmlElement): string {
  return (
    entryText(entry, 'mode', 'choice', 'forward-error-correction', 'recovery-duration') ||
    entryText(entry, 'mode', 'choice', 'packet-duplication', 'recovery-duration-pd') ||
    '—'
  )
}

function errorCorrectionDraftFromEntry(entry: XmlElement | null): ErrorCorrectionDraft {
  const modeChoice = entryChild(entry, 'mode', 'choice')
  const mode: ErrorCorrectionMode = entryChild(modeChoice, 'packet-duplication')
    ? 'packet-duplication'
    : 'forward-error-correction'
  return {
    activationThreshold: entryText(entry, 'activation-threshold') || '2',
    mode,
    ratio:
      entryText(entry, 'mode', 'choice', 'forward-error-correction', 'ratio') || '10% (20:2)',
    fecRecovery:
      entryText(entry, 'mode', 'choice', 'forward-error-correction', 'recovery-duration') ||
      '1000',
    pdRecovery:
      entryText(entry, 'mode', 'choice', 'packet-duplication', 'recovery-duration-pd') || '1000'
  }
}

function applyErrorCorrectionDraft(entry: XmlElement, draft: ErrorCorrectionDraft): void {
  setLeafText(entry, 'activation-threshold', draft.activationThreshold)
  const mode = ensureChild(entry, 'mode')
  const choice = ensureChild(mode, 'choice')
  const branchTags = ['forward-error-correction', 'packet-duplication']
  const selected = choice.children.find((child) => child.tag === draft.mode) ?? null
  choice.children = choice.children.filter(
    (child) => child === selected || !branchTags.includes(child.tag)
  )
  const branch = selected ?? emptyElement(draft.mode)
  if (!selected) choice.children.push(branch)
  if (draft.mode === 'forward-error-correction') {
    setLeafText(branch, 'ratio', draft.ratio)
    setLeafText(branch, 'recovery-duration', draft.fecRecovery)
  } else {
    setLeafText(branch, 'recovery-duration-pd', draft.pdRecovery)
  }
}

const COLUMNS: SdwanProfileColumn[] = [
  {
    key: 'name',
    label: 'Name',
    labelZh: '名称',
    width: 190,
    value: (row) => row.name
  },
  {
    key: 'location',
    label: 'Location',
    labelZh: '位置',
    width: 120,
    value: (row, isEnglish) => sdwanLocationValue(row, isEnglish)
  },
  {
    key: 'threshold',
    label: 'Activate Threshold',
    labelZh: '激活阈值',
    width: 150,
    value: (row) => entryText(row.entry, 'activation-threshold') || '—'
  },
  {
    key: 'mode',
    label: 'Error Correction Mode',
    labelZh: '纠错模式',
    width: 210,
    value: (row, isEnglish) => correctionMode(row.entry, isEnglish)
  },
  {
    key: 'ratio',
    label: 'Packet Loss Correction Ratio',
    labelZh: '丢包纠错比例',
    width: 200,
    value: (row) => fecRatio(row.entry)
  },
  {
    key: 'recovery',
    label: 'Recovery Duration (ms)',
    labelZh: '恢复时间（毫秒）',
    width: 180,
    value: (row) => recoveryDuration(row.entry)
  }
]

function ErrorCorrectionDetail({
  row,
  isNew,
  readOnly,
  isEnglish,
  baseXPath,
  existingNames,
  onClose
}: SdwanProfileDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [name, setName] = useState(row?.name ?? '')
  const [draft, setDraft] = useState<ErrorCorrectionDraft>(() =>
    errorCorrectionDraftFromEntry(row?.entry ?? null)
  )
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const update = (patch: Partial<ErrorCorrectionDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setDirty(true)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const activation = Number(draft.activationThreshold)
    if (!Number.isInteger(activation) || activation < 1 || activation > 99) {
      setFormError(
        isEnglish
          ? 'Activation Threshold must be an integer from 1 to 99.'
          : '激活阈值必须是 1–99 的整数。'
      )
      return
    }
    const recovery = Number(
      draft.mode === 'forward-error-correction' ? draft.fecRecovery : draft.pdRecovery
    )
    if (!Number.isInteger(recovery) || recovery < 1 || recovery > 5000) {
      setFormError(
        isEnglish
          ? 'Recovery Duration must be an integer from 1 to 5000 ms.'
          : '恢复时长必须是 1–5000 毫秒的整数。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      await saveSdwanProfileEntry(
        { row, isNew, readOnly, isEnglish, baseXPath, existingNames, notify },
        name,
        (entry) => applyErrorCorrectionDraft(entry, draft)
      )
      onClose(true)
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const title = isNew
    ? isEnglish
      ? 'New Error Correction Profile'
      : '新建纠错配置文件'
    : readOnly
      ? isEnglish
        ? 'Error Correction Profile'
        : '纠错配置文件'
      : isEnglish
        ? `Edit “${row?.name ?? ''}”`
        : `编辑纠错配置文件“${row?.name ?? ''}”`

  return (
    <SdwanProfileDrawer
      isEnglish={isEnglish}
      title={title}
      readOnly={readOnly}
      saving={saving}
      offline={offline}
      dirty={dirty}
      formError={formError}
      width={700}
      onClose={onClose}
      onSave={save}
    >
      <div className="form-stack sdwan-detail-form">
        <SdwanProfileNameField
          value={name}
          onChange={(value) => {
            setName(value)
            setDirty(true)
            setFormError('')
          }}
          isEnglish={isEnglish}
          isNew={isNew}
          readOnly={readOnly}
          inputId="sdwan-error-correction-name"
        />
        <Field
          label={isEnglish ? 'Activation Threshold (%)' : '激活阈值（%）'}
          htmlFor="sdwan-error-correction-activation"
        >
          <TextInput
            id="sdwan-error-correction-activation"
            type="number"
            min={1}
            max={99}
            value={draft.activationThreshold}
            disabled={readOnly}
            onChange={(event) => update({ activationThreshold: event.target.value })}
          />
        </Field>
        <Field label={isEnglish ? 'Mode' : '模式'} htmlFor="sdwan-error-correction-mode">
          <SelectInput
            id="sdwan-error-correction-mode"
            value={draft.mode}
            disabled={readOnly}
            onChange={(event) =>
              update({ mode: event.target.value as ErrorCorrectionMode })
            }
          >
            <option value="forward-error-correction">
              {isEnglish ? 'Forward Error Correction' : '前向纠错'}
            </option>
            <option value="packet-duplication">
              {isEnglish ? 'Packet Duplication' : '数据包复制'}
            </option>
          </SelectInput>
        </Field>

        {draft.mode === 'forward-error-correction' ? (
          <>
            <Field
              label={
                isEnglish ? 'Packet Loss Correction Ratio' : '丢包纠错比例'
              }
              htmlFor="sdwan-error-correction-ratio"
            >
              <SelectInput
                id="sdwan-error-correction-ratio"
                value={draft.ratio}
                disabled={readOnly}
                onChange={(event) => update({ ratio: event.target.value })}
              >
                {!FEC_RATIOS.some((item) => item === draft.ratio) ? (
                  <option value={draft.ratio}>{draft.ratio}</option>
                ) : null}
                {FEC_RATIOS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field
              label={isEnglish ? 'Recovery Duration (ms)' : '恢复时长（毫秒）'}
              htmlFor="sdwan-error-correction-fec-recovery"
            >
              <TextInput
                id="sdwan-error-correction-fec-recovery"
                type="number"
                min={1}
                max={5000}
                value={draft.fecRecovery}
                disabled={readOnly}
                onChange={(event) => update({ fecRecovery: event.target.value })}
              />
            </Field>
          </>
        ) : (
          <Field
            label={isEnglish ? 'Recovery Duration (ms)' : '恢复时长（毫秒）'}
            htmlFor="sdwan-error-correction-pd-recovery"
          >
            <TextInput
              id="sdwan-error-correction-pd-recovery"
              type="number"
              min={1}
              max={5000}
              value={draft.pdRecovery}
              disabled={readOnly}
              onChange={(event) => update({ pdRecovery: event.target.value })}
            />
          </Field>
        )}
      </div>
    </SdwanProfileDrawer>
  )
}

export function SdwanErrorCorrectionProfilesPage(): JSX.Element {
  return (
    <SdwanProfileListPage
      pageId="objects/sdwan/sdwan-error-correction-profile"
      title="Error Correction Profile"
      titleZh="纠错配置文件"
      itemsLabel="error correction profiles"
      itemsLabelZh="纠错配置文件"
      eyebrow="Objects > SD-WAN"
      eyebrowZh="对象 > SD-WAN"
      description="Configure forward error correction or packet duplication for SD-WAN links."
      descriptionZh="配置 SD-WAN 链路的前向纠错或数据包复制。"
      emptyHint="Create an error correction profile for FEC or packet duplication."
      emptyHintZh="创建纠错配置文件，配置前向纠错或数据包复制。"
      emptyIcon={<RefreshCcw size={24} />}
      profilePath="sdwan-error-correction"
      columns={COLUMNS}
      exportName="sdwan-error-correction-profiles"
      detail={ErrorCorrectionDetail}
    />
  )
}
