import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FileDown,
  Pencil,
  Plus,
  RadioTower,
  RefreshCw,
  Search,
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './LldpProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31

type LldpMode = 'transmit-receive' | 'transmit-only' | 'receive-only'

type LldpAddress = {
  entry: XmlElement | null
  name: string
  interfaceName: string
  ipChoice: 'ipv4' | 'ipv6'
  address: string
}

type LldpTlvs = {
  portDescription: boolean
  systemName: boolean
  systemDescription: boolean
  systemCapabilities: boolean
}

type LldpRow = {
  entry: XmlElement
  key: string
  name: string
  mode: LldpMode
  snmpSyslog: boolean
  tlvs: LldpTlvs
  mgmtEnabled: boolean
  addresses: LldpAddress[]
}

type LldpEditor = {
  isNew: boolean
  originalName: string
  name: string
  mode: LldpMode
  snmpSyslog: boolean
  tlvs: LldpTlvs
  mgmtEnabled: boolean
  addresses: LldpAddress[]
  entry: XmlElement | null
}

const MODE_OPTIONS: Array<{ value: LldpMode; label: string; labelEn: string }> = [
  { value: 'transmit-receive', label: '发送并接收', labelEn: 'Transmit and Receive' },
  { value: 'transmit-only', label: '仅发送', labelEn: 'Transmit Only' },
  { value: 'receive-only', label: '仅接收', labelEn: 'Receive Only' }
]

const TLV_OPTIONS: Array<{
  key: keyof LldpTlvs
  label: string
  labelEn: string
}> = [
  { key: 'portDescription', label: '端口描述', labelEn: 'Port Description' },
  { key: 'systemName', label: '系统名称', labelEn: 'System Name' },
  { key: 'systemDescription', label: '系统描述', labelEn: 'System Description' },
  { key: 'systemCapabilities', label: '系统能力', labelEn: 'System Capabilities' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement | null): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (node) parent.children.push(node)
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setLeaf(parent, tag, value ? 'yes' : '')
}

function emptyAddress(): LldpAddress {
  return { entry: null, name: '', interfaceName: '', ipChoice: 'ipv4', address: '' }
}

function readAddress(entry: XmlElement): LldpAddress {
  const ipv6 = readText(entry, 'ipv6')
  const ipv4 = readText(entry, 'ipv4')
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    interfaceName: readText(entry, 'interface'),
    ipChoice:
      ipv6 || (!ipv4 && readText(childOf(entry, 'choice'), 'ipv6')) ? 'ipv6' : 'ipv4',
    address:
      ipv6 ||
      ipv4 ||
      readText(childOf(entry, 'choice'), 'ipv6') ||
      readText(childOf(entry, 'choice'), 'ipv4')
  }
}

function readRow(entry: XmlElement): LldpRow {
  const mode = readText(entry, 'mode')
  const tlvs = childOf(entry, 'option-tlvs')
  const mgmt = childOf(tlvs, 'management-address')
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    mode: (['transmit-receive', 'transmit-only', 'receive-only'].includes(mode)
      ? mode
      : 'transmit-receive') as LldpMode,
    snmpSyslog: readText(entry, 'snmp-syslog-notification') === 'yes',
    tlvs: {
      portDescription: readText(tlvs, 'port-description') === 'yes',
      systemName: readText(tlvs, 'system-name') === 'yes',
      systemDescription: readText(tlvs, 'system-description') === 'yes',
      systemCapabilities: readText(tlvs, 'system-capabilities') === 'yes'
    },
    mgmtEnabled: readText(mgmt, 'enabled') === 'yes',
    addresses: (childOf(mgmt, 'iplist')?.children ?? [])
      .filter((child) => child.tag === 'entry')
      .map(readAddress)
  }
}

function toEditor(row: LldpRow): LldpEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    mode: row.mode,
    snmpSyslog: row.snmpSyslog,
    tlvs: { ...row.tlvs },
    mgmtEnabled: row.mgmtEnabled,
    addresses: row.addresses.map((address) => ({
      ...address,
      entry: address.entry ? cloneElement(address.entry) : null
    })),
    entry: cloneElement(row.entry)
  }
}

