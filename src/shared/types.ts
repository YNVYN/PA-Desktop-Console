/**
 * Shared types used by the Electron main process, the preload bridge, and the
 * React renderer. Keep this file free of Node/DOM APIs.
 */

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
export const DEFAULT_REQUEST_RETRIES = 2

export type AddressType = 'ip-netmask' | 'ip-range' | 'ip-wildcard' | 'fqdn'
export type RuleAction = 'allow' | 'deny' | 'drop' | 'reset-client' | 'reset-server'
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
}

export type NatTranslationType = 'none' | 'dynamic-ip-and-port' | 'dynamic-ip' | 'static-ip'

export interface NatSourceTranslation {
  type: NatTranslationType
  /** Used by dynamic-ip-and-port when translating to an egress interface address. */
  interfaceAddress?: string
  /** Used by dynamic-ip-and-port / dynamic-ip / static-ip. */
  translatedAddresses: string[]
  biDirectional?: boolean
}

export interface NatDestinationTranslation {
  translatedAddress?: string
  translatedPort?: string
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
  lastConnectedAt?: string
}

export interface SessionProfile extends ProfileSummary {}

export interface PendingEdit {
  id: string
  dataset: CrudDatasetName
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

export interface SshConnectRequest {
  port: number
  username: string
  password: string
  cols?: number
  rows?: number
  /** Full fingerprint previously shown to the user, e.g. SHA256:... */
  trustedFingerprint?: string
  /** Allow replacing an already recorded host key after explicit confirmation. */
  replaceHostKey?: boolean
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
