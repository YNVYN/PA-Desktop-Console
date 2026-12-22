import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Globe2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './RegionsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

interface RegionEditor {
  isNew: boolean
  originalName: string
  name: string
  latitude: string
  longitude: string
  addresses: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readAddresses(entry: XmlElement | null): string[] {
  const node = entry ? childOf(entry, 'address') : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readCoordinates(entry: XmlElement | null): { latitude: string; longitude: string } {
  const geo = entry ? childOf(entry, 'geo-location') : null
  return { latitude: readText(geo, 'latitude'), longitude: readText(geo, 'longitude') }
}

function applyEditor(editor: RegionEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  const lat = editor.latitude.trim()
  const lon = editor.longitude.trim()
  if (lat || lon) {
    const existing = childOf(entry, 'geo-location')
    const geo = existing ?? emptyElement('geo-location')
    setText(geo, 'latitude', lat)
    setText(geo, 'longitude', lon)
    if (!existing) entry.children.push(geo)
  } else {
    removeChildren(entry, 'geo-location')
  }
  removeChildren(entry, 'address')
  const addresses = editor.addresses.map((value) => value.trim()).filter(Boolean)
  if (addresses.length > 0) {
    const node = emptyElement('address')
    for (const value of addresses) {
      const member = emptyElement('member')
      member.text = value
      node.children.push(member)
    }
    entry.children.push(node)
  }
  return entry
}

function validIPv4CidrOrRange(value: string): boolean {
  const range = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})-(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value)
  if (range) {
    const parts = range.slice(1).map(Number)
    return parts.every((part) => part >= 0 && part <= 255)
  }
  const cidr = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(value)
  if (cidr) {
    const octets = cidr.slice(1, 5).map(Number)
    const prefix = cidr[5] === undefined ? 32 : Number(cidr[5])
    return octets.every((octet) => octet >= 0 && octet <= 255) && prefix >= 0 && prefix <= 32
  }
  return /^[0-9a-fA-F:]+(?:\/\d{1,3})?$/.test(value) && value.includes(':')
}

function formatCoordinate(entry: XmlElement): string {
  const { latitude, longitude } = readCoordinates(entry)
  if (!latitude || !longitude) return '—'
  return `${latitude}, ${longitude}`
}

