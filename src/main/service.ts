import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import type {
  ActivityRecord,
  ApiKeyLoginRequest,
  AddressGroup,
  AddressObject,
  BootstrapResult,
  CacheState,
  CommitProgressEvent,
  CommitResult,
  ConnectResult,
  CrudDatasetName,
  DatasetName,
  DatasetUpdatedEvent,
  DatasetValueMap,
  LoginRequest,
  LoginResult,
  NatRule,
  PendingEdit,
  ProfileSummary,
  RawApiRequest,
  SshCommandInput,
  SshCommandSnippet,
  RawApiResult,
  RefreshError,
  RefreshResult,
  SecurityRule,
  ServiceGroup,
  ServiceObject,
  SessionProfile,
  Snapshot,
  SystemInfo,
  UpdateProfileRequest
} from '../shared/types'
import {
  DATASET_NAMES,
  DEFAULT_REQUEST_RETRIES,
  DEFAULT_REQUEST_TIMEOUT_MS
} from '../shared/types'
import { PaError } from './errors'
import {
  buildAddressEntry,
  buildAddressGroupEntry,
  buildNatEntry,
  buildRuleEntry,
  buildServiceEntry,
  buildServiceGroupEntry,
  mergeAddressEntry,
  mergeAddressGroupEntry,
  mergeNatEntry,
  mergeRuleEntry,
  mergeServiceEntry,
  mergeServiceGroupEntry,
  normalizeAddress,
  normalizeAddressGroup,
  normalizeNatRule,
  normalizeRule,
  normalizeService,
  normalizeServiceGroup,
  serializeEntry,
  textOf,
  toArray,
  type XmlNode
} from './panosMappers'
import {
  PanosClient,
  jobToCommitResult,
  waitForCommitJob,
  vsysPath,
  type PanosApiResponse
} from './panosClient'
import { DataStore, type StoredProfile } from './store'
import {
  validateAddress,
  validateAddressGroup,
  validateName,
  validateNat,
  validateRule,
  validateService,
  validateServiceGroup
} from './validation'

const KIND_LABELS: Record<CrudDatasetName, string> = {
  addresses: '地址对象',
  addressGroups: '地址组',
  services: '服务对象',
  serviceGroups: '服务组',
  tags: '标签',
  securityRules: '安全策略',
  natRules: 'NAT 策略'
}

function emptySnapshot(): Snapshot {
  return {
    addresses: [],
    addressGroups: [],
    services: [],
    serviceGroups: [],
    tags: [],
    securityRules: [],
    natRules: [],
    zones: [],
    interfaces: []
  }
}

function emptyCache(profile: StoredProfile): CacheState {
  return {
    profileId: profile.id,
    host: profile.host,
    snapshot: emptySnapshot(),
    updatedAt: {},
    pendingEdits: [],
    savedAt: new Date().toISOString()
  }
}

export function normalizeTarget(input: string, fallbackPort = 443): { host: string; port: number } {
  let raw = input.trim()
  if (!raw) throw new PaError('VALIDATION', '防火墙地址不能为空')
  let port = fallbackPort
  let host = raw

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let url: URL
    try {
      url = new URL(raw)
    } catch {
      throw new PaError('VALIDATION', '防火墙地址格式不正确')
    }
    host = url.hostname
    port = url.port ? Number(url.port) : fallbackPort
  } else {
    raw = raw.replace(/\/.*$/, '')
    if (/^\[[^\]]+\](?::\d+)?$/.test(raw)) {
      const match = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw)
      host = match?.[1] ?? raw
      if (match?.[2]) port = Number(match[2])
    } else if (/^[^:]+:\d+$/.test(raw)) {
      const index = raw.lastIndexOf(':')
      host = raw.slice(0, index)
      port = Number(raw.slice(index + 1))
    }
  }

  host = host.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim()
  if (!host || /\s/.test(host) || /[<>&"'/\\]/.test(host)) {
    throw new PaError('VALIDATION', '防火墙地址格式不正确，请输入 IP 地址或主机名')
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PaError('VALIDATION', '端口必须是 1-65535 之间的整数')
  }
  return { host, port }
}

export class PaService extends EventEmitter {
  private store: DataStore
  private appVersion: string
  private profile: StoredProfile | null = null
  private client: PanosClient | null = null
  private cache: CacheState | null = null
  private inFlight = new Map<DatasetName, Promise<void>>()
  private cacheWrite: Promise<void> = Promise.resolve()
  private initialized = false

  constructor(store: DataStore, appVersion: string) {
    super()
    this.store = store
    this.appVersion = appVersion
  }

  async init(): Promise<void> {
    if (this.initialized) return
    await this.store.init()
    this.initialized = true
  }

  private requireClient(): PanosClient {
    if (!this.client || !this.profile) {
      throw new PaError('OFFLINE', '尚未连接到防火墙，请先登录')
    }
    return this.client
  }

  private requireCache(): CacheState {
    if (!this.cache) {
      if (this.profile) {
        this.cache = emptyCache(this.profile)
      } else {
        throw new PaError('OFFLINE', '尚未连接到防火墙，请先登录')
      }
    }
    return this.cache
  }

