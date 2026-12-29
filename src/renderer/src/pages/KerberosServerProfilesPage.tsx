import type { JSX } from 'react'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement } from '../lib/configSchema'
import { Button, Checkbox, Field, IconButton, TextInput } from '../components/ui'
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

const BASE = '/config/shared/server-profile/kerberos'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'server-profile' }, { key: 'kerberos' }]

interface KerbServer {
  entry: XmlElement | null
  name: string
  host: string
  port: string
}

interface KerbRow extends ServerProfileRow {
  adminUseOnly: boolean
  servers: KerbServer[]
}

interface KerbEditor extends ServerProfileEditor {
  adminUseOnly: boolean
  servers: KerbServer[]
}

function newKerbServer(): KerbServer {
  return { entry: null, name: '', host: '', port: '88' }
}

function readKerbServer(entry: XmlElement): KerbServer {
  return {
    entry: cloneElement(entry),
    name: entry.attributes.name ?? '',
    host: readText(entry, 'host'),
    port: readText(entry, 'port', '88') || '88'
  }
}

function readRow(entry: XmlElement): KerbRow {
  const name = entry.attributes.name ?? ''
  const servers = (childOf(entry, 'server')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map(readKerbServer)
  return {
    key: name,
    name,
    entry,
    searchText: [name, servers.map((server) => `${server.name} ${server.host}`).join(' ')].join(' '),
    adminUseOnly: readText(entry, 'admin-use-only') === 'yes',
    servers
  }
}

function toEditor(row: KerbRow): KerbEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    adminUseOnly: row.adminUseOnly,
    servers: row.servers,
    entry: cloneElement(row.entry)
  }
}

function createEditor(): KerbEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    adminUseOnly: false,
    servers: [],
    entry: null
  }
}

function cloneEditor(row: KerbRow, name: string): KerbEditor {
  return {
    ...toEditor(row),
    isNew: true,
    originalName: '',
    name,
    servers: row.servers.map((server) => ({ ...server, entry: null })),
    entry: null
  }
}

function applyKerberosProfile(editor: KerbEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'admin-use-only', editor.adminUseOnly)
  syncServerEntries(entry, editor.servers, (serverEntry, server) => {
    setLeaf(serverEntry, 'host', server.host.trim())
    setLeaf(serverEntry, 'port', server.port.trim())
  })
  return entry
}

function validateKerberos(editor: KerbEditor, existingNames: string[], isEnglish: boolean): string {
  const name = editor.name.trim()
  if (!name) {
    return isEnglish ? 'Enter a Kerberos server profile name.' : '请输入 Kerberos 服务器配置文件名称。'
  }
  if (!isValidProfileName(name)) {
    return isEnglish
      ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.'
      : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish
      ? 'A Kerberos server profile with this name already exists.'
      : '已存在同名 Kerberos 服务器配置文件。'
  }
  for (const [index, server] of editor.servers.entries()) {
    if (!server.name.trim() || !isValidProfileName(server.name.trim())) {
      return isEnglish
        ? `Server row ${index + 1}: name is required (up to 31 safe characters).`
        : `第 ${index + 1} 个服务器：名称必填（最多 31 个安全字符）。`
    }
    if (!isValidHost(server.host.trim())) {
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
    return isEnglish ? 'Add at least one Kerberos server.' : '请至少添加一个 Kerberos 服务器。'
  }
  return ''
}

function exportKerberosCsv(rows: KerbRow[], isEnglish: boolean): ServerProfileExportData {
  return {
    headers: isEnglish ? ['Name', 'Location', 'Servers', 'Others'] : ['名称', '位置', '服务器', '其他'],
    rows: rows.map((row) => [
      row.name,
      'shared',
      row.servers.map((server) => server.host).join('; '),
      row.adminUseOnly ? (isEnglish ? 'Admin Use Only' : '仅供管理员使用') : ''
    ])
  }
}

const COLUMNS: Array<ServerProfileColumn<KerbRow>> = [
  { key: 'location', labelEn: 'Location', labelZh: '位置', width: '12%', render: () => 'shared' },
  {
    key: 'servers',
    labelEn: 'Servers',
    labelZh: '服务器',
    width: '28%',
    render: (row) => row.servers.map((server) => server.host).join(', ') || '—'
  },
  {
    key: 'others',
    labelEn: 'Others',
    labelZh: '其他',
    width: '20%',
    render: (row, isEnglish) =>
      row.adminUseOnly ? (isEnglish ? 'Admin Use Only' : '仅供管理员使用') : '—'
  }
]

export function KerberosServerProfilesPage(): JSX.Element {
  return (
    <ServerProfileListPage<KerbRow, KerbEditor>
      eyebrowEn="Device > Server Profiles"
      eyebrowZh="设备 > 服务器配置文件"
      titleEn="Kerberos Server Profiles"
      titleZh="Kerberos 服务器配置文件"
      descriptionEn="Configure Kerberos server profiles and the realm servers they use."
      descriptionZh="配置 Kerberos 服务器配置文件及其使用的域服务器。"
      baseXPath={BASE}
      steps={STEPS}
      nounEn="Kerberos server profile"
      nounZh="Kerberos 服务器配置文件"
      entityTitleEn="Kerberos Server Profile"
      entityTitleZh="Kerberos 服务器配置文件"
      emptyIcon={<KeyRound size={26} />}
      columns={COLUMNS}
      readRow={readRow}
      createEditor={createEditor}
      editEditor={toEditor}
      cloneEditor={cloneEditor}
      maxNameLength={31}
      validate={validateKerberos}
      apply={applyKerberosProfile}
      exportCsv={exportKerberosCsv}
      csvFilename="kerberos-server-profiles.csv"
      searchPlaceholderEn="Search Kerberos server profiles..."
      searchPlaceholderZh="搜索 Kerberos 服务器配置文件..."
      emptyDescriptionEn="Add Kerberos servers with a host and port."
      emptyDescriptionZh="添加包含主机与端口的 Kerberos 服务器。"
      editorWidth={760}
      nameColumnWidth="24%"
      renderEditor={({ editor, update, isEnglish, disabled }) => {
        const updateServer = (index: number, patch: Partial<KerbServer>): void => {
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
                <h3>{isEnglish ? 'Servers' : '服务器'}</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={13} />}
                  disabled={disabled}
                  onClick={() => update({ servers: [...editor.servers, newKerbServer()] })}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              </div>
              {editor.servers.length === 0 ? (
                <div className="server-profile-empty">
                  {isEnglish ? 'No Kerberos servers.' : '尚未配置 Kerberos 服务器。'}
                </div>
              ) : (
                <table className="server-profile-servers">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'Kerberos Server' : 'Kerberos 服务器'}</th>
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
                            aria-label={isEnglish ? `Server ${index + 1} host` : `服务器 ${index + 1} 主机`}
                            value={server.host}
                            placeholder="192.168.1.20"
                            spellCheck={false}
                            disabled={disabled}
                            onChange={(event) => updateServer(index, { host: event.target.value })}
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
                  ? 'Enter the IP address or FQDN of the Kerberos server.'
                  : '请输入 Kerberos 服务器的 IP 地址或 FQDN。'}
              </div>
            </section>
          </div>
        )
      }}
    />
  )
}
