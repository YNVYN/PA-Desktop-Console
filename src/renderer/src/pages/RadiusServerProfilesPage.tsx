import type { JSX } from 'react'
import { Plus, Server, Trash2 } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import {
  Button,
  Checkbox,
  Field,
  IconButton,
  SelectInput,
  TextInput
} from '../components/ui'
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

const BASE = '/config/shared/server-profile/radius'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'radius' }]

const PROTOCOLS = ['CHAP', 'PAP', 'PEAP-MSCHAPv2', 'PEAP-with-GTC', 'EAP-TTLS-with-PAP'] as const
type Protocol = (typeof PROTOCOLS)[number]

interface RadiusServer {
  entry: XmlElement | null
  name: string
  address: string
  secret: string
  port: string
}

interface RadiusRow extends ServerProfileRow {
  timeout: string
  retries: string
  adminUseOnly: boolean
  protocol: Protocol
  anonOuterId: boolean
  allowPwdChange: boolean
  certProfile: string
  servers: RadiusServer[]
}

interface RadiusEditor extends ServerProfileEditor {
  timeout: string
  retries: string
  adminUseOnly: boolean
  protocol: Protocol
  anonOuterId: boolean
  allowPwdChange: boolean
  certProfile: string
  servers: RadiusServer[]
}

function protocolHasCert(protocol: Protocol): boolean {
  return protocol !== 'CHAP' && protocol !== 'PAP'
}

function newRadiusServer(): RadiusServer {
  return { entry: null, name: '', address: '', secret: '', port: '1812' }
}

function readRadiusServer(entry: XmlElement): RadiusServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    address: readText(entry, 'ip-address'),
    secret: '',
    port: readText(entry, 'port', '1812') || '1812'
  }
}

function readRow(entry: XmlElement): RadiusRow {
  const name = entry.attributes.name ?? ''
  const protocolNode = childOf(entry, 'protocol')
  const protocolKey = protocolNode?.children.find((child) => PROTOCOLS.includes(child.tag as Protocol))?.tag
  const protocol = (protocolKey as Protocol | undefined) ?? 'PEAP-MSCHAPv2'
  const protocolData = childOf(protocolNode, protocol)
  const timeout = readText(entry, 'timeout', '3') || '3'
  const retries = readText(entry, 'retries', '3') || '3'
  const servers = (childOf(entry, 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readRadiusServer)
  return {
    key: name,
    name,
    entry,
    searchText: [
      name,
      servers.map((server) => `${server.name} ${server.address}`).join(' '),
      protocol,
      timeout,
      retries
    ].join(' '),
    timeout,
    retries,
    adminUseOnly: readText(entry, 'admin-use-only') === 'yes',
    protocol,
    anonOuterId: readText(protocolData, 'anon-outer-id', 'yes') !== 'no',
    allowPwdChange: readText(protocolData, 'allow-pwd-change') === 'yes',
    certProfile: readText(protocolData, 'radius-cert-profile'),
    servers
  }
}

function toEditor(row: RadiusRow): RadiusEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    timeout: row.timeout,
    retries: row.retries,
    adminUseOnly: row.adminUseOnly,
    protocol: row.protocol,
    anonOuterId: row.anonOuterId,
    allowPwdChange: row.allowPwdChange,
    certProfile: row.certProfile,
    servers: row.servers,
    entry: cloneElement(row.entry)
  }
}

function createEditor(): RadiusEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    timeout: '3',
    retries: '3',
    adminUseOnly: false,
    protocol: 'CHAP',
    anonOuterId: true,
    allowPwdChange: false,
    certProfile: '',
    servers: [],
    entry: null
  }
}

function cloneEditor(row: RadiusRow, name: string): RadiusEditor {
  return {
    ...toEditor(row),
    isNew: true,
    originalName: '',
    name,
    servers: row.servers.map((server) => ({ ...server, entry: null })),
    entry: null
  }
}