export function RegionsPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'region' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/region`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<RegionEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) =>
      [entry.attributes.name ?? '', formatCoordinate(entry), ...readAddresses(entry)]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      latitude: '',
      longitude: '',
      addresses: [],
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const coordinates = readCoordinates(entry)
    setEditor({
      isNew: false,
      originalName: name,
      name,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      addresses: readAddresses(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copyRegion = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    const coordinates = readCoordinates(entry)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      addresses: readAddresses(entry),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<RegionEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateAddress = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({ addresses: editor.addresses.map((item, itemIndex) => (itemIndex === index ? value : item)) })
  }

  const addAddress = (): void => {
    if (!editor) return
    updateEditor({ addresses: [...editor.addresses, ''] })
  }

  const removeAddress = (index: number): void => {
    if (!editor) return
    updateEditor({ addresses: editor.addresses.filter((_, itemIndex) => itemIndex !== index) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this region will be lost on close.' : '当前区域的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a region name.' : '请输入区域名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Region name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '区域名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A region with this name already exists.' : '已存在同名区域。')
      return
    }
    const latText = editor.latitude.trim()
    const lonText = editor.longitude.trim()
    if (!latText || !lonText) {
      setFormError(isEnglish ? 'Enter both latitude and longitude.' : '请同时填写纬度和经度。')
      return
    }
    const lat = Number(latText)
    const lon = Number(lonText)
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setFormError(isEnglish ? 'Latitude must be between -90 and 90.' : '纬度必须是 -90 到 90 之间的数值。')
      return
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      setFormError(isEnglish ? 'Longitude must be between -180 and 180.' : '经度必须是 -180 到 180 之间的数值。')
      return
    }
    const addresses = editor.addresses.map((value) => value.trim()).filter(Boolean)
    for (const value of addresses) {
      if (!validIPv4CidrOrRange(value)) {
        setFormError(isEnglish ? `Invalid region address “${value}”. Use IPv4 CIDR, IPv4 range or IPv6 CIDR.` : `区域地址“${value}”无效，请填写 IPv4 网段、IPv4 范围或 IPv6 网段。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name, addresses })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Region “${name}” created (not yet committed).` : `已创建区域“${name}”（尚未提交）。`
          : isEnglish ? `Region “${name}” saved (not yet committed).` : `已保存区域“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeRegion = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Region' : '删除区域',
      message: isEnglish ? `Delete region “${name}”?` : `确定删除区域“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Dynamic user groups or policies referencing this region may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此区域的动态用户组或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Region' : '删除区域',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Region “${name}” deleted (not yet committed).` : `已删除区域“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const addressSummary = (entry: XmlElement): string[] => readAddresses(entry)

  return (
    <div className="page regions-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Regions' : '对象 > 区域'}
        title={isEnglish ? 'Regions' : '区域'}
        description={isEnglish ? 'Define geographic regions with coordinates and IP address members for policy matching.' : '通过经纬度与 IP 地址成员定义区域，供基于地理位置的策略与动态用户组引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：区域编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load regions: ' : '区域读取失败：'}
          {error}
          <button type="button" className="text-link region-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel region-panel">
        <div className="panel-toolbar region-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search regions, coordinates or addresses...' : '搜索区域名称、坐标或地址...'}
          />
          <div className="toolbar-meta region-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} region(s)` : `共 ${filteredEntries.length} 个区域`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Region' : '新建区域'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Globe2 size={26} />}
            title={query ? (isEnglish ? 'No matching regions' : '没有匹配的区域') : (isEnglish ? 'No regions yet' : '还没有区域')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a region with latitude, longitude and optional IP address ranges.'
                  : '新建区域并填写经纬度与可选地址网段，坐标和地址格式会自动校验。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Region' : '新建区域'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table region-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Region Name' : '区域名称'}</th>
                  <th>{isEnglish ? 'Coordinates' : '经纬度'}</th>
                  <th>{isEnglish ? 'Address Members' : '地址成员'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const addresses = addressSummary(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="region-name">
                          <span className="region-icon"><Globe2 size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><span className="region-coordinates"><MapPin size={12} /> {formatCoordinate(entry)}</span></td>
                      <td>
                        {addresses.length > 0 ? (
                          <div className="region-address-chips">
                            {addresses.slice(0, 4).map((address) => <code key={address}>{address}</code>)}
                            {addresses.length > 4 ? <span>+{addresses.length - 4}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No addresses' : '未添加地址'}</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyRegion(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeRegion(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Region' : '新建区域'
              : isEnglish ? `Edit “${editor.name}”` : `编辑区域“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={720}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="region-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Region' : '保存区域'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="region-editor">
            <section className="region-section">
              <div className="region-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Region Name' : '区域名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example CN-EAST.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 CN-EAST。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example CN-EAST' : '例如 CN-EAST'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div className="region-coordinate-grid">
                <Field label={isEnglish ? 'Latitude' : '纬度'} required hint={isEnglish ? 'Between -90 and 90, for example 31.23.' : '-90 到 90 之间的小数，例如 31.23。'}>
                  <TextInput
                    value={editor.latitude}
                    inputMode="decimal"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={isEnglish ? 'for example 31.23' : '例如 31.23'}
                    onChange={(event) => updateEditor({ latitude: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Longitude' : '经度'} required hint={isEnglish ? 'Between -180 and 180, for example 121.47.' : '-180 到 180 之间的小数，例如 121.47。'}>
                  <TextInput
                    value={editor.longitude}
                    inputMode="decimal"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={isEnglish ? 'for example 121.47' : '例如 121.47'}
                    onChange={(event) => updateEditor({ longitude: event.target.value })}
                  />
                </Field>
              </div>
            </section>

            <section className="region-section">
              <div className="region-section-head">
                <div>
                  <h3>{isEnglish ? 'Address Members' : '地址成员'}</h3>
                  <p>{isEnglish ? 'Optional IPv4 CIDR / IPv4 ranges / IPv6 CIDR associated with this region.' : '可选；填写该区域包含的 IPv4 网段、IPv4 地址范围或 IPv6 网段。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addAddress}>
                  {isEnglish ? 'Add Address' : '添加地址'}
                </Button>
              </div>
              {editor.addresses.length === 0 ? (
                <div className="region-empty-note">{isEnglish ? 'No address members. You can save a coordinate-only region or add address members above.' : '尚未添加地址成员。可以只保存经纬度，或点击上方按钮添加地址网段。'}</div>
              ) : (
                <div className="region-address-editor">
                  {editor.addresses.map((address, index) => (
                    <div className="region-address-row" key={`${index}-${address}`}>
                      <TextInput
                        value={address}
                        placeholder="192.168.1.0/24"
                        spellCheck={false}
                        autoComplete="off"
                        aria-label={isEnglish ? `Region address ${index + 1}` : `区域地址 ${index + 1}`}
                        onChange={(event) => updateAddress(index, event.target.value)}
                      />
                      <IconButton label={isEnglish ? 'Remove address' : '移除地址'} tone="danger" onClick={() => removeAddress(index)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="region-editor-note">
              {isEnglish ? 'Coordinates and addresses are validated before saving; only candidate configuration is changed.' : '保存前会校验经纬度范围与地址格式；仅写入候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
