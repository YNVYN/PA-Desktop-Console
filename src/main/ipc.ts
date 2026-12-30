import { BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import type {
  ApiKeyLoginRequest,
  CommitRequest,
  ConfigSectionId,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  PendingEdit,
  DeviceSystemSettingsPatch,
  FileTransferRequest,
  LoginRequest,
  LogQueryRequest,
  ProxyProtocol,
  ProxySettingsInput,
  ReportRequest,
  RawApiAction,
  RawApiRequest,
  SshCommandInput,
  SshConnectRequest,
  SshSaveCredentialsRequest,
  UserIdRequest,
  UpdateProfileRequest,
  UpdateState
} from '../shared/types'
import { DATASET_NAMES } from '../shared/types'
import { isConfigSectionId } from '../shared/configSections'
import { PaError, runIpc } from './errors'
import type { PaService } from './service'
import type { WebUiController } from './webUi'
import type { SshManager } from './sshManager'
import type { UpdateManager } from './updater'

const CRUD_KINDS = new Set<CrudDatasetName>([
  'addresses',
  'addressGroups',
  'services',
  'serviceGroups',
  'tags',
  'securityRules',
  'natRules'
])

function toCrudKind(value: unknown): CrudDatasetName {
  if (typeof value !== 'string' || !CRUD_KINDS.has(value as CrudDatasetName)) {
    throw new PaError('VALIDATION', '不支持的记录类型')
  }
  return value as CrudDatasetName
}

function toDatasets(value: unknown): DatasetName[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw new PaError('VALIDATION', '数据集参数格式不正确')
  const allowed = new Set<string>(DATASET_NAMES)
  const names = value.filter((item): item is DatasetName => typeof item === 'string' && allowed.has(item))
  return names.length > 0 ? [...new Set(names)] : undefined
}

const RAW_ACTIONS = new Set<RawApiAction>([
  'get',
  'show',
  'complete',
  'set',
  'edit',
  'delete',
  'move',
  'rename',
  'clone',
  'op'
])

function toFileTransferRequest(value: unknown): FileTransferRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '文件传输请求格式不正确')
  }
  const input = value as Record<string, unknown>
  if (typeof input.category !== 'string') {
    throw new PaError('VALIDATION', '文件类别不能为空')
  }
  const params: Record<string, string> = {}
  if (input.params !== undefined) {
    if (!input.params || typeof input.params !== 'object' || Array.isArray(input.params)) {
      throw new PaError('VALIDATION', '附加参数格式不正确')
    }
    for (const [key, val] of Object.entries(input.params as Record<string, unknown>)) {
      if (typeof val !== 'string') {
        throw new PaError('VALIDATION', `附加参数 ${key} 的值必须是字符串`)
      }
      params[key] = val
    }
  }
  return { category: input.category, params }
}

