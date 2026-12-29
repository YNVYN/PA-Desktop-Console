import type { JSX } from 'react'
import { Server as ServerIcon } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import { Field, TextInput } from '../components/ui'
import type {
  ServerProfileColumn,
  ServerProfileEditor,
  ServerProfileExportData,
  ServerProfileRow
} from './ServerProfilesShared'
import {
  ServerProfileListPage,
  isValidProfileName,
  readText,
  setLeaf
} from './ServerProfilesShared'

const BASE = '/config/shared/server-profile/scp'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'scp' }]

interface ScpRow extends ServerProfileRow {
  server: string
  port: string
  username: string
  path: string
  fingerprint: string
}

interface ScpEditor extends ServerProfileEditor {
  server: string
  port: string
  username: string
  password: string
  confirmPassword: string
  path: string
  fingerprint: string
}

function isValidScpServer(value: string): boolean {
  return /^[A-Za-z0-9:._/-]+$/.test(value) && value.length <= 63
}

function readRow(entry: XmlElement): ScpRow {
  const name = entry.attributes.name ?? ''
  const server = readText(entry, 'server')
  const port = readText(entry, 'port', '22') || '22'
  const username = readText(entry, 'username')
  const path = readText(entry, 'path')
  const fingerprint = readText(entry, 'fingerprint')
  return {
    key: name,
    name,
    entry,
    searchText: [name, server, port, username, path, fingerprint].join(' '),
    server,
    port,
    username,
    path,
    fingerprint
  }
}

function toEditor(row: ScpRow): ScpEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    server: row.server,
    port: row.port,
    username: row.username,
    password: '',
    confirmPassword: '',
    path: row.path,
    fingerprint: row.fingerprint,
    entry: cloneElement(row.entry)
  }
}

function createEditor(): ScpEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    server: '',
    port: '22',
    username: '',
    password: '',
    confirmPassword: '',
    path: '',
    fingerprint: '',
    entry: null
  }
}

function cloneEditor(row: ScpRow, name: string): ScpEditor {
  return {
    ...toEditor(row),
    isNew: true,
    originalName: '',
    name,
    entry: null
  }
}

function applyScpProfile(editor: ScpEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'server', editor.server.trim())
  setLeaf(entry, 'port', editor.port.trim())
  setLeaf(entry, 'username', editor.username.trim())
  setLeaf(entry, 'path', editor.path.trim())
  setLeaf(entry, 'fingerprint', editor.fingerprint.trim())
  if (editor.password) setLeaf(entry, 'password', editor.password)
  return entry
}

function validateScp(editor: ScpEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) {
    return isEnglish ? 'Enter an SCP server profile name.' : '请输入 SCP 服务器配置文件名称。'
  }
  if (!isValidProfileName(name)) {
    return isEnglish
      ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish
      ? 'An SCP server profile with this name already exists.'
      : '已存在同名 SCP 服务器配置文件。'
  }
  if (!isValidScpServer(editor.server.trim())) {
    return isEnglish ? 'Enter a valid SCP server host or IP.' : '请输入有效的 SCP 服务器主机或 IP。'
  }
  if (!/^\d+$/.test(editor.port.trim()) || Number(editor.port.trim()) < 1 || Number(editor.port.trim()) > 65535) {
    return isEnglish ? 'Port must be 1–65535.' : '端口必须为 1–65535。'
  }
  if (!editor.username.trim()) {
    return isEnglish ? 'User Name is required.' : 'User Name 必填。'
  }
  if (editor.isNew && !editor.password) {
    return isEnglish ? 'Password is required.' : 'Password 必填。'
  }
  if (editor.password !== editor.confirmPassword) {
    return isEnglish
      ? 'Password and Confirm Password must match.'
      : 'Password 与 Confirm Password 必须一致。'
  }
  return ''
}

function exportScpCsv(rows: ScpRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish
      ? ['Name', 'Location', 'Server', 'Port', 'User Name', 'Path', 'Fingerprint']
      : ['名称', '位置', '服务器', '端口', '用户名', '路径', '指纹'],
    rows: rows.map((row) => [
      row.name,
      'shared',
      row.server,
      row.port,
      row.username,
      row.path,
      row.fingerprint
    ])
  }
}