  private sessionProfile(profile: StoredProfile): SessionProfile {
    return this.store.sessionProfile(profile)
  }

  private async prepareCache(profile: StoredProfile, info?: SystemInfo): Promise<CacheState> {
    const loaded = await this.store.loadCache(profile.id)
    let cache: CacheState
    if (loaded && loaded.host === profile.host) {
      cache = {
        ...loaded,
        profileId: profile.id,
        host: profile.host,
        snapshot: { ...emptySnapshot(), ...loaded.snapshot },
        updatedAt: loaded.updatedAt ?? {},
        pendingEdits: loaded.pendingEdits ?? []
      }
    } else {
      cache = emptyCache(profile)
    }
    if (info) {
      cache.snapshot.info = info
      cache.updatedAt.info = new Date().toISOString()
      cache.hostname = info.hostname
    }
    cache.savedAt = new Date().toISOString()
    return cache
  }

  private async saveCache(): Promise<void> {
    if (!this.cache) return
    const snapshot = structuredClone(this.cache)
    this.cacheWrite = this.cacheWrite
      .then(() => this.store.saveCache(snapshot))
      .catch((error) => {
        console.error('Failed to persist cache', error)
      })
    await this.cacheWrite
  }

  async bootstrap(): Promise<BootstrapResult> {
    const active = this.store.getActiveProfile()
    const profiles = this.store.profileSummaries()
    let session: SessionProfile | null = null
    let cache: CacheState | null = null
    let autoConnecting = false

    if (active && this.store.hasSecret(active.id)) {
      const secret = await this.store.getSecret(active.id)
      if (secret?.secret) {
        this.profile = active
        this.client = this.newClient(active, secret.secret)
        cache = await this.prepareCache(active)
        this.cache = cache
        session = this.sessionProfile(active)
        autoConnecting = true
      }
    }

    return {
      appVersion: this.appVersion,
      profiles,
      activeProfileId: this.store.getActiveProfileId(),
      session,
      cache,
      autoConnecting
    }
  }

  private networkOptions(profile?: StoredProfile): { timeoutMs: number; maxRetries: number } {
    return {
      timeoutMs: profile?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      maxRetries: profile?.retries ?? DEFAULT_REQUEST_RETRIES
    }
  }

  private newClient(profile: StoredProfile, apiKey?: string): PanosClient {
    return new PanosClient({
      host: profile.host,
      port: profile.port,
      tlsVerify: profile.tlsVerify,
      apiKey,
      ...this.networkOptions(profile),
      userAgent: `PA-Console/${this.appVersion}`
    })
  }

  private isTransient(error: unknown): boolean {
    return error instanceof PaError && (error.code === 'NETWORK' || error.code === 'TIMEOUT')
  }

  async login(request: LoginRequest): Promise<LoginResult> {
    const target = normalizeTarget(request.host, request.port)
    const username = request.username.trim()
    if (!username) throw new PaError('VALIDATION', '用户名不能为空')
    if (!request.password) throw new PaError('VALIDATION', '密码不能为空')
    if (!Number.isInteger(request.port) || request.port < 1 || request.port > 65535) {
      throw new PaError('VALIDATION', '端口必须是 1-65535 之间的整数')
    }

    const existing =
      (request.profileId ? this.store.getProfile(request.profileId) : undefined) ??
      this.store
        .listProfiles()
        .find(
          (profile) =>
            profile.host === target.host &&
            profile.port === target.port &&
            profile.username === username
        )

    const client = new PanosClient({
      host: target.host,
      port: target.port,
      tlsVerify: request.tlsVerify,
      ...this.networkOptions(existing),
      userAgent: `PA-Console/${this.appVersion}`
    })

    await client.keygen(username, request.password)
    const info = await client.getSystemInfo()

    let vsys = request.vsys?.trim() || existing?.vsys || ''
    if (!vsys) {
      if (info.multiVsys) {
        try {
          const names = await client.fetchVsysList()
          vsys = names.includes('vsys1') ? 'vsys1' : names[0] ?? 'vsys1'
        } catch {
          vsys = 'vsys1'
        }
      } else {
        vsys = 'vsys1'
      }
    }

    const now = new Date().toISOString()
    const label = request.label?.trim() || existing?.label || info.hostname || target.host
    const profile: StoredProfile = {
      id: existing?.id ?? crypto.randomUUID(),
      label,
      host: target.host,
      port: target.port,
      username,
      tlsVerify: request.tlsVerify,
      vsys,
      timeoutMs: existing?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      retries: existing?.retries ?? DEFAULT_REQUEST_RETRIES,
      createdAt: existing?.createdAt ?? now,
      lastConnectedAt: now
    }

    await this.store.upsertProfile(profile, true)
    let keyStored = false
    if (request.rememberKey !== false) {
      keyStored = await this.store.saveSecret(profile.id, client.getApiKey() ?? '')
    } else {
      await this.store.forgetSecret(profile.id)
    }

    this.profile = profile
    this.client = client
    this.cache = await this.prepareCache(profile, info)
    await this.saveCache()

    return {
      profile: this.sessionProfile(profile),
      info,
      keyStored,
      cache: this.cache
    }
  }