function toProxySettingsInput(value: unknown): ProxySettingsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '代理设置格式不正确')
  }
  const input = value as Record<string, unknown>
  if (!['http', 'https', 'socks5'].includes(String(input.protocol))) {
    throw new PaError('VALIDATION', '不支持的代理协议')
  }
  const protocol = input.protocol as ProxyProtocol
  if (typeof input.host !== 'string') throw new PaError('VALIDATION', '代理服务器地址格式不正确')
  const host = input.host.trim()
  if (host.length > 255) throw new PaError('VALIDATION', '代理服务器地址过长')
  if (host && (/[\s\u0000-\u001f\u007f]/.test(host) || /[/\\@?#]/.test(host))) {
    throw new PaError('VALIDATION', '代理服务器地址格式不正确')
  }
  const port = Number(input.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PaError('VALIDATION', '代理端口必须在 1-65535 之间')
  }
  for (const key of ['enabled', 'verifyTls', 'useForApi', 'useForSsh', 'useForWebUi', 'useForUpdates'] as const) {
    if (typeof input[key] !== 'boolean') throw new PaError('VALIDATION', '代理设置格式不正确')
  }
  const enabled = input.enabled as boolean
  if (enabled && !host) throw new PaError('VALIDATION', '请输入代理服务器地址')
  if (typeof input.username !== 'string') throw new PaError('VALIDATION', '代理用户名格式不正确')
  const username = input.username.trim()
  if (username.length > 255) throw new PaError('VALIDATION', '代理用户名过长')
  if (input.password !== undefined && typeof input.password !== 'string') {
    throw new PaError('VALIDATION', '代理密码格式不正确')
  }
  const password = typeof input.password === 'string' && input.password ? input.password : undefined
  if (password && password.length > 1024) throw new PaError('VALIDATION', '代理密码过长')
  if (input.clearPassword !== undefined && typeof input.clearPassword !== 'boolean') {
    throw new PaError('VALIDATION', '代理设置格式不正确')
  }
  return {
    enabled,
    protocol,
    host,
    port,
    username,
    ...(password ? { password } : {}),
    clearPassword: input.clearPassword === true,
    verifyTls: input.verifyTls as boolean,
    useForApi: input.useForApi as boolean,
    useForSsh: input.useForSsh as boolean,
    useForWebUi: input.useForWebUi as boolean,
    useForUpdates: input.useForUpdates as boolean
  }
}

function defaultExportName(category: string): string {
  const ext =
    category === 'configuration'
      ? 'xml'
      : category === 'tech-support' || category === 'device-state'
        ? 'tgz'
        : category.includes('pcap')
          ? 'pcap'
          : 'bin'
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  return `PA-Desktop-Console-${category}-${stamp}.${ext}`
}

function toRawApiRequest(value: unknown): RawApiRequest {
  if (!value || typeof value !== 'object') {
    throw new PaError('VALIDATION', 'API 请求格式不正确')
  }
  const input = value as Record<string, unknown>
  if (typeof input.action !== 'string' || !RAW_ACTIONS.has(input.action as RawApiAction)) {
    throw new PaError('VALIDATION', '不支持的 API 操作')
  }
  const text = (key: string): string | undefined =>
    typeof input[key] === 'string' ? (input[key] as string) : undefined
  const where = text('where')
  const timeoutMsRaw = input.timeoutMs
  const timeoutMs =
    typeof timeoutMsRaw === 'number' && Number.isFinite(timeoutMsRaw)
      ? Math.min(300_000, Math.max(5_000, Math.round(timeoutMsRaw)))
      : undefined
  return {
    action: input.action as RawApiAction,
    xpath: text('xpath'),
    element: text('element'),
    running: input.running === true,
    where:
      where && ['before', 'after', 'top', 'bottom'].includes(where)
        ? (where as RawApiRequest['where'])
        : undefined,
    dst: text('dst'),
    newname: text('newname'),
    from: text('from'),
    command: text('command'),
    vsys: text('vsys'),
    timeoutMs
  }
}

function toSshConnectRequest(value: unknown): SshConnectRequest {
  if (!value || typeof value !== 'object') throw new PaError('VALIDATION', 'SSH 请求格式不正确')
  const input = value as Record<string, unknown>
  const port = Number(input.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PaError('VALIDATION', 'SSH 端口必须是 1-65535 之间的整数')
  }
  const cols = input.cols === undefined ? undefined : Number(input.cols)
  const rows = input.rows === undefined ? undefined : Number(input.rows)
  return {
    port,
    username: typeof input.username === 'string' ? input.username : '',
    password: typeof input.password === 'string' ? input.password : '',
    cols: cols !== undefined && Number.isFinite(cols) ? cols : undefined,
    rows: rows !== undefined && Number.isFinite(rows) ? rows : undefined,
    useSavedPassword: input.useSavedPassword === true,
    trustedFingerprint:
      typeof input.trustedFingerprint === 'string' ? input.trustedFingerprint : undefined,
    replaceHostKey: input.replaceHostKey === true
  }
}

function toCommitRequest(value: unknown): string | CommitRequest | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return value
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '提交参数格式不正确')
  }
  const input = value as Record<string, unknown>
  const request: CommitRequest = {}
  if (input.description !== undefined) {
    if (typeof input.description !== 'string') throw new PaError('VALIDATION', '提交说明格式不正确')
    request.description = input.description
  }
  if (input.force !== undefined) {
    if (typeof input.force !== 'boolean') throw new PaError('VALIDATION', 'force 参数格式不正确')
    request.force = input.force
  }
  if (input.partial !== undefined) {
    if (!input.partial || typeof input.partial !== 'object' || Array.isArray(input.partial)) {
      throw new PaError('VALIDATION', 'partial 参数格式不正确')
    }
    const partialInput = input.partial as Record<string, unknown>
    const partial: { deviceAndNetworkExcluded?: boolean; sharedObjectsExcluded?: boolean; admins?: string[] } = {}
    if (partialInput.deviceAndNetworkExcluded !== undefined) {
      if (typeof partialInput.deviceAndNetworkExcluded !== 'boolean') {
        throw new PaError('VALIDATION', 'device-and-network 参数格式不正确')
      }
      partial.deviceAndNetworkExcluded = partialInput.deviceAndNetworkExcluded
    }
    if (partialInput.sharedObjectsExcluded !== undefined) {
      if (typeof partialInput.sharedObjectsExcluded !== 'boolean') {
        throw new PaError('VALIDATION', 'shared-object 参数格式不正确')
      }
      partial.sharedObjectsExcluded = partialInput.sharedObjectsExcluded
    }
    if (partialInput.admins !== undefined) {
      if (!Array.isArray(partialInput.admins) || partialInput.admins.some((item) => typeof item !== 'string')) {
        throw new PaError('VALIDATION', '管理员列表格式不正确')
      }
      partial.admins = partialInput.admins as string[]
    }
    request.partial = partial
  }
  return request
}