function applyProfile(editor: LldpEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.originalName || name })
  entry.attributes.name = name
  setLeaf(entry, 'mode', editor.mode)
  setBool(entry, 'snmp-syslog-notification', editor.snmpSyslog)

  const existingTlvs = childOf(entry, 'option-tlvs')
  const tlvs = existingTlvs ? cloneElement(existingTlvs) : emptyElement('option-tlvs')
  setBool(tlvs, 'port-description', editor.tlvs.portDescription)
  setBool(tlvs, 'system-name', editor.tlvs.systemName)
  setBool(tlvs, 'system-description', editor.tlvs.systemDescription)
  setBool(tlvs, 'system-capabilities', editor.tlvs.systemCapabilities)

  const existingMgmt = childOf(tlvs, 'management-address')
  if (editor.mgmtEnabled || editor.addresses.length > 0) {
    const mgmt = existingMgmt ? cloneElement(existingMgmt) : emptyElement('management-address')
    setBool(mgmt, 'enabled', editor.mgmtEnabled)
    const existingList = childOf(mgmt, 'iplist')
    if (editor.addresses.length > 0) {
      const list = existingList ? cloneElement(existingList) : emptyElement('iplist')
      const nonEntries = list.children.filter((child) => child.tag !== 'entry')
      const nextEntries = editor.addresses.map((item) => {
        const itemName = item.name.trim()
        const base = item.entry
        const itemEntry = base ? cloneElement(base) : emptyElement('entry', { name: itemName })
        itemEntry.attributes.name = itemName
        setLeaf(itemEntry, 'interface', item.interfaceName.trim())
        itemEntry.children = itemEntry.children.filter(
          (child) => !['choice', 'ipv4', 'ipv6'].includes(child.tag)
        )
        if (item.address.trim()) {
          const ip = emptyElement(item.ipChoice)
          ip.text = item.address.trim()
          itemEntry.children.push(ip)
        }
        return itemEntry
      })
      list.children = [...nonEntries, ...nextEntries]
      replaceChild(mgmt, 'iplist', list)
    } else if (existingList) {
      const list = cloneElement(existingList)
      list.children = list.children.filter((child) => child.tag !== 'entry')
      replaceChild(mgmt, 'iplist', list.children.length > 0 ? list : null)
    }
    replaceChild(tlvs, 'management-address', mgmt)
  } else if (existingMgmt) {
    removeChild(tlvs, 'management-address')
  }
  replaceChild(entry, 'option-tlvs', tlvs)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,31}$/.test(value)
}

function validIp(value: string): boolean {
  return /^[0-9a-fA-F:.]+$/.test(value) && value.length <= 50
}