  async loginWithApiKey(request: ApiKeyLoginRequest): Promise<LoginResult> {
    const target = normalizeTarget(request.host, request.port)
    if (!Number.isInteger(request.port) || request.port < 1 || request.port > 65535) {
      throw new PaError('VALIDATION', '端口必须是 1-65535 之间的整数')
    }
    const apiKey = request.apiKey.replace(/\s+/g, '')
    if (!apiKey) throw new PaError('VALIDATION', 'API 密钥不能为空')
    if (apiKey.length > 4096) throw new PaError('VALIDATION', 'API 密钥长度异常')

    const requestedUsername = request.username?.trim()
    const existing =
      (request.profileId ? this.store.getProfile(request.profileId) : undefined) ??
      this.store
        .listProfiles()
        .find(
          (profile) =>
            profile.host === target.host &&
            profile.port === target.port &&
            (!requestedUsername || profile.username === requestedUsername)
        )

    const client = new PanosClient({
      host: target.host,
      port: target.port,
      tlsVerify: request.tlsVerify,
      apiKey,
      ...this.networkOptions(existing),
      userAgent: `PA-Console/${this.appVersion}`
    })
    const info = await client.getSystemInfo()

    const username = requestedUsername || existing?.username || 'API Key'
    let vsys = request.vsys?.trim() || existing?.vsys || ''
    if (!vsys) {
      if (info.multiVsys) {
        try {
          const names = await client.fetchVsysList()
          vsys = names.includes('vsys1') ? 'vsys1' : names[0] ?? 'vsys1'
        } catch {
          vsys = 'vsys1'
        }
      } else {
        vsys = 'vsys1'
      }
    }

    const now = new Date().toISOString()
    const label = request.label?.trim() || existing?.label || info.hostname || target.host
    const profile: StoredProfile = {
      id: existing?.id ?? crypto.randomUUID(),
      label,
      host: target.host,
      port: target.port,
      username,
      tlsVerify: request.tlsVerify,
      vsys,
      timeoutMs: existing?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      retries: existing?.retries ?? DEFAULT_REQUEST_RETRIES,
      createdAt: existing?.createdAt ?? now,
      lastConnectedAt: now
    }

    await this.store.upsertProfile(profile, true)
    let keyStored = false
    if (request.rememberKey !== false) {
      keyStored = await this.store.saveSecret(profile.id, apiKey)
    } else {
      await this.store.forgetSecret(profile.id)
    }

    this.profile = profile
    this.client = client
    this.cache = await this.prepareCache(profile, info)
    await this.saveCache()

    return {
      profile: this.sessionProfile(profile),
      info,
      keyStored,
      cache: this.cache
    }
  }

  async connectSaved(profileId?: string): Promise<ConnectResult> {
    const profile = profileId ? this.store.getProfile(profileId) : this.store.getActiveProfile()
    if (!profile) throw new PaError('AUTH', '没有可连接的设备配置')
    const secret = await this.store.getSecret(profile.id)
    if (!secret?.secret) throw new PaError('AUTH', '该设备没有保存的 API 密钥，请输入用户名和密码登录')

    const client = this.newClient(profile, secret.secret)
    let info: SystemInfo
    try {
      info = await client.getSystemInfo()
    } catch (error) {
      if (error instanceof PaError && error.code === 'AUTH') {
        await this.store.forgetSecret(profile.id)
        if (this.profile?.id === profile.id) {
          this.profile = null
          this.client = null
          this.cache = null
        }
      }
      throw error
    }

    const now = new Date().toISOString()
    const updated = await this.store.updateProfile(profile.id, { lastConnectedAt: now })
    const activeProfile = updated ?? profile
    await this.store.setActiveProfile(activeProfile.id)
    this.profile = activeProfile
    this.client = client
    this.cache = await this.prepareCache(activeProfile, info)
    await this.saveCache()

    return {
      profile: this.sessionProfile(activeProfile),
      info,
      cache: this.cache
    }
  }

  async logout(forget = false): Promise<{ profiles: ProfileSummary[] }> {
    if (forget && this.profile) {
      await this.store.forgetSecret(this.profile.id)
    }
    this.client = null
    this.profile = null
    this.cache = null
    this.inFlight.clear()
    return { profiles: this.store.profileSummaries() }
  }

  async removeProfile(profileId?: string): Promise<void> {
    const id = profileId ?? this.profile?.id
    if (!id) return
    if (this.profile?.id === id) {
      this.client = null
      this.profile = null
      this.cache = null
    }
    await this.store.removeProfile(id)
  }