const COLUMNS: Array<ServerProfileColumn<ScpRow>> = [
  { key: 'location', labelEn: 'Location', labelZh: '位置', width: '12%', render: () => 'shared' },
  { key: 'server', labelEn: 'Server', labelZh: '服务器', width: '24%', render: (row) => row.server },
  { key: 'port', labelEn: 'Port', labelZh: '端口', width: '10%', render: (row) => row.port },
  { key: 'username', labelEn: 'User Name', labelZh: '用户名', width: '18%', render: (row) => row.username }
]

export function ScpServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<ScpRow, ScpEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="SCP Server Profiles"
      titleZh="SCP 服务器配置文件"
      descriptionEn="Configure SCP server profiles used for scheduled configuration export and other SCP operations."
      descriptionZh="配置用于计划配置导出及其他 SCP 操作的 SCP 服务器配置文件。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="SCP server profile"
      nounZh="SCP 服务器配置文件"
      entityTitleEn="SCP Server Profile"
      entityTitleZh="SCP 服务器配置文件"
      emptyIcon={<ServerIcon size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneEditor={cloneEditor}
      maxNameLength={31}
      validate={validateScp}
      apply={applyScpProfile}
      exportCsv={exportScpCsv}
      csvFilename="scp-server-profiles.csv"
      searchPlaceholderEn="Search SCP server profiles..."
      searchPlaceholderZh="搜索 SCP 服务器配置文件..."
      emptyDescriptionEn="Add an SCP server with its host, credentials and optional fingerprint."
      emptyDescriptionZh="添加包含主机、凭据与可选指纹的 SCP 服务器。"
      editorWidth={760}
      nameColumnWidth="24%"
      renderEditor={({ editor, update, isEnglish, disabled }) => (
        <div className="form-stack">
          <Field
            label={isEnglish ? 'Name' : '名称'}
            required
            hint={
              isEnglish
                ? 'Up to 31 letters, numbers, dots, underscores or hyphens.'
                : '最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
            }
          >
            <TextInput
              value={editor.name}
              disabled={disabled || !editor.isNew}
              maxLength={31}
              spellCheck={false}
              autoComplete="off"
              autoFocus={editor.isNew}
              onChange={(event) => update({ name: event.target.value })}
            />
          </Field>
          <div className="form-grid-2">
            <Field label={isEnglish ? 'Server' : '服务器'} required>
              <TextInput
                value={editor.server}
                placeholder="192.168.1.20"
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => update({ server: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Port' : '端口'} required>
              <TextInput
                value={editor.port}
                maxLength={5}
                inputMode="numeric"
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => update({ port: event.target.value })}
              />
            </Field>
          </div>
          <Field label={isEnglish ? 'User Name' : '用户名'} required>
            <TextInput
              value={editor.username}
              spellCheck={false}
              autoComplete="off"
              disabled={disabled}
              onChange={(event) => update({ username: event.target.value })}
            />
          </Field>
          <div className="form-grid-2">
            <Field label={isEnglish ? 'Password' : '密码'} required={editor.isNew}>
              <TextInput
                type="password"
                value={editor.password}
                autoComplete="new-password"
                placeholder={
                  editor.isNew
                    ? ''
                    : isEnglish
                      ? 'Leave blank to keep existing password'
                      : '留空以保留现有密码'
                }
                disabled={disabled}
                onChange={(event) => update({ password: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Confirm Password' : '确认密码'} required={editor.isNew}>
              <TextInput
                type="password"
                value={editor.confirmPassword}
                autoComplete="new-password"
                disabled={disabled}
                onChange={(event) => update({ confirmPassword: event.target.value })}
              />
            </Field>
          </div>
          <div className="form-grid-2">
            <Field label={isEnglish ? 'Path' : '路径'}>
              <TextInput
                value={editor.path}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => update({ path: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Fingerprint' : '指纹'}>
              <TextInput
                value={editor.fingerprint}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => update({ fingerprint: event.target.value })}
              />
            </Field>
          </div>
        </div>
      )}
    />
  )
}
