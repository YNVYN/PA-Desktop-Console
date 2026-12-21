import crypto from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import { BrowserWindow } from 'electron'
import { Client, type ClientChannel } from 'ssh2'
import type {
  SshConnectRequest,
  SshConnectResult,
  SshDataEvent,
  SshStatus
} from '../shared/types'
import { PaError } from './errors'
import type { DataStore } from './store'
import { openProxyTunnel } from './proxy'

interface SshSession {
  windowId: number
  host: string
  port: number
  username: string
  fingerprint: string
  client: Client
  stream?: ClientChannel
  stdoutDecoder: StringDecoder
  stderrDecoder: StringDecoder
  ready: boolean
  errorReported: boolean
}

function fingerprintOf(key: Buffer): string {
  return `SHA256:${crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`
}

function mapSshError(error: unknown): PaError {
  if (error instanceof PaError) return error
  const err = error as (Error & { code?: string; level?: string }) | undefined
  const message = err?.message || 'SSH 连接失败'
  const code = err?.code || ''
  if (err?.level === 'client-authentication' || /authentication methods failed|authentication failed/i.test(message)) {
    return new PaError('SSH_AUTH', 'SSH 认证失败，请检查管理员用户名和密码')
  }
  if (/host denied|verification failed/i.test(message)) {
    return new PaError('SSH_HOST_KEY', 'SSH 主机密钥校验未通过')
  }
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'ETIMEDOUT'].includes(code)) {
    if (code === 'ETIMEDOUT') return new PaError('TIMEOUT', '连接 SSH 超时')
    return new PaError('NETWORK', `无法连接 SSH 服务：${message}`)
  }
  if (/timed out|timeout/i.test(message)) return new PaError('TIMEOUT', 'SSH 连接超时')
  return new PaError('SSH', `SSH 连接失败：${message}`)
}

/**
 * Owns one interactive SSH shell per window. Passwords are only held for the
 * duration of a connection attempt and are never persisted. Host key
 * fingerprints are TOFU-checked and stored without secrets.
 */
export class SshManager {
  private sessions = new Map<number, SshSession>()

  constructor(private readonly store: DataStore) {}

  private sendStatus(win: BrowserWindow, status: SshStatus): void {
    if (win.isDestroyed()) return
    win.webContents.send('ssh:status', status)
  }

  private sendData(win: BrowserWindow, data: string): void {
    if (win.isDestroyed() || !data) return
    const event: SshDataEvent = { data }
    win.webContents.send('ssh:data', event)
  }

  private statusFor(session: SshSession, state: SshStatus['state'], message?: string): SshStatus {
    return {
      state,
      host: session.host,
      port: session.port,
      username: session.username,
      fingerprint: session.fingerprint || undefined,
      message
    }
  }

  async connect(
    win: BrowserWindow,
    host: string,
    request: SshConnectRequest
  ): Promise<SshConnectResult> {
    const port = request.port
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new PaError('VALIDATION', 'SSH 端口必须是 1-65535 之间的整数')
    }
    const username = request.username.trim()
    if (!username) throw new PaError('VALIDATION', 'SSH 用户名不能为空')
    if (!request.password) throw new PaError('VALIDATION', 'SSH 密码不能为空')
    if (request.password.length > 4096) throw new PaError('VALIDATION', 'SSH 密码长度异常')
    const cols = Math.min(400, Math.max(20, Math.trunc(request.cols ?? 80)))
    const rows = Math.min(200, Math.max(5, Math.trunc(request.rows ?? 24)))
    const knownFingerprint = this.store.getKnownSshHost(host, port)
    const client = new Client()
    const session: SshSession = {
      windowId: win.id,
      host,
      port,
      username,
      fingerprint: '',
      client,
      stdoutDecoder: new StringDecoder('utf8'),
      stderrDecoder: new StringDecoder('utf8'),
      ready: false,
      errorReported: false
    }
    // Only one interactive shell per window. The previous one is replaced.
    this.disconnectWindow(win.id, false)
    this.sessions.set(win.id, session)
    this.sendStatus(win, { state: 'connecting', host, port, username })
    win.once('closed', () => this.disconnectWindow(win.id, false))

    return new Promise<SshConnectResult>((resolve, reject) => {
      let settled = false
      let hostKeySeen = ''
      let hostKeyAllowed = false

      const fail = (error: PaError): void => {
        if (settled) return
        settled = true
        session.errorReported = true
        if (this.sessions.get(win.id) === session) this.sessions.delete(win.id)
        this.sendStatus(win, this.statusFor(session, 'error', error.message))
        reject(error)
      }

      client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, finish) => {
        finish(prompts.map(() => request.password))
      })

