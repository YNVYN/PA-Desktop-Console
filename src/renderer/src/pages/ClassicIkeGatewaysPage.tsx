import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CircleMinus,
  CirclePlus,
  FileDown,
  Power
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  applyEditor,
  defaultEditor,
  readEditor,
  validIdentifier,
  validIp,
  type IdType,
  type IkeGwEditor
} from './IkeGatewaysPage'
import {
  collectGpInterfaceNames,
  gpEntryNames
} from './gpShared'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type DialogTab = 'general' | 'advanced'
type VersionValue = IkeGwEditor['version']
type IkeData = Omit<IkeGwEditor, 'isNew' | 'originalName' | 'name' | 'entry'>

const VERSION_OPTIONS: Array<{ value: VersionValue; en: string; zh: string }> = [
  { value: 'ikev1', en: 'IKEv1 only mode', zh: '仅 IKEv1 模式' },
  { value: 'ikev2', en: 'IKEv2 only mode', zh: '仅 IKEv2 模式' },
  { value: 'ikev2-preferred', en: 'IKEv2 preferred mode', zh: 'IKEv2 优先模式' }
]
const EXCHANGE_OPTIONS: Array<{ value: IkeGwEditor['exchangeMode']; en: string; zh: string }> = [
  { value: 'auto', en: 'auto', zh: '自动' },
  { value: 'main', en: 'main', zh: 'Main' },
  { value: 'aggressive', en: 'aggressive', zh: 'Aggressive' }
]
const ID_OPTIONS: Array<{ value: IdType; en: string; zh: string; shortEn: string; shortZh: string }> = [
  { value: 'ipaddr', en: 'IP Address', zh: 'IP 地址', shortEn: 'IP', shortZh: 'IP' },
  { value: 'fqdn', en: 'FQDN', zh: 'FQDN', shortEn: 'FQDN', shortZh: 'FQDN' },
  { value: 'ufqdn', en: 'User FQDN', zh: '用户 FQDN', shortEn: 'User FQDN', shortZh: '用户 FQDN' }
]

function setDisabledXml(entry: XmlElement, disabled: boolean): XmlElement {
  const updated = cloneElement(entry)
  updated.children = updated.children.filter((child) => child.tag !== 'disabled')
  if (disabled) {
    const node = { tag: 'disabled', attributes: {}, children: [], text: 'yes' }
    updated.children.push(node)
  }
  return updated
}

function peerSummary(editor: Pick<IkeGwEditor, 'peerType' | 'peerFqdn' | 'peerIp'>, isEnglish: boolean): string {
  if (editor.peerType === 'dynamic') return isEnglish ? 'Dynamic' : '动态'
  return editor.peerType === 'fqdn' ? editor.peerFqdn : editor.peerIp
}

export function ClassicIkeGatewaysPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'ike' },
      { key: 'gateway' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/gateway`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [cryptoProfiles, setCryptoProfiles] = useState<string[]>(['default'])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<IkeGwEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<DialogTab>('general')
  const [pskConfirm, setPskConfirm] = useState('')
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, cryptoResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/ike/crypto-profiles/ike-crypto-profiles` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const cryptoSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'ike-crypto-profiles' }]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setCryptoProfiles([...new Set(['default', ...gpEntryNames(parseConfigResponse(cryptoResult.raw, cryptoSteps))])])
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
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    return sorted.map((entry) => {
      const name = entry.attributes.name ?? ''
      return { entry, name, data: readEditor(entry) }
    }).filter(({ name, data }) => {
      if (!needle) return true
      return [name, peerSummary(data, isEnglish), data.localInterface, data.localIp, data.cryptoProfile, data.comment].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, isEnglish, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0
  const allSelectedDisabled = hasSelection && selectedEntries.every((entry) => readEditor(entry).disabled)
  const allSelectedEnabled = hasSelection && selectedEntries.every((entry) => !readEditor(entry).disabled)

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      ...defaultEditor(),
      version: 'ikev1',
      natTraversal: false,
      dpdEnabled: true,
      dpdInterval: '5',
      dpdRetry: '5',
      entry: null
    })
    setDialogTab('general')
    setPskConfirm('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDialogTab('general')
    setPskConfirm('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<IkeGwEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this IKE gateway will be lost on close.' : '当前 IKE 网关的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const requiredMissing = (candidate: IkeGwEditor): boolean => {
    if (!candidate.name.trim() || !candidate.localInterface) return true
    if (candidate.peerType !== 'dynamic' && !(candidate.peerType === 'fqdn' ? candidate.peerFqdn.trim() : candidate.peerIp.trim())) return true
    if (candidate.authMode === 'psk' && !candidate.hasExistingPsk && (!candidate.psk || !pskConfirm)) return true
    if (candidate.authMode === 'certificate' && (!candidate.certLocal.trim() || !candidate.certProfile.trim())) return true
    return false
  }
  const okDisabled = !editor || saving || requiredMissing(editor)

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an IKE gateway name.' : '请输入 IKE 网关名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Gateway name must start with a letter and contain 1–63 letters, numbers, dots, underscores or hyphens.' : '网关名称需以字母开头，1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An IKE gateway with this name already exists.' : '已存在同名 IKE 网关。')
      return
    }
    if (!editor.localInterface) {
      setFormError(isEnglish ? 'Select the local interface for the IKE gateway.' : '请选择 IKE 网关的本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (editor.localIp.trim() && !/^[0-9a-fA-F.:/]+$/.test(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP Address must be a valid IP address.' : '本地 IP 地址必须为有效地址。')
      return
    }
    if (editor.peerType !== 'dynamic' && editor.peerType === 'ip' && !validIp(editor.peerIp.trim())) {
      setFormError(isEnglish ? 'Enter a valid IPv4 or IPv6 peer IP address.' : '请输入有效的 IPv4 或 IPv6 对端 IP 地址。')
      return
    }
    if (editor.peerType === 'fqdn' && !/^[A-Za-z0-9._-]+$/.test(editor.peerFqdn.trim())) {
      setFormError(isEnglish ? 'Enter a valid FQDN for the peer gateway.' : '请输入有效的对端网关 FQDN。')
      return
    }
    if (editor.usePeerId && !validIdentifier(editor.peerIdType, editor.peerIdValue.trim())) {
      setFormError(isEnglish ? 'Peer Identification does not match the selected type.' : '对端标识与所选类型不匹配，请检查格式。')
      return
    }
    if (editor.useLocalId && !validIdentifier(editor.localIdType, editor.localIdValue.trim())) {
      setFormError(isEnglish ? 'Local Identification does not match the selected type.' : '本地标识与所选类型不匹配，请检查格式。')
      return
    }
    if (editor.authMode === 'psk') {
      if (!editor.hasExistingPsk && !editor.psk) {
        setFormError(isEnglish ? 'Enter a pre-shared key.' : '请填写预共享密钥。')
        return
      }
      if (editor.psk && editor.psk !== pskConfirm) {
        setFormError(isEnglish ? 'Pre-shared Key and Confirm Pre-shared Key do not match.' : '预共享密钥与确认密钥不一致。')
        return
      }
      if (editor.psk.length > 255 || editor.psk.startsWith('$')) {
        setFormError(isEnglish ? 'Pre-shared key cannot start with "$" and must be at most 255 characters.' : '预共享密钥不能以 $ 开头，且最多 255 个字符。')
        return
      }
    } else if (!editor.certLocal.trim() || !editor.certProfile.trim()) {
      setFormError(isEnglish ? 'Enter both the local certificate and certificate profile for certificate authentication.' : '证书认证需同时填写本地证书和证书配置文件。')
      return
    }
    if (!editor.cryptoProfile.trim()) {
      setFormError(isEnglish ? 'Select an IKE crypto profile.' : '请选择 IKE 加密配置文件。')
      return
    }
    if (!/^\d+$/.test(editor.natKeepAlive.trim()) || Number(editor.natKeepAlive) < 10 || Number(editor.natKeepAlive) > 3600) {
      setFormError(isEnglish ? 'NAT keep-alive interval must be an integer between 10 and 3600 seconds.' : 'NAT 保活间隔必须是 10–3600 秒的整数。')
      return
    }
    if (editor.dpdEnabled) {
      if (!/^\d+$/.test(editor.dpdInterval.trim()) || Number(editor.dpdInterval) < 2 || Number(editor.dpdInterval) > 100) {
        setFormError(isEnglish ? 'DPD interval must be an integer between 2 and 100 seconds.' : 'DPD 间隔必须是 2–100 秒的整数。')
        return
      }
      if (editor.version !== 'ikev2' && (!/^\d+$/.test(editor.dpdRetry.trim()) || Number(editor.dpdRetry) < 2 || Number(editor.dpdRetry) > 100)) {
        setFormError(isEnglish ? 'DPD retry must be an integer between 2 and 100.' : 'DPD 重试次数必须是 2–100 的整数。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `IKE gateway “${name}” created (not yet committed).` : `已创建 IKE 网关“${name}”（尚未提交）。`
        : isEnglish ? `IKE gateway “${name}” saved (not yet committed).` : `已保存 IKE 网关“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || !hasSelection) return
    for (const entry of selectedEntries) {
      const name = entry.attributes.name ?? ''
      await unwrap(window.pa.executeRawApi({
        action: 'edit',
        xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
        element: serializeElement(setDisabledXml(entry, disabled))
      }))
    }
    notify(disabled
      ? isEnglish ? `${selectedEntries.length} IKE gateway(s) disabled (not yet committed).` : `已禁用 ${selectedEntries.length} 个 IKE 网关（尚未提交）。`
      : isEnglish ? `${selectedEntries.length} IKE gateway(s) enabled (not yet committed).` : `已启用 ${selectedEntries.length} 个 IKE 网关（尚未提交）。`, 'success')
    setSelectedKeys([])
    reload()
  }
  const enableSelected = async (): Promise<void> => {
    try { await toggleSelected(false) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to enable IKE gateways: ' : '启用 IKE 网关失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const disableSelected = async (): Promise<void> => {
    try { await toggleSelected(true) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to disable IKE gateways: ' : '禁用 IKE 网关失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete IKE Gateway' : '删除 IKE 网关',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete IKE gateway “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 IKE 网关“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected IKE gateways?` : `确定删除选中的 ${selectedEntries.length} 个 IKE 网关吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} IKE gateway(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 IKE 网关（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Peer Address', 'Local Interface', 'Local IP', 'Peer ID', 'Peer ID Type', 'Local ID', 'Local ID Type', 'Version', 'Mode', 'Passive Mode', 'NAT Traversal', 'Crypto Profile', 'DPD', 'Liveness', 'Comment']
    const yes = (value: boolean): string => (value ? 'Enabled' : 'Disabled')
    const lines = rows.map(({ name, data }) => [
      name, peerSummary(data, isEnglish), data.localInterface, data.localIp,
      data.usePeerId ? data.peerIdValue : '', data.usePeerId ? data.peerIdType : '',
      data.useLocalId ? data.localIdValue : '', data.useLocalId ? data.localIdType : '',
      data.version, data.version === 'ikev2' ? '' : data.exchangeMode, yes(data.passiveMode), yes(data.natTraversal),
      data.cryptoProfile, yes(data.dpdEnabled), data.version === 'ikev1' ? '' : yes(data.dpdEnabled), data.comment
    ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'ike-gateways.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const peerText = (data: IkeData): string => peerSummary(data, isEnglish)
  const versionLabel = (value: string): string => {
    const item = VERSION_OPTIONS.find((option) => option.value === value)
    return item ? (isEnglish ? item.en : item.zh) : value
  }
  const exchangeLabel = (value: string): string => {
    const item = EXCHANGE_OPTIONS.find((option) => option.value === value)
    return item ? (isEnglish ? item.en : item.zh) : value
  }
  const yesNo = (value: boolean): string => (value ? (isEnglish ? 'Enabled' : '启用') : (isEnglish ? 'Disabled' : '禁用'))
  const idTypeLabel = (value: string): string => {
    const item = ID_OPTIONS.find((option) => option.value === value)
    return item ? (isEnglish ? item.shortEn : item.shortZh) : value
  }
  const groups = [
    { columns: [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 102, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
      { key: 'peer', label: isEnglish ? 'PEER ADDRESS' : '对端地址', width: 102, render: ({ data }: (typeof rows)[number]) => peerText(data) }
    ] },
    { label: isEnglish ? 'Local Address' : '本地地址', columns: [
      { key: 'localInterface', label: isEnglish ? 'INTERFACE' : '接口', width: 102, render: ({ data }: (typeof rows)[number]) => data.localInterface || '—' },
      { key: 'localIp', label: 'IP', width: 102, render: ({ data }: (typeof rows)[number]) => data.localIp || '—' }
    ] },
    { label: isEnglish ? 'Peer ID' : '对端 ID', columns: [
      { key: 'peerId', label: 'ID', width: 102, render: ({ data }: (typeof rows)[number]) => data.usePeerId ? data.peerIdValue : '—' },
      { key: 'peerIdType', label: isEnglish ? 'TYPE' : '类型', width: 102, render: ({ data }: (typeof rows)[number]) => data.usePeerId ? idTypeLabel(data.peerIdType) : '—' }
    ] },
    { label: isEnglish ? 'Local ID' : '本地 ID', columns: [
      { key: 'localId', label: 'ID', width: 102, render: ({ data }: (typeof rows)[number]) => data.useLocalId ? data.localIdValue : '—' },
      { key: 'localIdType', label: isEnglish ? 'TYPE' : '类型', width: 102, render: ({ data }: (typeof rows)[number]) => data.useLocalId ? idTypeLabel(data.localIdType) : '—' }
    ] },
    { columns: [{ key: 'version', label: isEnglish ? 'VERSION' : '版本', width: 102, render: ({ data }: (typeof rows)[number]) => versionLabel(data.version) }] },
    { label: isEnglish ? 'IKE Advanced Options' : 'IKE 高级选项', columns: [
      { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 102, render: ({ data }: (typeof rows)[number]) => data.version === 'ikev2' ? '—' : exchangeLabel(data.exchangeMode) },
      { key: 'passive', label: isEnglish ? 'PASSIVE MODE' : '被动模式', width: 102, render: ({ data }: (typeof rows)[number]) => yesNo(data.passiveMode) },
      { key: 'nat', label: isEnglish ? 'NAT TRAVERSAL' : 'NAT 穿透', width: 102, render: ({ data }: (typeof rows)[number]) => yesNo(data.natTraversal) },
      { key: 'crypto', label: isEnglish ? 'CRYPTO PROFILE' : '加密配置文件', width: 102, render: ({ data }: (typeof rows)[number]) => data.cryptoProfile },
      { key: 'dpd', label: 'DPD', width: 102, render: ({ data }: (typeof rows)[number]) => yesNo(data.dpdEnabled) },
      { key: 'liveness', label: isEnglish ? 'LIVENESS' : '存活检测', width: 102, render: ({ data }: (typeof rows)[number]) => data.version === 'ikev1' ? '—' : yesNo(data.dpdEnabled) }
    ] },
    { columns: [{ key: 'comment', label: isEnglish ? 'COMMENT' : '备注', width: 102, render: ({ data }: (typeof rows)[number]) => data.comment }] }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <Power size={14} />, onClick: () => void enableSelected(), disabled: offline || !hasSelection || allSelectedEnabled },
    { key: 'disable', label: isEnglish ? 'Disable' : '禁用', icon: <Ban size={14} />, onClick: () => void disableSelected(), disabled: offline || !hasSelection || allSelectedDisabled },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const interfaceOptions = useMemo(() => [...new Set([editor?.localInterface, ...interfaces].filter((value): value is string => Boolean(value)))], [editor?.localInterface, interfaces])
  const cryptoOptions = useMemo(() => [...new Set([editor?.cryptoProfile, ...cryptoProfiles].filter((value): value is string => Boolean(value)))], [editor?.cryptoProfile, cryptoProfiles])
  const isVersionV2 = editor?.version === 'ikev2'
  const versionOptions = isEnglish ? VERSION_OPTIONS.map((item) => ({ value: item.value, label: item.en })) : VERSION_OPTIONS.map((item) => ({ value: item.value, label: item.zh }))

  const generalTab = editor ? (
    <div className="cwui-form">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-ikegw-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Version' : '版本'}>
        <select id="cw-ikegw-version" className="cwui-select" value={editor.version} onChange={(event) => updateEditor({ version: event.target.value as VersionValue })}>
          {versionOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Address Type' : '地址类型'}>
        <div className="cwui-radio-row">
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-af" checked={!editor.ipv6} onChange={() => updateEditor({ ipv6: false })} />IPv4</label>
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-af" checked={editor.ipv6} onChange={() => updateEditor({ ipv6: true })} />IPv6</label>
        </div>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
        <select id="cw-ikegw-interface" className={`cwui-select ${!editor.localInterface ? 'is-invalid' : ''}`} value={editor.localInterface} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
          <option value="" />
          {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Local IP Address' : '本地 IP 地址'}>
        <select id="cw-ikegw-local-ip" className="cwui-select" value={editor.localIp} onChange={(event) => updateEditor({ localIp: event.target.value })}>
          <option value="">{isEnglish ? 'None' : '无'}</option>
          {editor.localIp ? <option value={editor.localIp}>{editor.localIp}</option> : null}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Peer IP Address Type' : '对端 IP 地址类型'}>
        <div className="cwui-radio-row">
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-peertype" checked={editor.peerType === 'ip'} onChange={() => updateEditor({ peerType: 'ip' })} />{isEnglish ? 'IP' : 'IP'}</label>
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-peertype" checked={editor.peerType === 'fqdn'} onChange={() => updateEditor({ peerType: 'fqdn' })} />FQDN</label>
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-peertype" checked={editor.peerType === 'dynamic'} onChange={() => updateEditor({ peerType: 'dynamic' })} />{isEnglish ? 'Dynamic' : '动态'}</label>
        </div>
      </CwFormRow>
      {editor.peerType !== 'dynamic' ? (
        <CwFormRow label={editor.peerType === 'fqdn' ? 'FQDN' : isEnglish ? 'Peer Address' : '对端地址'}>
          <input id="cw-ikegw-peer" className={`cwui-input ${!(editor.peerType === 'fqdn' ? editor.peerFqdn : editor.peerIp).trim() ? 'is-invalid' : ''}`} value={editor.peerType === 'fqdn' ? editor.peerFqdn : editor.peerIp} spellCheck={false} placeholder={editor.peerType === 'fqdn' ? 'peer.example.com' : '203.0.113.10'} onChange={(event) => updateEditor(editor.peerType === 'fqdn' ? { peerFqdn: event.target.value } : { peerIp: event.target.value })} />
        </CwFormRow>
      ) : null}
      <CwFormRow label={isEnglish ? 'Authentication' : '认证'}>
        <div className="cwui-radio-row">
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-auth" checked={editor.authMode === 'psk'} onChange={() => updateEditor({ authMode: 'psk' })} />{isEnglish ? 'Pre-Shared Key' : '预共享密钥'}</label>
          <label className="cwui-radio"><input type="radio" name="cw-ikegw-auth" checked={editor.authMode === 'certificate'} onChange={() => updateEditor({ authMode: 'certificate' })} />{isEnglish ? 'Certificate' : '证书'}</label>
        </div>
      </CwFormRow>
      {editor.authMode === 'psk' ? (
        <>
          <CwFormRow label={isEnglish ? 'Pre-shared Key' : '预共享密钥'}>
            <input id="cw-ikegw-psk" type="password" autoComplete="new-password" className={`cwui-input ${!editor.hasExistingPsk && !editor.psk ? 'is-invalid' : ''}`} value={editor.psk} placeholder={editor.hasExistingPsk ? (isEnglish ? 'Leave blank to keep the existing key' : '留空保留现有密钥') : ''} onChange={(event) => updateEditor({ psk: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Confirm Pre-shared Key' : '确认预共享密钥'}>
            <input id="cw-ikegw-psk-confirm" type="password" autoComplete="new-password" className={`cwui-input ${!editor.hasExistingPsk && !pskConfirm ? 'is-invalid' : ''}`} value={pskConfirm} onChange={(event) => { setPskConfirm(event.target.value); setDirty(true); setFormError('') }} />
          </CwFormRow>
        </>
      ) : (
        <>
          <CwFormRow label={isEnglish ? 'Certificate' : '证书'}>
            <input id="cw-ikegw-cert-local" className={`cwui-input ${!editor.certLocal.trim() ? 'is-invalid' : ''}`} value={editor.certLocal} spellCheck={false} placeholder={isEnglish ? 'Local certificate name' : '本地证书名称'} onChange={(event) => updateEditor({ certLocal: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
            <input id="cw-ikegw-cert-profile" className={`cwui-input ${!editor.certProfile.trim() ? 'is-invalid' : ''}`} value={editor.certProfile} spellCheck={false} placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
          </CwFormRow>
        </>
      )}
      <CwFormRow label={isEnglish ? 'Local Identification' : '本地标识'}>
        <div className="cwui-combo-pair">
          <select
            id="cw-ikegw-local-id-type"
            className="cwui-select cwui-ident-type"
            value={editor.useLocalId ? editor.localIdType : 'none'}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'none') updateEditor({ useLocalId: false })
              else updateEditor({ useLocalId: true, localIdType: value as IdType })
            }}
          >
            <option value="none">{isEnglish ? 'None' : '无'}</option>
            {ID_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
          </select>
          <input id="cw-ikegw-local-id" className="cwui-input" value={editor.localIdValue} disabled={!editor.useLocalId} spellCheck={false} onChange={(event) => updateEditor({ localIdValue: event.target.value })} />
        </div>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Peer Identification' : '对端标识'}>
        <div className="cwui-combo-pair">
          <select
            id="cw-ikegw-peer-id-type"
            className="cwui-select cwui-ident-type"
            value={editor.usePeerId ? editor.peerIdType : 'none'}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'none') updateEditor({ usePeerId: false })
              else updateEditor({ usePeerId: true, peerIdType: value as IdType })
            }}
          >
            <option value="none">{isEnglish ? 'None' : '无'}</option>
            {ID_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
          </select>
          <input id="cw-ikegw-peer-id" className="cwui-input" value={editor.peerIdValue} disabled={!editor.usePeerId} spellCheck={false} onChange={(event) => updateEditor({ peerIdValue: event.target.value })} />
        </div>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Comment' : '备注'}>
        <input className="cwui-input" value={editor.comment} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ comment: event.target.value })} />
      </CwFormRow>
    </div>
  ) : null

  const advancedTab = editor ? (
    <div className="cwui-form">
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Common Options' : '通用选项'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.passiveMode} onChange={(event) => updateEditor({ passiveMode: event.target.checked })} /><span>{isEnglish ? 'Enable Passive Mode' : '启用被动模式'}</span></label>
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.natTraversal} onChange={(event) => updateEditor({ natTraversal: event.target.checked })} /><span>{isEnglish ? 'Enable NAT Traversal' : '启用 NAT 穿透'}</span></label>
        </CwFormRow>
      </fieldset>
      <div className="cwui-version-section">{isVersionV2 ? 'IKEv2' : 'IKEv1'}</div>
      {!isVersionV2 ? (
        <>
          <CwFormRow label={isEnglish ? 'Exchange Mode' : '交换模式'}>
            <select className="cwui-select cwui-input-narrow" value={editor.exchangeMode} onChange={(event) => updateEditor({ exchangeMode: event.target.value as IkeGwEditor['exchangeMode'] })}>
              {EXCHANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IKE Crypto Profile' : 'IKE 加密配置文件'}>
            <select className="cwui-select" value={editor.cryptoProfile} onChange={(event) => updateEditor({ cryptoProfile: event.target.value })}>
              {cryptoOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label="">
            <label className="cwui-check"><input type="checkbox" checked={editor.fragmentation} onChange={(event) => updateEditor({ fragmentation: event.target.checked })} /><span>{isEnglish ? 'Enable Fragmentation' : '启用分片'}</span></label>
          </CwFormRow>
        </>
      ) : (
        <CwFormRow label={isEnglish ? 'IKE Crypto Profile' : 'IKE 加密配置文件'}>
          <select className="cwui-select" value={editor.cryptoProfile} onChange={(event) => updateEditor({ cryptoProfile: event.target.value })}>
            {cryptoOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
      )}
      <fieldset className="cwui-fieldset">
        <legend>
          <label className="cwui-check"><input type="checkbox" checked={editor.dpdEnabled} onChange={(event) => updateEditor({ dpdEnabled: event.target.checked })} /><span>{isEnglish ? 'Dead Peer Detection' : '死对端检测'}</span></label>
        </legend>
        <CwFormRow label={isEnglish ? 'Interval' : '间隔'}>
          <input className="cwui-input" value={editor.dpdInterval} disabled={!editor.dpdEnabled} inputMode="numeric" aria-label={isEnglish ? 'DPD interval' : 'DPD 间隔'} onChange={(event) => updateEditor({ dpdInterval: event.target.value.replace(/[^\d]/g, '') })} />
        </CwFormRow>
        {!isVersionV2 ? (
          <CwFormRow label={isEnglish ? 'Retry' : '重试'}>
            <input className="cwui-input" value={editor.dpdRetry} disabled={!editor.dpdEnabled} inputMode="numeric" aria-label={isEnglish ? 'DPD retry' : 'DPD 重试'} onChange={(event) => updateEditor({ dpdRetry: event.target.value.replace(/[^\d]/g, '') })} />
          </CwFormRow>
        ) : null}
      </fieldset>
    </div>
  ) : null

  return (
    <div className="cwui-page cwui-ikegw-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：IKE 网关编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load IKE gateways: ' : 'IKE 网关读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={groups}
        rows={rows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'IKE Gateway' : 'IKE 网关'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={600}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'general'} className={`cwui-dialog-tab ${dialogTab === 'general' ? 'is-active' : ''}`} onClick={() => setDialogTab('general')}>{isEnglish ? 'General' : '常规'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'advanced'} className={`cwui-dialog-tab ${dialogTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setDialogTab('advanced')}>{isEnglish ? 'Advanced Options' : '高级选项'}</button>
          </div>
          {dialogTab === 'general' ? generalTab : advancedTab}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
