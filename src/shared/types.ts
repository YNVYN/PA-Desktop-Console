/**
 * Shared types used by the Electron main process, the preload bridge, and the
 * React renderer. Keep this file free of Node/DOM APIs.
 */

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
export const DEFAULT_REQUEST_RETRIES = 2

export type AddressType = 'ip-netmask' | 'ip-range' | 'ip-wildcard' | 'fqdn'
export type RuleAction = 'allow' | 'deny' | 'drop' | 'reset-client' | 'reset-server' | 'reset-both'
export type RuleMoveWhere = 'before' | 'after' | 'top' | 'bottom'

export interface AddressObject {
  name: string
  type: AddressType
  value: string
  description: string
  tags: string[]
}

export interface AddressGroup {
  name: string
  mode: 'static' | 'dynamic'
  members: string[]
  filter: string
  description: string
  tags: string[]
}

export interface ServiceObject {
  name: string
  protocol: 'tcp' | 'udp'
  port: string
  sourcePort: string
  description: string
  tags: string[]
}

export interface ServiceGroup {
  name: string
  members: string[]
  tags: string[]
}

export interface SecurityRule {
  name: string
  description: string
  tags: string[]
  fromZones: string[]
  toZones: string[]
  sources: string[]
  destinations: string[]
  sourceUsers: string[]
  categories: string[]
  applications: string[]
  services: string[]
  action: RuleAction | string
  logSetting: string
  schedule: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
  ruleType?: 'universal' | 'intrazone' | 'interzone' | string
  logStart?: boolean
  logEnd?: boolean
  icmpUnreachable?: boolean
  disableServerResponseInspection?: boolean
  groupTag?: string
}

export type NatTranslationType =
  | 'none'
  | 'dynamic-ip-and-port'
  | 'persistent-dynamic-ip-and-port'
  | 'dynamic-ip'
  | 'static-ip'

export interface NatSourceTranslation {
  type: NatTranslationType
  /** Used by dynamic-ip-and-port / persistent-dynamic-ip-and-port when translating to an egress interface address. */
  interfaceAddress?: string
  /** Used by dynamic-ip-and-port / persistent-dynamic-ip-and-port / dynamic-ip / static-ip. */
  translatedAddresses: string[]
  /** Optional fallback for dynamic-ip source translation. */
  fallbackTranslatedAddresses?: string[]
  fallbackInterfaceAddress?: string
  biDirectional?: boolean
}

export interface NatDestinationTranslation {
  translatedAddress?: string
  translatedPort?: string
  dnsRewrite?: boolean
  dnsRewriteDirection?: 'reverse' | 'forward'
}

export interface NatDynamicDestinationTranslation {
  translatedAddress?: string
  translatedPort?: string
  distribution?: string
}

export interface NatRule {
  name: string
  description: string
  tags: string[]
  fromZones: string[]
  toZones: string[]
  sources: string[]
  destinations: string[]
  service: string
  toInterface: string
  sourceTranslation: NatSourceTranslation
  destinationTranslation: NatDestinationTranslation
  dynamicDestinationTranslation?: NatDynamicDestinationTranslation
  natType?: 'ipv4' | 'nat64' | 'nptv6' | string
  haBinding?: 'primary' | 'both' | '0' | '1' | string
  groupTag?: string
  disabled: boolean
}

export interface SystemInfo {
  hostname: string
  ipAddress: string
  publicIpAddress: string
  netmask: string
  defaultGateway: string
  macAddress: string
  model: string
  serial: string
  swVersion: string
  uptime: string
  time: string
  deviceName: string
  family: string
  multiVsys: boolean
  operationalMode: string
  advancedRouting: boolean
  appVersion: string
  threatVersion: string
  logdbVersion: string
  vmCores: string
  vmMemory: string
  cpuId: string
  uuid: string
}

export type DatasetName =
  | 'info'
  | 'addresses'
  | 'addressGroups'
  | 'services'
  | 'serviceGroups'
  | 'tags'
  | 'securityRules'
  | 'natRules'
  | 'zones'
  | 'interfaces'

