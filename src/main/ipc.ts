import { BrowserWindow, ipcMain, shell } from 'electron'
import type {
  ApiKeyLoginRequest,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  LoginRequest,
  RawApiAction,
  RawApiRequest,
  SshCommandInput,
  SshConnectRequest,
  UpdateProfileRequest
} from '../shared/types'
import { DATASET_NAMES } from '../shared/types'
import { PaError, runIpc } from './errors'
import type { PaService } from './service'
import type { WebUiController } from './webUi'
import type { SshManager } from './sshManager'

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
    command: text('command')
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
    trustedFingerprint:
      typeof input.trustedFingerprint === 'string' ? input.trustedFingerprint : undefined,
    replaceHostKey: input.replaceHostKey === true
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
  ssh?: SshManager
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

  ipcMain.handle('commit:run', (_event, description?: string) =>
    runIpc(() => service.commit(description))
  )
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
  ipcMain.handle('webui:clear-session', (event) =>
    runIpc(async () => {
      const target = service.getWebUiTarget()
      if (webUi && target) {
        await webUi.clearSession(target.profileId)
        webUi.hide(windowFor(event.sender))
      }
    })
  )


  ipcMain.handle('ssh:connect', (event, request: unknown) =>
    runIpc(() => {
      if (!ssh) throw new PaError('OFFLINE', 'SSH 功能不可用')
      const target = service.getSshTarget()
      if (!target) throw new PaError('OFFLINE', '尚未连接到防火墙，请先登录')
      return ssh.connect(windowFor(event.sender), target.host, toSshConnectRequest(request))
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

  service.on('data', (event: DatasetUpdatedEvent) => broadcast('data:updated', event))
  service.on('commit-progress', (event) => broadcast('commit:progress', event))
  service.on('refresh-error', (event) => broadcast('refresh:error', event))
}
