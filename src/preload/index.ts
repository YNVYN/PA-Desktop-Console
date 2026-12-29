import { contextBridge, ipcRenderer } from 'electron'
import type { PaBridge } from '../shared/bridge'
import type {
  ActivityRecord,
  ApiKeyLoginRequest,
  BootstrapResult,
  CacheState,
  CommitProgressEvent,
  FileTransferRequest,
  FileTransferResult,
  CommitRequest,
  CommitResult,
  ConfigItem,
  ConfigSectionId,
  ConnectResult,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  DeviceSystemSettings,
  DeviceSystemSettingsPatch,
  IpcResult,
  LoginRequest,
  LogQueryRequest,
  LogQueryResult,
  LoginResult,
  PendingEdit,
  ProfileSummary,
  RawApiRequest,
  RawApiResult,
  RefreshResult,
  ReportRequest,
  SessionProfile,
  SshCommandInput,
  SshCommandSnippet,
  SshConnectRequest,
  SshConnectResult,
  SshCredentialSaveResult,
  SshDataEvent,
  SshSaveCredentialsRequest,
  SshSavedCredentials,
  SshStatus,
  UpdateProfileRequest,
  UserIdRequest,
  WebUiStatus,
  ProxySettings,
  ProxySettingsInput,
  UpdateSettings,
  UpdateState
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
  commit: (request?: CommitRequest | string) => invoke<CommitResult>('commit:run', request),
  revertCandidateConfig: () => invoke<{ clearedEdits: number }>('commit:revert'),
  executeRawApi: (request: RawApiRequest) => invoke<RawApiResult>('api:raw', request),
  listExtraConfig: (section: ConfigSectionId, scope?: string) =>
    invoke<ConfigItem[]>('extra:list', section, scope),
  createExtraConfig: (section: ConfigSectionId, payload: unknown, scope?: string) =>
    invoke<ConfigItem>('extra:create', section, payload, scope),
  updateExtraConfig: (
    section: ConfigSectionId,
    originalName: string,
    payload: unknown,
    scope?: string
  ) => invoke<ConfigItem>('extra:update', section, originalName, payload, scope),
  deleteExtraConfig: (section: ConfigSectionId, name: string, scope?: string) =>
    invoke<void>('extra:delete', section, name, scope),
  getVersionInfo: () => invoke<RawApiResult>('api:version'),
  runUserId: (request: UserIdRequest) => invoke<RawApiResult>('api:userid', request),
  runReport: (request: ReportRequest) => invoke<RawApiResult>('api:report', request),
  importFile: (request: FileTransferRequest) => invoke<FileTransferResult>('api:import-file', request),
  exportFile: (request: FileTransferRequest) => invoke<FileTransferResult>('api:export-file', request),
  getDeviceSettings: () => invoke<DeviceSystemSettings>('device:settings:get'),
  updateDeviceSettings: (patch: DeviceSystemSettingsPatch) =>
    invoke<DeviceSystemSettings>('device:settings:update', patch),
  queryLogs: (request: LogQueryRequest) => invoke<LogQueryResult>('logs:query', request),
  getActivities: () => invoke<ActivityRecord[]>('activity:list'),
  clearActivities: () => invoke<void>('activity:clear'),
  openExternal: (url: string) => invoke<void>('system:open-external', url),
  sshConnect: (request: SshConnectRequest) => invoke<SshConnectResult>('ssh:connect', request),
  sshWrite: (data: string) => invoke<void>('ssh:write', data),
  sshResize: (cols: number, rows: number) => invoke<void>('ssh:resize', cols, rows),
  sshDisconnect: () => invoke<void>('ssh:disconnect'),
  getSshCredentials: () => invoke<SshSavedCredentials | null>('ssh:credentials:get'),
  saveSshCredentials: (input: SshSaveCredentialsRequest) =>
    invoke<SshCredentialSaveResult>('ssh:credentials:save', input),
  clearSshCredentials: () => invoke<void>('ssh:credentials:clear'),
  readClipboardText: () => invoke<string>('clipboard:read'),
  writeClipboardText: (text: string) => invoke<void>('clipboard:write', text),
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
  clearWebUiCredentials: () => invoke<SessionProfile>('webui:credentials:clear'),
  setWebUiSaveCredentials: (enabled: boolean) => invoke<void>('webui:save-credentials', enabled),
  onPendingEditsUpdated: (callback: (edits: PendingEdit[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: PendingEdit[]): void => {
      callback(payload)
    }
    ipcRenderer.on('pending:updated', listener)
  },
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
  },
  onWebUiCredentialsUpdated: (callback: (profile: SessionProfile) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: SessionProfile): void => {
      callback(payload)
    }
    ipcRenderer.on('webui:credentials-updated', listener)
  },
  getProxySettings: () => invoke<ProxySettings>('proxy:get'),
  saveProxySettings: (input: ProxySettingsInput) => invoke<ProxySettings>('proxy:set', input),
  getUpdateState: () => invoke<UpdateState>('updates:state'),
  setUpdateAutoCheck: (enabled: boolean) => invoke<UpdateSettings>('updates:auto-check', enabled),
  checkForUpdates: () => invoke<UpdateState>('updates:check'),
  downloadUpdate: () => invoke<UpdateState>('updates:download'),
  cancelUpdateDownload: () => invoke<UpdateState>('updates:cancel-download'),
  installUpdate: () => invoke<void>('updates:install'),
  onUpdateState: (callback: (state: UpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: UpdateState): void => {
      callback(payload)
    }
    ipcRenderer.on('updates:state', listener)
    return () => ipcRenderer.removeListener('updates:state', listener)
  }
}

contextBridge.exposeInMainWorld('pa', api)