  async updateProfile(patch: UpdateProfileRequest): Promise<SessionProfile> {
    if (!this.profile) throw new PaError('OFFLINE', '尚未连接设备')
    const current = this.profile
    const label = patch.label?.trim() || current.label
    if (label.length > 80) throw new PaError('VALIDATION', '设备名称不能超过 80 个字符')
    const vsys = patch.vsys?.trim() || current.vsys
    if (!vsys) throw new PaError('VALIDATION', 'vsys 不能为空')
    const tlsVerify = patch.tlsVerify ?? current.tlsVerify
    const timeoutMs = patch.timeoutMs ?? current.timeoutMs
    if (!Number.isFinite(timeoutMs) || timeoutMs < 5_000 || timeoutMs > 120_000) {
      throw new PaError('VALIDATION', '请求超时必须在 5-120 秒之间')
    }
    const retries = patch.retries ?? current.retries
    if (!Number.isInteger(retries) || retries < 0 || retries > 5) {
      throw new PaError('VALIDATION', '重试次数必须是 0-5 之间的整数')
    }

    const updated = await this.store.updateProfile(current.id, {
      label,
      tlsVerify,
      vsys,
      timeoutMs: Math.round(timeoutMs),
      retries
    })
    if (!updated) throw new PaError('NOT_FOUND', '设备配置不存在')
    this.profile = updated

    if (
      this.client &&
      (tlsVerify !== current.tlsVerify ||
        timeoutMs !== current.timeoutMs ||
        retries !== current.retries)
    ) {
      const secret = await this.store.getSecret(current.id)
      this.client = this.newClient(updated, secret?.secret)
    }
    if (vsys !== current.vsys) {
      this.cache = emptyCache(updated)
      this.inFlight.clear()
      await this.saveCache()
    }
    return this.sessionProfile(updated)
  }

  getSshTarget(): { profileId: string; host: string; username: string } | null {
    if (!this.profile) return null
    return {
      profileId: this.profile.id,
      host: this.profile.host,
      username: this.profile.username
    }
  }

  listSshCommands(): SshCommandSnippet[] {
    return this.store.listSshCommands()
  }

  saveSshCommand(input: SshCommandInput): Promise<SshCommandSnippet> {
    return this.store.saveSshCommand(input)
  }

  deleteSshCommand(id: string): Promise<void> {
    return this.store.deleteSshCommand(id)
  }

  getWebUiTarget(): { profileId: string; host: string; port: number; tlsVerify: boolean } | null {
    if (!this.profile) return null
    return {
      profileId: this.profile.id,
      host: this.profile.host,
      port: this.profile.port,
      tlsVerify: this.profile.tlsVerify
    }
  }

  async executeRawApi(request: RawApiRequest): Promise<RawApiResult> {
    const client = this.requireClient()
    const started = Date.now()
    let response: PanosApiResponse
    const action = request.action
    const need = (value: string | undefined, label: string): string => {
      const trimmed = (value ?? '').trim()
      if (!trimmed) throw new PaError('VALIDATION', label)
      return trimmed
    }
    const xpath = request.xpath?.trim() ?? ''
    let write = false

    if (action === 'op') {
      const command = need(request.command, '请输入要执行的运行命令 XML')
      response = await client.op(command, { retryable: false })
    } else {
      if (!xpath) throw new PaError('VALIDATION', 'XPath 不能为空')
      switch (action) {
        case 'get':
          response = await client.configGet(xpath, request.running === true)
          break
        case 'show':
          response = await client.configShow(xpath, request.running === true)
          break
        case 'complete':
          response = await client.configComplete(xpath)
          break
        case 'set':
          response = await client.configSet(xpath, need(request.element, '请输入 XML 元素'))
          write = true
          break
        case 'edit':
          response = await client.configEdit(xpath, need(request.element, '请输入 XML 元素'))
          write = true
          break
        case 'delete':
          response = await client.configDelete(xpath)
          write = true
          break
        case 'move': {
          const where = request.where ?? 'after'
          if (!['before', 'after', 'top', 'bottom'].includes(where)) {
            throw new PaError('VALIDATION', '无效的移动位置')
          }
          response = await client.configMove(
            xpath,
            where,
            where === 'before' || where === 'after'
              ? need(request.dst, '相对移动必须指定目标 XPath')
              : undefined
          )
          write = true
          break
        }
        case 'rename':
          response = await client.configRename(xpath, need(request.newname, '请输入新名称'))
          write = true
          break
        case 'clone':
          response = await client.configClone(
            xpath,
            need(request.from, '请输入克隆源名称'),
            need(request.newname, '请输入克隆后的新名称')
          )
          write = true
          break
        default:
          throw new PaError('VALIDATION', '不支持的 API 操作')
      }

      if (write) {
        await this.recordActivity(
          'API 工作台',
          `${action} 写入配置节点 ${xpath}`,
          'success',
          'rawApi',
          xpath
        )
      }
    }

    return {
      raw: response.raw,
      elapsedMs: Date.now() - started,
      summary: response.lines[0] || '操作成功'
    }
  }

  getCache(): CacheState | null {
    return this.cache
  }

  listProfiles(): ProfileSummary[] {
    return this.store.profileSummaries()
  }

  async clearCache(): Promise<CacheState | null> {
    if (!this.profile) return null
    await this.store.clearCache(this.profile.id)
    if (this.cache) {
      const info = this.cache.snapshot.info
      this.cache = emptyCache(this.profile)
      if (info) this.cache.snapshot.info = info
      this.cache.pendingEdits = []
      this.cache.updatedAt = info ? { info: new Date().toISOString() } : {}
      this.inFlight.clear()
    }
    return this.cache
  }