function validInterfaceName(value: string): boolean {
  return /^[A-Za-z0-9._/-]{1,31}$/.test(value)
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

export function LldpProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/lldp-profile`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'profiles' },
      { key: 'lldp-profile' }
    ],
    []
  )

  const [entries, setEntries] = useState<LldpRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<LldpEditor | null>(null)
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
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map(readRow)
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [
        row.name,
        row.mode,
        row.addresses.map((address) => `${address.interfaceName} ${address.address}`).join(' ')
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      mode: 'transmit-receive',
      snmpSyslog: false,
      tlvs: {
        portDescription: false,
        systemName: false,
        systemDescription: false,
        systemCapabilities: false
      },
      mgmtEnabled: false,
      addresses: [],
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: LldpRow): void => {
    setEditor(toEditor(row))
    setFormError('')
    setDirty(false)
  }

  const copyRow = (row: LldpRow): void => {
    if (offline) return
    const name = uniqueCopyName(
      row.name,
      entries.map((item) => item.name).filter(Boolean),
      MAX_NAME
    )
    setEditor({ ...toEditor(row), isNew: true, originalName: '', name })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<LldpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleTlv = (key: keyof LldpTlvs, value: boolean): void => {
    if (!editor) return
    updateEditor({ tlvs: { ...editor.tlvs, [key]: value } })
  }

  const updateAddress = (index: number, patch: Partial<LldpAddress>): void => {
    if (!editor) return
    updateEditor({
      addresses: editor.addresses.map((item, idx) =>
        idx === index ? { ...item, ...patch } : item
      )
    })
  }

  const addAddress = (): void => {
    if (!editor) return
    updateEditor({ addresses: [...editor.addresses, emptyAddress()] })
  }

  const removeAddress = (index: number): void => {
    if (!editor) return
    updateEditor({ addresses: editor.addresses.filter((_, idx) => idx !== index) })
  }

  const moveAddress = (index: number, delta: number): void => {
    if (!editor) return
    const target = index + delta
    if (target < 0 || target >= editor.addresses.length) return
    const next = [...editor.addresses]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ addresses: next })
  }

  const managementSummary = (row: LldpRow): string =>
    row.mgmtEnabled
      ? row.addresses.map((address) => `${address.interfaceName}:${address.address}`).join(', ') ||
        (isEnglish ? 'Enabled' : '已启用')
      : '—'

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this LLDP profile will be lost on close.'
          : '当前 LLDP 配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter an LLDP profile name.' : '请输入 LLDP 配置文件名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish ? 'An LLDP profile with this name already exists.' : '已存在同名 LLDP 配置文件。'
      )
      return
    }
    for (const [index, address] of editor.addresses.entries()) {
      if (!address.name.trim() || !validName(address.name.trim())) {
        setFormError(
          isEnglish
            ? `Management row ${index + 1}: name is required (up to 31 safe characters).`
            : `第 ${index + 1} 个管理地址：名称必填（最多 31 个安全字符）。`
        )
        return
      }
      if (!validInterfaceName(address.interfaceName.trim())) {
        setFormError(
          isEnglish
            ? `Management row ${index + 1}: enter a valid interface name.`
            : `第 ${index + 1} 个管理地址：请输入有效接口名称。`
        )
        return
      }
      if (!validIp(address.address.trim())) {
        setFormError(
          isEnglish
            ? `Management row ${index + 1}: enter a valid IPv4 or IPv6 address.`
            : `第 ${index + 1} 个管理地址：请输入有效 IPv4 或 IPv6 地址。`
        )
        return
      }
    }
    if (
      new Set(editor.addresses.map((address) => address.name.trim().toLowerCase())).size !==
      editor.addresses.length
    ) {
      setFormError(
        isEnglish ? 'Management address names must be unique.' : '管理地址名称必须唯一。'
      )
      return
    }
    if (editor.mgmtEnabled && editor.addresses.length === 0) {
      setFormError(
        isEnglish
          ? 'Add at least one management address when management address TLV is enabled.'
          : '启用管理地址 TLV 时至少添加一个管理地址。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${xpathName(editor.originalName)}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `LLDP profile “${name}” created (not yet committed).`
            : `已创建 LLDP 配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `LLDP profile “${name}” saved (not yet committed).`
            : `已保存 LLDP 配置文件“${name}”（尚未提交）。`,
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

  const removeRow = async (row: LldpRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete LLDP Profile' : '删除 LLDP 配置文件',
      message: isEnglish
        ? `Delete LLDP profile “${row.name}”?`
        : `确定删除 LLDP 配置文件“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${xpathName(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `LLDP profile “${row.name}” deleted (not yet committed).`
          : `已删除 LLDP 配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Mode',
      'SNMP Syslog Notification',
      'Port Description',
      'System Name',
      'System Description',
      'System Capabilities',
      'Management Address'
    ]
    const lines = rows.map((row) =>
      [
        row.name,
        row.mode,
        row.snmpSyslog ? 'yes' : 'no',
        row.tlvs.portDescription ? 'yes' : 'no',
        row.tlvs.systemName ? 'yes' : 'no',
        row.tlvs.systemDescription ? 'yes' : 'no',
        row.tlvs.systemCapabilities ? 'yes' : 'no',
        managementSummary(row)
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'lldp-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const yesNo = (value: boolean): string =>
    value ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page lldpp-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > LLDP Profile'
            : '网络 > 网络配置文件 > LLDP 配置文件'
        }
        title={isEnglish ? 'LLDP Profile' : 'LLDP 配置文件'}
        description={
          isEnglish
            ? 'Configure LLDP operating mode, optional TLVs and ordered management address TLVs for interfaces.'
            : '配置 LLDP 工作模式、可选 TLV 以及按顺序排列的管理地址 TLV。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：LLDP 配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load LLDP profiles: ' : 'LLDP 配置文件读取失败：'}
          {error}
          <button type="button" className="text-link lldpp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel lldpp-panel">
        <div className="panel-toolbar lldpp-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search LLDP profiles...' : '搜索 LLDP 配置文件...'
            }
          />
          <div className="toolbar-meta lldpp-toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
            ) : (
              <span>{isEnglish ? `${total} profile(s)` : `共 ${total} 个配置文件`}</span>
            )}
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add LLDP Profile' : '新建 LLDP 配置文件'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <RadioTower size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching LLDP profiles'
                  : '没有匹配的 LLDP 配置文件'
                : isEnglish
                  ? 'No LLDP profiles yet'
                  : '还没有 LLDP 配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create an LLDP profile with a mode, optional TLVs and management addresses.'
                  : '新建 LLDP 配置文件，设置模式、可选 TLV 与管理地址。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add LLDP Profile' : '新建 LLDP 配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table lldpp-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Mode' : '模式'}</th>
                    <th>{isEnglish ? 'SNMP Syslog Notification' : 'SNMP Syslog 通知'}</th>
                    <th>{isEnglish ? 'Port Description' : '端口描述'}</th>
                    <th>{isEnglish ? 'System Name' : '系统名称'}</th>
                    <th>{isEnglish ? 'System Description' : '系统描述'}</th>
                    <th>{isEnglish ? 'System Capabilities' : '系统能力'}</th>
                    <th>{isEnglish ? 'Management Address' : '管理地址'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>
                        <span className="lldpp-mode">{row.mode}</span>
                      </td>
                      <td>
                        <Badge tone={row.snmpSyslog ? 'green' : 'neutral'}>
                          {yesNo(row.snmpSyslog)}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={row.tlvs.portDescription ? 'green' : 'neutral'}>
                          {yesNo(row.tlvs.portDescription)}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={row.tlvs.systemName ? 'green' : 'neutral'}>
                          {yesNo(row.tlvs.systemName)}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={row.tlvs.systemDescription ? 'green' : 'neutral'}>
                          {yesNo(row.tlvs.systemDescription)}
                        </Badge>
                      </td>
                      <td>
                        <Badge tone={row.tlvs.systemCapabilities ? 'green' : 'neutral'}>
                          {yesNo(row.tlvs.systemCapabilities)}
                        </Badge>
                      </td>
                      <td>
                        <span className="lldpp-mgmt">{managementSummary(row)}</span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Copy ${row.name}` : `复制 ${row.name}`}
                            onClick={() => copyRow(row)}
                            disabled={offline || loading}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add LLDP Profile'
                : '新建 LLDP 配置文件'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 LLDP 配置文件“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={820}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="lldpp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save LLDP Profile' : '保存 LLDP 配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="lldpp-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}

            <section className="lldpp-section">
              <div className="lldpp-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters.'
                    : '支持字母、数字、点、下划线和短横线，最多 31 个字符。'
                }
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  maxLength={MAX_NAME}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={isEnglish ? 'for example LLDP-DEFAULT' : '例如 LLDP-DEFAULT'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Mode' : '模式'}>
                <SelectInput
                  value={editor.mode}
                  onChange={(event) =>
                    updateEditor({ mode: event.target.value as LldpMode })
                  }
                >
                  {MODE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {isEnglish ? `${option.labelEn} (${option.value})` : `${option.label}（${option.value}）`}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Checkbox
                checked={editor.snmpSyslog}
                label={isEnglish ? 'SNMP Syslog Notification' : 'SNMP Syslog 通知'}
                onChange={(event) => updateEditor({ snmpSyslog: event.target.checked })}
              />
            </section>

            <section className="lldpp-section">
              <div className="lldpp-section-head">
                <div>
                  <h3>{isEnglish ? 'Optional TLVs' : '可选 TLV'}</h3>
                  <p>
                    {isEnglish
                      ? 'Select the optional TLVs advertised by this LLDP profile.'
                      : '选择此 LLDP 配置文件通告的可选 TLV。'}
                  </p>
                </div>
              </div>
              <div className="lldpp-boolean-grid">
                {TLV_OPTIONS.map((option) => (
                  <Checkbox
                    key={option.key}
                    checked={editor.tlvs[option.key]}
                    label={isEnglish ? option.labelEn : option.label}
                    onChange={(event) => toggleTlv(option.key, event.target.checked)}
                  />
                ))}
              </div>
            </section>

            <section className="lldpp-section">
              <div className="lldpp-section-head">
                <div>
                  <h3>{isEnglish ? 'Management Address' : '管理地址'}</h3>
                  <p>
                    {isEnglish
                      ? 'Enable the management address TLV and order the advertised addresses.'
                      : '启用管理地址 TLV 并调整通告地址的顺序。'}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={addAddress}
                >
                  {isEnglish ? 'Add Address' : '添加地址'}
                </Button>
              </div>
              <Checkbox
                checked={editor.mgmtEnabled}
                label={isEnglish ? 'Enable Management Address' : '启用管理地址'}
                onChange={(event) => updateEditor({ mgmtEnabled: event.target.checked })}
              />
              <div className="table-wrap">
                <table className="data-table lldpp-address-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'Interface' : '接口'}</th>
                      <th>{isEnglish ? 'IP Type' : 'IP 类型'}</th>
                      <th>{isEnglish ? 'IP Address' : 'IP 地址'}</th>
                      <th className="lldpp-address-actions-col" />
                    </tr>
                  </thead>
                  <tbody>
                    {editor.addresses.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="lldpp-address-empty">
                          {isEnglish
                            ? 'No management addresses yet.'
                            : '暂未配置管理地址。'}
                        </td>
                      </tr>
                    ) : (
                      editor.addresses.map((address, index) => (
                        <tr key={index}>
                          <td>
                            <TextInput
                              value={address.name}
                              maxLength={MAX_NAME}
                              spellCheck={false}
                              aria-label={
                                isEnglish ? `Address name ${index + 1}` : `地址名称 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateAddress(index, { name: event.target.value })
                              }
                            />
                          </td>
                          <td>
                            <TextInput
                              value={address.interfaceName}
                              placeholder="ethernet1/1"
                              spellCheck={false}
                              aria-label={
                                isEnglish ? `Address interface ${index + 1}` : `地址接口 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateAddress(index, { interfaceName: event.target.value })
                              }
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={address.ipChoice}
                              aria-label={
                                isEnglish ? `Address type ${index + 1}` : `地址类型 ${index + 1}`
                              }
                              onChange={(event) =>
                                updateAddress(index, {
                                  ipChoice: event.target.value as 'ipv4' | 'ipv6'
                                })
                              }
                            >
                              <option value="ipv4">IPv4</option>
                              <option value="ipv6">IPv6</option>
                            </SelectInput>
                          </td>
                          <td>
                            <TextInput
                              value={address.address}
                              placeholder={
                                address.ipChoice === 'ipv6' ? '2001:db8::1' : '192.168.1.20'
                              }
                              spellCheck={false}
                              aria-label={
                                isEnglish ? `Address IP ${index + 1}` : `地址 IP ${index + 1}`
                              }
                              onChange={(event) =>
                                updateAddress(index, { address: event.target.value })
                              }
                            />
                          </td>
                          <td className="lldpp-address-actions-col">
                            <div className="lldpp-address-actions">
                              <IconButton
                                label={isEnglish ? 'Move Up' : '上移'}
                                onClick={() => moveAddress(index, -1)}
                                disabled={index === 0}
                              >
                                <ArrowUp size={14} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Move Down' : '下移'}
                                onClick={() => moveAddress(index, 1)}
                                disabled={index === editor.addresses.length - 1}
                              >
                                <ArrowDown size={14} />
                              </IconButton>
                              <IconButton
                                label={isEnglish ? 'Remove' : '移除'}
                                tone="danger"
                                onClick={() => removeAddress(index)}
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="lldpp-editor-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; unknown PAN-OS fields are preserved.'
                : '仅写入候选配置；未识别的 PAN-OS 字段会被保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
