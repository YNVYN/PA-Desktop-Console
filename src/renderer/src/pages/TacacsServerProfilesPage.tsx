import type { JSX } from 'react'
import { Plus, ShieldCheck, Trash2 } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import { Button, Checkbox, Field, IconButton, SelectInput, TextInput } from '../components/ui'
import type {
  ServerProfileColumn,
  ServerProfileEditor,
  ServerProfileExportData,
  ServerProfileRow
} from './ServerProfilesShared'
import {
  ServerProfileListPage,
  childOf,
  isValidHost,
  isValidPort,
  isValidProfileName,
  readText,
  setBool,
  setLeaf,
  syncServerEntries
} from './ServerProfilesShared'

const BASE = '/config/shared/server-profile/tacplus'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'tacplus' }]

type Protocol = 'CHAP' | 'PAP'

interface TacServer {
  entry: XmlElement | null
  name: string
  address: string
  secret: string
  port: string
}

interface TacRow extends ServerProfileRow {
  timeout: string
  adminUseOnly: boolean
  singleConnection: boolean
  protocol: Protocol
  servers: TacServer[]
}

interface TacEditor extends ServerProfileEditor {
  timeout: string
  adminUseOnly: boolean
  singleConnection: boolean
  protocol: Protocol
  servers: TacServer[]
}

function newTacServer(): TacServer {
  return { entry: null, name: '', address: '', secret: '', port: '49' }
}

function readTacServer(entry: XmlElement): TacServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    address: readText(entry, 'address'),
    secret: '',
    port: readText(entry, 'port', '49') || '49'
  }
}

function readRow(entry: XmlElement): TacRow {
  const name = entry.attributes.name ?? ''
  const timeout = readText(entry, 'timeout', '3') || '3'
  const protocol: Protocol = readText(entry, 'protocol', 'CHAP') === 'PAP' ? 'PAP' : 'CHAP'
  const servers = (childOf(entry, 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readTacServer)
  return {
    key: name,
    name,
    entry,
    searchText: [
      name,
      servers.map((server) => `${server.name} ${server.address}`).join(' '),
      protocol,
      timeout
    ].join(' '),
    timeout,
    adminUseOnly: readText(entry, 'admin-use-only') === 'yes',
    singleConnection: readText(entry, 'use-single-connection') === 'yes',
    protocol,
    servers
  }
}

function toEditor(row: TacRow): TacEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    timeout: row.timeout,
    adminUseOnly: row.adminUseOnly,
    singleConnection: row.singleConnection,
    protocol: row.protocol,
    servers: row.servers,
    entry: cloneElement(row.entry)
  }
}

function createEditor(): TacEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    timeout: '3',
    adminUseOnly: false,
    singleConnection: false,
    protocol: 'CHAP',
    servers: [],
    entry: null
  }
}

function cloneEditor(row: TacRow, name: string): TacEditor {
  return {
    ...toEditor(row),
    isNew: true,
    originalName: '',
    name,
    servers: row.servers.map((server) => ({ ...server, entry: null })),
    entry: null
  }
}

function applyTacacsProfile(editor: TacEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeaf(entry, 'timeout', editor.timeout.trim())
  setBool(entry, 'admin-use-only', editor.adminUseOnly)
  setBool(entry, 'use-single-connection', editor.singleConnection)
  setLeaf(entry, 'protocol', editor.protocol)
  syncServerEntries(entry, editor.servers, (serverEntry, server) => {
    setLeaf(serverEntry, 'address', server.address.trim())
    if (server.secret) setLeaf(serverEntry, 'secret', server.secret)
    setLeaf(serverEntry, 'port', server.port.trim())
  })
  return entry
}

