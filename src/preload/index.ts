import { contextBridge, ipcRenderer } from 'electron'
import type { PaBridge } from '../shared/bridge'
import type {
  ActivityRecord,
  ApiKeyLoginRequest,
  BootstrapResult,
  CacheState,
  CommitProgressEvent,
  CommitResult,
  ConnectResult,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  IpcResult,
  LoginRequest,
  LoginResult,
  ProfileSummary,
  RawApiRequest,
  RawApiResult,
  RefreshResult,
  SessionProfile,
  SshCommandInput,
  SshCommandSnippet,
  SshConnectRequest,
  SshConnectResult,
  SshDataEvent,
  SshStatus,
  UpdateProfileRequest,
  WebUiStatus
} from '../shared/types'

const invoke = <T>(channel: string, ...args: unknown[]): Promise<IpcResult<T>> =>
  ipcRenderer.invoke(channel, ...args) as Promise<IpcResult<T>>

const api: PaBridge = {
  bootstrap: () => invoke<BootstrapResult>('app:bootstrap'),
  login: (request: LoginRequest) => invoke<LoginResult>('auth:login', request),
  loginWithApiKey: (request: ApiKeyLoginRequest) =>
    invoke<LoginResult>('auth:login-key', request),
  connect: (profileId?: string) => invoke<ConnectResult>('auth:connect', profileId),
  logout: (forget?: boolean) => invoke<{ profiles: ProfileSummary[] }>('auth:logout', forget),
  forgetKey: () => invoke<SessionProfile>('auth:forget-key'),
  removeProfile: (profileId?: string) =>
    invoke<{ profiles: ProfileSummary[] }>('profile:remove', profileId),
  updateProfile: (patch: UpdateProfileRequest) =>
    invoke<SessionProfile>('profile:update', patch),
  getCache: () => invoke<CacheState | null>('cache:get'),
  clearCache: () => invoke<CacheState | null>('cache:clear'),
  refresh: (datasets?: DatasetName[]) => invoke<RefreshResult>('data:refresh', datasets),
  createRecord: (kind: CrudDatasetName, payload: unknown) =>
    invoke<DatasetUpdatedEvent>('data:create', kind, payload),
  updateRecord: (kind: CrudDatasetName, originalName: string, payload: unknown) =>
    invoke<DatasetUpdatedEvent>('data:update', kind, originalName, payload),
  deleteRecord: (kind: CrudDatasetName, name: string) =>
    invoke<DatasetUpdatedEvent>('data:delete', kind, name),
  moveRule: (
    kind: 'securityRules' | 'natRules',
    name: string,
    where: 'before' | 'after' | 'top' | 'bottom',
    destination?: string
  ) => invoke<DatasetUpdatedEvent>('rule:move', kind, name, where, destination),
  commit: (description?: string) => invoke<CommitResult>('commit:run', description),
  executeRawApi: (request: RawApiRequest) => invoke<RawApiResult>('api:raw', request),
  getActivities: () => invoke<ActivityRecord[]>('activity:list'),
  clearActivities: () => invoke<void>('activity:clear'),
  openExternal: (url: string) => invoke<void>('system:open-external', url),
  sshConnect: (request: SshConnectRequest) => invoke<SshConnectResult>('ssh:connect', request),
  sshWrite: (data: string) => invoke<void>('ssh:write', data),
  sshResize: (cols: number, rows: number) => invoke<void>('ssh:resize', cols, rows),
  sshDisconnect: () => invoke<void>('ssh:disconnect'),
  listSshCommands: () => invoke<SshCommandSnippet[]>('ssh:commands:list'),
  saveSshCommand: (input: SshCommandInput) => invoke<SshCommandSnippet>('ssh:commands:save', input),
  deleteSshCommand: (id: string) => invoke<void>('ssh:commands:delete', id),
  onSshData: (callback: (event: SshDataEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: SshDataEvent): void => {
      callback(payload)
    }
    ipcRenderer.on('ssh:data', listener)
    return () => ipcRenderer.removeListener('ssh:data', listener)
  },
  onSshStatus: (callback: (status: SshStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: SshStatus): void => {
      callback(payload)
    }
    ipcRenderer.on('ssh:status', listener)
    return () => ipcRenderer.removeListener('ssh:status', listener)
  },
  showWebUi: () => invoke<void>('webui:show'),
  hideWebUi: () => invoke<void>('webui:hide'),
  reloadWebUi: () => invoke<void>('webui:reload'),
  clearWebUiSession: () => invoke<void>('webui:clear-session'),
  onDataUpdated: (callback: (event: DatasetUpdatedEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: DatasetUpdatedEvent): void => {
      callback(payload)
    }
    ipcRenderer.on('data:updated', listener)
  },
  onCommitProgress: (callback: (event: CommitProgressEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: CommitProgressEvent): void => {
      callback(payload)
    }
    ipcRenderer.on('commit:progress', listener)
  },
  onWebUiStatus: (callback: (status: WebUiStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: WebUiStatus): void => {
      callback(payload)
    }
    ipcRenderer.on('webui:status', listener)
  }
}

contextBridge.exposeInMainWorld('pa', api)