function toConfigSection(value: unknown): ConfigSectionId {
  if (!isConfigSectionId(value)) throw new PaError('VALIDATION', '不支持的配置类型')
  return value
}

function toOptionalScope(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !value.trim() || value.length > 63) {
    throw new PaError('VALIDATION', '作用域格式不正确')
  }
  return value.trim()
}

function toDeviceSettingsPatch(value: unknown): DeviceSystemSettingsPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '设备设置格式不正确')
  }
  const input = value as Record<string, unknown>
  const fields: Array<keyof DeviceSystemSettingsPatch> = [
    'hostname',
    'domain',
    'timezone',
    'locale',
    'loginBanner',
    'dnsPrimary',
    'dnsSecondary',
    'ntpPrimary',
    'ntpSecondary'
  ]
  const patch: DeviceSystemSettingsPatch = {}
  for (const field of fields) {
    const raw = input[field]
    if (raw === undefined) continue
    if (typeof raw !== 'string') throw new PaError('VALIDATION', `设备设置字段 ${field} 格式不正确`)
    patch[field] = raw
  }
  return patch
}

function toUserIdRequest(value: unknown): UserIdRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', 'User-ID 请求格式不正确')
  }
  const input = value as Record<string, unknown>
  return {
    cmd: typeof input.cmd === 'string' ? input.cmd : '',
    vsys: typeof input.vsys === 'string' ? input.vsys : undefined
  }
}

function toReportRequest(value: unknown): ReportRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '报告请求格式不正确')
  }
  const input = value as Record<string, unknown>
  return {
    reporttype: (typeof input.reporttype === 'string' ? input.reporttype : 'dynamic') as ReportRequest['reporttype'],
    reportname: typeof input.reportname === 'string' ? input.reportname : '',
    period: typeof input.period === 'string' ? input.period : undefined,
    starttime: typeof input.starttime === 'string' ? input.starttime : undefined,
    endtime: typeof input.endtime === 'string' ? input.endtime : undefined,
    topn: input.topn === undefined ? undefined : Number(input.topn)
  }
}

