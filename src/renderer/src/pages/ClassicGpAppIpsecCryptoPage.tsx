import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const GP_CRYPTO_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/crypto-profiles/global-protect-app-crypto-profiles`
const ENCRYPTION_OPTIONS = ['aes-128-cbc', 'aes-128-gcm', 'aes-256-gcm']
const GP_CRYPTO_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'ike' },
  { key: 'crypto-profiles' },
  { key: 'global-protect-app-crypto-profiles' }
]

interface GpCryptoRow {
  entry: XmlElement
  name: string
  encryption: string[]
  authentication: string[]
}

interface GpCryptoEditor {
  isNew: boolean
  originalName: string
  name: string
  encryption: string[]
  authentication: string[]
  entry: XmlElement | null
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (parent?.children.find((child) => child.tag === tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): GpCryptoRow {
  return {
    entry,
    name: entry.attributes.name ?? '',
    encryption: readMembers(entry, 'encryption'),
    authentication: readMembers(entry, 'authentication')
  }
}

function memberArray(tag: string, values: string[]): XmlElement {
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  return node
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function ClassicGpAppIpsecCryptoPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<GpCryptoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GpCryptoEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: GP_CRYPTO_BASE }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, GP_CRYPTO_STEPS)
        setRows((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map(readRow)
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.encryption.join(' '), row.authentication.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', encryption: [], authentication: ['sha1'], entry: null })
    setFormError('')
  }

  const openEdit = (row: GpCryptoRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      encryption: [...row.encryption],
      authentication: row.authentication.length > 0 ? [...row.authentication] : ['sha1'],
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GpCryptoEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }

  const addEncryption = (): void => {
    if (!editor) return
    const nextValue = ENCRYPTION_OPTIONS.find((item) => !editor.encryption.includes(item))
    if (!nextValue) return
    updateEditor({ encryption: [...editor.encryption, nextValue] })
  }

  const updateEncryption = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({ encryption: editor.encryption.map((item, itemIndex) => itemIndex === index ? value : item) })
  }

  const removeEncryption = (index: number): void => {
    if (!editor) return
    updateEditor({ encryption: editor.encryption.filter((_, itemIndex) => itemIndex !== index) })
  }

  const moveEncryption = (index: number, delta: -1 | 1): void => {
    if (!editor) return
    const target = index + delta
    if (target < 0 || target >= editor.encryption.length) return
    const next = [...editor.encryption]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    updateEditor({ encryption: next })
  }

  const applyEditor = (draft: GpCryptoEditor): XmlElement => {
    const updated = draft.isNew
      ? emptyElement('entry', { name: draft.name.trim() })
      : cloneElement(draft.entry ?? emptyElement('entry', { name: draft.originalName }))
    updated.attributes.name = draft.name.trim()
    updated.children = updated.children.filter((child) => child.tag !== 'encryption' && child.tag !== 'authentication')
    if (draft.encryption.length > 0) updated.children.push(memberArray('encryption', draft.encryption))
    updated.children.push(memberArray('authentication', draft.authentication.length > 0 ? draft.authentication : ['sha1']))
    return updated
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(isEnglish ? `The profile name can be up to ${MAX_NAME} characters.` : `配置文件名称最多 ${MAX_NAME} 个字符。`)
      return
    }
    if (!/^[a-zA-Z][0-9a-zA-Z._-]*$/.test(name)) {
      setFormError(isEnglish ? 'The profile name must start with a letter and use only letters, digits, dots, underscores, or hyphens.' : '配置文件名称必须以字母开头，且只能包含字母、数字、点、下划线或连字符。')
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名的配置文件。')
      return
    }
    if (editor.encryption.length === 0) {
      setFormError(isEnglish ? 'Add at least one encryption algorithm.' : '请至少添加一种加密算法。')
      return
    }
    if (new Set(editor.encryption).size !== editor.encryption.length) {
      setFormError(isEnglish ? 'The same encryption algorithm cannot be selected twice.' : '同一种加密算法不能重复选择。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: GP_CRYPTO_BASE, element: serializeElement(updated) }
        : { action: 'edit', xpath: `${GP_CRYPTO_BASE}/entry[@name='${escapePredicate(editor.originalName)}']`, element: serializeElement(updated) }))
      notify(isEnglish ? `GlobalProtect IPSec Crypto profile “${name}” saved (not yet committed).` : `已保存 GlobalProtect IPSec 加密配置文件“${name}”（尚未提交）。`, 'success')
      setEditor(null)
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
      title: isEnglish ? 'Delete GlobalProtect IPSec Crypto Profile' : '删除 GlobalProtect IPSec 加密配置文件',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete profile “${selectedRows[0].name}”?` : `确定删除配置文件“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected profiles?` : `确定删除选中的 ${selectedRows.length} 个配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${GP_CRYPTO_BASE}/entry[@name='${escapePredicate(row.name)}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const source = selectedRows[0]
    const name = uniqueCopyName(source.name, rows.map((row) => row.name), MAX_NAME)
    try {
      const copied = cloneElement(source.entry)
      copied.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: GP_CRYPTO_BASE, element: serializeElement(copied) }))
      notify(isEnglish ? `Cloned “${source.name}” as “${name}” (not yet committed).` : `已将“${source.name}”克隆为“${name}”（尚未提交）。`, 'success')
      setSelectedKeys([name])
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Encryption', 'Authentication']
    const lines = rows.map((row) => [row.name, row.encryption.join('; '), row.authentication.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'global-protect-ipsec-crypto.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 300,
      render: (row: GpCryptoRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
    },
    { key: 'encryption', label: isEnglish ? 'ENCRYPTION' : '加密算法', width: 600, render: (row: GpCryptoRow) => row.encryption.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-gp-crypto-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load GlobalProtect IPSec Crypto profiles: ' : 'GlobalProtect IPSec 加密配置文件读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'GlobalProtect IPSec Crypto Profile' : 'GlobalProtect IPSec 加密配置文件'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={800}
          className="cwui-gp-crypto-dialog"
        >
          <div className="cwui-form cwui-gp-crypto-dialog-body">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-crypto-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={MAX_NAME} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <div className="cwui-gp-crypto-table-wrap">
              <table className="cwui-gp-crypto-table">
                <thead>
                  <tr>
                    <th className="cwui-gp-crypto-index" />
                    <th>{isEnglish ? 'ENCRYPTION' : '加密算法'}</th>
                  </tr>
                </thead>
                <tbody>
                  {editor.encryption.length === 0 ? (
                    <tr><td colSpan={2} className="cwui-gp-crypto-empty">{isEnglish ? 'No encryption algorithms selected.' : '尚未选择加密算法。'}</td></tr>
                  ) : editor.encryption.map((algorithm, index) => (
                    <tr key={`${algorithm}-${index}`}>
                      <td className="cwui-gp-crypto-index">{index + 1}</td>
                      <td>
                        <div className="cwui-gp-crypto-row">
                          <select
                            id={`cw-gp-crypto-encryption-${index}`}
                            className="cwui-select"
                            value={algorithm}
                            aria-label={isEnglish ? `Encryption algorithm ${index + 1}` : `加密算法 ${index + 1}`}
                            onChange={(event) => updateEncryption(index, event.target.value)}
                          >
                            {!ENCRYPTION_OPTIONS.includes(algorithm) ? <option value={algorithm}>{algorithm}</option> : null}
                            {ENCRYPTION_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                          </select>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Up' : '上移'} disabled={index === 0} onClick={() => moveEncryption(index, -1)}><ArrowUp size={13} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Move Down' : '下移'} disabled={index === editor.encryption.length - 1} onClick={() => moveEncryption(index, 1)}><ArrowDown size={13} /></button>
                          <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => removeEncryption(index)}><CircleMinus size={13} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cwui-gp-crypto-toolbar">
              <button type="button" className="cwui-btn" onClick={addEncryption} disabled={ENCRYPTION_OPTIONS.every((item) => editor.encryption.includes(item))}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
            </div>
            <CwFormRow label={isEnglish ? 'Authentication' : '认证'}>
              <input id="cw-gp-crypto-authentication" className="cwui-input" value={editor.authentication.join(', ') || 'sha1'} readOnly />
            </CwFormRow>
            <div className="cwui-form-note">
              {isEnglish
                ? 'To provide data integrity and authenticity protection, the aes-128-cbc cipher requires the SHA1 authentication algorithm. Because AES-GCM encryption algorithms (aes-128-gcm and aes-256-gcm) natively provide ESP integrity protection, the SHA1 authentication algorithm is ignored for these ciphers even though it is required during configuration.'
                : '为提供数据完整性与真实性保护，aes-128-cbc 加密算法需要 SHA1 认证算法。由于 AES-GCM 加密算法（aes-128-gcm 和 aes-256-gcm）自带 ESP 完整性保护，配置时虽然需要 SHA1 认证算法，但实际会忽略该算法。'}
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