export const DATASET_NAMES: DatasetName[] = [
  'info',
  'addresses',
  'addressGroups',
  'services',
  'serviceGroups',
  'tags',
  'securityRules',
  'natRules',
  'zones',
  'interfaces'
]

export type CrudDatasetName =
  | 'addresses'
  | 'addressGroups'
  | 'services'
  | 'serviceGroups'
  | 'tags'
  | 'securityRules'
  | 'natRules'

export interface Snapshot {
  info?: SystemInfo
  addresses: AddressObject[]
  addressGroups: AddressGroup[]
  services: ServiceObject[]
  serviceGroups: ServiceGroup[]
  tags: string[]
  securityRules: SecurityRule[]
  natRules: NatRule[]
  zones: string[]
  interfaces: string[]
}

export type DatasetValueMap = {
  info: SystemInfo
  addresses: AddressObject[]
  addressGroups: AddressGroup[]
  services: ServiceObject[]
  serviceGroups: ServiceGroup[]
  tags: string[]
  securityRules: SecurityRule[]
  natRules: NatRule[]
  zones: string[]
  interfaces: string[]
}

export type CrudValueMap = {
  addresses: AddressObject
  addressGroups: AddressGroup
  services: ServiceObject
  serviceGroups: ServiceGroup
  tags: string
  securityRules: SecurityRule
  natRules: NatRule
}

export interface ProfileSummary {
  id: string
  label: string
  host: string
  port: number
  username: string
  tlsVerify: boolean
  vsys: string
  timeoutMs: number
  retries: number
  hasSavedKey: boolean
  hasSavedWebUiCredential: boolean
  lastConnectedAt?: string
}

export interface SessionProfile extends ProfileSummary {}

export interface PendingEdit {
  id: string
  dataset: string
  name: string
  action: 'create' | 'update' | 'delete' | 'move'
  time: string
}

export interface CacheState {
  profileId: string
  host: string
  hostname?: string
  snapshot: Partial<Snapshot>
  updatedAt: Partial<Record<DatasetName, string>>
  pendingEdits: PendingEdit[]
  savedAt: string
}

export interface ActivityRecord {
  id: string
  time: string
  action: string
  summary: string
  status: 'success' | 'error'
  dataset?: string
  name?: string
  hostname?: string
}

export interface LoginRequest {
  host: string
  port: number
  username: string
  password: string
  tlsVerify: boolean
  vsys?: string
  label?: string
  rememberKey?: boolean
  /** Store the Web UI username/password encrypted for login-page autofill. */
  saveWebUiCredentials?: boolean
  profileId?: string
}

export interface ApiKeyLoginRequest {
  host: string
  port: number
  apiKey: string
  tlsVerify: boolean
  /** Optional display name / real administrator account for the saved profile. */
  username?: string
  vsys?: string
  label?: string
  rememberKey?: boolean
  profileId?: string
}

export interface LoginResult {
  profile: SessionProfile
  info: SystemInfo
  keyStored: boolean
  cache: CacheState
}

export interface ConnectResult {
  profile: SessionProfile
  info: SystemInfo
  cache: CacheState
}

export interface BootstrapResult {
  appVersion: string
  profiles: ProfileSummary[]
  activeProfileId: string | null
  session: SessionProfile | null
  cache: CacheState | null
  /** True when a saved API key was decrypted and the renderer should verify it. */
  autoConnecting: boolean
}

export interface RefreshError {
  dataset: DatasetName
  code: string
  message: string
}

export interface RefreshResult {
  updated: DatasetName[]
  errors: RefreshError[]
  durationMs: number
}

export interface DatasetUpdatedEvent<K extends DatasetName = DatasetName> {
  dataset: K
  data: DatasetValueMap[K]
  updatedAt: string
}

export interface UpdateProfileRequest {
  label?: string
  tlsVerify?: boolean
  vsys?: string
  timeoutMs?: number
  retries?: number
}

export interface CommitProgressEvent {
  stage: 'starting' | 'queued' | 'running' | 'success' | 'error' | 'noop'
  jobId?: string
  progress?: number
  message?: string
  details?: string[]
  warnings?: string[]
}

