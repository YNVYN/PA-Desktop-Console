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
  SshCommandSnippet
} from '../shared/types'
import { PaError } from './errors'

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
      hasSavedKey: Boolean(this.secrets[profile.id])
    }))
  }

  sessionProfile(profile: StoredProfile): SessionProfile {
    return { ...profile, hasSavedKey: Boolean(this.secrets[profile.id]) }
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
    await Promise.all([
      this.writeJson(this.profilesPath, this.profiles),
      this.writeJson(this.secretsPath, this.secrets),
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

  getKnownSshHost(host: string, port: number): string | undefined {
    return this.sshKnownHosts[this.sshHostKey(host, port)]
  }

  async setKnownSshHost(host: string, port: number, fingerprint: string): Promise<void> {
    this.sshKnownHosts[this.sshHostKey(host, port)] = fingerprint
    await this.writeJson(this.sshKnownHostsPath, this.sshKnownHosts)
  }
}
