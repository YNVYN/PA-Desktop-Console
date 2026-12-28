import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { safeStorage } from 'electron'
import { DEFAULT_REQUEST_RETRIES, DEFAULT_REQUEST_TIMEOUT_MS } from '../shared/types'
import type {
  ActivityRecord,
  CacheState,
  ProfileSummary,
  SessionProfile,
  SshCommandInput,
  SshCommandSnippet,
  SshCredentialSaveResult,
  SshSavedCredentials,
  ProxyProtocol,
  ProxySettings,
  ProxySettingsInput,
  UpdateSettings
} from '../shared/types'
import { PaError } from './errors'
import type { ProxyRuntime } from './proxy'

export interface StoredProfile {
  id: string
  label: string
  host: string
  port: number
  username: string
  tlsVerify: boolean
  vsys: string
  timeoutMs: number
  retries: number
  createdAt: string
  lastConnectedAt?: string
}

interface ProfilesFile {
  activeProfileId: string | null
  profiles: StoredProfile[]
}

interface SecretFile {
  [profileId: string]: string
}

interface StoredSshCredential {
  port: number
  username: string
  /** Base64 safeStorage ciphertext, or plaintext only in the explicit dev mode. */
  password: string
  encrypted: boolean
}

interface StoredSshCredentialFile {
  [profileId: string]: StoredSshCredential
}

export interface SshCredential {
  port: number
  username: string
  password: string
  encrypted: boolean
}

interface StoredWebUiCredential {
  /** Base64 safeStorage ciphertext of { username, password }, or dev-mode base64. */
  payload: string
  encrypted: boolean
}

interface StoredWebUiCredentialFile {
  [profileId: string]: StoredWebUiCredential
}

export interface WebUiCredential {
  username: string
  password: string
  encrypted: boolean
}

interface StoredProxy {
  enabled: boolean
  protocol: ProxyProtocol
  host: string
  port: number
  username: string
  /** Base64 safeStorage ciphertext, or plaintext only in the explicit dev mode. */
  password?: string
  encrypted?: boolean
  verifyTls: boolean
  useForApi: boolean
  useForSsh: boolean
  useForWebUi: boolean
  useForUpdates: boolean
}

interface StoredUpdateSettings {
  autoCheck: boolean
}

export interface SecretResult {
  secret: string
  encrypted: boolean
}

export class DataStore {
  private baseDir: string
  private profiles: ProfilesFile = { activeProfileId: null, profiles: [] }
  private secrets: SecretFile = {}
  private activities: ActivityRecord[] = []
  private sshCommands: SshCommandSnippet[] = []
  private sshKnownHosts: Record<string, string> = {}
  private sshCredentials: StoredSshCredentialFile = {}
  private webUiCredentials: StoredWebUiCredentialFile = {}
  private proxy: StoredProxy = {
    enabled: false,
    protocol: 'http',
    host: '',
    port: 8080,
    username: '',
    verifyTls: true,
    useForApi: true,
    useForSsh: true,
    useForWebUi: true,
    useForUpdates: true
  }
  private updateSettings: StoredUpdateSettings = { autoCheck: true }
  private loaded = false

  constructor(baseDir: string) {
    this.baseDir = baseDir
  }

  async init(): Promise<void> {
    if (this.loaded) return
    await fs.mkdir(this.baseDir, { recursive: true })
    const profiles = await this.readJson<ProfilesFile>(this.profilesPath, {
      activeProfileId: null,
      profiles: []
    })
    this.profiles = {
      activeProfileId: profiles.activeProfileId ?? null,
      profiles: Array.isArray(profiles.profiles)
        ? profiles.profiles.map((profile) => ({
            ...profile,
            timeoutMs:
              Number.isFinite(Number(profile.timeoutMs)) && Number(profile.timeoutMs) > 0
                ? Number(profile.timeoutMs)
                : DEFAULT_REQUEST_TIMEOUT_MS,
            retries:
              Number.isInteger(Number(profile.retries)) && Number(profile.retries) >= 0
                ? Number(profile.retries)
                : DEFAULT_REQUEST_RETRIES
          }))
        : []
    }
    const secrets = await this.readJson<SecretFile>(this.secretsPath, {})
    this.secrets = secrets && typeof secrets === 'object' ? secrets : {}
    const activities = await this.readJson<ActivityRecord[]>(this.activityPath, [])
    this.activities = Array.isArray(activities) ? activities.slice(0, 200) : []
    const sshCommands = await this.readJson<{ commands?: SshCommandSnippet[] }>(this.sshCommandsPath, {
      commands: []
    })
    this.sshCommands = Array.isArray(sshCommands.commands)
      ? sshCommands.commands
          .filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              typeof item.label === 'string' &&
              typeof item.command === 'string'
          )
          .slice(0, 500)
      : []
    const knownHosts = await this.readJson<Record<string, string>>(this.sshKnownHostsPath, {})
    this.sshKnownHosts =
      knownHosts && typeof knownHosts === 'object' && !Array.isArray(knownHosts) ? knownHosts : {}

