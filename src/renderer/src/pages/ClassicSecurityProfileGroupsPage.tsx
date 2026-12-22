import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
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
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const PROFILE_FIELDS = [
  { key: 'virus', list: 'virus', label: 'Antivirus Profile', labelZh: '防病毒配置文件' },
  { key: 'spyware', list: 'spyware', label: 'Anti-Spyware Profile', labelZh: '反间谍软件配置文件' },
  { key: 'vulnerability', list: 'vulnerability', label: 'Vulnerability Protection Profile', labelZh: '漏洞防护配置文件' },
  { key: 'url-filtering', list: 'url-filtering', label: 'URL Filtering Profile', labelZh: 'URL 过滤配置文件' },
  { key: 'file-blocking', list: 'file-blocking', label: 'File Blocking Profile', labelZh: '文件阻止配置文件' },
  { key: 'data-filtering', list: 'data-filtering', label: 'Data Filtering Profile', labelZh: '数据过滤配置文件' },
  { key: 'wildfire-analysis', list: 'wildfire-analysis', label: 'WildFire Analysis Profile', labelZh: 'WildFire 分析配置文件' }
] as const
type ProfileKey = (typeof PROFILE_FIELDS)[number]['key']
type SpgRow = { entry: XmlElement; name: string; profiles: Record<ProfileKey, string> }
type SpgEditor = { isNew: boolean; originalName: string; name: string; profiles: Record<ProfileKey, string>; entry: XmlElement | null }
const EMPTY_PROFILES: Record<ProfileKey, string> = {
  virus: '',
  spyware: '',
  vulnerability: '',
  'url-filtering': '',
  'file-blocking': '',
  'data-filtering': '',
  'wildfire-analysis': ''
}
function readGroup(entry: XmlElement): Record<ProfileKey, string> {
  const out = { ...EMPTY_PROFILES }
  for (const field of PROFILE_FIELDS) {
    const node = entry.children.find((child) => child.tag === field.key)
    out[field.key] = node?.children.find((child) => child.tag === 'member')?.text?.trim() ?? ''
  }
  return out
}
function applyGroup(editor: SpgEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  for (const field of PROFILE_FIELDS) {
    entry.children = entry.children.filter((child) => child.tag !== field.key)
    const value = editor.profiles[field.key]
    if (!value) continue
    const node = emptyElement(field.key)
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
    entry.children.push(node)
  }
  return entry
}

export function ClassicSecurityProfileGroupsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profile-group' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profile-group`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [profileNames, setProfileNames] = useState<Record<ProfileKey, string[]>>({ ...EMPTY_PROFILES } as unknown as Record<ProfileKey, string[]>)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SpgEditor | null>(null)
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const resultPromise = unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        const profilePromises = PROFILE_FIELDS.map((field) =>
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/profiles/${field.list}` })).catch(emptyIfMissing)
        )
        const [result, ...profileResults] = await Promise.all([resultPromise, ...profilePromises])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const next = { ...EMPTY_PROFILES } as unknown as Record<ProfileKey, string[]>
        PROFILE_FIELDS.forEach((field, index) => {
          const psteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: field.list }]
          const tree = parseConfigResponse(profileResults[index].raw, psteps)
          next[field.key] = (tree?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        })
        setProfileNames(next)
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
    return () => { cancelled = true }
  }, [baseXPath, reloadKey, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => ({ entry, name: entry.attributes.name ?? '', profiles: readGroup(entry) } as SpgRow)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, ...Object.values(row.profiles)].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', profiles: { ...EMPTY_PROFILES }, entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: SpgRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, profiles: { ...row.profiles }, entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, profiles: { ...row.profiles }, entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<SpgEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateProfile = (key: ProfileKey, value: string): void => {
    if (!editor) return
    updateEditor({ profiles: { ...editor.profiles, [key]: value } })
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this security profile group will be lost on close.' : '当前安全配置文件组的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A security profile group with this name already exists.' : '已存在同名安全配置文件组。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyGroup(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Security profile group “${name}” created (not yet committed).` : `已创建安全配置文件组“${name}”（尚未提交）。`
        : isEnglish ? `Security profile group “${name}” saved (not yet committed).` : `已保存安全配置文件组“${name}”（尚未提交）。`, 'success')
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
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Security Profile Group' : '删除安全配置文件组',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete security profile group “${selectedEntries[0].name}”?` : `确定删除安全配置文件组“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected groups?` : `确定删除选中的 ${selectedEntries.length} 个安全配置文件组吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} security profile group(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个安全配置文件组（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', ...PROFILE_FIELDS.map((field) => field.label)]
    const lines = rows.map((row) => [row.name, vsysName, ...PROFILE_FIELDS.map((field) => row.profiles[field.key])].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'security-profile-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 137, render: (row: SpgRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 137, render: () => vsysName },
    ...PROFILE_FIELDS.map((field) => ({ key: field.key, label: field.label.toUpperCase(), width: 137, render: (row: SpgRow) => row.profiles[field.key] || '—' }))
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-spg-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：安全配置文件组编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load security profile groups: ' : '安全配置文件组读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} wrapHeaders />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Security Profile Group' : '安全配置文件组'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={420}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-spg-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            {PROFILE_FIELDS.map((field) => (
              <CwFormRow key={field.key} label={isEnglish ? field.label : field.labelZh}>
                <select id={`cw-spg-${field.key}`} className="cwui-select" value={editor.profiles[field.key]} onChange={(event) => updateProfile(field.key, event.target.value)}>
                  <option value="">None</option>
                  {profileNames[field.key].map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
            ))}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