function toLogQueryRequest(value: unknown): LogQueryRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new PaError('VALIDATION', '日志查询参数格式不正确')
  }
  const input = value as Record<string, unknown>
  const logType = typeof input.logType === 'string' ? input.logType : ''
  const query = typeof input.query === 'string' ? input.query : ''
  const count = Number(input.count)
  if (!logType) throw new PaError('VALIDATION', '请选择日志类型')
  if (!Number.isInteger(count)) throw new PaError('VALIDATION', '日志条数不正确')
  const skip = input.skip === undefined ? undefined : Number(input.skip)
  if (skip !== undefined && !Number.isInteger(skip)) {
    throw new PaError('VALIDATION', '跳过条数不正确')
  }
  const dir = input.dir === 'forward' || input.dir === 'backward' ? input.dir : undefined
  if (input.dir !== undefined && !dir) {
    throw new PaError('VALIDATION', '日志排序方向不正确')
  }
  return {
    logType: logType as LogQueryRequest['logType'],
    query,
    count,
    skip,
    dir
  }
}

function toSshSaveCredentialsRequest(value: unknown): SshSaveCredentialsRequest {
  if (!value || typeof value !== 'object') throw new PaError('VALIDATION', 'SSH 凭据格式不正确')
  const input = value as Record<string, unknown>
  if (
    typeof input.username !== 'string' ||
    typeof input.password !== 'string' ||
    !Number.isInteger(Number(input.port))
  ) {
    throw new PaError('VALIDATION', 'SSH 凭据字段不完整')
  }
  return {
    port: Number(input.port),
    username: input.username,
    password: input.password
  }
}