    const credentialFile = await this.readJson<Record<string, Partial<StoredSshCredential>>>(
      this.sshCredentialsPath,
      {}
    )
    const credentials: StoredSshCredentialFile = {}
    if (credentialFile && typeof credentialFile === 'object' && !Array.isArray(credentialFile)) {
      for (const [profileId, item] of Object.entries(credentialFile)) {
        const port = Number(item?.port)
        if (
          item &&
          typeof item.username === 'string' &&
          item.username &&
          typeof item.password === 'string' &&
          item.password &&
          typeof item.encrypted === 'boolean' &&
          Number.isInteger(port) &&
          port >= 1 &&
          port <= 65535
        ) {
          credentials[profileId] = {
            port,
            username: item.username,
            password: item.password,
            encrypted: item.encrypted
          }
        }
      }
    }
    this.sshCredentials = credentials

    const webUiCredentialFile = await this.readJson<Record<string, Partial<StoredWebUiCredential>>>(
      this.webUiCredentialsPath,
      {}
    )
    const webUiCredentials: StoredWebUiCredentialFile = {}
    if (webUiCredentialFile && typeof webUiCredentialFile === 'object' && !Array.isArray(webUiCredentialFile)) {
      for (const [profileId, item] of Object.entries(webUiCredentialFile)) {
        if (item && typeof item.payload === 'string' && item.payload && typeof item.encrypted === 'boolean') {
          webUiCredentials[profileId] = { payload: item.payload, encrypted: item.encrypted }
        }
      }
    }
    this.webUiCredentials = webUiCredentials

