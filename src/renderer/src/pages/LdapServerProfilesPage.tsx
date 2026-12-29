import type { JSX } from 'react'
import { BookOpen, Plus, Trash2 } from 'lucide-react'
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
  isValidRange,
  readText,
  setBool,
  setLeaf,
  syncServerEntries
} from './ServerProfilesShared'

const BASE = '/config/shared/server-profile/ldap'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'ldap' }]

const LDAP_TYPES = ['active-directory', 'e-directory', 'sun', 'other'] as const
type LdapType = (typeof LDAP_TYPES)[number]

interface LdapServer {
  entry: XmlElement | null
  name: string
  address: string
  port: string
}

interface LdapRow extends ServerProfileRow {
  adminUseOnly: boolean
  ldapType: LdapType
  base: string
  bindDn: string
  bindTimeout: string
  searchTimeout: string
  retryInterval: string
  ssl: boolean
  verifyCert: boolean
  servers: LdapServer[]
}

interface LdapEditor extends ServerProfileEditor {
  adminUseOnly: boolean
  ldapType: LdapType
  base: string
  bindDn: string
  password: string
  confirmPassword: string
  bindTimeout: string
  searchTimeout: string
  retryInterval: string
  ssl: boolean
  verifyCert: boolean
  servers: LdapServer[]
}

function newLdapServer(): LdapServer {
  return { entry: null, name: '', address: '', port: '389' }
}

function readLdapServer(entry: XmlElement): LdapServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    address: readText(entry, 'address'),
    port: readText(entry, 'port', '389') || '389'
  }
}

function readRow(entry: XmlElement): LdapRow {
  const name = entry.attributes.name ?? ''
  const type = readText(entry, 'ldap-type')
  const ldapType = (LDAP_TYPES.includes(type as LdapType) ? type : 'other') as LdapType
  const base = readText(entry, 'base')
  const bindDn = readText(entry, 'bind-dn')
  const servers = (childOf(entry, 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readLdapServer)
  return {
    key: name,
    name,
    entry,
    searchText: [
      name,
      ldapType,
      base,
      bindDn,
      servers.map((server) => `${server.name} ${server.address}`).join(' ')
    ].join(' '),
    adminUseOnly: readText(entry, 'admin-use-only') === 'yes',
    ldapType,
    base,
    bindDn,
    bindTimeout: readText(entry, 'bind-timelimit', '30') || '30',
    searchTimeout: readText(entry, 'timelimit', '30') || '30',
    retryInterval: readText(entry, 'retry-interval', '60') || '60',
    ssl: readText(entry, 'ssl', 'yes') === 'yes',
    verifyCert: readText(entry, 'verify-server-certificate') === 'yes',
    servers
  }
}

function toEditor(row: LdapRow): LdapEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    adminUseOnly: row.adminUseOnly,
    ldapType: row.ldapType,
    base: row.base,
    bindDn: row.bindDn,
    password: '',
    confirmPassword: '',
    bindTimeout: row.bindTimeout,
    searchTimeout: row.searchTimeout,
    retryInterval: row.retryInterval,
    ssl: row.ssl,
    verifyCert: row.verifyCert,
    servers: row.servers,
    entry: cloneElement(row.entry)
  }
}

function createEditor(): LdapEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    adminUseOnly: false,
    ldapType: 'other',
    base: '',
    bindDn: '',
    password: '',
    confirmPassword: '',
    bindTimeout: '30',
    searchTimeout: '30',
    retryInterval: '60',
    ssl: true,
    verifyCert: false,
    servers: [],
    entry: null
  }
}

function cloneEditor(row: LdapRow, name: string): LdapEditor {
  return {
    ...toEditor(row),
    isNew: true,
    originalName: '',
    name,
    servers: row.servers.map((server) => ({ ...server, entry: null })),
    entry: null
  }
}

function applyLdapProfile(editor: LdapEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'admin-use-only', editor.adminUseOnly)
  setLeaf(entry, 'ldap-type', editor.ldapType)
  setLeaf(entry, 'base', editor.base.trim())
  setLeaf(entry, 'bind-dn', editor.bindDn.trim())
  if (editor.password) setLeaf(entry, 'bind-password', editor.password)
  setLeaf(entry, 'bind-timelimit', editor.bindTimeout.trim())
  setLeaf(entry, 'timelimit', editor.searchTimeout.trim())
  setLeaf(entry, 'retry-interval', editor.retryInterval.trim())
  setLeaf(entry, 'ssl', editor.ssl ? 'yes' : 'no')
  setBool(entry, 'verify-server-certificate', editor.verifyCert)
  syncServerEntries(entry, editor.servers, (serverEntry, server) => {
    setLeaf(serverEntry, 'address', server.address.trim())
    setLeaf(serverEntry, 'port', server.port.trim())
  })
  return entry
}