function toSshCommandInput(value: unknown): SshCommandInput {
  if (!value || typeof value !== 'object') throw new PaError('VALIDATION', '命令格式不正确')
  const input = value as Record<string, unknown>
  if (typeof input.label !== 'string' || typeof input.command !== 'string') {
    throw new PaError('VALIDATION', '命令名称和内容不能为空')
  }
  return {
    id: typeof input.id === 'string' ? input.id : undefined,
    label: input.label,
    command: input.command
  }
}

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function registerIpc(
  service: PaService,
  webUi?: WebUiController,
  ssh?: SshManager,
  updater?: UpdateManager
): void {
  const windowFor = (sender: Electron.WebContents): BrowserWindow => {
    const win = BrowserWindow.fromWebContents(sender)
    if (!win || win.isDestroyed()) throw new PaError('OFFLINE', '主窗口不可用')
    return win
  }

  ipcMain.handle('app:bootstrap', () => runIpc(() => service.bootstrap()))
  ipcMain.handle('auth:login', (_event, request: LoginRequest) => runIpc(() => service.login(request)))
  ipcMain.handle('auth:login-key', (_event, request: ApiKeyLoginRequest) =>
    runIpc(() => service.loginWithApiKey(request))
  )
  ipcMain.handle('auth:connect', (_event, profileId?: string) => runIpc(() => service.connectSaved(profileId)))
  ipcMain.handle('auth:logout', (event, forget?: boolean) =>
    runIpc(async () => {
      const profileIds = service.listProfiles().map((profile) => profile.id)
      const result = await service.logout(Boolean(forget))
      if (webUi) {
        for (const profileId of profileIds) await webUi.clearSession(profileId)
      }
      const win = BrowserWindow.fromWebContents(event.sender)
      if (ssh && win) ssh.disconnectWindow(win.id, false)
      return result
    })
  )
  ipcMain.handle('auth:forget-key', () => runIpc(() => service.forgetKey()))
  ipcMain.handle('profile:remove', (event, profileId?: string) =>
    runIpc(async () => {
      const id = profileId ?? service.getWebUiTarget()?.profileId
      await service.removeProfile(profileId)
      if (webUi && id) await webUi.clearSession(id)
      const win = BrowserWindow.fromWebContents(event.sender)
      if (ssh && win) ssh.disconnectWindow(win.id, false)
      return { profiles: service.listProfiles() }
    })
  )
  ipcMain.handle('profile:update', (_event, patch: UpdateProfileRequest) =>
    runIpc(() => service.updateProfile(patch))
  )

  ipcMain.handle('cache:get', () => runIpc(() => service.getCache()))
  ipcMain.handle('cache:clear', () => runIpc(() => service.clearCache()))

  ipcMain.handle('data:refresh', (_event, datasets?: DatasetName[]) =>
    runIpc(() => service.refresh(toDatasets(datasets)))
  )
  ipcMain.handle('data:create', (_event, kind: unknown, payload: unknown) =>
    runIpc(() => service.createRecord(toCrudKind(kind), payload))
  )
  ipcMain.handle('data:update', (_event, kind: unknown, originalName: string, payload: unknown) =>
    runIpc(() => service.updateRecord(toCrudKind(kind), originalName, payload))
  )
  ipcMain.handle('data:delete', (_event, kind: unknown, name: string) =>
    runIpc(() => service.deleteRecord(toCrudKind(kind), name))
  )
  ipcMain.handle(
    'rule:move',
    (_event, kind: unknown, name: string, where: string, destination?: string) =>
      runIpc(() => {
        if (kind !== 'securityRules' && kind !== 'natRules') {
          throw new PaError('VALIDATION', '不支持的策略类型')
        }
        if (!['before', 'after', 'top', 'bottom'].includes(where)) {
          throw new PaError('VALIDATION', '不支持的移动方向')
        }
        return service.moveRule(
          kind,
          name,
          where as 'before' | 'after' | 'top' | 'bottom',
          destination
        )
      })
  )

  ipcMain.handle('commit:run', (_event, request: unknown) =>
    runIpc(() => service.commit(toCommitRequest(request)))
  )
  ipcMain.handle('commit:revert', () => runIpc(() => service.revertCandidateConfig()))
  ipcMain.handle('api:raw', (_event, request: unknown) =>
    runIpc(() => service.executeRawApi(toRawApiRequest(request)))
  )
  ipcMain.handle('activity:list', () => runIpc(() => service.getActivities()))
  ipcMain.handle('activity:clear', () => runIpc(() => service.clearActivities()))
  ipcMain.handle('system:open-external', (_event, url: string) =>
    runIpc(async () => {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        throw new PaError('VALIDATION', '只能打开 HTTP(S) 链接')
      }
      await shell.openExternal(url)
    })
  )

  ipcMain.handle('webui:show', (event) =>
    runIpc(() => {
      if (!webUi) throw new PaError('OFFLINE', 'Web UI 模式不可用')
      webUi.show(windowFor(event.sender))
    })
  )
  ipcMain.handle('webui:hide', (event) =>
    runIpc(() => {
      if (webUi) webUi.hide(windowFor(event.sender))
    })
  )
  ipcMain.handle('webui:reload', (event) =>
    runIpc(() => {
      if (!webUi) throw new PaError('OFFLINE', 'Web UI 模式不可用')
      webUi.reload(windowFor(event.sender))
    })
  )
  ipcMain.handle('webui:save-credentials', (event, enabled) =>
    runIpc(() => {
      if (!webUi) throw new PaError('OFFLINE', 'Web UI 模式不可用')
      webUi.setCaptureCredentials(windowFor(event.sender), enabled === true)
    })
  )
  ipcMain.on('webui:login-submit', (event, payload) => {
    if (!webUi) return
    webUi.captureLoginCredentials(event.sender, payload)
  })
  ipcMain.handle('webui:clear-session', (event) =>
    runIpc(async () => {
      const target = service.getWebUiTarget()
      if (webUi && target) {
        await webUi.clearSession(target.profileId)
        webUi.hide(windowFor(event.sender))
      }
    })
  )
  ipcMain.handle('webui:credentials:clear', () => runIpc(() => service.clearWebUiCredentials()))


  ipcMain.handle('ssh:connect', (event, request: unknown) =>
    runIpc(() => {
      if (!ssh) throw new PaError('OFFLINE', 'SSH 功能不可用')
      const target = service.getSshTarget()
      if (!target) throw new PaError('OFFLINE', '尚未连接到防火墙，请先登录')
      const connectRequest = toSshConnectRequest(request)
      connectRequest.username = connectRequest.username.trim()
      if (!connectRequest.username) throw new PaError('VALIDATION', '请输入 SSH 用户名')
      if (!connectRequest.password) {
        if (!connectRequest.useSavedPassword) throw new PaError('VALIDATION', '请输入 SSH 密码')
        const saved = service.getSshCredentialForConnect()
        if (!saved || saved.username !== connectRequest.username) {
          throw new PaError(
            'VALIDATION',
            '已保存的 SSH 密码不属于该用户名，请输入 SSH 密码'
          )
        }
        connectRequest.password = saved.password
      }
      return ssh.connect(windowFor(event.sender), target.host, connectRequest)
    })
  )
  ipcMain.handle('ssh:write', (event, data: string) =>
    runIpc(() => {
      if (!ssh) throw new PaError('OFFLINE', 'SSH 功能不可用')
      ssh.write(windowFor(event.sender), data)
    })
  )
  ipcMain.handle('ssh:resize', (event, cols: number, rows: number) =>
    runIpc(() => {
      if (!ssh) throw new PaError('OFFLINE', 'SSH 功能不可用')
      ssh.resize(windowFor(event.sender), cols, rows)
    })
  )
  ipcMain.handle('ssh:disconnect', (event) =>
    runIpc(() => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (win) ssh?.disconnectWindow(win.id, true)
    })
  )
  ipcMain.handle('ssh:credentials:get', () => runIpc(() => service.getSshCredentialMeta()))
  ipcMain.handle('ssh:credentials:save', (_event, input: unknown) =>
    runIpc(() => service.saveSshCredentials(toSshSaveCredentialsRequest(input)))
  )
  ipcMain.handle('ssh:credentials:clear', () => runIpc(() => service.clearSshCredentials()))
  ipcMain.handle('ssh:commands:list', () => runIpc(() => service.listSshCommands()))
  ipcMain.handle('ssh:commands:save', (_event, input: unknown) =>
    runIpc(() => service.saveSshCommand(toSshCommandInput(input)))
  )
  ipcMain.handle('ssh:commands:delete', (_event, id: string) =>
    runIpc(() => {
      if (typeof id !== 'string' || !id) throw new PaError('VALIDATION', '命令 ID 不正确')
      return service.deleteSshCommand(id)
    })
  )
  ipcMain.handle('clipboard:read', () => runIpc(() => clipboard.readText()))
  ipcMain.handle('clipboard:write', (_event, text: unknown) =>
    runIpc(() => {
      if (typeof text !== 'string') throw new PaError('VALIDATION', '剪贴板内容格式不正确')
      clipboard.writeText(text)
    })
  )

  ipcMain.handle('extra:list', (_event, section: unknown, scope: unknown) =>
    runIpc(() => service.listExtraConfig(toConfigSection(section), toOptionalScope(scope)))
  )
  ipcMain.handle('extra:create', (_event, section: unknown, payload: unknown, scope: unknown) =>
    runIpc(() => service.createExtraConfig(toConfigSection(section), payload, toOptionalScope(scope)))
  )
  ipcMain.handle(
    'extra:update',
    (_event, section: unknown, originalName: string, payload: unknown, scope: unknown) =>
      runIpc(() =>
        service.updateExtraConfig(
          toConfigSection(section),
          originalName,
          payload,
          toOptionalScope(scope)
        )
      )
  )
  ipcMain.handle('extra:delete', (_event, section: unknown, name: string, scope: unknown) =>
    runIpc(() => service.deleteExtraConfig(toConfigSection(section), name, toOptionalScope(scope)))
  )

  ipcMain.handle('api:version', () => runIpc(() => service.getVersionInfo()))
  ipcMain.handle('api:userid', (_event, request: unknown) =>
    runIpc(() => service.runUserId(toUserIdRequest(request)))
  )
  ipcMain.handle('api:report', (_event, request: unknown) =>
    runIpc(() => service.runReport(toReportRequest(request)))
  )

  ipcMain.handle('api:import-file', (event, request: unknown) =>
    runIpc(async () => {
      const normalized = toFileTransferRequest(request)
      const win = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: '选择要通过 PAN-OS API 导入的文件',
        properties: ['openFile' as const]
      }
      const picked = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      const filePath = picked.filePaths[0]
      if (picked.canceled || !filePath) {
        return { canceled: true, summary: '已取消选择文件', elapsedMs: 0 }
      }
      return service.importFile(normalized, filePath)
    })
  )

  ipcMain.handle('api:export-file', (event, request: unknown) =>
    runIpc(async () => {
      const normalized = toFileTransferRequest(request)
      const win = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: '保存 PAN-OS API 导出的文件',
        defaultPath: defaultExportName(normalized.category.trim())
      }
      const picked = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options)
      if (picked.canceled || !picked.filePath) {
        return { canceled: true, summary: '已取消保存', elapsedMs: 0 }
      }
      return service.exportFile(normalized, picked.filePath)
    })
  )

  ipcMain.handle('device:settings:get', () => runIpc(() => service.getDeviceSettings()))
  ipcMain.handle('device:settings:update', (_event, patch: unknown) =>
    runIpc(() => service.updateDeviceSettings(toDeviceSettingsPatch(patch)))
  )
  ipcMain.handle('logs:query', (_event, request: unknown) =>
    runIpc(() => service.queryLogs(toLogQueryRequest(request)))
  )

  ipcMain.handle('proxy:get', () => runIpc(() => service.getProxySettings()))
  ipcMain.handle('proxy:set', (_event, input: unknown) =>
    runIpc(() => service.saveProxySettings(toProxySettingsInput(input)))
  )

  ipcMain.handle('updates:state', () => runIpc(() => {
    if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
    return updater.getState()
  }))
  ipcMain.handle('updates:auto-check', (_event, enabled: unknown) =>
    runIpc(() => {
      if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
      if (typeof enabled !== 'boolean') throw new PaError('VALIDATION', '自动检查更新设置无效')
      return updater.setAutoCheck(enabled)
    })
  )
  ipcMain.handle('updates:check', () =>
    runIpc(() => {
      if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
      return updater.check(true)
    })
  )
  ipcMain.handle('updates:download', () =>
    runIpc(() => {
      if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
      return updater.startDownload()
    })
  )

  ipcMain.handle('updates:cancel-download', () =>
    runIpc(() => {
      if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
      return updater.cancelDownload()
    })
  )

  ipcMain.handle('updates:install', () =>
    runIpc(() => {
      if (!updater) throw new PaError('OFFLINE', '更新功能不可用')
      return updater.install()
    })
  )
  if (updater) {
    updater.on('state', (state: UpdateState) => broadcast('updates:state', state))
  }

  service.on('data', (event: DatasetUpdatedEvent) => broadcast('data:updated', event))
  service.on('pending-edits', (edits: PendingEdit[]) => broadcast('pending:updated', edits))
  service.on('commit-progress', (event) => broadcast('commit:progress', event))
  service.on('refresh-error', (event) => broadcast('refresh:error', event))
}