function applyRadiusProfile(editor: RadiusEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()

  setLeaf(entry, 'timeout', editor.timeout.trim())
  setLeaf(entry, 'retries', editor.retries.trim())
  setBool(entry, 'admin-use-only', editor.adminUseOnly)

  // Update the protocol choice in place so unknown protocol children survive.
  let protocolNode = childOf(entry, 'protocol')
  if (!protocolNode) {
    protocolNode = emptyElement('protocol')
    entry.children.push(protocolNode)
  }
  let branch: XmlElement | null = null
  const protocolChildren: XmlElement[] = []
  for (const child of protocolNode.children) {
    if (PROTOCOLS.includes(child.tag as Protocol)) {
      if (child.tag === editor.protocol && !branch) {
        branch = child
        protocolChildren.push(child)
      }
    } else {
      protocolChildren.push(child)
    }
  }
  if (!branch) {
    branch = emptyElement(editor.protocol)
    protocolChildren.push(branch)
  }
  protocolNode.children = protocolChildren
  if (protocolHasCert(editor.protocol)) {
    if (editor.protocol === 'PEAP-MSCHAPv2') {
      setBool(branch, 'allow-pwd-change', editor.allowPwdChange)
    }
    setBool(branch, 'anon-outer-id', editor.anonOuterId)
    setLeaf(branch, 'radius-cert-profile', editor.certProfile.trim())
  }

  syncServerEntries(entry, editor.servers, (serverEntry, server) => {
    setLeaf(serverEntry, 'ip-address', server.address.trim())
    if (server.secret) setLeaf(serverEntry, 'secret', server.secret)
    setLeaf(serverEntry, 'port', server.port.trim())
  })

  return entry
}

function validateRadius(editor: RadiusEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) {
    return isEnglish ? 'Enter a RADIUS server profile name.' : '请输入 RADIUS 服务器配置文件名称。'
  }
  if (!isValidProfileName(name)) {
    return isEnglish
      ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish
      ? 'A RADIUS server profile with this name already exists.'
      : '已存在同名 RADIUS 服务器配置文件。'
  }
  if (!/^\d+$/.test(editor.timeout) || Number(editor.timeout) < 1 || Number(editor.timeout) > 120) {
    return isEnglish ? 'Timeout must be 1–120 seconds.' : 'Timeout 必须为 1–120 秒。'
  }
  if (!/^\d+$/.test(editor.retries) || Number(editor.retries) < 1 || Number(editor.retries) > 5) {
    return isEnglish ? 'Retries must be 1–5.' : 'Retries 必须为 1–5。'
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
    return isEnglish ? 'Add at least one RADIUS server.' : '请至少添加一个 RADIUS 服务器。'
  }
  return ''
}

function othersSummary(row: Pick<RadiusRow, 'timeout' | 'retries' | 'adminUseOnly' | 'protocol' | 'anonOuterId' | 'allowPwdChange' | 'certProfile'>, isEnglish: boolean): string {
  const parts = [
    isEnglish ? `Timeout: ${row.timeout}s` : `超时：${row.timeout} 秒`,
    isEnglish ? `Retries: ${row.retries}` : `重试：${row.retries}`,
    isEnglish ? `Protocol: ${row.protocol}` : `协议：${row.protocol}`
  ]
  if (row.adminUseOnly) parts.push(isEnglish ? 'Admin Use Only' : '仅供管理员使用')
  if (protocolHasCert(row.protocol)) {
    parts.push(
      isEnglish
        ? `Anonymous Outer ID: ${row.anonOuterId ? 'yes' : 'no'}`
        : `匿名外部 ID：${row.anonOuterId ? '是' : '否'}`
    )
    if (row.certProfile) {
      parts.push(isEnglish ? `Cert Profile: ${row.certProfile}` : `证书配置文件：${row.certProfile}`)
    }
  }
  return parts.join(isEnglish ? ', ' : '，')
}