export interface CommitPartialOptions {
  /** Exclude device and network configuration from the partial commit. */
  deviceAndNetworkExcluded?: boolean
  /** Exclude shared objects from the partial commit. */
  sharedObjectsExcluded?: boolean
  /** Commit only admin-level changes for these administrator names. */
  admins?: string[]
}

export interface CommitRequest {
  description?: string
  /** Include <force/> to stop non-commit jobs before committing. */
  force?: boolean
  /** Send action=partial with a <partial> element in the commit command. */
  partial?: CommitPartialOptions
}

export interface CommitResult {
  jobId?: string
  status: string
  result: string
  progress: number
  details: string[]
  warnings: string[]
  durationMs: number
  message: string
}

export type ErrorCode =
  | 'AUTH'
  | 'NETWORK'
  | 'TLS'
  | 'TIMEOUT'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'API'
  | 'OFFLINE'
  | 'SSH'
  | 'SSH_AUTH'
  | 'SSH_HOST_KEY'
  | 'UNKNOWN'

export interface IpcError {
  code: ErrorCode | string
  message: string
  details?: string[]
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError }

export interface CachedResult {
  cache: CacheState | null
}

export interface ActivityResult {
  items: ActivityRecord[]
}

export type Language = 'zh-CN' | 'en'

export type RawApiAction =
  | 'get'
  | 'show'
  | 'complete'
  | 'set'
  | 'edit'
  | 'delete'
  | 'move'
  | 'rename'
  | 'clone'
  | 'override'
  | 'multi-move'
  | 'multi-clone'
  | 'op'

export interface RawApiRequest {
  action: RawApiAction
  xpath?: string
  element?: string
  running?: boolean
  where?: 'before' | 'after' | 'top' | 'bottom'
  dst?: string
  newname?: string
  from?: string
  command?: string
  vsys?: string
  /** Optional per-request transport timeout for long-running operational commands. */
  timeoutMs?: number
}

export interface RawApiResult {
  raw: string
  elapsedMs: number
  summary: string
}

export interface WebUiStatus {
  state: 'loading' | 'ready' | 'failed' | 'hidden'
  url?: string
  message?: string
}

export type SshStatusState = 'disconnected' | 'connecting' | 'connected' | 'closed' | 'error'


export type ConfigSectionId =
  | 'applications'
  | 'applicationGroups'
  | 'externalLists'
  | 'zones'
  | 'ethernetInterfaces'
  | 'loopbackInterfaces'
  | 'tunnelInterfaces'
  | 'virtualRouters'
  | 'staticRoutes'

export type ConfigFieldKind = 'text' | 'textarea' | 'select' | 'number' | 'list'

export interface ConfigFieldOption {
  value: string
  label: string
}

export interface ConfigFieldMeta {
  key: string
  label: string
  kind: ConfigFieldKind
  required?: boolean
  hint?: string
  placeholder?: string
  options?: ConfigFieldOption[]
  defaultValue?: string
  /** Render only when another field currently has one of these values. */
  visibleWhen?: { key: string; values: string[] }
}

export interface ConfigListColumn {
  key: string
  label: string
}

export interface ConfigSectionMeta {
  id: ConfigSectionId
  title: string
  group: 'objects' | 'network'
  eyebrow: string
  description: string
  nameLabel?: string
  namePlaceholder?: string
  nameHint?: string
  fields: ConfigFieldMeta[]
  listColumns: ConfigListColumn[]
  /** Section rows live under a named virtual router (the UI supplies a scope). */
  scopeLabel?: string
  note?: string
}

export type ConfigFieldValue = string | string[]

export interface ConfigItem {
  name: string
  values: Record<string, ConfigFieldValue>
}

export interface DeviceSystemSettings {
  hostname: string
  domain: string
  timezone: string
  locale: string
  loginBanner: string
  dnsPrimary: string
  dnsSecondary: string
  ntpPrimary: string
  ntpSecondary: string
}

export type DeviceSystemSettingsPatch = Partial<DeviceSystemSettings>

export type LogType =
  | 'system'
  | 'traffic'
  | 'threat'
  | 'config'
  | 'url'
  | 'wildfire'
  | 'hipmatch'
  | 'globalprotect'
  | 'data'
  | 'corr'
  | 'corr-detail'
  | 'corr-categ'
  | 'userid'
  | 'auth'
  | 'gtp'
  | 'external'
  | 'iptag'
  | 'decryption'
  | 'tunnel'