  private emitData<K extends DatasetName>(dataset: K): DatasetUpdatedEvent<K> {
    const cache = this.requireCache()
    const updatedAt = new Date().toISOString()
    cache.updatedAt[dataset] = updatedAt
    const event: DatasetUpdatedEvent<K> = {
      dataset,
      data: cache.snapshot[dataset] as DatasetValueMap[K],
      updatedAt
    }
    this.emit('data', event)
    return event
  }

  private async refreshOne(dataset: DatasetName): Promise<void> {
    const existing = this.inFlight.get(dataset)
    if (existing) return existing
    const task = this.fetchDataset(dataset)
      .then(async (data) => {
        const cache = this.requireCache()
        // TypeScript cannot correlate the generic union here; each branch above
        // returns the correct runtime shape for the dataset key.
        ;(cache.snapshot as Record<string, unknown>)[dataset] = data
        if (dataset === 'info') {
          cache.snapshot.info = data as SystemInfo
          cache.hostname = (data as SystemInfo).hostname
        }
        await this.saveCache()
        this.emitData(dataset)
      })
      .finally(() => {
        this.inFlight.delete(dataset)
      })
    this.inFlight.set(dataset, task)
    return task
  }

  private fetchDataset(dataset: DatasetName): Promise<DatasetValueMap[DatasetName]> {
    const client = this.requireClient()
    const vsys = this.profile?.vsys ?? 'vsys1'
    switch (dataset) {
      case 'info':
        return client.getSystemInfo()
      case 'addresses':
        return client.fetchAddresses(vsys)
      case 'addressGroups':
        return client.fetchAddressGroups(vsys)
      case 'services':
        return client.fetchServices(vsys)
      case 'serviceGroups':
        return client.fetchServiceGroups(vsys)
      case 'tags':
        return client.fetchTags(vsys)
      case 'securityRules':
        return client.fetchSecurityRules(vsys)
      case 'natRules':
        return client.fetchNatRules(vsys)
      case 'zones':
        return client.fetchZones(vsys)
      case 'interfaces':
        return client.fetchInterfaces()
    }
  }

  async refresh(datasets?: DatasetName[]): Promise<RefreshResult> {
    this.requireClient()
    this.requireCache()
    const names = datasets && datasets.length > 0 ? datasets : DATASET_NAMES
    const queue = [...names]
    const updated: DatasetName[] = []
    const errors: RefreshError[] = []
    const started = Date.now()

    const worker = async (): Promise<void> => {
      while (queue.length > 0) {
        const name = queue.shift()
        if (!name) break
        try {
          await this.refreshOne(name)
          updated.push(name)
        } catch (error) {
          const paError = error as PaError
          errors.push({
            dataset: name,
            code: paError?.code ?? 'UNKNOWN',
            message: paError?.message ?? '加载失败'
          })
          this.emit('refresh-error', { dataset: name, code: paError?.code, message: paError?.message })
        }
      }
    }

    const concurrency = Math.min(4, names.length)
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    if (this.cache) {
      this.cache.savedAt = new Date().toISOString()
      await this.saveCache()
    }
    return { updated, errors, durationMs: Date.now() - started }
  }

  private collectionXPath(kind: CrudDatasetName): string {
    const base = vsysPath(this.profile?.vsys ?? 'vsys1')
    switch (kind) {
      case 'addresses':
        return `${base}/address`
      case 'addressGroups':
        return `${base}/address-group`
      case 'services':
        return `${base}/service`
      case 'serviceGroups':
        return `${base}/service-group`
      case 'tags':
        return `${base}/tag`
      case 'securityRules':
        return `${base}/rulebase/security/rules`
      case 'natRules':
        return `${base}/rulebase/nat/rules`
    }
  }

  private rowXPath(kind: CrudDatasetName, name: string): string {
    return `${this.collectionXPath(kind)}/entry[@name='${name}']`
  }

  private getList(kind: CrudDatasetName): any[] {
    const cache = this.requireCache()
    const value = (cache.snapshot as Record<string, unknown>)[kind]
    if (Array.isArray(value)) return value
    const created: unknown[] = []
    ;(cache.snapshot as Record<string, unknown>)[kind] = created
    return created
  }

  private normalizePayload(kind: CrudDatasetName, payload: unknown): any {
    switch (kind) {
      case 'addresses':
        return validateAddress(payload as AddressObject)
      case 'addressGroups':
        return validateAddressGroup(payload as AddressGroup)
      case 'services':
        return validateService(payload as ServiceObject)
      case 'serviceGroups':
        return validateServiceGroup(payload as ServiceGroup)
      case 'tags': {
        const raw = typeof payload === 'string' ? payload : (payload as { name?: string })?.name
        return validateName(raw, '标签名称')
      }
      case 'securityRules':
        return validateRule(payload as SecurityRule)
      case 'natRules':
        return validateNat(payload as NatRule)
    }
  }