function exportRadiusCsv(rows: RadiusRow[], isEnglish: boolean): ServerProfileExportData {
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

const COLUMNS: Array<ServerProfileColumn<RadiusRow>> = [
  {
    key: 'location',
    labelEn: 'Location',
    labelZh: '位置',
    width: '12%',
    render: () => 'shared'
  },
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

export function RadiusServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<RadiusRow, RadiusEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="RADIUS Server Profiles"
      titleZh="RADIUS 服务器配置文件"
      descriptionEn="Configure RADIUS authentication server profiles including protocol, timeout, retries and servers."
      descriptionZh="配置 RADIUS 认证服务器配置文件，包括协议、超时、重试与服务器。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="RADIUS server profile"
      nounZh="RADIUS 服务器配置文件"
      entityTitleEn="RADIUS Server Profile"
      entityTitleZh="RADIUS 服务器配置文件"
      emptyIcon={<Server size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneEditor={cloneEditor}
      maxNameLength={31}
      validate={validateRadius}
      apply={applyRadiusProfile}
      exportCsv={exportRadiusCsv}
      csvFilename="radius-server-profiles.csv"
      searchPlaceholderEn="Search RADIUS server profiles..."
      searchPlaceholderZh="搜索 RADIUS 服务器配置文件..."
      emptyDescriptionEn="Add RADIUS servers with an authentication protocol and shared secret."
      emptyDescriptionZh="添加包含认证协议与共享密钥的 RADIUS 服务器。"
      editorWidth={860}
      renderEditor={({ editor, update, isEnglish, disabled }) => {
        const updateServer = (index: number, patch: Partial<RadiusServer>): void => {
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
                    maxLength={3}
                    inputMode="numeric"
                    spellCheck={false}
                    disabled={disabled}
                    onChange={(event) => update({ timeout: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Retries' : '重试次数'} required>
                  <TextInput
                    value={editor.retries}
                    maxLength={1}
                    inputMode="numeric"
                    spellCheck={false}
                    disabled={disabled}
                    onChange={(event) => update({ retries: event.target.value })}
                  />
                </Field>
              </div>
              <Field label={isEnglish ? 'Authentication Protocol' : '认证协议'}>
                <SelectInput
                  value={editor.protocol}
                  disabled={disabled}
                  onChange={(event) => update({ protocol: event.target.value as Protocol })}
                >
                  {PROTOCOLS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              {protocolHasCert(editor.protocol) ? (
                <>
                  {editor.protocol === 'PEAP-MSCHAPv2' ? (
                    <div className="server-profile-checks">
                      <Checkbox
                        checked={editor.allowPwdChange}
                        label={
                          isEnglish
                            ? 'Allow users to change passwords after expiry'
                            : '允许用户在到期后修改密码'
                        }
                        disabled={disabled}
                        onChange={(event) => update({ allowPwdChange: event.target.checked })}
                      />
                    </div>
                  ) : null}
                  <div className="server-profile-checks">
                    <Checkbox
                      checked={editor.anonOuterId}
                      label={isEnglish ? 'Make Outer Identity Anonymous' : '匿名化外部身份'}
                      disabled={disabled}
                      onChange={(event) => update({ anonOuterId: event.target.checked })}
                    />
                  </div>
                  <Field label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
                    <TextInput
                      value={editor.certProfile}
                      spellCheck={false}
                      disabled={disabled}
                      onChange={(event) => update({ certProfile: event.target.value })}
                    />
                  </Field>
                </>
              ) : null}
            </section>

            <section className="server-profile-section">
              <div className="server-profile-section-head">
                <h3>{isEnglish ? 'Servers' : '服务器'}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  disabled={disabled}
                  onClick={() => update({ servers: [...editor.servers, newRadiusServer()] })}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              </div>
              {editor.servers.length === 0 ? (
                <div className="server-profile-empty">
                  {isEnglish ? 'No RADIUS servers.' : '尚未配置 RADIUS 服务器。'}
                </div>
              ) : (
                <table className="server-profile-servers">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'RADIUS Server' : 'RADIUS 服务器'}</th>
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
                  ? 'Enter the IP address or FQDN of the RADIUS server.'
                  : '请输入 RADIUS 服务器的 IP 地址或 FQDN。'}
              </div>
            </section>
          </div>
        )
      }}
    />
  )
}
