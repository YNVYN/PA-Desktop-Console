import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleMinus,
  CirclePlus,
  CircleSlash,
  Copy,
  FileDown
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
import { COMMON_APPLICATIONS, COMMON_SERVICES } from '../lib/constants'
import {
  applyRule as applySdwanRule,
  readRule as readSdwanRule,
  toEditor as toSdwanEditor,
  type SdwanRuleEditor,
  type SdwanRuleRow
} from './SdwanPolicyPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicPolicyDetail2.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'application' | 'path'

interface Options {
  zone: string[]
  address: string[]
  application: string[]
  service: string[]
  tag: string[]
  pathQuality: string[]
  trafficDistribution: string[]
  saasQuality: string[]
  errorCorrection: string[]
}

const EMPTY_OPTIONS: Options = {
  zone: ['any'],
  address: ['any'],
  application: ['any'],
  service: ['any'],
  tag: [],
  pathQuality: [],
  trafficDistribution: [],
  saasQuality: [],
  errorCorrection: []
}

const EMPTY_EDITOR: SdwanRuleEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  from: ['any'],
  source: ['any'],
  sourceUser: ['any'],
  to: ['any'],
  destination: ['any'],
  application: ['any'],
  service: ['any'],
  pathQualityProfile: '',
  saasQualityProfile: '',
  errorCorrectionProfile: '',
  trafficDistributionProfile: '',
  disabled: false,
  negateSource: false,
  negateDestination: false
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function entryNames(tree: XmlElement | null): string[] {
  return (tree?.children ?? [])
    .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
    .map((child) => child.attributes.name ?? '')
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function SdwanAuditArchiveLink({ isEnglish, ruleName, auditComment }: { isEnglish: boolean; ruleName: string; auditComment: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const title = isEnglish ? `Audit Comment Archive for ${ruleName.trim() || 'New Rule'}` : `${ruleName.trim() || '新规则'}的审核备注存档`
  return (
    <>
      <button type="button" className="cwui-link" id="cw-sdwan-audit-comment-archive" onClick={() => setOpen(true)}>
        {isEnglish ? 'Audit Comment Archive' : '审核备注存档'}
      </button>
      {open ? (
        <CwDialog title={title} width={620} isEnglish={isEnglish} onCancel={() => setOpen(false)} onConfirm={() => setOpen(false)} footer={<button type="button" className="cwui-btn" onClick={() => setOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}>
          <div className="cwui-form">
            <div className="cwui-form-note">
              {isEnglish ? 'The audit comment archive is built from the device audit log. Historical archive entries are not loaded by this client; use the original Web UI to view the complete archive.' : '审核备注存档来自设备审核日志；当前客户端暂未加载历史归档，请在原版 Web UI 中查看完整存档。'}
            </div>
            <CwFormRow label={isEnglish ? 'Current Audit Comment' : '当前审核备注'}><div>{auditComment.trim() || '—'}</div></CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}

export function ClassicSdwanPolicyPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<SdwanRuleRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SdwanRuleEditor | null>(null)
  const [auditComment, setAuditComment] = useState('')
  const [dialogTab, setDialogTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/sdwan/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'sdwan' },
      { key: 'rules' }
    ],
    [vsysName]
  )
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const vsysLeaf = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: leaf }
        ]
        const profileSteps = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'profiles' },
          { key: leaf }
        ]
        const safeTree = async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return null
            return parseConfigResponse(response.data.raw, pathSteps)
          } catch {
            return null
          }
        }
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [result, zoneTree, addressTree, addressGroupTree, appTree, appGroupTree, serviceTree, serviceGroupTree, tagTree, pathTree, distTree, saasTree, errorTree] =
          await Promise.all([
            unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
            safeTree(`${base}/zone`, vsysLeaf('zone')),
            safeTree(`${base}/address`, vsysLeaf('address')),
            safeTree(`${base}/address-group`, vsysLeaf('address-group')),
            safeTree(`${base}/application`, vsysLeaf('application')),
            safeTree(`${base}/application-group`, vsysLeaf('application-group')),
            safeTree(`${base}/service`, vsysLeaf('service')),
            safeTree(`${base}/service-group`, vsysLeaf('service-group')),
            safeTree(`${base}/tag`, vsysLeaf('tag')),
            safeTree(`${base}/profiles/sdwan-path-quality`, profileSteps('sdwan-path-quality')),
            safeTree(`${base}/profiles/sdwan-traffic-distribution`, profileSteps('sdwan-traffic-distribution')),
            safeTree(`${base}/profiles/sdwan-saas-quality`, profileSteps('sdwan-saas-quality')),
            safeTree(`${base}/profiles/sdwan-error-correction`, profileSteps('sdwan-error-correction'))
          ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readSdwanRule(entry, index + 1))
        )
        const layer3Zones = (zoneTree?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .filter((zone) => {
            const network = childOf(zone, 'network')
            return Boolean(network && childOf(network, 'layer3'))
          })
          .map((zone) => zone.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...layer3Zones]),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          application: uniqSorted(['any', ...COMMON_APPLICATIONS, ...entryNames(appTree), ...entryNames(appGroupTree)]),
          service: uniqSorted(['any', ...COMMON_SERVICES, ...entryNames(serviceTree), ...entryNames(serviceGroupTree)]),
          tag: uniqSorted(entryNames(tagTree)),
          pathQuality: uniqSorted(entryNames(pathTree)),
          trafficDistribution: uniqSorted(entryNames(distTree)),
          saasQuality: uniqSorted(entryNames(saasTree)),
          errorCorrection: uniqSorted(entryNames(errorTree))
        })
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
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) =>
      [
        row.name,
        row.description,
        row.groupTag,
        row.entry.attributes['audit-comment'] ?? '',
        row.tags.join(' '),
        row.from.join(' '),
        row.source.join(' '),
        row.sourceUser.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.application.join(' '),
        row.service.join(' '),
        row.pathQualityProfile,
        row.saasQualityProfile,
        row.errorCorrectionProfile,
        row.trafficDistributionProfile
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({
      ...EMPTY_EDITOR,
      tags: [],
      from: ['any'],
      source: ['any'],
      sourceUser: ['any'],
      to: ['any'],
      destination: ['any'],
      application: ['any'],
      service: ['any']
    })
    setAuditComment('')
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SdwanRuleRow): void => {
    setEditor(toSdwanEditor(row))
    setAuditComment(row.entry.attributes['audit-comment'] ?? '')
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }

  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    setEditor({
      ...toSdwanEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 63),
      entry: null
    })
    setAuditComment(row.entry.attributes['audit-comment'] ?? '')
    setDialogTab('general')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<SdwanRuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateAuditComment = (value: string): void => {
    setAuditComment(value)
    setDirty(true)
    setFormError('')
  }

  const chooseSaas = (value: string): void => {
    updateEditor({ saasQualityProfile: value, ...(value ? { errorCorrectionProfile: '' } : {}) })
  }

  const chooseErrorCorrection = (value: string): void => {
    updateEditor({ errorCorrectionProfile: value, ...(value ? { saasQualityProfile: '' } : {}) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this SD-WAN policy will be lost on close.'
          : '当前 SD-WAN 策略的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const okDisabled = !editor || saving || !editor.name.trim()

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an SD-WAN policy name.' : '请输入 SD-WAN 策略名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An SD-WAN policy with this name already exists.' : '已存在同名 SD-WAN 策略。')
      return
    }
    if (
      editor.from.length === 0 ||
      editor.to.length === 0 ||
      editor.source.length === 0 ||
      editor.destination.length === 0 ||
      editor.application.length === 0 ||
      editor.service.length === 0
    ) {
      setFormError(
        isEnglish
          ? 'Source/Destination, Application and Service need at least one value.'
          : '源/目的、应用和服务至少需要一个值。'
      )
      return
    }
    if (!editor.pathQualityProfile.trim()) {
      setFormError(isEnglish ? 'Select a path quality profile.' : '请选择路径质量配置文件。')
      return
    }
    if (!editor.trafficDistributionProfile.trim()) {
      setFormError(isEnglish ? 'Select a traffic distribution profile.' : '请选择流量分发配置文件。')
      return
    }
    if (editor.groupTag.trim().length > 127) {
      setFormError(isEnglish ? 'Group tag must be 127 characters or fewer.' : '组标签最多 127 个字符。')
      return
    }
    if (auditComment.length > 256) {
      setFormError(isEnglish ? 'Audit comment must be 256 characters or fewer.' : '审核备注最多 256 个字符。')
      return
    }
    if (editor.saasQualityProfile.trim() && editor.errorCorrectionProfile.trim()) {
      setFormError(
        isEnglish
          ? 'SaaS quality profile and error correction profile cannot both be selected.'
          : 'SaaS 质量配置文件与纠错配置文件不能同时选择。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySdwanRule(editor)
      if (auditComment.trim()) entry.attributes['audit-comment'] = auditComment.trim()
      else delete entry.attributes['audit-comment']
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `SD-WAN policy “${name}” created (not yet committed).`
            : `已创建 SD-WAN 策略“${name}”（尚未提交）。`
          : isEnglish
            ? `SD-WAN policy “${name}” saved (not yet committed).`
            : `已保存 SD-WAN 策略“${name}”（尚未提交）。`,
        'success'
      )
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
    if (offline || selectedRows.length === 0) return
    try {
      for (const row of selectedRows) {
        const entry = cloneElement(row.entry)
        entry.children = entry.children.filter((child) => child.tag !== 'disabled')
        const flag = emptyElement('disabled')
        if (disabled) flag.text = 'yes'
        entry.children.push(flag)
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            element: serializeElement(entry)
          })
        )
      }
      notify(
        disabled
          ? isEnglish
            ? `${selectedRows.length} SD-WAN polic${selectedRows.length === 1 ? 'y' : 'ies'} disabled (not yet committed).`
            : `已停用 ${selectedRows.length} 条 SD-WAN 策略（尚未提交）。`
          : isEnglish
            ? `${selectedRows.length} SD-WAN polic${selectedRows.length === 1 ? 'y' : 'ies'} enabled (not yet committed).`
            : `已启用 ${selectedRows.length} 条 SD-WAN 策略（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveSelected = async (direction: 'up' | 'down'): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const row = selectedRows[0]
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          where: direction === 'up' ? 'before' : 'after',
          dst: target.name
        })
      )
      notify(
        direction === 'up'
          ? isEnglish
            ? `Moved SD-WAN policy “${row.name}” up.`
            : `已将 SD-WAN 策略“${row.name}”上移。`
          : isEnglish
            ? `Moved SD-WAN policy “${row.name}” down.`
            : `已将 SD-WAN 策略“${row.name}”下移。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SD-WAN Policy' : '删除 SD-WAN 策略',
      message:
        selectedRows.length === 1
          ? isEnglish
            ? `Delete SD-WAN policy “${selectedRows[0].name}”?`
            : `确定删除 SD-WAN 策略“${selectedRows[0].name}”吗？`
          : isEnglish
            ? `Delete ${selectedRows.length} selected SD-WAN policies?`
            : `确定删除选中的 ${selectedRows.length} 条 SD-WAN 策略吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? `${selectedRows.length} SD-WAN polic${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).`
          : `已删除 ${selectedRows.length} 条 SD-WAN 策略（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Tags', 'Source Zone', 'Source Address', 'Source User', 'Destination Zone', 'Destination Address', 'Application', 'Service', 'Path Quality', 'SaaS Quality', 'Error Correction', 'Traffic Distribution']
    const lines = rows.map((row) =>
      [row.name, row.tags.join('; '), row.from.join('; '), row.source.join('; '), row.sourceUser.join('; '), row.to.join('; '), row.destination.join('; '), row.application.join('; '), row.service.join('; '), row.pathQualityProfile, row.saasQualityProfile, row.errorCorrectionProfile, row.trafficDistributionProfile]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'sdwan-policies.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'index', label: '#', width: 40, render: (row: SdwanRuleRow) => String(row.index) },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: SdwanRuleRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 100, render: (row: SdwanRuleRow) => row.tags.join(', ') || '—' },
    { key: 'status', label: isEnglish ? 'STATUS' : '状态', width: 80, render: (row: SdwanRuleRow) => row.disabled ? (isEnglish ? 'disabled' : '已停用') : (isEnglish ? 'enabled' : '已启用') },
    { key: 'sourceZone', label: isEnglish ? 'SOURCE ZONE' : '源区域', width: 110, render: (row: SdwanRuleRow) => row.from.join(', ') },
    { key: 'sourceAddress', label: isEnglish ? 'SOURCE ADDRESS' : '源地址', width: 130, render: (row: SdwanRuleRow) => row.source.join(', ') },
    { key: 'sourceUser', label: isEnglish ? 'SOURCE USER' : '源用户', width: 100, render: (row: SdwanRuleRow) => row.sourceUser.join(', ') },
    { key: 'destinationZone', label: isEnglish ? 'DESTINATION ZONE' : '目的区域', width: 110, render: (row: SdwanRuleRow) => row.to.join(', ') },
    { key: 'destinationAddress', label: isEnglish ? 'DESTINATION ADDRESS' : '目的地址', width: 130, render: (row: SdwanRuleRow) => row.destination.join(', ') },
    { key: 'application', label: isEnglish ? 'APPLICATION' : '应用', width: 120, render: (row: SdwanRuleRow) => row.application.join(', ') },
    { key: 'service', label: isEnglish ? 'SERVICE' : '服务', width: 110, render: (row: SdwanRuleRow) => row.service.join(', ') },
    { key: 'pathQuality', label: isEnglish ? 'PATH QUALITY' : '路径质量', width: 140, render: (row: SdwanRuleRow) => row.pathQualityProfile || '—' },
    { key: 'saasError', label: isEnglish ? 'SAAS / ERROR' : 'SaaS / 纠错', width: 150, render: (row: SdwanRuleRow) => row.saasQualityProfile || row.errorCorrectionProfile || '—' },
    { key: 'trafficDistribution', label: isEnglish ? 'TRAFFIC DISTRIBUTION' : '流量分发', width: 150, render: (row: SdwanRuleRow) => row.trafficDistributionProfile || '—' }
  ]
  const groups = [
    { columns: columns.slice(0, 4) },
    { label: isEnglish ? 'Source' : '源', columns: columns.slice(4, 7) },
    { label: isEnglish ? 'Destination' : '目的', columns: columns.slice(7, 9) },
    { label: isEnglish ? 'Application & Service' : '应用与服务', columns: columns.slice(9, 13) },
    { label: isEnglish ? 'Path Selection' : '路径选择', columns: columns.slice(13) }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <CircleCheck size={14} />, onClick: () => void toggleSelected(false), disabled: offline || !hasSelection },
    { key: 'disable', label: isEnglish ? 'Disable' : '停用', icon: <CircleSlash size={14} />, onClick: () => void toggleSelected(true), disabled: offline || !hasSelection },
    { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => void moveSelected('up'), disabled: offline || selectedRows.length !== 1 },
    { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => void moveSelected('down'), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'application', label: isEnglish ? 'Application & Service' : '应用与服务' },
    { key: 'path', label: isEnglish ? 'Path Selection' : '路径选择' }
  ]

  const selectOptions = (items: string[], current: string): string[] => {
    const merged = [...new Set([...(current ? [current] : []), ...items])]
    return merged
  }

  return (
    <div className="cwui-page cwui-sdwan-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SD-WAN 策略编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load SD-WAN policies: ' : 'SD-WAN 策略读取失败：'}
          {error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'SD-WAN Rule' : 'SD-WAN 策略'}
          isEnglish={isEnglish}
          className="cwui-policy-detail"
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={740}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={dialogTab === tab.key}
                className={`cwui-dialog-tab ${dialogTab === tab.key ? 'is-active' : ''}`}
                onClick={() => setDialogTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                <input id="cw-sdwan-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Description' : '说明'}>
                <textarea id="cw-sdwan-description" className="cwui-input cwui-textarea cwui-policy-description" value={editor.description} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Tags' : '标记'}>
                <CwTagSelect value={editor.tags} onChange={(tags) => updateEditor({ tags })} options={options.tag} isEnglish={isEnglish} inputId="cw-sdwan-tags-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Group Rules By Tag' : '按标记对规则分组'}>
                <select id="cw-sdwan-group-tag" className="cwui-select" value={editor.groupTag} onChange={(event) => updateEditor({ groupTag: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(editor.groupTag ? [editor.groupTag] : []), ...options.tag])].map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Audit Comment' : '审核备注'}>
                <textarea id="cw-sdwan-audit-comment" className="cwui-input cwui-textarea cwui-policy-audit-comment" value={auditComment} maxLength={256} spellCheck={false} onChange={(event) => updateAuditComment(event.target.value)} />
              </CwFormRow>
              <CwFormRow label=""><SdwanAuditArchiveLink isEnglish={isEnglish} ruleName={editor.name} auditComment={auditComment} /></CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'source' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Source Zone' : '源区域'}>
                <CwTagInput value={editor.from} onChange={(from) => updateEditor({ from })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-sdwan-source-zone-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}>
                <CwTagInput value={editor.source} onChange={(source) => updateEditor({ source })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-sdwan-source-address-input" />
              </CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check">
                  <input id="cw-sdwan-negate-source" type="checkbox" checked={editor.negateSource} onChange={(event) => updateEditor({ negateSource: event.target.checked })} />
                  <span>{isEnglish ? 'Negate Source Address' : '源地址取反'}</span>
                </label>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Source User' : '源用户'}>
                <CwTagInput value={editor.sourceUser} onChange={(sourceUser) => updateEditor({ sourceUser })} suggestions={['any']} isEnglish={isEnglish} inputId="cw-sdwan-source-user-input" />
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'destination' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Destination Zone' : '目的区域'}>
                <CwTagInput value={editor.to} onChange={(to) => updateEditor({ to })} suggestions={options.zone} isEnglish={isEnglish} inputId="cw-sdwan-destination-zone-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Destination Address' : '目的地址'}>
                <CwTagInput value={editor.destination} onChange={(destination) => updateEditor({ destination })} suggestions={options.address} isEnglish={isEnglish} inputId="cw-sdwan-destination-address-input" />
              </CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check">
                  <input id="cw-sdwan-negate-destination" type="checkbox" checked={editor.negateDestination} onChange={(event) => updateEditor({ negateDestination: event.target.checked })} />
                  <span>{isEnglish ? 'Negate Destination Address' : '目的地址取反'}</span>
                </label>
              </CwFormRow>
            </div>
          ) : null}
          {dialogTab === 'application' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Application' : '应用'}>
                <CwTagInput value={editor.application} onChange={(application) => updateEditor({ application })} suggestions={options.application} isEnglish={isEnglish} inputId="cw-sdwan-application-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Service' : '服务'}>
                <CwTagInput value={editor.service} onChange={(service) => updateEditor({ service })} suggestions={options.service} isEnglish={isEnglish} inputId="cw-sdwan-service-input" />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Path Quality Profile' : '路径质量配置文件'}>
                <select id="cw-sdwan-path-quality" className="cwui-select" value={editor.pathQualityProfile} onChange={(event) => updateEditor({ pathQualityProfile: event.target.value })}>
                  <option value="" />
                  {selectOptions(options.pathQuality, editor.pathQualityProfile).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              {options.pathQuality.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No path quality profiles exist yet.' : '尚无路径质量配置文件。'}</div> : null}
              <CwFormRow label={isEnglish ? 'SaaS Quality Profile' : 'SaaS 质量配置文件'}>
                <select id="cw-sdwan-saas-quality" className="cwui-select" value={editor.saasQualityProfile} onChange={(event) => chooseSaas(event.target.value)}>
                  <option value="" />
                  {selectOptions(options.saasQuality, editor.saasQualityProfile).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              {options.saasQuality.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No SaaS quality profiles exist yet.' : '尚无 SaaS 质量配置文件。'}</div> : null}
              <CwFormRow label={isEnglish ? 'Error Correction Profile' : '纠错配置文件'}>
                <select id="cw-sdwan-error-correction" className="cwui-select" value={editor.errorCorrectionProfile} onChange={(event) => chooseErrorCorrection(event.target.value)}>
                  <option value="" />
                  {selectOptions(options.errorCorrection, editor.errorCorrectionProfile).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              {options.errorCorrection.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No error correction profiles exist yet.' : '尚无纠错配置文件。'}</div> : null}
            </div>
          ) : null}
          {dialogTab === 'path' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Traffic Distribution Profile' : '流量分发配置文件'}>
                <select id="cw-sdwan-traffic-distribution" className="cwui-select" value={editor.trafficDistributionProfile} onChange={(event) => updateEditor({ trafficDistributionProfile: event.target.value })}>
                  <option value="" />
                  {selectOptions(options.trafficDistribution, editor.trafficDistributionProfile).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              {options.trafficDistribution.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No traffic distribution profiles exist yet.' : '尚无流量分发配置文件。'}</div> : null}
              <div className="cwui-form-note">{isEnglish ? 'Existing NAT session failover settings are preserved automatically when the rule is saved.' : '编辑并保存时会自动保留已有的 NAT 会话故障切换设置。'}</div>
              <CwFormRow label="">
                <label className="cwui-check">
                  <input id="cw-sdwan-disabled" type="checkbox" checked={editor.disabled} onChange={(event) => updateEditor({ disabled: event.target.checked })} />
                  <span>{isEnglish ? 'Disable this rule' : '停用此策略'}</span>
                </label>
              </CwFormRow>
            </div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
