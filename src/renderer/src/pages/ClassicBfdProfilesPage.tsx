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
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  applyEditor,
  readEditor,
  type BfdEditor
} from './BfdProfilesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type BfdData = Omit<BfdEditor, 'isNew' | 'originalName' | 'name' | 'entry'>

function makeDefault(): BfdData {
  return {
    mode: 'active',
    minTx: '1000',
    minRx: '1000',
    multiplier: '3',
    holdTime: '0',
    multihop: false,
    minReceivedTtl: '254'
  }
}

export function ClassicBfdProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'routing-profile' },
      { key: 'bfd' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/routing-profile/bfd`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<BfdEditor | null>(null)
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
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
      return [name, data.mode, data.minTx, data.minRx, data.multiplier, data.holdTime, data.multihop ? 'yes' : 'no'].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...makeDefault(), entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const source = selectedEntries[0]
    const sourceName = source.attributes.name ?? ''
    const name = uniqueCopyName(sourceName, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(source), entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<BfdEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this BFD profile will be lost on close.' : '当前 BFD 配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a BFD profile name.' : '请输入 BFD 配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Profile name must be 1–63 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A BFD profile with this name already exists.' : '已存在同名 BFD 配置文件。')
      return
    }
    if (!/^\d+$/.test(editor.minTx.trim()) || Number(editor.minTx) < 200 || Number(editor.minTx) > 10000) {
      setFormError(isEnglish ? 'Desired Minimum Tx Interval must be an integer between 200 and 10000 ms.' : '最小发送间隔必须是 200–10000 毫秒的整数。')
      return
    }
    if (!/^\d+$/.test(editor.minRx.trim()) || Number(editor.minRx) < 200 || Number(editor.minRx) > 10000) {
      setFormError(isEnglish ? 'Required Minimum Rx Interval must be an integer between 200 and 10000 ms.' : '最小接收间隔必须是 200–10000 毫秒的整数。')
      return
    }
    if (!/^\d+$/.test(editor.multiplier.trim()) || Number(editor.multiplier) < 2 || Number(editor.multiplier) > 255) {
      setFormError(isEnglish ? 'Detection Time Multiplier must be an integer between 2 and 255.' : '检测倍数必须是 2–255 的整数。')
      return
    }
    if (!/^\d+$/.test(editor.holdTime.trim()) || Number(editor.holdTime) < 0 || Number(editor.holdTime) > 120000) {
      setFormError(isEnglish ? 'Hold Time must be an integer between 0 and 120000 ms.' : 'Hold 时间必须是 0–120000 毫秒的整数。')
      return
    }
    if (editor.multihop && (!/^\d+$/.test(editor.minReceivedTtl.trim()) || Number(editor.minReceivedTtl) < 1 || Number(editor.minReceivedTtl) > 254)) {
      setFormError(isEnglish ? 'Minimum Rx TTL must be an integer between 1 and 254.' : '最小接收 TTL 必须是 1–254 的整数。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `BFD profile “${name}” created (not yet committed).` : `已创建 BFD 配置文件“${name}”（尚未提交）。`
        : isEnglish ? `BFD profile “${name}” saved (not yet committed).` : `已保存 BFD 配置文件“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete BFD Profile' : '删除 BFD 配置文件',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete BFD profile “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 BFD 配置文件“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected BFD profiles?` : `确定删除选中的 ${selectedEntries.length} 个 BFD 配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} BFD profile(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 BFD 配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Mode', 'Desired Minimum Tx Interval (ms)', 'Required Minimum Rx Interval (ms)', 'Detection Time Multiplier', 'Hold Time (ms)', 'Enable Multihop', 'Minimum Rx TTL']
    const lines = rows.map(({ name, data }) => [name, data.mode, data.minTx, data.minRx, data.multiplier, data.holdTime, data.multihop ? 'Yes' : '', data.multihop ? data.minReceivedTtl : ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'bfd-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const groups = [
    { columns: [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 175, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
      { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 175, render: ({ data }: (typeof rows)[number]) => (isEnglish ? data.mode : data.mode === 'active' ? '主动' : '被动') },
      { key: 'minTx', label: isEnglish ? 'DESIRED MINIMUM TX INTERVAL (MS)' : '期望最小发送间隔（毫秒）', width: 175, render: ({ data }: (typeof rows)[number]) => data.minTx },
      { key: 'minRx', label: isEnglish ? 'REQUIRED MINIMUM RX INTERVAL (MS)' : '要求最小接收间隔（毫秒）', width: 175, render: ({ data }: (typeof rows)[number]) => data.minRx },
      { key: 'multiplier', label: isEnglish ? 'DETECTION TIME MULTIPLIER' : '检测时间倍数', width: 175, render: ({ data }: (typeof rows)[number]) => data.multiplier },
      { key: 'holdTime', label: isEnglish ? 'HOLD TIME (MS)' : 'Hold 时间（毫秒）', width: 175, render: ({ data }: (typeof rows)[number]) => data.holdTime },
      { key: 'multihop', label: isEnglish ? 'ENABLE MULTIHOP' : '启用多跳', width: 175, render: ({ data }: (typeof rows)[number]) => data.multihop ? (isEnglish ? 'Yes' : '是') : '' }
    ] }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-bfd-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：BFD 配置文件编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load BFD profiles: ' : 'BFD 配置文件读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'BFD Profile' : 'BFD 配置文件'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={!editor.name.trim() || saving}
          width={400}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-bfd-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Mode' : '模式'}>
              <div className="cwui-radio-row">
                <label className="cwui-radio"><input type="radio" name="cw-bfd-mode" checked={editor.mode === 'active'} onChange={() => updateEditor({ mode: 'active' })} />{isEnglish ? 'Active' : '主动'}</label>
                <label className="cwui-radio"><input type="radio" name="cw-bfd-mode" checked={editor.mode === 'passive'} onChange={() => updateEditor({ mode: 'passive' })} />{isEnglish ? 'Passive' : '被动'}</label>
              </div>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Desired Minimum Tx Interval (ms)' : '期望最小发送间隔（毫秒）'}>
              <input id="cw-bfd-min-tx" className="cwui-input" value={editor.minTx} inputMode="numeric" onChange={(event) => updateEditor({ minTx: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Required Minimum Rx Interval (ms)' : '要求最小接收间隔（毫秒）'}>
              <input id="cw-bfd-min-rx" className="cwui-input" value={editor.minRx} inputMode="numeric" onChange={(event) => updateEditor({ minRx: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Detection Time Multiplier' : '检测时间倍数'}>
              <input id="cw-bfd-multiplier" className="cwui-input" value={editor.multiplier} inputMode="numeric" onChange={(event) => updateEditor({ multiplier: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Hold Time (ms)' : 'Hold 时间（毫秒）'}>
              <input id="cw-bfd-hold" className="cwui-input" value={editor.holdTime} inputMode="numeric" onChange={(event) => updateEditor({ holdTime: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.multihop} onChange={(event) => updateEditor({ multihop: event.target.checked, ...(event.target.checked && !editor.minReceivedTtl ? { minReceivedTtl: '254' } : {}) })} /><span>{isEnglish ? 'Enable Multihop' : '启用多跳'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Minimum Rx TTL' : '最小接收 TTL'}>
              <input id="cw-bfd-ttl" className="cwui-input" value={editor.multihop ? editor.minReceivedTtl : ''} disabled={!editor.multihop} placeholder="[1 - 254]" inputMode="numeric" onChange={(event) => updateEditor({ minReceivedTtl: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