      client.on('ready', () => {
        if (this.sessions.get(win.id) !== session) {
          client.end()
          return
        }
        client.shell(
          { term: 'xterm-256color', cols, rows, width: 0, height: 0 },
          (error, stream) => {
            if (error) {
              fail(mapSshError(error))
              client.end()
              return
            }
            if (settled) {
              stream.close()
              return
            }
            session.stream = stream
            session.ready = true
            // PAN-OS pages long show output interactively. Disable the CLI
            // pager so saved commands receive complete output and don't leave
            // the session waiting for a space/Enter keypress.
            stream.write('set cli pager off\r')

            const writeOutput = (chunk: Buffer, decoder: StringDecoder): void => {
              const data = decoder.write(chunk)
              this.sendData(win, data)
            }
            stream.on('data', (chunk: Buffer) => writeOutput(chunk, session.stdoutDecoder))
            stream.stderr.on('data', (chunk: Buffer) => writeOutput(chunk, session.stderrDecoder))
            stream.on('close', () => {
              if (this.sessions.get(win.id) !== session) return
              this.sessions.delete(win.id)
              if (!session.errorReported) {
                this.sendStatus(win, this.statusFor(session, 'closed', 'SSH 会话已关闭'))
              }
              client.end()
            })
            stream.on('error', (streamError: Error) => {
              if (this.sessions.get(win.id) !== session) return
              const mapped = mapSshError(streamError)
              session.errorReported = true
              this.sendStatus(win, this.statusFor(session, 'error', mapped.message))
            })

            try {
              void this.store.setKnownSshHost(host, port, session.fingerprint).catch((error) => {
                console.error('Failed to persist SSH host key', error)
              })
            } catch (error) {
              console.error('Failed to persist SSH host key', error)
            }

            settled = true
            this.sendStatus(win, this.statusFor(session, 'connected'))
            resolve({
              fingerprint: session.fingerprint,
              host,
              port,
              username
            })
          }
        )
      })

      client.on('error', (error) => {
        if (!settled) {
          if (hostKeySeen && !hostKeyAllowed) {
            const changed = Boolean(knownFingerprint)
            fail(
              new PaError(
                'SSH_HOST_KEY',
                changed
                  ? 'SSH 主机密钥与已记录的不一致。请核对指纹，仅在确认设备重装或密钥轮换后更新。'
                  : '首次连接该 SSH 主机，需要确认主机密钥指纹。',
                [hostKeySeen, knownFingerprint ?? '']
              )
            )
          } else {
            fail(mapSshError(error))
          }
          return
        }
        if (this.sessions.get(win.id) !== session) return
        session.errorReported = true
        const mapped = mapSshError(error)
        this.sendStatus(win, this.statusFor(session, 'error', mapped.message))
      })

      client.on('close', () => {
        if (!settled) {
          if (hostKeySeen && !hostKeyAllowed) {
            const changed = Boolean(knownFingerprint)
            fail(
              new PaError(
                'SSH_HOST_KEY',
                changed
                  ? 'SSH 主机密钥与已记录的不一致。请核对指纹，仅在确认设备重装或密钥轮换后更新。'
                  : '首次连接该 SSH 主机，需要确认主机密钥指纹。',
                [hostKeySeen, knownFingerprint ?? '']
              )
            )
          } else {
            fail(new PaError('SSH', 'SSH 连接在建立会话前关闭'))
          }
          return
        }
        if (this.sessions.get(win.id) === session) {
          this.sessions.delete(win.id)
          if (!session.errorReported) {
            this.sendStatus(win, this.statusFor(session, 'closed', 'SSH 连接已断开'))
          }
        }
      })

      const begin = async (): Promise<void> => {
        const proxy = this.store.getProxyRuntime('ssh')
        const sock = proxy ? await openProxyTunnel(proxy, host, port) : undefined
        if (settled) {
          sock?.destroy()
          return
        }
        client.connect({
          host,
          port,
          ...(sock ? { sock } : {}),
          username,
          password: request.password,
          tryKeyboard: true,
          readyTimeout: 20_000,
          keepaliveInterval: 15_000,
          keepaliveCountMax: 3,
          hostVerifier: (key: Buffer) => {
            hostKeySeen = fingerprintOf(key)
            session.fingerprint = hostKeySeen
            const knownMatches = Boolean(knownFingerprint) && knownFingerprint === hostKeySeen
            const explicitlyTrusted =
              Boolean(request.trustedFingerprint) && request.trustedFingerprint === hostKeySeen
            hostKeyAllowed =
              knownMatches ||
              (explicitlyTrusted && (!knownFingerprint || request.replaceHostKey === true))
            return hostKeyAllowed
          }
        })
      }
      void begin().catch((error: unknown) => {
        fail(error instanceof PaError ? error : mapSshError(error))
      })
    })
  }

  write(win: BrowserWindow, data: string): void {
    const session = this.sessions.get(win.id)
    if (!session?.stream) throw new PaError('OFFLINE', 'SSH 会话尚未连接')
    if (typeof data !== 'string') throw new PaError('VALIDATION', 'SSH 输入格式不正确')
    if (data.length > 64 * 1024) throw new PaError('VALIDATION', 'SSH 单次输入过长')
    session.stream.write(data)
  }

  resize(win: BrowserWindow, cols: number, rows: number): void {
    const session = this.sessions.get(win.id)
    if (!session?.stream) return
    if (!Number.isFinite(cols) || !Number.isFinite(rows)) return
    const safeCols = Math.min(400, Math.max(20, Math.trunc(cols)))
    const safeRows = Math.min(200, Math.max(5, Math.trunc(rows)))
    session.stream.setWindow(safeRows, safeCols, 0, 0)
  }

  disconnectWindow(windowId: number, notify = true): void {
    const session = this.sessions.get(windowId)
    if (!session) return
    this.sessions.delete(windowId)
    try {
      if (session.stream) session.stream.close()
      session.client.end()
    } catch {
      try {
        session.client.end()
      } catch {
        // Ignore shutdown races.
      }
    }
    if (notify) {
      const win = BrowserWindow.fromId(session.windowId)
      if (win) this.sendStatus(win, this.statusFor(session, 'disconnected'))
    }
  }

  disconnectAll(): void {
    for (const id of [...this.sessions.keys()]) this.disconnectWindow(id, false)
  }
}
