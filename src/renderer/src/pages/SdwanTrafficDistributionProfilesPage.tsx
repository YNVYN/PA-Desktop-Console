import type { JSX } from 'react'
import { useState } from 'react'
import { CircleMinus, CirclePlus, GitFork } from 'lucide-react'
import { emptyElement, type XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  Button,
  Field,
  IconButton,
  SelectInput,
  TextInput
} from '../components/ui'
import {
  SdwanProfileDrawer,
  SdwanProfileListPage,
  SdwanProfileNameField,
  entryText,
  saveSdwanProfileEntry,
  sdwanLocationValue,
  setLeafText,
  type SdwanProfileColumn,
  type SdwanProfileDetailProps
} from './SdwanProfilesShared'

const DISTRIBUTION_OPTIONS = [
  { value: 'Best Available Path', en: 'Best Available Path', zh: '最佳可用路径' },
  { value: 'Top Down Priority', en: 'Top Down Priority', zh: '自上而下优先级' },
  {
    value: 'Weighted Session Distribution',
    en: 'Weighted Session Distribution',
    zh: '加权会话分发'
  }
] as const

const WEIGHTED_DISTRIBUTION = 'Weighted Session Distribution'
const MAX_LINK_TAGS = 9

interface TrafficLinkRow {
  key: string
  originalName: string
  name: string
  weight: string
}

interface TrafficDraft {
  distribution: string
  rows: TrafficLinkRow[]
}