  private buildEntry(kind: CrudDatasetName, data: any): XmlNode {
    switch (kind) {
      case 'addresses':
        return buildAddressEntry(data)
      case 'addressGroups':
        return buildAddressGroupEntry(data)
      case 'services':
        return buildServiceEntry(data)
      case 'serviceGroups':
        return buildServiceGroupEntry(data)
      case 'tags':
        return { '@_name': data }
      case 'securityRules':
        return buildRuleEntry(data)
      case 'natRules':
        return buildNatEntry(data)
    }
  }

  private mergeEntry(kind: CrudDatasetName, raw: XmlNode, data: any): XmlNode {
    switch (kind) {
      case 'addresses':
        return mergeAddressEntry(raw, data)
      case 'addressGroups':
        return mergeAddressGroupEntry(raw, data)
      case 'services':
        return mergeServiceEntry(raw, data)
      case 'serviceGroups':
        return mergeServiceGroupEntry(raw, data)
      case 'securityRules':
        return mergeRuleEntry(raw, data)
      case 'natRules':
        return mergeNatEntry(raw, data)
      case 'tags':
        throw new PaError('VALIDATION', '标签不支持编辑内容，请删除后重新创建')
    }
  }

  private async getRawEntry(kind: CrudDatasetName, name: string): Promise<XmlNode | null> {
    const response = await this.requireClient().configGet(this.rowXPath(kind, name))
    const result = response.result as XmlNode | undefined
    if (!result) return null
    const entry = toArray(result.entry)[0]
    if (entry && typeof entry === 'object') return entry as XmlNode
    if (typeof result === 'object' && '@_name' in result) {
      return result
    }
    return null
  }

  private normalizedEntry(kind: CrudDatasetName, entry: XmlNode): unknown {
    switch (kind) {
      case 'addresses':
        return normalizeAddress(entry)
      case 'addressGroups':
        return normalizeAddressGroup(entry)
      case 'services':
        return normalizeService(entry)
      case 'serviceGroups':
        return normalizeServiceGroup(entry)
      case 'tags':
        return textOf(entry['@_name'])
      case 'securityRules':
        return normalizeRule(entry)
      case 'natRules':
        return normalizeNatRule(entry)
    }
  }

  private async confirmCreated(
    kind: CrudDatasetName,
    name: string,
    data: any
  ): Promise<'match' | 'different' | 'absent' | 'unknown'> {
    try {
      const raw = await this.getRawEntry(kind, name)
      if (!raw) return 'absent'
      const normalized = this.normalizedEntry(kind, raw)
      return JSON.stringify(normalized) === JSON.stringify(data) ? 'match' : 'different'
    } catch {
      return 'unknown'
    }
  }

  private addPending(kind: CrudDatasetName, name: string, action: PendingEdit['action']): void {
    const cache = this.requireCache()
    cache.pendingEdits.push({
      id: crypto.randomUUID(),
      dataset: kind,
      name,
      action,
      time: new Date().toISOString()
    })
    if (cache.pendingEdits.length > 500) cache.pendingEdits = cache.pendingEdits.slice(-500)
  }

  private async recordActivity(
    action: string,
    summary: string,
    status: ActivityRecord['status'] = 'success',
    dataset?: string,
    name?: string
  ): Promise<void> {
    try {
      await this.store.addActivity({
        action,
        summary,
        status,
        dataset,
        name,
        hostname: this.cache?.hostname ?? this.profile?.label
      })
    } catch (error) {
      console.error('Failed to record activity', error)
    }
  }

  private async finishMutation<K extends CrudDatasetName>(
    kind: K,
    data: any,
    name: string,
    action: PendingEdit['action'],
    activityAction: string,
    activitySummary: string
  ): Promise<DatasetUpdatedEvent> {
    this.addPending(kind, name, action)
    await this.saveCache()
    await this.recordActivity(activityAction, activitySummary, 'success', kind, name)
    return this.emitData(kind)
  }

