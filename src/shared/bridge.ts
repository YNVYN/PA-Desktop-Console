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
} from './types'

export interface PaBridge {
  bootstrap(): Promise<IpcResult<BootstrapResult>>
  login(request: LoginRequest): Promise<IpcResult<LoginResult>>
  loginWithApiKey(request: ApiKeyLoginRequest): Promise<IpcResult<LoginResult>>
  connect(profileId?: string): Promise<IpcResult<ConnectResult>>
  logout(forget?: boolean): Promise<IpcResult<{ profiles: ProfileSummary[] }>>
  forgetKey(): Promise<IpcResult<SessionProfile>>
  removeProfile(profileId?: string): Promise<IpcResult<{ profiles: ProfileSummary[] }>>
  updateProfile(patch: UpdateProfileRequest): Promise<IpcResult<SessionProfile>>
  getCache(): Promise<IpcResult<CacheState | null>>
  clearCache(): Promise<IpcResult<CacheState | null>>
  refresh(datasets?: DatasetName[]): Promise<IpcResult<RefreshResult>>
  createRecord(kind: CrudDatasetName, payload: unknown): Promise<IpcResult<DatasetUpdatedEvent>>
  updateRecord(
    kind: CrudDatasetName,
    originalName: string,
    payload: unknown
  ): Promise<IpcResult<DatasetUpdatedEvent>>
  deleteRecord(kind: CrudDatasetName, name: string): Promise<IpcResult<DatasetUpdatedEvent>>
  moveRule(
    kind: 'securityRules' | 'natRules',
    name: string,
    where: 'before' | 'after' | 'top' | 'bottom',
    destination?: string
  ): Promise<IpcResult<DatasetUpdatedEvent>>
  commit(request?: CommitRequest | string): Promise<IpcResult<CommitResult>>
  revertCandidateConfig(): Promise<IpcResult<{ clearedEdits: number }>>
  executeRawApi(request: RawApiRequest): Promise<IpcResult<RawApiResult>>
  listExtraConfig(section: ConfigSectionId, scope?: string): Promise<IpcResult<ConfigItem[]>>
  createExtraConfig(
    section: ConfigSectionId,
    payload: unknown,
    scope?: string
  ): Promise<IpcResult<ConfigItem>>
  updateExtraConfig(
    section: ConfigSectionId,
    originalName: string,
    payload: unknown,
    scope?: string
  ): Promise<IpcResult<ConfigItem>>
  deleteExtraConfig(
    section: ConfigSectionId,
    name: string,
    scope?: string
  ): Promise<IpcResult<void>>
  getVersionInfo(): Promise<IpcResult<RawApiResult>>
  runUserId(request: UserIdRequest): Promise<IpcResult<RawApiResult>>
  runReport(request: ReportRequest): Promise<IpcResult<RawApiResult>>
  importFile(request: FileTransferRequest): Promise<IpcResult<FileTransferResult>>
  exportFile(request: FileTransferRequest): Promise<IpcResult<FileTransferResult>>
  getDeviceSettings(): Promise<IpcResult<DeviceSystemSettings>>
  updateDeviceSettings(patch: DeviceSystemSettingsPatch): Promise<IpcResult<DeviceSystemSettings>>
  queryLogs(request: LogQueryRequest): Promise<IpcResult<LogQueryResult>>
  getActivities(): Promise<IpcResult<ActivityRecord[]>>
  clearActivities(): Promise<IpcResult<void>>
  openExternal(url: string): Promise<IpcResult<void>>
  showWebUi(): Promise<IpcResult<void>>
  hideWebUi(): Promise<IpcResult<void>>
  reloadWebUi(): Promise<IpcResult<void>>
  clearWebUiSession(): Promise<IpcResult<void>>
  clearWebUiCredentials(): Promise<IpcResult<SessionProfile>>
  setWebUiSaveCredentials(enabled: boolean): Promise<IpcResult<void>>
  onDataUpdated(callback: (event: DatasetUpdatedEvent) => void): void
  onPendingEditsUpdated(callback: (edits: PendingEdit[]) => void): void
  onCommitProgress(callback: (event: CommitProgressEvent) => void): void
  onWebUiStatus(callback: (status: WebUiStatus) => void): void
  onWebUiCredentialsUpdated(callback: (profile: SessionProfile) => void): void
  getProxySettings(): Promise<IpcResult<ProxySettings>>
  saveProxySettings(input: ProxySettingsInput): Promise<IpcResult<ProxySettings>>
  getUpdateState(): Promise<IpcResult<UpdateState>>
  setUpdateAutoCheck(enabled: boolean): Promise<IpcResult<UpdateSettings>>
  checkForUpdates(): Promise<IpcResult<UpdateState>>
  downloadUpdate(): Promise<IpcResult<UpdateState>>
  cancelUpdateDownload(): Promise<IpcResult<UpdateState>>
  installUpdate(): Promise<IpcResult<void>>
  onUpdateState(callback: (state: UpdateState) => void): () => void

  sshConnect(request: SshConnectRequest): Promise<IpcResult<SshConnectResult>>
  sshWrite(data: string): Promise<IpcResult<void>>
  sshResize(cols: number, rows: number): Promise<IpcResult<void>>
  sshDisconnect(): Promise<IpcResult<void>>
  getSshCredentials(): Promise<IpcResult<SshSavedCredentials | null>>
  saveSshCredentials(input: SshSaveCredentialsRequest): Promise<IpcResult<SshCredentialSaveResult>>
  clearSshCredentials(): Promise<IpcResult<void>>
  readClipboardText(): Promise<IpcResult<string>>
  writeClipboardText(text: string): Promise<IpcResult<void>>
  listSshCommands(): Promise<IpcResult<SshCommandSnippet[]>>
  saveSshCommand(input: SshCommandInput): Promise<IpcResult<SshCommandSnippet>>
  deleteSshCommand(id: string): Promise<IpcResult<void>>
  onSshData(callback: (event: SshDataEvent) => void): () => void
  onSshStatus(callback: (event: SshStatus) => void): () => void
}