export interface LogQueryRequest {
  logType: LogType
  query: string
  count: number
  skip?: number
  dir?: 'backward' | 'forward'
}

export interface LogField {
  label: string
  value: string
  /** Raw XML field key (or dotted key path) so the UI can localize the label. */
  key?: string
}

export interface LogRecord {
  id: string
  time: string
  summary: string
  fields: LogField[]
  /**
   * Raw log fields keyed by XML tag name (plus dotted paths for nested
   * values). Classic WebUI log columns are rendered from these keys.
   */
  values: Record<string, string>
}


export interface FileTransferRequest {
  /** Official type=import/export category, e.g. configuration or tech-support. */
  category: string
  /** Additional official query/form parameters (certificate-name, vsys, from, ...). */
  params?: Record<string, string>
}

export interface FileTransferResult {
  canceled?: boolean
  saved?: boolean
  raw?: string
  bytes?: number
  filePath?: string
  summary: string
  elapsedMs: number
}

export interface UserIdRequest {
  /** Raw uid-message XML document sent as cmd. */
  cmd: string
  /** Optional vsys target (some PAN-OS versions accept vsys as a parameter). */
  vsys?: string
}

export interface ReportRequest {
  reporttype: 'dynamic' | 'predefined' | 'custom'
  reportname: string
  /** For dynamic/custom reports, e.g. last-hour, last-24-hours, last-7-days. */
  period?: string
  /** Alternative explicit window; use + instead of a space in timestamps. */
  starttime?: string
  endtime?: string
  topn?: number
}

export interface LogQueryResult {
  logType: LogType
  query: string
  count: number
  records: LogRecord[]
}

export interface SshConnectRequest {
  port: number
  username: string
  password: string
  cols?: number
  rows?: number
  /** Use the SSH password saved for the current device profile. */
  useSavedPassword?: boolean
  /** Full fingerprint previously shown to the user, e.g. SHA256:... */
  trustedFingerprint?: string
  /** Allow replacing an already recorded host key after explicit confirmation. */
  replaceHostKey?: boolean
}

/** Renderer-visible metadata for saved SSH credentials. The password is never returned here. */
export interface SshSavedCredentials {
  port: number
  username: string
  hasPassword: boolean
  encrypted: boolean
}

export interface SshSaveCredentialsRequest {
  port: number
  username: string
  password: string
}

export interface SshCredentialSaveResult {
  stored: boolean
  encrypted: boolean
}

export interface SshConnectResult {
  fingerprint: string
  host: string
  port: number
  username: string
}

export interface SshStatus {
  state: SshStatusState
  host?: string
  port?: number
  username?: string
  fingerprint?: string
  message?: string
}

export interface SshDataEvent {
  data: string
}

export interface SshCommandSnippet {
  id: string
  label: string
  command: string
  createdAt: string
  updatedAt: string
}

export interface SshCommandInput {
  id?: string
  label: string
  command: string
}

export type ProxyProtocol = 'http' | 'https' | 'socks5'

/** Renderer-visible proxy configuration. Passwords are never returned to the renderer. */
export interface ProxySettings {
  enabled: boolean
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  hasPassword: boolean
  verifyTls: boolean
  useForApi: boolean
  useForSsh: boolean
  useForWebUi: boolean
  useForUpdates: boolean
}

export interface ProxySettingsInput {
  enabled: boolean
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  /** Omit or leave empty to keep an existing password. */
  password?: string
  clearPassword?: boolean
  verifyTls: boolean
  useForApi: boolean
  useForSsh: boolean
  useForWebUi: boolean
  useForUpdates: boolean
}

export interface UpdateSettings {
  autoCheck: boolean
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  autoCheck: boolean
  /** MSI/portable/development installs can check for updates but must be installed manually. */
  manualOnly: boolean
  latestVersion?: string
  releaseName?: string
  releaseUrl?: string
  publishedAt?: string
  assetName?: string
  downloadedBytes?: number
  totalBytes?: number
  progress?: number
  error?: string
  checkedAt?: string
}