    const storedProxy = await this.readJson<Partial<StoredProxy>>(this.proxyPath, {})
    if (storedProxy && typeof storedProxy === 'object' && !Array.isArray(storedProxy)) {
      const protocol: ProxyProtocol = ['http', 'https', 'socks5'].includes(String(storedProxy.protocol))
        ? (storedProxy.protocol as ProxyProtocol)
        : 'http'
      const proxyPort = Number(storedProxy.port)
      const username = typeof storedProxy.username === 'string' ? storedProxy.username : ''
      const hasPassword = typeof storedProxy.password === 'string' && storedProxy.password.length > 0
      this.proxy = {
        enabled: storedProxy.enabled === true,
        protocol,
        host: typeof storedProxy.host === 'string' ? storedProxy.host : '',
        port: Number.isInteger(proxyPort) && proxyPort >= 1 && proxyPort <= 65535 ? proxyPort : 8080,
        username,
        ...(hasPassword
          ? { password: storedProxy.password, encrypted: storedProxy.encrypted === true }
          : {}),
        verifyTls: storedProxy.verifyTls !== false,
        useForApi: storedProxy.useForApi !== false,
        useForSsh: storedProxy.useForSsh !== false,
        useForWebUi: storedProxy.useForWebUi !== false,
        useForUpdates: storedProxy.useForUpdates !== false
      }
    }
    const storedUpdates = await this.readJson<Partial<StoredUpdateSettings>>(
      this.updateSettingsPath,
      {}
    )
    this.updateSettings = {
      autoCheck: storedUpdates?.autoCheck !== false
    }
    this.loaded = true
  }

  private get profilesPath(): string {
    return path.join(this.baseDir, 'profiles.json')
  }

  private get secretsPath(): string {
    return path.join(this.baseDir, 'secrets.json')
  }

  private get activityPath(): string {
    return path.join(this.baseDir, 'activity.json')
  }

  private get sshCommandsPath(): string {
    return path.join(this.baseDir, 'ssh-commands.json')
  }

  private get sshKnownHostsPath(): string {
    return path.join(this.baseDir, 'ssh-known-hosts.json')
  }

  private get sshCredentialsPath(): string {
    return path.join(this.baseDir, 'ssh-credentials.json')
  }

  private get webUiCredentialsPath(): string {
    return path.join(this.baseDir, 'webui-credentials.json')
  }

  private get proxyPath(): string {
    return path.join(this.baseDir, 'proxy.json')
  }

  private get updateSettingsPath(): string {
    return path.join(this.baseDir, 'update-settings.json')
  }

  private sshHostKey(host: string, port: number): string {
    return `${host}|${port}`
  }

  private cachePath(profileId: string): string {
    return path.join(this.baseDir, `cache-${profileId}.json`)
  }

  private async readJson<T>(file: string, fallback: T): Promise<T> {
    try {
      const raw = await fs.readFile(file, 'utf8')
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  }

  private async writeJson(file: string, value: unknown): Promise<void> {
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 })
    await fs.rename(temp, file)
  }

  listProfiles(): StoredProfile[] {
    return this.profiles.profiles.map((profile) => ({ ...profile }))
  }

  profileSummaries(): ProfileSummary[] {
    return this.listProfiles().map((profile) => ({
      ...profile,
      hasSavedKey: Boolean(this.secrets[profile.id]),
      hasSavedWebUiCredential: Boolean(this.webUiCredentials[profile.id])
    }))
  }

  sessionProfile(profile: StoredProfile): SessionProfile {
    return {
      ...profile,
      hasSavedKey: Boolean(this.secrets[profile.id]),
      hasSavedWebUiCredential: Boolean(this.webUiCredentials[profile.id])
    }
  }

  getProfile(id: string): StoredProfile | undefined {
    return this.profiles.profiles.find((profile) => profile.id === id)
  }

  getActiveProfile(): StoredProfile | undefined {
    const id = this.profiles.activeProfileId
    if (!id) return undefined
    return this.getProfile(id)
  }

  getActiveProfileId(): string | null {
    return this.profiles.activeProfileId
  }

  async setActiveProfile(id: string | null): Promise<void> {
    this.profiles.activeProfileId = id
    await this.writeJson(this.profilesPath, this.profiles)
  }

  async upsertProfile(profile: StoredProfile, makeActive = true): Promise<void> {
    const index = this.profiles.profiles.findIndex((item) => item.id === profile.id)
    if (index >= 0) {
      this.profiles.profiles[index] = profile
    } else {
      this.profiles.profiles.push(profile)
    }
    if (makeActive) this.profiles.activeProfileId = profile.id
    await this.writeJson(this.profilesPath, this.profiles)
  }

  async updateProfile(id: string, patch: Partial<StoredProfile>): Promise<StoredProfile | undefined> {
    const index = this.profiles.profiles.findIndex((item) => item.id === id)
    if (index < 0) return undefined
    this.profiles.profiles[index] = { ...this.profiles.profiles[index], ...patch, id }
    await this.writeJson(this.profilesPath, this.profiles)
    return this.profiles.profiles[index]
  }

  async removeProfile(id: string): Promise<void> {
    this.profiles.profiles = this.profiles.profiles.filter((item) => item.id !== id)
    if (this.profiles.activeProfileId === id) this.profiles.activeProfileId = null
    delete this.secrets[id]
    delete this.sshCredentials[id]
    delete this.webUiCredentials[id]
    await Promise.all([
      this.writeJson(this.profilesPath, this.profiles),
      this.writeJson(this.secretsPath, this.secrets),
      this.writeJson(this.sshCredentialsPath, this.sshCredentials),
      this.writeJson(this.webUiCredentialsPath, this.webUiCredentials),
      fs.rm(this.cachePath(id), { force: true })
    ])
  }

  /**
   * Stores the API key. On Windows safeStorage uses DPAPI. We never persist
   * passwords. If secure storage is unavailable, the key is kept in memory for
   * this session only unless the developer explicitly opts into a plaintext
   * store via PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS=1.
   */
  async saveSecret(profileId: string, secret: string): Promise<boolean> {
    let payload: string
    let encrypted = true
    try {
      if (safeStorage.isEncryptionAvailable()) {
        payload = safeStorage.encryptString(secret).toString('base64')
      } else if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
        payload = Buffer.from(secret, 'utf8').toString('base64')
        encrypted = false
      } else {
        return false
      }
    } catch {
      return false
    }
    this.secrets[profileId] = payload
    await this.writeJson(this.secretsPath, this.secrets)
    return encrypted
  }

  async getSecret(profileId: string): Promise<SecretResult | null> {
    const payload = this.secrets[profileId]
    if (!payload) return null
    try {
      const buffer = Buffer.from(payload, 'base64')
      if (safeStorage.isEncryptionAvailable()) {
        try {
          return { secret: safeStorage.decryptString(buffer), encrypted: true }
        } catch {
          if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS !== '1') return null
        }
      }
      if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
        return { secret: buffer.toString('utf8'), encrypted: false }
      }
      return null
    } catch {
      return null
    }
  }

  async forgetSecret(profileId: string): Promise<void> {
    if (!this.secrets[profileId]) return
    delete this.secrets[profileId]
    await this.writeJson(this.secretsPath, this.secrets)
  }

  hasSecret(profileId: string): boolean {
    return Boolean(this.secrets[profileId])
  }

  async loadCache(profileId: string): Promise<CacheState | null> {
    const state = await this.readJson<CacheState | null>(this.cachePath(profileId), null)
    if (!state || typeof state !== 'object') return null
    return {
      profileId,
      host: typeof state.host === 'string' ? state.host : '',
      hostname: state.hostname,
      snapshot: state.snapshot && typeof state.snapshot === 'object' ? state.snapshot : {},
      updatedAt: state.updatedAt && typeof state.updatedAt === 'object' ? state.updatedAt : {},
      pendingEdits: Array.isArray(state.pendingEdits) ? state.pendingEdits : [],
      savedAt: typeof state.savedAt === 'string' ? state.savedAt : new Date().toISOString()
    }
  }

  async saveCache(state: CacheState): Promise<void> {
    await this.writeJson(this.cachePath(state.profileId), state)
  }

  async clearCache(profileId: string): Promise<void> {
    await fs.rm(this.cachePath(profileId), { force: true })
  }

  getActivities(): ActivityRecord[] {
    return this.activities.map((item) => ({ ...item }))
  }

  async addActivity(record: Omit<ActivityRecord, 'id' | 'time'>): Promise<ActivityRecord> {
    const entry: ActivityRecord = {
      ...record,
      id: crypto.randomUUID(),
      time: new Date().toISOString()
    }
    this.activities.unshift(entry)
    this.activities = this.activities.slice(0, 200)
    await this.writeJson(this.activityPath, this.activities)
    return entry
  }

  async clearActivities(): Promise<void> {
    this.activities = []
    await this.writeJson(this.activityPath, this.activities)
  }

  listSshCommands(): SshCommandSnippet[] {
    return this.sshCommands.map((item) => ({ ...item }))
  }

  async saveSshCommand(input: SshCommandInput): Promise<SshCommandSnippet> {
    const label = input.label.trim()
    const command = input.command.replace(/\r\n/g, '\n').trim()
    if (!label) throw new PaError('VALIDATION', '命令名称不能为空')
    if (label.length > 80) throw new PaError('VALIDATION', '命令名称不能超过 80 个字符')
    if (!command) throw new PaError('VALIDATION', '命令内容不能为空')
    if (command.length > 4096) throw new PaError('VALIDATION', '命令内容不能超过 4096 个字符')
    const now = new Date().toISOString()
    const existingIndex = input.id
      ? this.sshCommands.findIndex((item) => item.id === input.id)
      : -1
    let saved: SshCommandSnippet
    if (existingIndex >= 0) {
      saved = {
        ...this.sshCommands[existingIndex],
        label,
        command,
        updatedAt: now
      }
      this.sshCommands[existingIndex] = saved
    } else {
      if (input.id) throw new PaError('NOT_FOUND', '要编辑的常用命令不存在')
      saved = { id: crypto.randomUUID(), label, command, createdAt: now, updatedAt: now }
      this.sshCommands.unshift(saved)
      this.sshCommands = this.sshCommands.slice(0, 500)
    }
    await this.writeJson(this.sshCommandsPath, { commands: this.sshCommands })
    return { ...saved }
  }

  async deleteSshCommand(id: string): Promise<void> {
    if (!this.sshCommands.some((item) => item.id === id)) {
      throw new PaError('NOT_FOUND', '常用命令不存在')
    }
    this.sshCommands = this.sshCommands.filter((item) => item.id !== id)
    await this.writeJson(this.sshCommandsPath, { commands: this.sshCommands })
  }

  getSshCredentialMeta(profileId: string): SshSavedCredentials | null {
    const item = this.sshCredentials[profileId]
    if (!item) return null
    return {
      port: item.port,
      username: item.username,
      hasPassword: Boolean(item.password),
      encrypted: item.encrypted
    }
  }

  /**
   * Returns the decrypted SSH credential for the current profile. This must
   * stay in the main process; the renderer only receives the preview metadata.
   */
  getSshCredential(profileId: string): SshCredential | null {
    const item = this.sshCredentials[profileId]
    if (!item) return null
    try {
      if (item.encrypted) {
        if (!safeStorage.isEncryptionAvailable()) return null
        return {
          port: item.port,
          username: item.username,
          password: safeStorage.decryptString(Buffer.from(item.password, 'base64')),
          encrypted: true
        }
      }
      if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS !== '1') return null
      return { port: item.port, username: item.username, password: item.password, encrypted: false }
    } catch {
      return null
    }
  }

  async saveSshCredential(
    profileId: string,
    port: number,
    username: string,
    password: string
  ): Promise<SshCredentialSaveResult> {
    let stored: string
    let encrypted = true
    try {
      if (safeStorage.isEncryptionAvailable()) {
        stored = safeStorage.encryptString(password).toString('base64')
      } else if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
        stored = password
        encrypted = false
      } else {
        return { stored: false, encrypted: false }
      }
    } catch {
      return { stored: false, encrypted: false }
    }
    this.sshCredentials[profileId] = { port, username, password: stored, encrypted }
    await this.writeJson(this.sshCredentialsPath, this.sshCredentials)
    return { stored: true, encrypted }
  }

  async clearSshCredential(profileId: string): Promise<void> {
    if (!this.sshCredentials[profileId]) return
    delete this.sshCredentials[profileId]
    await this.writeJson(this.sshCredentialsPath, this.sshCredentials)
  }

  /**
   * Saves the Web UI username and password only inside a safeStorage-protected
   * payload. The password is never stored as plaintext in profiles.json and is
   * never returned to the renderer.
   */
  async saveWebUiCredential(profileId: string, username: string, password: string): Promise<boolean> {
    const name = username.trim()
    if (!name || !password) return false
    const serialized = JSON.stringify({ username: name, password })
    let payload: string
    let encrypted = true
    try {
      if (safeStorage.isEncryptionAvailable()) {
        payload = safeStorage.encryptString(serialized).toString('base64')
      } else if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
        payload = Buffer.from(serialized, 'utf8').toString('base64')
        encrypted = false
      } else {
        return false
      }
    } catch {
      return false
    }
    this.webUiCredentials[profileId] = { payload, encrypted }
    await this.writeJson(this.webUiCredentialsPath, this.webUiCredentials)
    return encrypted
  }

  getWebUiCredential(profileId: string): WebUiCredential | null {
    const item = this.webUiCredentials[profileId]
    if (!item) return null
    try {
      let serialized: string
      if (item.encrypted) {
        if (!safeStorage.isEncryptionAvailable()) return null
        serialized = safeStorage.decryptString(Buffer.from(item.payload, 'base64'))
      } else {
        if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS !== '1') return null
        serialized = Buffer.from(item.payload, 'base64').toString('utf8')
      }
      const parsed = JSON.parse(serialized) as { username?: unknown; password?: unknown }
      if (typeof parsed.username !== 'string' || !parsed.username || typeof parsed.password !== 'string' || !parsed.password) {
        return null
      }
      return { username: parsed.username, password: parsed.password, encrypted: item.encrypted }
    } catch {
      return null
    }
  }

  async clearWebUiCredential(profileId: string): Promise<void> {
    if (!this.webUiCredentials[profileId]) return
    delete this.webUiCredentials[profileId]
    await this.writeJson(this.webUiCredentialsPath, this.webUiCredentials)
  }

  getKnownSshHost(host: string, port: number): string | undefined {
    return this.sshKnownHosts[this.sshHostKey(host, port)]
  }

  async setKnownSshHost(host: string, port: number, fingerprint: string): Promise<void> {
    this.sshKnownHosts[this.sshHostKey(host, port)] = fingerprint
    await this.writeJson(this.sshKnownHostsPath, this.sshKnownHosts)
  }

  getProxySettings(): ProxySettings {
    return {
      enabled: this.proxy.enabled,
      protocol: this.proxy.protocol,
      host: this.proxy.host,
      port: this.proxy.port,
      username: this.proxy.username,
      hasPassword: Boolean(this.proxy.password),
      verifyTls: this.proxy.verifyTls,
      useForApi: this.proxy.useForApi,
      useForSsh: this.proxy.useForSsh,
      useForWebUi: this.proxy.useForWebUi,
      useForUpdates: this.proxy.useForUpdates
    }
  }

  /** Internal runtime proxy for either firewall management or GitHub updates. */
  getProxyRuntime(purpose: 'api' | 'ssh' | 'webui' | 'updates'): ProxyRuntime | null {
    if (!this.proxy.enabled) return null
    if (purpose === 'api' && !this.proxy.useForApi) return null
    if (purpose === 'ssh' && !this.proxy.useForSsh) return null
    if (purpose === 'webui' && !this.proxy.useForWebUi) return null
    if (purpose === 'updates' && !this.proxy.useForUpdates) return null
    let password: string | undefined
    if (this.proxy.password) {
      try {
        if (this.proxy.encrypted) {
          if (safeStorage.isEncryptionAvailable()) {
            password = safeStorage.decryptString(Buffer.from(this.proxy.password, 'base64'))
          }
        } else if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
          password = this.proxy.password
        }
      } catch {
        password = undefined
      }
    }
    return {
      protocol: this.proxy.protocol,
      host: this.proxy.host,
      port: this.proxy.port,
      username: this.proxy.username || undefined,
      password,
      verifyTls: this.proxy.verifyTls
    }
  }

  async saveProxySettings(input: ProxySettingsInput): Promise<ProxySettings> {
    const protocol = input.protocol
    if (!['http', 'https', 'socks5'].includes(protocol)) {
      throw new PaError('VALIDATION', '不支持的代理协议')
    }
    const host = input.host.trim()
    const port = Number(input.port)
    if (input.enabled && !host) throw new PaError('VALIDATION', '请输入代理服务器地址')
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new PaError('VALIDATION', '代理端口必须在 1-65535 之间')
    }
    const username = input.username.trim()
    if (username.length > 255) throw new PaError('VALIDATION', '代理用户名过长')
    if (input.password && input.password.length > 1024) {
      throw new PaError('VALIDATION', '代理密码过长')
    }
    let password = this.proxy.password
    let encrypted = this.proxy.encrypted === true
    if (input.clearPassword) {
      password = undefined
      encrypted = false
    } else if (input.password) {
      if (safeStorage.isEncryptionAvailable()) {
        password = safeStorage.encryptString(input.password).toString('base64')
        encrypted = true
      } else if (process.env.PA_CONSOLE_ALLOW_PLAINTEXT_SECRETS === '1') {
        password = input.password
        encrypted = false
      } else {
        throw new PaError('VALIDATION', '当前系统无法安全保存代理密码，请留空密码')
      }
    }
    this.proxy = {
      enabled: input.enabled,
      protocol,
      host,
      port,
      username,
      ...(password ? { password, encrypted } : {}),
      verifyTls: input.verifyTls,
      useForApi: input.useForApi,
      useForSsh: input.useForSsh,
      useForWebUi: input.useForWebUi,
      useForUpdates: input.useForUpdates
    }
    await this.writeJson(this.proxyPath, this.proxy)
    return this.getProxySettings()
  }

  getUpdateSettings(): UpdateSettings {
    return { autoCheck: this.updateSettings.autoCheck }
  }

  async saveUpdateSettings(patch: Partial<UpdateSettings>): Promise<UpdateSettings> {
    if (patch.autoCheck !== undefined) {
      if (typeof patch.autoCheck !== 'boolean') throw new PaError('VALIDATION', '自动检查更新设置无效')
      this.updateSettings = { autoCheck: patch.autoCheck }
      await this.writeJson(this.updateSettingsPath, this.updateSettings)
    }
    return this.getUpdateSettings()
  }
}