function nextLinkKey(): string {
  return `sdwan-link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function distributionLabel(value: string, isEnglish: boolean): string {
  const option = DISTRIBUTION_OPTIONS.find((item) => item.value === value)
  if (!option) return value || '—'
  return isEnglish ? option.en : option.zh
}

function linkTagsSummary(entry: XmlElement): string {
  const container = entry.children.find((child) => child.tag === 'link-tags')
  const entries = (container?.children ?? []).filter((child) => child.tag === 'entry')
  return entries.length > 0
    ? entries
        .map((item) => `${item.attributes.name ?? ''} (${entryText(item, 'weight') || '0'})`)
        .join(', ')
    : '—'
}

function trafficDraftFromEntry(entry: XmlElement | null): TrafficDraft {
  const container = entry?.children.find((child) => child.tag === 'link-tags')
  const rows: TrafficLinkRow[] = (container?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((item) => ({
      key: nextLinkKey(),
      originalName: item.attributes.name ?? '',
      name: item.attributes.name ?? '',
      weight: entryText(item, 'weight') || '0'
    }))
  const value = entryText(entry, 'traffic-distribution') || 'Best Available Path'
  return { distribution: value, rows }
}

function applyTrafficDraft(entry: XmlElement, draft: TrafficDraft, weighted: boolean): void {
  setLeafText(entry, 'traffic-distribution', draft.distribution)
  const container = entry.children.find((child) => child.tag === 'link-tags') ?? null

  if (draft.rows.length === 0) {
    if (!container) return
    container.children = container.children.filter((child) => child.tag !== 'entry')
    const hasContent =
      container.children.length > 0 ||
      container.text.trim().length > 0 ||
      Object.keys(container.attributes).length > 0
    if (!hasContent) entry.children = entry.children.filter((child) => child !== container)
    return
  }

  const linkTags = container ?? emptyElement('link-tags')
  if (!container) entry.children.push(linkTags)
  const oldEntries = linkTags.children.filter((child) => child.tag === 'entry')
  const otherChildren = linkTags.children.filter((child) => child.tag !== 'entry')
  const used = new Set<XmlElement>()
  const nextEntries = draft.rows.map((row) => {
    const reuse = row.originalName
      ? oldEntries.find((item) => item.attributes.name === row.originalName && !used.has(item))
      : undefined
    if (reuse) {
      used.add(reuse)
      reuse.attributes.name = row.name.trim()
      setLeafText(reuse, 'weight', weighted ? row.weight : '')
      return reuse
    }
    const item = emptyElement('entry', { name: row.name.trim() })
    if (weighted) setLeafText(item, 'weight', row.weight)
    return item
  })
  linkTags.children = [...otherChildren, ...nextEntries]
}

const COLUMNS: SdwanProfileColumn[] = [
  {
    key: 'name',
    label: 'Name',
    labelZh: '名称',
    width: 220,
    value: (row) => row.name
  },
  {
    key: 'location',
    label: 'Location',
    labelZh: '位置',
    width: 140,
    value: (row, isEnglish) => sdwanLocationValue(row, isEnglish)
  },
  {
    key: 'distribution',
    label: 'Traffic Distribution',
    labelZh: '流量分发',
    width: 260,
    value: (row, isEnglish) =>
      distributionLabel(
        entryText(row.entry, 'traffic-distribution') || 'Best Available Path',
        isEnglish
      )
  },
  {
    key: 'linkTags',
    label: 'Link Tags',
    labelZh: '链路标签',
    width: 300,
    value: (row) => linkTagsSummary(row.entry)
  }
]

function TrafficDistributionDetail({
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
  const [draft, setDraft] = useState<TrafficDraft>(() => trafficDraftFromEntry(row?.entry ?? null))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const weighted = draft.distribution === WEIGHTED_DISTRIBUTION

  const update = (patch: Partial<TrafficDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setDirty(true)
    setFormError('')
  }

  const updateRow = (key: string, patch: Partial<TrafficLinkRow>): void => {
    setDraft((current) => ({
      ...current,
      rows: current.rows.map((item) => (item.key === key ? { ...item, ...patch } : item))
    }))
    setDirty(true)
    setFormError('')
  }

  const addRow = (): void => {
    setDraft((current) => {
      if (current.rows.length >= MAX_LINK_TAGS) return current
      return {
        ...current,
        rows: [
          ...current.rows,
          { key: nextLinkKey(), originalName: '', name: '', weight: '0' }
        ]
      }
    })
    setDirty(true)
    setFormError('')
  }

  const removeRow = (key: string): void => {
    setDraft((current) => ({ ...current, rows: current.rows.filter((item) => item.key !== key) }))
    setDirty(true)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const seen = new Set<string>()
    for (const link of draft.rows) {
      const key = link.name.trim()
      if (!key) {
        setFormError(
          isEnglish ? 'Link Tag Name is required for each row.' : '每一行都需要填写链路标签名称。'
        )
        return
      }
      if (key.length > 255) {
        setFormError(
          isEnglish
            ? 'Link Tag Name must be at most 255 characters.'
            : '链路标签名称最多 255 个字符。'
        )
        return
      }
      if (seen.has(key.toLowerCase())) {
        setFormError(isEnglish ? 'Link Tag Names must be unique.' : '链路标签名称不能重复。')
        return
      }
      seen.add(key.toLowerCase())
      if (weighted) {
        const weight = Number(link.weight)
        if (!Number.isInteger(weight) || weight < 0 || weight > 100) {
          setFormError(
            isEnglish ? 'Weight must be an integer from 0 to 100.' : '权重必须是 0–100 的整数。'
          )
          return
        }
      }
    }
    setSaving(true)
    setFormError('')
    try {
      await saveSdwanProfileEntry(
        { row, isNew, readOnly, isEnglish, baseXPath, existingNames, notify },
        name,
        (entry) => applyTrafficDraft(entry, draft, weighted)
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
      ? 'New Traffic Distribution Profile'
      : '新建流量分发配置文件'
    : readOnly
      ? isEnglish
        ? 'Traffic Distribution Profile'
        : '流量分发配置文件'
      : isEnglish
        ? `Edit “${row?.name ?? ''}”`
        : `编辑流量分发配置文件“${row?.name ?? ''}”`

  return (
    <SdwanProfileDrawer
      isEnglish={isEnglish}
      title={title}
      readOnly={readOnly}
      saving={saving}
      offline={offline}
      dirty={dirty}
      formError={formError}
      width={740}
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
          inputId="sdwan-traffic-distribution-name"
        />
        <Field
          label={isEnglish ? 'Traffic Distribution' : '流量分发'}
          htmlFor="sdwan-traffic-distribution-mode"
          hint={
            isEnglish
              ? 'Weighted Session Distribution distributes sessions by link tag weight.'
              : '加权会话分发按链路标签权重分配会话。'
          }
        >
          <SelectInput
            id="sdwan-traffic-distribution-mode"
            value={draft.distribution}
            disabled={readOnly}
            onChange={(event) =>
              update({ distribution: event.target.value })
            }
          >
            {!DISTRIBUTION_OPTIONS.some((option) => option.value === draft.distribution) ? (
              <option value={draft.distribution}>{draft.distribution}</option>
            ) : null}
            {DISTRIBUTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {isEnglish ? option.en : option.zh}
              </option>
            ))}
          </SelectInput>
        </Field>

        <div className="sdwan-section">
          <div className="sdwan-section-head">
            <h3>{isEnglish ? 'Link Tags' : '链路标签'}</h3>
            <p>
              {weighted
                ? isEnglish
                  ? 'Up to 9 link tags with weights from 0 to 100.'
                  : '最多 9 个链路标签，权重范围为 0–100。'
                : isEnglish
                  ? 'Up to 9 link tags; weights are only used with weighted distribution.'
                  : '最多 9 个链路标签；仅加权会话分发会使用权重。'}
            </p>
          </div>
          <div className="sdwan-inline-table-wrap">
            <table className="data-table sdwan-inline-table">
              <colgroup>
                <col />
                {weighted ? <col style={{ width: 140 }} /> : null}
                <col style={{ width: 64 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>{isEnglish ? 'Link Tag' : '链路标签'}</th>
                  {weighted ? <th>{isEnglish ? 'Weight (%)' : '权重（%）'}</th> : null}
                  <th />
                </tr>
              </thead>
              <tbody>
                {draft.rows.length === 0 ? (
                  <tr>
                    <td colSpan={weighted ? 3 : 2} className="sdwan-inline-empty">
                      {isEnglish ? 'No link tags.' : '尚未配置链路标签。'}
                    </td>
                  </tr>
                ) : (
                  draft.rows.map((link, index) => (
                    <tr key={link.key}>
                      <td>
                        <TextInput
                          value={link.name}
                          disabled={readOnly}
                          maxLength={255}
                          spellCheck={false}
                          aria-label={
                            isEnglish ? `Link tag ${index + 1}` : `链路标签 ${index + 1}`
                          }
                          onChange={(event) => updateRow(link.key, { name: event.target.value })}
                        />
                      </td>
                      {weighted ? (
                        <td>
                          <TextInput
                            type="number"
                            min={0}
                            max={100}
                            value={link.weight}
                            disabled={readOnly}
                            aria-label={isEnglish ? `Weight ${index + 1}` : `权重 ${index + 1}`}
                            onChange={(event) =>
                              updateRow(link.key, { weight: event.target.value })
                            }
                          />
                        </td>
                      ) : null}
                      <td className="sdwan-inline-action">
                        <IconButton
                          label={isEnglish ? 'Remove' : '移除'}
                          tone="danger"
                          disabled={readOnly}
                          onClick={() => removeRow(link.key)}
                        >
                          <CircleMinus size={15} />
                        </IconButton>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {!readOnly ? (
            <div>
              <Button
                variant="secondary"
                size="sm"
                icon={<CirclePlus size={14} />}
                disabled={draft.rows.length >= MAX_LINK_TAGS}
                onClick={addRow}
              >
                {isEnglish ? 'Add Link Tag' : '添加链路标签'}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </SdwanProfileDrawer>
  )
}

export function SdwanTrafficDistributionProfilesPage(): JSX.Element {
  return (
    <SdwanProfileListPage
      pageId="objects/sdwan/sdwan-dist-profile"
      title="Traffic Distribution Profile"
      titleZh="流量分发配置文件"
      itemsLabel="traffic distribution profiles"
      itemsLabelZh="流量分发配置文件"
      eyebrow="Objects > SD-WAN"
      eyebrowZh="对象 > SD-WAN"
      description="Configure traffic distribution across SD-WAN links with priorities or weighted session distribution."
      descriptionZh="配置 SD-WAN 链路的流量分发方式：优先级或加权会话分发。"
      emptyHint="Create a traffic distribution profile to steer traffic across links."
      emptyHintZh="创建流量分发配置文件，在链路之间引导流量。"
      emptyIcon={<GitFork size={24} />}
      profilePath="sdwan-traffic-distribution"
      columns={COLUMNS}
      exportName="sdwan-traffic-distribution-profiles"
      detail={TrafficDistributionDetail}
    />
  )
}
