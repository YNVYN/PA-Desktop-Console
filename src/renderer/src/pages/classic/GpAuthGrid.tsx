import type { JSX } from 'react'
import { useState } from 'react'
import { ArrowDown, ArrowUp, CircleMinus, CirclePlus, Copy } from 'lucide-react'
import { uniqueCopyName } from '../../lib/copyName'
import { GP_OS_OPTIONS, type GpClientAuthRow } from '../gpShared'
import { CwActionBar, CwDialog, CwFormRow } from './CwKit'

function emptyRow(authProfiles: string[]): GpClientAuthRow {
  return {
    originalName: '',
    name: '',
    os: 'Any',
    authProfile: authProfiles[0] ?? '',
    autoRetrievePasscode: false,
    useDefaultBrowser: false,
    credentialOrCert: 'no',
    usernameLabel: '',
    passwordLabel: '',
    authMessage: '',
    entry: null
  }
}

export function GpAuthGrid({ rows, authProfiles, showDefaultBrowser, onChange, isEnglish }: {
  rows: GpClientAuthRow[]
  authProfiles: string[]
  showDefaultBrowser: boolean
  onChange: (rows: GpClientAuthRow[]) => void
  isEnglish: boolean
}): JSX.Element {
  const [selection, setSelection] = useState<number[]>([])
  const [editor, setEditor] = useState<{ index: number | null; row: GpClientAuthRow } | null>(null)
  const [error, setError] = useState('')
  const authOptions = [...new Set([editor?.row.authProfile, ...authProfiles].filter((value): value is string => Boolean(value)))]

  const openCreate = (): void => {
    setEditor({ index: null, row: emptyRow(authProfiles) })
    setError('')
  }
  const openEdit = (index: number): void => {
    setEditor({ index, row: { ...rows[index], entry: rows[index].entry } })
    setError('')
  }
  const clone = (): void => {
    if (selection.length !== 1) return
    const source = rows[selection[0]]
    const name = uniqueCopyName(source.name, rows.map((row) => row.name).filter(Boolean), 31)
    setEditor({ index: null, row: { ...source, name, originalName: '', entry: source.entry } })
    setError('')
  }
  const remove = (): void => {
    if (selection.length === 0) return
    onChange(rows.filter((_, index) => !selection.includes(index)))
    setSelection([])
  }
  const move = (direction: -1 | 1): void => {
    if (selection.length !== 1) return
    const from = selection[0]
    const to = from + direction
    if (to < 0 || to >= rows.length) return
    const next = [...rows]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
    setSelection([to])
  }
  const save = (): void => {
    if (!editor) return
    const row = editor.row
    const name = row.name.trim()
    if (!name) {
      setError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (rows.some((item, index) => index !== editor.index && item.name.toLowerCase() === name.toLowerCase())) {
      setError(isEnglish ? `An authentication entry named “${name}” already exists.` : `已存在同名认证配置“${name}”。`)
      return
    }
    if (!row.authProfile.trim()) {
      setError(isEnglish ? 'Select an Authentication Profile.' : '请选择认证配置文件。')
      return
    }
    if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
      setError(isEnglish ? `Authentication Profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
      return
    }
    if ((row.authMessage ?? '').length > 256) {
      setError(isEnglish ? 'Authentication Message can be up to 256 characters.' : '认证消息最多 256 个字符。')
      return
    }
    const nextRow = { ...row, name, originalName: editor.index === null ? '' : rows[editor.index].originalName }
    onChange(editor.index === null ? [...rows, nextRow] : rows.map((item, index) => index === editor.index ? nextRow : item))
    setEditor(null)
    setError('')
    setSelection([])
  }

  return (
    <>
      <div className="cwui-auth-grid-wrap">
        <table className="cwui-auth-grid">
          <thead>
            <tr>
              <th className="cwui-check-head" />
              <th>{isEnglish ? 'NAME' : '名称'}</th>
              <th>OS</th>
              <th>{isEnglish ? 'AUTHENTICATION PROFILE' : '认证配置文件'}</th>
              <th>{isEnglish ? 'AUTO RETRIEVE PASSCODE' : '自动获取动态口令'}</th>
              {showDefaultBrowser ? <th>{isEnglish ? 'USE DEFAULT BROWSER' : '使用默认浏览器'}</th> : null}
              <th>{isEnglish ? 'USERNAME LABEL' : '用户名标签'}</th>
              <th>{isEnglish ? 'PASSWORD LABEL' : '密码标签'}</th>
              <th>{isEnglish ? 'AUTHENTICATION MESSAGE' : '认证消息'}</th>
              <th>{isEnglish ? 'ALLOW AUTHENTICATION WITH USER CREDENTIALS OR CLIENT CERTIFICATE' : '允许用户凭据或客户端证书认证'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={showDefaultBrowser ? 10 : 9} className="cwui-auth-empty" /></tr>
            ) : rows.map((row, index) => (
              <tr key={`${row.originalName}-${index}`} className={selection.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={selection.includes(index)} onChange={(event) => setSelection((current) => event.target.checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))} /></td>
                <td><button type="button" className="cwui-link" onClick={() => openEdit(index)}>{row.name}</button></td>
                <td>{row.os}</td>
                <td>{row.authProfile}</td>
                <td>{row.autoRetrievePasscode ? (isEnglish ? 'Yes' : '是') : ''}</td>
                {showDefaultBrowser ? <td>{row.useDefaultBrowser ? (isEnglish ? 'Yes' : '是') : ''}</td> : null}
                <td>{row.usernameLabel ?? ''}</td>
                <td>{row.passwordLabel ?? ''}</td>
                <td>{row.authMessage ?? ''}</td>
                <td>{row.credentialOrCert === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: remove, disabled: selection.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: clone, disabled: selection.length !== 1 },
        { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => move(-1), disabled: selection.length !== 1 || selection[0] === 0 },
        { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => move(1), disabled: selection.length !== 1 || selection[0] === rows.length - 1 }
      ]} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Client Authentication' : '客户端认证'}
          isEnglish={isEnglish}
          onCancel={() => { setEditor(null); setError('') }}
          onConfirm={save}
          confirmDisabled={!editor.row.name.trim() || !editor.row.authProfile || !editor.row.os}
          width={600}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-auth-name" className={`cwui-input ${!editor.row.name.trim() ? 'is-invalid' : ''}`} value={editor.row.name} maxLength={31} spellCheck={false} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, name: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label="OS">
              <select id="cw-gp-auth-os" className="cwui-select" value={editor.row.os} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, os: event.target.value } })}>
                {[...new Set([...GP_OS_OPTIONS, editor.row.os].filter(Boolean))].map((os) => <option key={os} value={os}>{os}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Profile' : '认证配置文件'}>
              <select id="cw-gp-auth-profile" className={`cwui-select ${!editor.row.authProfile ? 'is-invalid' : ''}`} value={editor.row.authProfile} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, authProfile: event.target.value } })}>
                <option value="" />
                {authOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.row.autoRetrievePasscode} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, autoRetrievePasscode: event.target.checked } })} /><span>{isEnglish ? 'Automatically retrieve passcode from SoftToken application' : '自动从 SoftToken 应用获取动态口令'}</span></label>
            </CwFormRow>
            {showDefaultBrowser ? (
              <CwFormRow label="">
                <label className="cwui-check"><input type="checkbox" checked={editor.row.useDefaultBrowser} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, useDefaultBrowser: event.target.checked } })} /><span>{isEnglish ? 'Use default browser' : '使用默认浏览器'}</span></label>
              </CwFormRow>
            ) : null}
            <div className="cwui-section-title">{isEnglish ? 'GlobalProtect App Login Screen' : 'GlobalProtect 应用登录界面'}</div>
            <CwFormRow label={isEnglish ? 'Username Label' : '用户名标签'}>
              <input className="cwui-input" value={editor.row.usernameLabel ?? ''} maxLength={31} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, usernameLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Password Label' : '密码标签'}>
              <input className="cwui-input" value={editor.row.passwordLabel ?? ''} maxLength={31} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, passwordLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Message' : '认证消息'}>
              <input className="cwui-input" value={editor.row.authMessage ?? ''} maxLength={256} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, authMessage: event.target.value } })} />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'Authentication message can be up to 256 characters.' : '认证消息最多 256 个字符。'}</div>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.row.credentialOrCert === 'yes'} onChange={(event) => setEditor({ ...editor, row: { ...editor.row, credentialOrCert: event.target.checked ? 'yes' : 'no' } })} /><span>{isEnglish ? 'Allow Authentication with User Credentials OR Client Certificate' : '允许使用用户凭据或客户端证书进行认证'}</span></label>
            </CwFormRow>
            {error ? <div className="cwui-form-error">{error}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}
