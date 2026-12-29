import type { JSX } from 'react'
import { useState } from 'react'
import { ChartSpline, CircleMinus, CirclePlus } from 'lucide-react'
import { emptyElement, type XmlElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  Button,
  Field,
  IconButton,
  Notice,
  SelectInput,
  TextInput
} from '../components/ui'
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

type SaasMode = 'adaptive' | 'static-ip' | 'http-https'
type SaasStaticType = 'ip-address' | 'fqdn'

interface SaasIpRow {
  key: string
  originalName: string
  name: string
  probe: string
}

interface SaasDraft {
  mode: SaasMode
  staticType: SaasStaticType
  ips: SaasIpRow[]
  fqdnName: string
  fqdnProbe: string
  monitoredUrl: string
  httpProbe: string
}

const MAX_STATIC_IPS = 4

function nextIpKey(): string {
  return `sdwan-ip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function emptyIpRow(): SaasIpRow {
  return { key: nextIpKey(), originalName: '', name: '', probe: '3' }
}

function readModeBranch(entry: XmlElement, tag: string): XmlElement | null {
  return entryChild(entry, 'monitor-mode', 'choice', tag) ?? entryChild(entry, 'monitor-mode', tag)
}

function staticBranchOf(entry: XmlElement): XmlElement | null {
  return readModeBranch(entry, 'static-ip')
}

function staticChoiceOf(branch: XmlElement | null): XmlElement | null {
  if (!branch) return null
  return entryChild(branch, 'choice') ?? branch
}

function modeSummary(entry: XmlElement, isEnglish: boolean): string {
  if (readModeBranch(entry, 'adaptive')) return isEnglish ? 'Adaptive' : '自适应'
  if (readModeBranch(entry, 'static-ip')) return isEnglish ? 'Static IP' : '静态 IP'
  if (readModeBranch(entry, 'http-https')) return 'HTTP/HTTPS'
  return '—'
}

function monitoredUrlSummary(entry: XmlElement): string {
  return entryText(readModeBranch(entry, 'http-https'), 'monitored-url') || '—'
}

function staticAddressSummary(entry: XmlElement): string {
  const branch = staticBranchOf(entry)
  if (!branch) return '—'
  const staticChoice = staticChoiceOf(branch)
  const ipNode = entryChild(staticChoice, 'ip-address')
  const firstEntry = (ipNode?.children ?? []).find((child) => child.tag === 'entry')
  const fqdn = entryText(staticChoice, 'fqdn', 'fqdn-name')
  return firstEntry?.attributes.name || fqdn || '—'
}

function probeIntervalSummary(entry: XmlElement): string {
  const httpProbe = entryText(readModeBranch(entry, 'http-https'), 'probe-interval')
  if (httpProbe) return httpProbe
  const branch = staticBranchOf(entry)
  if (!branch) return '—'
  const direct = entryText(branch, 'probe-interval')
  if (direct) return direct
  const staticChoice = staticChoiceOf(branch)
  const fqdnProbe = entryText(staticChoice, 'fqdn', 'probe-interval')
  if (fqdnProbe) return fqdnProbe
  const ipNode = entryChild(staticChoice, 'ip-address')
  const firstEntry = (ipNode?.children ?? []).find((child) => child.tag === 'entry')
  return entryText(firstEntry, 'probe-interval') || '—'
}

function saasDraftFromEntry(entry: XmlElement | null): SaasDraft {
  const monitor = entryChild(entry, 'monitor-mode')
  const choice = entryChild(monitor, 'choice') ?? monitor
  const mode = (['adaptive', 'static-ip', 'http-https'] as const).find((tag) =>
    entryChild(choice, tag)
  ) ?? 'adaptive'
  const staticNode = entryChild(choice, 'static-ip')
  const staticChoice = entryChild(staticNode, 'choice') ?? staticNode
  const staticType: SaasStaticType = entryChild(staticChoice, 'ip-address')
    ? 'ip-address'
    : entryChild(staticChoice, 'fqdn')
      ? 'fqdn'
      : 'ip-address'
  const ipNode = entryChild(staticChoice, 'ip-address')
  const ips: SaasIpRow[] = (ipNode?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((item) => ({
      key: nextIpKey(),
      originalName: item.attributes.name ?? '',
      name: item.attributes.name ?? '',
      probe: entryText(item, 'probe-interval') || '3'
    }))
  if (ips.length === 0) ips.push(emptyIpRow())
  const fqdn = entryChild(staticChoice, 'fqdn')
  const http = entryChild(choice, 'http-https')
  return {
    mode,
    staticType,
    ips,
    fqdnName: entryText(fqdn, 'fqdn-name'),
    fqdnProbe: entryText(fqdn, 'probe-interval') || '3',
    monitoredUrl: entryText(http, 'monitored-url'),
    httpProbe: entryText(http, 'probe-interval') || '3'
  }
}

function applySaasDraft(entry: XmlElement, draft: SaasDraft): void {
  const monitor = ensureChild(entry, 'monitor-mode')
  const choice = ensureChild(monitor, 'choice')
  const modeTags = ['adaptive', 'static-ip', 'http-https']
  const selectedMode = choice.children.find((child) => child.tag === draft.mode) ?? null
  choice.children = choice.children.filter(
    (child) => child === selectedMode || !modeTags.includes(child.tag)
  )

  if (draft.mode === 'adaptive') {
    if (!selectedMode) choice.children.push(emptyElement('adaptive'))
    return
  }

  if (draft.mode === 'static-ip') {
    const staticNode = selectedMode ?? emptyElement('static-ip')
    if (!selectedMode) choice.children.push(staticNode)
    const staticChoice = ensureChild(staticNode, 'choice')
    const typeTags = ['ip-address', 'fqdn']
    const selectedType = staticChoice.children.find((child) => child.tag === draft.staticType) ?? null
    staticChoice.children = staticChoice.children.filter(
      (child) => child === selectedType || !typeTags.includes(child.tag)
    )

    if (draft.staticType === 'ip-address') {
      const ipNode = selectedType ?? emptyElement('ip-address')
      if (!selectedType) staticChoice.children.push(ipNode)
      const oldEntries = ipNode.children.filter((child) => child.tag === 'entry')
      const otherChildren = ipNode.children.filter((child) => child.tag !== 'entry')
      const used = new Set<XmlElement>()
      const nextEntries = draft.ips.map((rowIp) => {
        const reuse = rowIp.originalName
          ? oldEntries.find(
              (item) =>
                item.attributes.name === rowIp.originalName && !used.has(item)
            )
          : undefined
        if (reuse) {
          used.add(reuse)
          reuse.attributes.name = rowIp.name.trim()
          setLeafText(reuse, 'probe-interval', rowIp.probe)
          return reuse
        }
        const item = emptyElement('entry', { name: rowIp.name.trim() })
        setLeafText(item, 'probe-interval', rowIp.probe)
        return item
      })
      ipNode.children = [...otherChildren, ...nextEntries]
      return
    }

    const fqdn = selectedType ?? emptyElement('fqdn')
    if (!selectedType) staticChoice.children.push(fqdn)
    setLeafText(fqdn, 'fqdn-name', draft.fqdnName)
    setLeafText(fqdn, 'probe-interval', draft.fqdnProbe)
    return
  }

  const http = selectedMode ?? emptyElement('http-https')
  if (!selectedMode) choice.children.push(http)
  setLeafText(http, 'monitored-url', draft.monitoredUrl)
  setLeafText(http, 'probe-interval', draft.httpProbe)
}

const COLUMNS: SdwanProfileColumn[] = [
  {
    key: 'name',
    label: 'Name',
    labelZh: '名称',
    width: 180,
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
    key: 'mode',
    label: 'SaaS Monitoring Mode',
    labelZh: 'SaaS 监控模式',
    width: 160,
    value: (row, isEnglish) => modeSummary(row.entry, isEnglish)
  },
  {
    key: 'monitoredUrl',
    label: 'Monitored URL',
    labelZh: '监控 URL',
    width: 240,
    value: (row) => monitoredUrlSummary(row.entry)
  },
  {
    key: 'staticAddress',
    label: 'Static IP Address',
    labelZh: '静态 IP 地址',
    width: 180,
    value: (row) => staticAddressSummary(row.entry)
  },
  {
    key: 'probeInterval',
    label: 'Probe Interval (sec)',
    labelZh: '探测间隔（秒）',
    width: 150,
    value: (row) => probeIntervalSummary(row.entry)
  }
]

function SaasQualityDetail({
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
  const [draft, setDraft] = useState<SaasDraft>(() => saasDraftFromEntry(row?.entry ?? null))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const update = (patch: Partial<SaasDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setDirty(true)
    setFormError('')
  }

  const updateIp = (key: string, patch: Partial<SaasIpRow>): void => {
    setDraft((current) => ({
      ...current,
      ips: current.ips.map((item) => (item.key === key ? { ...item, ...patch } : item))
    }))
    setDirty(true)
    setFormError('')
  }

  const addIp = (): void => {
    setDraft((current) => {
      if (current.ips.length >= MAX_STATIC_IPS) return current
      return { ...current, ips: [...current.ips, emptyIpRow()] }
    })
    setDirty(true)
    setFormError('')
  }

  const removeIp = (key: string): void => {
    setDraft((current) => {
      if (current.ips.length <= 1) return current
      return { ...current, ips: current.ips.filter((item) => item.key !== key) }
    })
    setDirty(true)
    setFormError('')
  }

  const validate = (): string => {
    if (draft.mode === 'static-ip' && draft.staticType === 'ip-address') {
      if (draft.ips.some((rowIp) => !rowIp.name.trim())) {
        return isEnglish ? 'IP Address is required for each row.' : '每一行都需要填写 IP 地址。'
      }
      for (const rowIp of draft.ips) {
        const probe = Number(rowIp.probe)
        if (!Number.isInteger(probe) || probe < 1 || probe > 60) {
          return isEnglish
            ? 'Probe Interval must be an integer from 1 to 60.'
            : '探测间隔必须是 1–60 的整数。'
        }
      }
    }
    if (draft.mode === 'static-ip' && draft.staticType === 'fqdn') {
      if (!draft.fqdnName.trim() || !/^[a-zA-Z0-9._-]+$/.test(draft.fqdnName.trim())) {
        return isEnglish ? 'Enter a valid FQDN.' : '请输入有效的 FQDN。'
      }
      const probe = Number(draft.fqdnProbe)
      if (!Number.isInteger(probe) || probe < 1 || probe > 60) {
        return isEnglish
          ? 'Probe Interval must be an integer from 1 to 60.'
          : '探测间隔必须是 1–60 的整数。'
      }
    }
    if (draft.mode === 'http-https') {
      if (
        !/^https?:\/\/.+/.test(draft.monitoredUrl.trim()) ||
        draft.monitoredUrl.trim().length > 255
      ) {
        return isEnglish
          ? 'Monitored URL must start with http:// or https:// and be at most 255 characters.'
          : '监控 URL 必须以 http:// 或 https:// 开头且不超过 255 个字符。'
      }
      const probe = Number(draft.httpProbe)
      if (!Number.isInteger(probe) || probe < 3 || probe > 60) {
        return isEnglish
          ? 'Probe Interval must be an integer from 3 to 60.'
          : '探测间隔必须是 3–60 的整数。'
      }
    }
    return ''
  }

  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const validationError = validate()
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      await saveSdwanProfileEntry(
        { row, isNew, readOnly, isEnglish, baseXPath, existingNames, notify },
        name,
        (entry) => applySaasDraft(entry, draft)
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
      ? 'New SaaS Quality Profile'
      : '新建 SaaS 质量配置文件'
    : readOnly
      ? isEnglish
        ? 'SaaS Quality Profile'
        : 'SaaS 质量配置文件'
      : isEnglish
        ? `Edit “${row?.name ?? ''}”`
        : `编辑 SaaS 质量配置文件“${row?.name ?? ''}”`

  return (
    <SdwanProfileDrawer
      isEnglish={isEnglish}
      title={title}
      readOnly={readOnly}
      saving={saving}
      offline={offline}
      dirty={dirty}
      formError={formError}
      width={720}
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
          inputId="sdwan-saas-quality-name"
        />
        <Field label={isEnglish ? 'Monitor Mode' : '监控模式'} htmlFor="sdwan-saas-mode">
          <SelectInput
            id="sdwan-saas-mode"
            value={draft.mode}
            disabled={readOnly}
            onChange={(event) => update({ mode: event.target.value as SaasMode })}
          >
            <option value="adaptive">{isEnglish ? 'Adaptive' : '自适应'}</option>
            <option value="static-ip">{isEnglish ? 'Static IP' : '静态 IP'}</option>
            <option value="http-https">HTTP/HTTPS</option>
          </SelectInput>
        </Field>

        {draft.mode === 'adaptive' ? (
          <Notice tone="info">
            {isEnglish
              ? 'Derive SaaS application quality through adaptive algorithms. No health-check overhead on the link.'
              : '通过自适应算法评估 SaaS 应用质量，不在链路上产生健康检查开销。'}
          </Notice>
        ) : null}

        {draft.mode === 'static-ip' ? (
          <>
            <Field
              label={isEnglish ? 'Address Type' : '地址类型'}
              htmlFor="sdwan-saas-address-type"
            >
              <SelectInput
                id="sdwan-saas-address-type"
                value={draft.staticType}
                disabled={readOnly}
                onChange={(event) =>
                  update({ staticType: event.target.value as SaasStaticType })
                }
              >
                <option value="ip-address">{isEnglish ? 'IP Address' : 'IP 地址'}</option>
                <option value="fqdn">FQDN</option>
              </SelectInput>
            </Field>

            {draft.staticType === 'ip-address' ? (
              <div className="sdwan-section">
                <div className="sdwan-section-head">
                  <h3>{isEnglish ? 'Static IP Addresses' : '静态 IP 地址'}</h3>
                  <p>
                    {isEnglish
                      ? 'Up to 4 IPv4 addresses, probed in order of preference.'
                      : '最多 4 个 IPv4 地址，按优先级顺序进行探测。'}
                  </p>
                </div>
                <div className="sdwan-inline-table-wrap">
                  <table className="data-table sdwan-inline-table">
                    <colgroup>
                      <col />
                      <col style={{ width: 170 }} />
                      <col style={{ width: 64 }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'IP Address' : 'IP 地址'}</th>
                        <th>{isEnglish ? 'Probe Interval (sec)' : '探测间隔（秒）'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {draft.ips.map((rowIp, index) => (
                        <tr key={rowIp.key}>
                          <td>
                            <TextInput
                              value={rowIp.name}
                              disabled={readOnly}
                              maxLength={63}
                              spellCheck={false}
                              aria-label={
                                isEnglish ? `IP address ${index + 1}` : `IP 地址 ${index + 1}`
                              }
                              onChange={(event) => updateIp(rowIp.key, { name: event.target.value })}
                            />
                          </td>
                          <td>
                            <TextInput
                              type="number"
                              min={1}
                              max={60}
                              value={rowIp.probe}
                              disabled={readOnly}
                              aria-label={
                                isEnglish
                                  ? `Probe interval ${index + 1}`
                                  : `探测间隔 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateIp(rowIp.key, { probe: event.target.value })
                              }
                            />
                          </td>
                          <td className="sdwan-inline-action">
                            <IconButton
                              label={isEnglish ? 'Remove' : '移除'}
                              tone="danger"
                              disabled={readOnly || draft.ips.length <= 1}
                              onClick={() => removeIp(rowIp.key)}
                            >
                              <CircleMinus size={15} />
                            </IconButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!readOnly ? (
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<CirclePlus size={14} />}
                      disabled={draft.ips.length >= MAX_STATIC_IPS}
                      onClick={addIp}
                    >
                      {isEnglish ? 'Add IP Address' : '添加 IP 地址'}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="sdwan-section">
                <div className="sdwan-section-head">
                  <h3>{isEnglish ? 'Static FQDN' : '静态 FQDN'}</h3>
                  <p>
                    {isEnglish
                      ? 'Monitor a single FQDN with a regular probe.'
                      : '对单个 FQDN 进行周期性探测。'}
                  </p>
                </div>
                <div className="sdwan-field-grid">
                  <Field label="FQDN" htmlFor="sdwan-saas-fqdn">
                    <TextInput
                      id="sdwan-saas-fqdn"
                      value={draft.fqdnName}
                      disabled={readOnly}
                      maxLength={255}
                      spellCheck={false}
                      onChange={(event) => update({ fqdnName: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Probe Interval (sec)' : '探测间隔（秒）'}
                    htmlFor="sdwan-saas-fqdn-probe"
                  >
                    <TextInput
                      id="sdwan-saas-fqdn-probe"
                      type="number"
                      min={1}
                      max={60}
                      value={draft.fqdnProbe}
                      disabled={readOnly}
                      onChange={(event) => update({ fqdnProbe: event.target.value })}
                    />
                  </Field>
                </div>
              </div>
            )}
          </>
        ) : null}

        {draft.mode === 'http-https' ? (
          <div className="sdwan-section">
            <div className="sdwan-section-head">
              <h3>{isEnglish ? 'HTTP/HTTPS Probe' : 'HTTP/HTTPS 探测'}</h3>
              <p>
                {isEnglish
                  ? 'Probe a URL starting with http:// or https://.'
                  : '探测以 http:// 或 https:// 开头的 URL。'}
              </p>
            </div>
            <div className="sdwan-field-grid">
              <Field
                label={isEnglish ? 'Monitored URL' : '监控 URL'}
                htmlFor="sdwan-saas-url"
                className="sdwan-field-wide"
              >
                <TextInput
                  id="sdwan-saas-url"
                  value={draft.monitoredUrl}
                  disabled={readOnly}
                  maxLength={255}
                  spellCheck={false}
                  placeholder="https://www.paloaltonetworks.com"
                  onChange={(event) => update({ monitoredUrl: event.target.value })}
                />
              </Field>
              <Field
                label={isEnglish ? 'Probe Interval (sec)' : '探测间隔（秒）'}
                htmlFor="sdwan-saas-http-probe"
              >
                <TextInput
                  id="sdwan-saas-http-probe"
                  type="number"
                  min={3}
                  max={60}
                  value={draft.httpProbe}
                  disabled={readOnly}
                  onChange={(event) => update({ httpProbe: event.target.value })}
                />
              </Field>
            </div>
          </div>
        ) : null}
      </div>
    </SdwanProfileDrawer>
  )
}

export function SdwanSaasQualityProfilesPage(): JSX.Element {
  return (
    <SdwanProfileListPage
      pageId="objects/sdwan/sdwan-saas-quality-profile"
      title="SaaS Quality Profile"
      titleZh="SaaS 质量配置文件"
      itemsLabel="SaaS quality profiles"
      itemsLabelZh="SaaS 质量配置文件"
      eyebrow="Objects > SD-WAN"
      eyebrowZh="对象 > SD-WAN"
      description="Configure SaaS application quality monitoring with adaptive, static IP or HTTP/HTTPS probes."
      descriptionZh="配置 SaaS 应用质量监控：自适应、静态 IP 或 HTTP/HTTPS 探测。"
      emptyHint="Create a SaaS quality profile for adaptive or active SaaS monitoring."
      emptyHintZh="创建 SaaS 质量配置文件，使用自适应或主动探测监控 SaaS 质量。"
      emptyIcon={<ChartSpline size={24} />}
      profilePath="sdwan-saas-quality"
      columns={COLUMNS}
      exportName="sdwan-saas-quality-profiles"
      detail={SaasQualityDetail}
    />
  )
}