function validateTacacs(editor: TacEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) {
    return isEnglish ? 'Enter a TACACS+ server profile name.' : '请输入 TACACS+ 服务器配置文件名称。'
  }
  if (!isValidProfileName(name)) {
    return isEnglish
      ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish
      ? 'A TACACS+ server profile with this name already exists.'
      : '已存在同名 TACACS+ 服务器配置文件。'
  }
  if (!/^\d+$/.test(editor.timeout) || Number(editor.timeout) < 1 || Number(editor.timeout) > 30) {
    return isEnglish ? 'Timeout must be 1–30 seconds.' : 'Timeout 必须为 1–30 秒。'
  }
  for (const [index, server] of editor.servers.entries()) {
    if (!server.name.trim() || !isValidProfileName(server.name.trim())) {
      return isEnglish
        ? `Server row ${index + 1}: name is required (up to 31 safe characters).`
        : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`
    }
    if (!isValidHost(server.address.trim())) {
      return isEnglish
        ? `Server row ${index + 1}: enter a valid host or IP.`
        : `第 ${index + 1} 个服务器：请输入有效主机或 IP。`
    }
    if (!server.secret) {
      return isEnglish
        ? `Server row ${index + 1}: secret is required.`
        : `第 ${index + 1} 个服务器：secret 必填。`
    }
    if (!isValidPort(server.port.trim())) {
      return isEnglish
        ? `Server row ${index + 1}: port must be 1–65535.`
        : `第 ${index + 1} 个服务器：端口必须为 1–65535。`
    }
  }
  if (new Set(editor.servers.map((server) => server.name.trim().toLowerCase())).size !== editor.servers.length) {
    return isEnglish ? 'Server names must be unique.' : '服务器名称必须唯一。'
  }
  if (editor.servers.length === 0) {
    return isEnglish ? 'Add at least one TACACS+ server.' : '请至少添加一个 TACACS+ 服务器。'
  }
  return ''
}

function othersSummary(
  row: Pick<TacRow, 'timeout' | 'adminUseOnly' | 'singleConnection' | 'protocol'>,
  isEnglish: boolean
): string {
  const parts = [
    isEnglish ? `Timeout: ${row.timeout}s` : `超时：${row.timeout} 秒`,
    isEnglish ? `Protocol: ${row.protocol}` : `协议：${row.protocol}`
  ]
  if (row.adminUseOnly) parts.push(isEnglish ? 'Admin Use Only' : '仅供管理员使用')
  if (row.singleConnection) parts.push(isEnglish ? 'Single Connection' : '单一连接')
  return parts.join(isEnglish ? ', ' : '，')
}

function exportTacacsCsv(rows: TacRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish ? ['Name', 'Location', 'Servers', 'Others'] : ['名称', '位置', '服务器', '其他'],
    rows: rows.map((row) => [
      row.name,
      'shared',
      row.servers.map((server) => server.address).join('; '),
      othersSummary(row, isEnglish)
    ])
  }
}

const COLUMNS: Array<ServerProfileColumn<TacRow>> = [
  { key: 'location', labelEn: 'Location', labelZh: '位置', width: '12%', render: () => 'shared' },
  {
    key: 'servers',
    labelEn: 'Servers',
    labelZh: '服务器',
    width: '26%',
    render: (row) => row.servers.map((server) => server.address).join(', ') || '—'
  },
  {
    key: 'others',
    labelEn: 'Others',
    labelZh: '其他',
    width: '28%',
    render: (row, isEnglish) => othersSummary(row, isEnglish)
  }
]

export function TacacsServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<TacRow, TacEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="TACACS+ Server Profiles"
      titleZh="TACACS+ 服务器配置文件"
      descriptionEn="Configure TACACS+ authentication server profiles including protocol, timeout and servers."
      descriptionZh="配置 TACACS+ 认证服务器配置文件，包括协议、超时与服务器。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="TACACS+ server profile"
      nounZh="TACACS+ 服务器配置文件"
      entityTitleEn="TACACS+ Server Profile"
      entityTitleZh="TACACS+ 服务器配置文件"
      emptyIcon={<ShieldCheck size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneEditor={cloneEditor}
      maxNameLength={31}
      validate={validateTacacs}
      apply={applyTacacsProfile}
      exportCsv={exportTacacsCsv}
      csvFilename="tacacs-server-profiles.csv"
      searchPlaceholderEn="Search TACACS+ server profiles..."
      searchPlaceholderZh="搜索 TACACS+ 服务器配置文件..."
      emptyDescriptionEn="Add TACACS+ servers with a shared secret and authentication protocol."
      emptyDescriptionZh="添加包含共享密钥与认证协议的 TACACS+ 服务器。"
      editorWidth={860}
      renderEditor={({ editor, update, isEnglish, disabled }) => {
        const updateServer = (index: number, patch: Partial<TacServer>): void => {
          update({
            servers: editor.servers.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
          })
        }
        return (
          <div className="form-stack">
            <div className="form-grid-2">
              <Field
                label={isEnglish ? 'Profile Name' : '配置文件名称'}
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
              <div className="server-profile-check-field">
                <Checkbox
                  checked={editor.adminUseOnly}
                  label={isEnglish ? 'Administrator Use Only' : '仅供管理员使用'}
                  disabled={disabled}
                  onChange={(event) => update({ adminUseOnly: event.target.checked })}
                />
              </div>
            </div>

            <section className="server-profile-section">
              <div className="server-profile-section-head">
                <h3>{isEnglish ? 'Server Settings' : '服务器设置'}</h3>
              </div>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Timeout (sec)' : '超时（秒）'} required>
                  <TextInput
                    value={editor.timeout}
                    maxLength={2}
                    inputMode="numeric"
                    spellCheck={false}
                    disabled={disabled}
                    onChange={(event) => update({ timeout: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Authentication Protocol' : '认证协议'}>
                  <SelectInput
                    value={editor.protocol}
                    disabled={disabled}
                    onChange={(event) => update({ protocol: event.target.value as Protocol })}
                  >
                    <option value="CHAP">CHAP</option>
                    <option value="PAP">PAP</option>
                  </SelectInput>
                </Field>
              </div>
              <div className="server-profile-checks">
                <Checkbox
                  checked={editor.singleConnection}
                  label={
                    isEnglish
                      ? 'Use single connection for all authentication'
                      : '所有认证使用单一连接'
                  }
                  disabled={disabled}
                  onChange={(event) => update({ singleConnection: event.target.checked })}
                />
              </div>
            </section>

            <section className="server-profile-section">
              <div className="server-profile-section-head">
                <h3>{isEnglish ? 'Servers' : '服务器'}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  disabled={disabled}
                  onClick={() => update({ servers: [...editor.servers, newTacServer()] })}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              </div>
              {editor.servers.length === 0 ? (
                <div className="server-profile-empty">
                  {isEnglish ? 'No TACACS+ servers.' : '尚未配置 TACACS+ 服务器。'}
                </div>
              ) : (
                <table className="server-profile-servers">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'TACACS+ Server' : 'TACACS+ 服务器'}</th>
                      <th>Secret</th>
                      <th>{isEnglish ? 'Port' : '端口'}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {editor.servers.map((server, index) => (
                      <tr key={index}>
                        <td>
                          <TextInput
                            aria-label={isEnglish ? `Server ${index + 1} name` : `服务器 ${index + 1} 名称`}
                            value={server.name}
                            maxLength={31}
                            spellCheck={false}
                            disabled={disabled}
                            onChange={(event) => updateServer(index, { name: event.target.value })}
                          />
                        </td>
                        <td>
                          <TextInput
                            aria-label={isEnglish ? `Server ${index + 1} address` : `服务器 ${index + 1} 地址`}
                            value={server.address}
                            placeholder="192.168.1.20"
                            spellCheck={false}
                            disabled={disabled}
                            onChange={(event) => updateServer(index, { address: event.target.value })}
                          />
                        </td>
                        <td>
                          <TextInput
                            aria-label={isEnglish ? `Server ${index + 1} secret` : `服务器 ${index + 1} 密钥`}
                            type="password"
                            value={server.secret}
                            autoComplete="new-password"
                            disabled={disabled}
                            onChange={(event) => updateServer(index, { secret: event.target.value })}
                          />
                        </td>
                        <td>
                          <TextInput
                            aria-label={isEnglish ? `Server ${index + 1} port` : `服务器 ${index + 1} 端口`}
                            value={server.port}
                            maxLength={5}
                            inputMode="numeric"
                            spellCheck={false}
                            disabled={disabled}
                            onChange={(event) => updateServer(index, { port: event.target.value })}
                          />
                        </td>
                        <td>
                          <IconButton
                            label={isEnglish ? 'Remove server' : '移除服务器'}
                            tone="danger"
                            disabled={disabled}
                            onClick={() =>
                              update({ servers: editor.servers.filter((_, idx) => idx !== index) })
                            }
                          >
                            <Trash2 size={14} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="server-profile-note">
                {isEnglish
                  ? 'Enter the IP address or FQDN of the TACACS+ server.'
                  : '请输入 TACACS+ 服务器的 IP 地址或 FQDN。'}
              </div>
            </section>
          </div>
        )
      }}
    />
  )
}