function isValidDn(value: string): boolean {
  return !/[\u0000-\u001f\u007f]/.test(value) && value.length <= 255
}

function validateLdap(editor: LdapEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) {
    return isEnglish ? 'Enter an LDAP server profile name.' : '请输入 LDAP 服务器配置文件名称。'
  }
  if (!isValidProfileName(name)) {
    return isEnglish
      ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish
      ? 'An LDAP server profile with this name already exists.'
      : '已存在同名 LDAP 服务器配置文件。'
  }
  if (!isValidDn(editor.base.trim()) || !isValidDn(editor.bindDn.trim())) {
    return isEnglish
      ? 'Base DN and Bind DN must not contain control characters and are limited to 255 characters.'
      : 'Base DN 与 Bind DN 不能包含控制字符，且长度不超过 255。'
  }
  if (editor.isNew && !editor.password) {
    return isEnglish ? 'Password is required.' : 'Password 必填。'
  }
  if (editor.password !== editor.confirmPassword) {
    return isEnglish
      ? 'Password and Confirm Password must match.'
      : 'Password 与 Confirm Password 必须一致。'
  }
  if (!isValidRange(editor.bindTimeout, 1, 60)) {
    return isEnglish ? 'Bind Timeout must be 1–60 seconds.' : 'Bind Timeout 必须为 1–60 秒。'
  }
  if (!isValidRange(editor.searchTimeout, 1, 30)) {
    return isEnglish
      ? 'Search Timeout must be 1–30 seconds.'
      : 'Search Timeout 必须为 1–30 秒。'
  }
  if (!isValidRange(editor.retryInterval, 60, 3600)) {
    return isEnglish
      ? 'Retry Interval must be 60–3600 seconds.'
      : 'Retry Interval 必须为 60–3600 秒。'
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
    return isEnglish ? 'Add at least one LDAP server.' : '请至少添加一个 LDAP 服务器。'
  }
  return ''
}

function tableSummary(row: LdapRow, isEnglish: boolean): string {
  return isEnglish
    ? `Type: ${row.ldapType}, SSL/TLS: ${row.ssl ? 'yes' : 'no'}, Base DN: ${row.base || '—'}`
    : `类型：${row.ldapType}，SSL/TLS：${row.ssl ? '是' : '否'}，Base DN：${row.base || '—'}`
}

function exportSummary(row: LdapRow, isEnglish: boolean): string {
  return isEnglish
    ? `Type: ${row.ldapType}, Base DN: ${row.base}, Bind DN: ${row.bindDn}, SSL/TLS: ${row.ssl ? 'yes' : 'no'}, Verify Cert: ${row.verifyCert ? 'yes' : 'no'}, Bind Timeout: ${row.bindTimeout}s, Search Timeout: ${row.searchTimeout}s, Retry Interval: ${row.retryInterval}s`
    : `类型：${row.ldapType}，Base DN：${row.base}，Bind DN：${row.bindDn}，SSL/TLS：${row.ssl ? '是' : '否'}，验证证书：${row.verifyCert ? '是' : '否'}，Bind Timeout：${row.bindTimeout} 秒，Search Timeout：${row.searchTimeout} 秒，Retry Interval：${row.retryInterval} 秒`
}

function exportLdapCsv(rows: LdapRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish ? ['Name', 'Location', 'Servers', 'Others'] : ['名称', '位置', '服务器', '其他'],
    rows: rows.map((row) => [
      row.name,
      'shared',
      row.servers.map((server) => server.address).join('; '),
      exportSummary(row, isEnglish)
    ])
  }
}

const COLUMNS: Array<ServerProfileColumn<LdapRow>> = [
  { key: 'location', labelEn: 'Location', labelZh: '位置', width: '11%', render: () => 'shared' },
  {
    key: 'servers',
    labelEn: 'Servers',
    labelZh: '服务器',
    width: '24%',
    render: (row) => row.servers.map((server) => server.address).join(', ') || '—'
  },
  {
    key: 'others',
    labelEn: 'Others',
    labelZh: '其他',
    width: '30%',
    render: (row, isEnglish) => tableSummary(row, isEnglish)
  }
]