  async createRecord(kind: CrudDatasetName, payload: unknown): Promise<DatasetUpdatedEvent> {
    const client = this.requireClient()
    const data = this.normalizePayload(kind, payload)
    const name: string = kind === 'tags' ? data : data.name
    const list = this.getList(kind)
    if (list.some((item) => (kind === 'tags' ? item : item.name) === name)) {
      throw new PaError('CONFLICT', `${KIND_LABELS[kind]}“${name}”已存在`)
    }
    if (await this.getRawEntry(kind, name)) {
      throw new PaError('CONFLICT', `${KIND_LABELS[kind]}“${name}”已存在`)
    }
    const entry = this.buildEntry(kind, data)
    const element = serializeEntry(entry)
    const xpath = this.collectionXPath(kind)
    try {
      await client.configSet(xpath, element)
    } catch (error) {
      if (!this.isTransient(error)) throw error
      // A dropped connection after the request was written is ambiguous. Never
      // blindly re-create: first ask the device whether the object arrived.
      await new Promise((resolve) => setTimeout(resolve, 700))
      let state = await this.confirmCreated(kind, name, data)
      if (state === 'match') {
        list.push(data)
        return this.finishMutation(
          kind,
          data,
          name,
          'create',
          '创建',
          `创建${KIND_LABELS[kind]}“${name}”（网络中断后核对成功）`
        )
      }
      if (state === 'different') {
        throw new PaError(
          'CONFLICT',
          `创建请求结果不确定：${KIND_LABELS[kind]}“${name}”已存在但内容与本次请求不一致，请刷新后检查`
        )
      }
      if (state === 'unknown') {
        throw new PaError(
          'NETWORK',
          `创建请求网络中断，无法确认${KIND_LABELS[kind]}“${name}”是否已创建；请刷新列表后再决定是否重试`
        )
      }
      // Confirmed absent once, so a single retry is safe.
      try {
        await client.configSet(xpath, element)
      } catch (retryError) {
        if (!this.isTransient(retryError)) throw retryError
        await new Promise((resolve) => setTimeout(resolve, 900))
        state = await this.confirmCreated(kind, name, data)
        if (state === 'match') {
          list.push(data)
          return this.finishMutation(
            kind,
            data,
            name,
            'create',
            '创建',
            `创建${KIND_LABELS[kind]}“${name}”（网络中断后核对成功）`
          )
        }
        throw new PaError(
          'NETWORK',
          `创建${KIND_LABELS[kind]}“${name}”时网络中断，设备状态尚未确认；请刷新列表后检查`,
          [retryError instanceof Error ? retryError.message : String(retryError)]
        )
      }
    }
    list.push(data)
    return this.finishMutation(kind, data, name, 'create', '创建', `创建${KIND_LABELS[kind]}“${name}”`)
  }

  async updateRecord(kind: CrudDatasetName, originalName: string, payload: unknown): Promise<DatasetUpdatedEvent> {
    const client = this.requireClient()
    const data = this.normalizePayload(kind, payload)
    const name: string = kind === 'tags' ? data : data.name
    if (name !== originalName) {
      throw new PaError('VALIDATION', '不支持在此处重命名对象，请保持名称不变')
    }
    if (kind === 'tags') {
      throw new PaError('VALIDATION', '标签不支持编辑内容，请删除后重新创建')
    }
    const raw = await this.getRawEntry(kind, originalName)
    if (!raw) throw new PaError('NOT_FOUND', `${KIND_LABELS[kind]}“${originalName}”不存在`)
    const merged = this.mergeEntry(kind, raw, data)
    await client.configEdit(this.rowXPath(kind, originalName), serializeEntry(merged))
    const list = this.getList(kind)
    const index = list.findIndex((item) => item.name === originalName)
    if (index >= 0) {
      list[index] = data
    } else {
      list.push(data)
    }
    return this.finishMutation(kind, data, name, 'update', '修改', `修改${KIND_LABELS[kind]}“${name}”`)
  }

  async deleteRecord(kind: CrudDatasetName, name: string): Promise<DatasetUpdatedEvent> {
    const client = this.requireClient()
    if (kind === 'securityRules' || kind === 'natRules') {
      validateName(name, KIND_LABELS[kind])
    }
    const raw = await this.getRawEntry(kind, name)
    if (!raw) throw new PaError('NOT_FOUND', `${KIND_LABELS[kind]}“${name}”不存在`)
    await client.configDelete(this.rowXPath(kind, name))
    const list = this.getList(kind)
    const index = list.findIndex((item) => (kind === 'tags' ? item : item.name) === name)
    if (index >= 0) list.splice(index, 1)
    return this.finishMutation(kind, null, name, 'delete', '删除', `删除${KIND_LABELS[kind]}“${name}”`)
  }

  async moveRule(
    kind: 'securityRules' | 'natRules',
    name: string,
    where: 'before' | 'after' | 'top' | 'bottom',
    destination?: string
  ): Promise<DatasetUpdatedEvent> {
    const client = this.requireClient()
    const list = this.getList(kind) as Array<{ name: string }>
    const currentIndex = list.findIndex((item) => item.name === name)
    if (currentIndex < 0) throw new PaError('NOT_FOUND', `策略“${name}”不存在`)
    if (where === 'before' || where === 'after') {
      if (!destination) throw new PaError('VALIDATION', '请指定参照策略')
      if (destination === name) throw new PaError('VALIDATION', '不能相对于自身移动策略')
      if (!list.some((item) => item.name === destination)) {
        throw new PaError('NOT_FOUND', `参照策略“${destination}”不存在`)
      }
    }
    await client.configMove(
      this.rowXPath(kind, name),
      where,
      where === 'before' || where === 'after' ? destination : undefined
    )
    const [moved] = list.splice(currentIndex, 1)
    if (where === 'top') {
      list.unshift(moved)
    } else if (where === 'bottom') {
      list.push(moved)
    } else {
      const targetIndex = list.findIndex((item) => item.name === destination)
      list.splice(where === 'before' ? targetIndex : targetIndex + 1, 0, moved)
    }
    return this.finishMutation(
      kind,
      null,
      name,
      'move',
      '移动',
      `调整${KIND_LABELS[kind]}“${name}”顺序`
    )
  }

