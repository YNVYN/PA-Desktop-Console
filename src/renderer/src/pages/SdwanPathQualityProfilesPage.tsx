import type { JSX } from 'react'
import { useState } from 'react'
import { SlidersVertical } from 'lucide-react'
import type { XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { Field, SelectInput, TextInput } from '../components/ui'
import {
  SdwanProfileDrawer,
  SdwanProfileListPage,
  SdwanProfileNameField,
  entryText,
  saveSdwanProfileEntry,
  sdwanLocationValue,
  setNestedText,
  type SdwanProfileColumn,
  type SdwanProfileDetailProps
} from './SdwanProfilesShared'

const PATH_METRICS = [
  {
    key: 'latency',
    en: 'LATENCY',
    zh: '延迟',
    defaultThreshold: '100',
    unit: 'ms',
    min: 10,
    max: 3000
  },
  {
    key: 'jitter',
    en: 'JITTER',
    zh: '抖动',
    defaultThreshold: '100',
    unit: 'ms',
    min: 10,
    max: 2000
  },
  {
    key: 'pkt-loss',
    en: 'PACKET LOSS',
    zh: '丢包',
    defaultThreshold: '1',
    unit: '%',
    min: 1,
    max: 100
  }
] as const

type PathMetricKey = (typeof PATH_METRICS)[number]['key']
type PathDraft = Record<PathMetricKey, { threshold: string; sensitivity: string }>

function sensitivityLabel(value: string, isEnglish: boolean): string {
  if (value === 'low') return isEnglish ? 'low' : '低'
  if (value === 'medium') return isEnglish ? 'medium' : '中'
  if (value === 'high') return isEnglish ? 'high' : '高'
  return value
}

function metricSummary(
  entry: XmlElement,
  key: PathMetricKey,
  unit: string,
  isEnglish: boolean
): string {
  const threshold = entryText(entry, 'metric', key, 'threshold')
  const sensitivity = entryText(entry, 'metric', key, 'sensitivity')
  if (!threshold && !sensitivity) return '—'
  const parts: string[] = []
  const colon = isEnglish ? ': ' : '：'
  if (sensitivity) {
    parts.push(
      `${isEnglish ? 'Sensitivity' : '灵敏度'}${colon}${sensitivityLabel(sensitivity, isEnglish)}`
    )
  }
  if (threshold) {
    parts.push(`${isEnglish ? 'Threshold' : '阈值'}${colon}${threshold}${unit}`)
  }
  return parts.join(isEnglish ? ', ' : '，') || '—'
}

function pathDraftFromEntry(entry: XmlElement | null): PathDraft {
  const draft = {} as PathDraft
  for (const metric of PATH_METRICS) {
    draft[metric.key] = {
      threshold: entryText(entry, 'metric', metric.key, 'threshold') || metric.defaultThreshold,
      sensitivity: entryText(entry, 'metric', metric.key, 'sensitivity') || 'medium'
    }
  }
  return draft
}

function applyPathDraft(entry: XmlElement, draft: PathDraft): void {
  for (const metric of PATH_METRICS) {
    setNestedText(entry, ['metric', metric.key, 'threshold'], draft[metric.key].threshold)
    setNestedText(entry, ['metric', metric.key, 'sensitivity'], draft[metric.key].sensitivity)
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
    key: 'jitter',
    label: 'Jitter',
    labelZh: '抖动',
    width: 210,
    value: (row, isEnglish) => metricSummary(row.entry, 'jitter', ' ms', isEnglish)
  },
  {
    key: 'latency',
    label: 'Latency',
    labelZh: '延迟',
    width: 220,
    value: (row, isEnglish) => metricSummary(row.entry, 'latency', ' ms', isEnglish)
  },
  {
    key: 'packetLoss',
    label: 'Packet Loss',
    labelZh: '丢包',
    width: 190,
    value: (row, isEnglish) => metricSummary(row.entry, 'pkt-loss', '%', isEnglish)
  }
]

function PathQualityDetail({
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
  const [draft, setDraft] = useState<PathDraft>(() => pathDraftFromEntry(row?.entry ?? null))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const updateMetric = (
    key: PathMetricKey,
    patch: Partial<{ threshold: string; sensitivity: string }>
  ): void => {
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
    setDirty(true)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    for (const metric of PATH_METRICS) {
      const value = Number(draft[metric.key].threshold)
      if (!Number.isInteger(value) || value < metric.min || value > metric.max) {
        setFormError(
          isEnglish
            ? `${metric.en} threshold must be an integer from ${metric.min} to ${metric.max}.`
            : `${metric.zh}阈值必须是 ${metric.min}–${metric.max} 的整数。`
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      await saveSdwanProfileEntry(
        { row, isNew, readOnly, isEnglish, baseXPath, existingNames, notify },
        name,
        (entry) => applyPathDraft(entry, draft)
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
      ? 'New Path Quality Profile'
      : '新建路径质量配置文件'
    : readOnly
      ? isEnglish
        ? 'Path Quality Profile'
        : '路径质量配置文件'
      : isEnglish
        ? `Edit “${row?.name ?? ''}”`
        : `编辑路径质量配置文件“${row?.name ?? ''}”`

  return (
    <SdwanProfileDrawer
      isEnglish={isEnglish}
      title={title}
      readOnly={readOnly}
      saving={saving}
      offline={offline}
      dirty={dirty}
      formError={formError}
      width={760}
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
          inputId="sdwan-path-quality-name"
        />
        <div className="sdwan-section">
          <div className="sdwan-section-head">
            <h3>{isEnglish ? 'Path Quality Metrics' : '路径质量指标'}</h3>
            <p>
              {isEnglish
                ? 'Set the threshold and sensitivity for latency, jitter and packet loss.'
                : '设置延迟、抖动与丢包的阈值和灵敏度。'}
            </p>
          </div>
          <div className="sdwan-metric-table-wrap">
            <table className="sdwan-metric-table">
              <thead>
                <tr>
                  <th />
                  {PATH_METRICS.map((metric) => (
                    <th key={metric.key}>{isEnglish ? metric.en : metric.zh}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>{isEnglish ? 'Sensitivity' : '灵敏度'}</th>
                  {PATH_METRICS.map((metric) => (
                    <td key={metric.key}>
                      <SelectInput
                        id={`sdwan-path-quality-${metric.key}-sensitivity`}
                        aria-label={isEnglish
                          ? `${metric.en} sensitivity`
                          : `${metric.zh}灵敏度`}
                        value={draft[metric.key].sensitivity}
                        disabled={readOnly}
                        onChange={(event) =>
                          updateMetric(metric.key, { sensitivity: event.target.value })
                        }
                      >
                        {!['low', 'medium', 'high'].includes(
                          draft[metric.key].sensitivity
                        ) ? (
                          <option value={draft[metric.key].sensitivity}>
                            {draft[metric.key].sensitivity}
                          </option>
                        ) : null}
                        <option value="low">{isEnglish ? 'low' : '低'}</option>
                        <option value="medium">{isEnglish ? 'medium' : '中'}</option>
                        <option value="high">{isEnglish ? 'high' : '高'}</option>
                      </SelectInput>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th>{isEnglish ? 'Threshold' : '阈值'}</th>
                  {PATH_METRICS.map((metric) => (
                    <td key={metric.key}>
                      <div className="unit-input">
                        <TextInput
                          id={`sdwan-path-quality-${metric.key}-threshold`}
                          type="number"
                          aria-label={isEnglish
                            ? `${metric.en} threshold`
                            : `${metric.zh}阈值`}
                          min={metric.min}
                          max={metric.max}
                          step={1}
                          value={draft[metric.key].threshold}
                          disabled={readOnly}
                          onChange={(event) =>
                            updateMetric(metric.key, { threshold: event.target.value })
                          }
                        />
                        <span>{metric.unit}</span>
                      </div>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SdwanProfileDrawer>
  )
}

export function SdwanPathQualityProfilesPage(): JSX.Element {
  return (
    <SdwanProfileListPage
      pageId="objects/sdwan/sdwan-profile"
      title="Path Quality Profile"
      titleZh="路径质量配置文件"
      itemsLabel="path quality profiles"
      itemsLabelZh="路径质量配置文件"
      eyebrow="Objects > SD-WAN"
      eyebrowZh="对象 > SD-WAN"
      description="Configure latency, jitter and packet loss thresholds and sensitivity for SD-WAN path selection. Profiles are referenced by SD-WAN policies."
      descriptionZh="配置延迟、抖动与丢包的路径质量阈值及灵敏度，供 SD-WAN 策略引用。"
      emptyHint="Create a path quality profile with latency, jitter and packet loss thresholds."
      emptyHintZh="创建路径质量配置文件，设置延迟、抖动与丢包阈值。"
      emptyIcon={<SlidersVertical size={24} />}
      profilePath="sdwan-path-quality"
      includePredefined
      columns={COLUMNS}
      exportName="sdwan-path-quality-profiles"
      detail={PathQualityDetail}
    />
  )
}