export function LdapServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<LdapRow, LdapEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="LDAP Server Profiles"
      titleZh="LDAP 服务器配置文件"
      descriptionEn="Configure LDAP server profiles including server list, bind settings, timeouts and SSL/TLS verification."
      descriptionZh="配置 LDAP 服务器配置文件，包括服务器列表、绑定设置、超时与 SSL/TLS 验证。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="LDAP server profile"
      nounZh="LDAP 服务器配置文件"
      entityTitleEn="LDAP Server Profile"
      entityTitleZh="LDAP 服务器配置文件"
      emptyIcon={<BookOpen size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneEditor={cloneEditor}
      maxNameLength={31}
      validate={validateLdap}
      apply={applyLdapProfile}
      exportCsv={exportLdapCsv}
      csvFilename="ldap-server-profiles.csv"
      searchPlaceholderEn="Search LDAP server profiles..."
      searchPlaceholderZh="搜索 LDAP 服务器配置文件..."
      emptyDescriptionEn="Add LDAP servers with base/bind settings, timeouts and SSL/TLS verification."
      emptyDescriptionZh="添加包含 Base/Bind 设置、超时与 SSL/TLS 验证的 LDAP 服务器。"
      editorWidth={860}
      renderEditor={({ editor, update, isEnglish, disabled }) => {
        const updateServer = (index: number, patch: Partial<LdapServer>): void => {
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
                <h3>{isEnglish ? 'Server List' : '服务器列表'}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  disabled={disabled}
                  onClick={() => update({ servers: [...editor.servers, newLdapServer()] })}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              </div>
              {editor.servers.length === 0 ? (
                <div className="server-profile-empty">
                  {isEnglish ? 'No LDAP servers.' : '尚未配置 LDAP 服务器。'}
                </div>
              ) : (
                <table className="server-profile-servers">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'LDAP Server' : 'LDAP 服务器'}</th>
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
                  ? 'Enter the IP address or FQDN of the LDAP server.'
                  : '请输入 LDAP 服务器的 IP 地址或 FQDN。'}
              </div>
            </section>

            <section className="server-profile-section">
              <div className="server-profile-section-head">
                <h3>{isEnglish ? 'Server Settings' : '服务器设置'}</h3>
              </div>
              <Field label={isEnglish ? 'Type' : '类型'}>
                <SelectInput
                  value={editor.ldapType}
                  disabled={disabled}
                  onChange={(event) => update({ ldapType: event.target.value as LdapType })}
                >
                  {LDAP_TYPES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="Base DN">
                <TextInput
                  value={editor.base}
                  maxLength={255}
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(event) => update({ base: event.target.value })}
                />
              </Field>
              <Field label="Bind DN">
                <TextInput
                  value={editor.bindDn}
                  maxLength={255}
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(event) => update({ bindDn: event.target.value })}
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
                <Field label="Bind Timeout" required hint={isEnglish ? '1–60 seconds.' : '1–60 秒。'}>
                  <TextInput
                    value={editor.bindTimeout}
                    maxLength={2}
                    inputMode="numeric"
                    spellCheck={false}
                    disabled={disabled}
                    onChange={(event) => update({ bindTimeout: event.target.value })}
                  />
                </Field>
                <Field label="Search Timeout" required hint={isEnglish ? '1–30 seconds.' : '1–30 秒。'}>
                  <TextInput
                    value={editor.searchTimeout}
                    maxLength={2}
                    inputMode="numeric"
                    spellCheck={false}
                    disabled={disabled}
                    onChange={(event) => update({ searchTimeout: event.target.value })}
                  />
                </Field>
              </div>
              <Field label="Retry Interval" required hint={isEnglish ? '60–3600 seconds.' : '60–3600 秒。'}>
                <TextInput
                  value={editor.retryInterval}
                  maxLength={4}
                  inputMode="numeric"
                  spellCheck={false}
                  disabled={disabled}
                  onChange={(event) => update({ retryInterval: event.target.value })}
                />
              </Field>
              <div className="server-profile-checks">
                <Checkbox
                  checked={editor.ssl}
                  label={
                    isEnglish
                      ? 'Require SSL/TLS secured connection'
                      : '要求 SSL/TLS 安全连接'
                  }
                  disabled={disabled}
                  onChange={(event) => update({ ssl: event.target.checked })}
                />
                <Checkbox
                  checked={editor.verifyCert}
                  label={
                    isEnglish
                      ? 'Verify Server Certificate for SSL sessions'
                      : '验证 SSL 会话的服务器证书'
                  }
                  disabled={disabled}
                  onChange={(event) => update({ verifyCert: event.target.checked })}
                />
              </div>
            </section>
          </div>
        )
      }}
    />
  )
}