  async commit(description?: string): Promise<CommitResult> {
    const client = this.requireClient()
    this.requireCache()
    const message = (description ?? '').trim()
    if (message.length > 255) throw new PaError('VALIDATION', '提交说明不能超过 255 个字符')
    const started = Date.now()

    const progress = (event: CommitProgressEvent): void => {
      this.emit('commit-progress', event)
    }

    progress({ stage: 'starting', message: '正在启动提交任务...' })
    let baselineIds = new Set<string>()
    try {
      baselineIds = new Set((await client.listJobs()).map((job) => job.id))
    } catch {
      // The commit itself is still attempted; a known baseline is only needed
      // to recover when the commit request's response is lost.
    }

    let jobId = ''
    try {
      const response = await client.commit(message)
      jobId = textOf(response.result?.job)
    } catch (error) {
      if (this.isTransient(error)) {
        progress({
          stage: 'starting',
          message: '提交请求连接中断，正在向设备核对是否已生成提交任务...'
        })
        await new Promise((resolve) => setTimeout(resolve, 900))
        try {
          const jobs = await client.listJobs()
          const fresh = jobs.filter(
            (job) =>
              job.type.toLowerCase() === 'commit' &&
              !baselineIds.has(job.id) &&
              (!message || job.description === message)
          )
          if (fresh.length === 1) {
            jobId = fresh[0].id
            progress({
              stage: 'queued',
              jobId,
              progress: fresh[0].progress,
              message: `网络中断后已恢复提交任务 ${jobId}`
            })
          }
        } catch {
          // Fall through to the original transport error below.
        }
      }
      if (!jobId) {
        const hint = this.isTransient(error)
          ? '提交请求网络中断，无法确认设备是否已启动提交任务；请先到“任务/API 工作台”核对，避免重复提交'
          : (error as Error).message
        const wrapped =
          this.isTransient(error) && (error as Error).message !== hint
            ? new PaError('NETWORK', hint, [(error as Error).message])
            : error
        progress({ stage: 'error', message: hint })
        await this.recordActivity('提交配置', `提交失败：${hint}`, 'error', 'commit')
        throw wrapped
      }
    }

    if (!jobId) {
      const lines = ['没有待提交的更改']
      const noChanges = /no changes|nothing to commit|no pending changes/i.test(lines.join(' '))
      const result: CommitResult = {
        status: 'FIN',
        result: 'OK',
        progress: 100,
        details: lines,
        warnings: [],
        durationMs: Date.now() - started,
        message: noChanges ? '没有需要提交的更改' : '配置提交完成'
      }
      progress({
        stage: noChanges ? 'noop' : 'success',
        message: result.message,
        details: lines,
        progress: 100
      })
      if (noChanges) {
        if (this.cache) this.cache.pendingEdits = []
        await this.saveCache()
      }
      await this.recordActivity('提交配置', result.message, 'success', 'commit')
      return result
    }

    progress({ stage: 'queued', jobId, progress: 0, message: `提交任务 ${jobId} 已进入队列` })
    let lastProgress = -1
    try {
      const job = await waitForCommitJob(
        client,
        jobId,
        (current) => {
          if (current.progress !== lastProgress || current.finished) {
            lastProgress = current.progress
            progress({
              stage: 'running',
              jobId,
              progress: current.progress,
              message: current.details[current.details.length - 1] || `正在提交（${current.progress}%）`,
              details: current.details,
              warnings: current.warnings
            })
          }
        },
        {
          onTransient: (error) => {
            progress({
              stage: 'running',
              jobId,
              progress: Math.max(0, lastProgress),
              message: `提交任务状态读取中断，正在自动重试：${error.message}`
            })
          }
        }
      )
      const result = jobToCommitResult(job, started)
      if (!job.succeeded) {
        progress({
          stage: 'error',
          jobId,
          progress: job.progress,
          message: job.details.join('；') || '配置提交失败',
          details: job.details,
          warnings: job.warnings
        })
        await this.recordActivity('提交配置', `提交失败（任务 ${jobId}）`, 'error', 'commit')
        throw new PaError('API', job.details.join('；') || '配置提交失败', [...job.details, ...job.warnings])
      }

      if (this.cache) this.cache.pendingEdits = []
      await this.saveCache()
      await this.recordActivity('提交配置', `配置已提交（任务 ${job.id}）`, 'success', 'commit')
      progress({
        stage: 'success',
        jobId,
        progress: job.progress,
        message: '配置提交成功',
        details: job.details,
        warnings: job.warnings
      })
      return result
    } catch (error) {
      if (error instanceof PaError && error.code === 'TIMEOUT') {
        progress({ stage: 'error', jobId, message: error.message })
        await this.recordActivity('提交配置', `等待提交任务超时（任务 ${jobId}）`, 'error', 'commit')
      }
      throw error
    }
  }

  getActivities(): ActivityRecord[] {
    return this.store.getActivities()
  }

  async clearActivities(): Promise<void> {
    await this.store.clearActivities()
  }

  async forgetKey(): Promise<SessionProfile> {
    if (!this.profile) throw new PaError('OFFLINE', '尚未连接设备')
    await this.store.forgetSecret(this.profile.id)
    return this.sessionProfile(this.profile)
  }
}
