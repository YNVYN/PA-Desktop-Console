import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import type {
  AddressGroup,
  AddressObject,
  CommitRequest,
  CommitResult,
  NatRule,
  SecurityRule,
  ServiceGroup,
  ServiceObject,
  SystemInfo
} from '../shared/types'
import { PaError } from './errors'
import { createHttpsAgent, type ProxyRuntime } from './proxy'
import {
  normalizeAddress,
  normalizeAddressGroup,
  normalizeNatRule,
  normalizeRule,
  normalizeService,
  normalizeServiceGroup,
  normalizeSystemInfo,
  parseXml,
  textOf,
  toArray,
  type XmlNode
} from './panosMappers'

export interface PanosClientOptions {
  host: string
  port: number
  tlsVerify: boolean
  apiKey?: string
  timeoutMs?: number
  maxRetries?: number
  retryBaseDelayMs?: number
  userAgent?: string
  proxy?: ProxyRuntime | null
}

export interface PanosApiResponse {
  status: 'success' | 'error' | string
  code?: string
  result: any
  lines: string[]
  raw: string
}

export interface ImportFileResult {
  raw: string
  lines: string[]
}

export interface ExportFileResult {
  saved: boolean
  raw?: string
  bytes?: number
  summary: string
}

export interface PanosJob {
  id: string
  type: string
  user: string
  enqueuedAt: string
  description: string
  status: string
  result: string
  progress: number
  details: string[]
  warnings: string[]
  raw: XmlNode
  finished: boolean
  succeeded: boolean
}

const TLS_ERROR_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'
])

const NETWORK_ERROR_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ECONNRESET',
  'EAI_AGAIN',
  'EPIPE',
  'ENOTCONN',
  'ECONNABORTED',
  'ERR_SOCKET_CLOSED'
])

function bufferLines(node: unknown): string[] {
  return toArray(node)
    .flatMap((item) => {
      if (item === undefined || item === null) return []
      if (typeof item === 'string' || typeof item === 'number') return [String(item)]
      if (Array.isArray(item)) return bufferLines(item)
      if (typeof item === 'object') {
        const record = item as Record<string, unknown>
        if (record.__cdata !== undefined) return [String(record.__cdata)]
        if (record.line !== undefined) return bufferLines(record.line)
        if (record['#text'] !== undefined) return [String(record['#text'])]
      }
      return []
    })
    .map((line) => line.trim())
    .filter(Boolean)
}

export function parseApiResponse(raw: string): PanosApiResponse {
  const parsed = parseXml(raw)
  const response = (parsed.response ?? {}) as XmlNode
  const status = textOf(response['@_status'])
  const code = textOf(response['@_code']) || undefined
  const lines = [...bufferLines(response.msg)]
  if (response.result) {
    const result = response.result as XmlNode
    if (result.msg !== undefined) {
      for (const line of bufferLines(result.msg)) {
        if (!lines.includes(line)) lines.push(line)
      }
    }
  }
  return {
    status,
    code,
    result: response.result,
    lines,
    raw
  }
}

function classifyApiError(code: string | undefined, message: string): string {
  if (/invalid credentials|invalid username|invalid password|authentication failed|invalid api key|api key.*(invalid|expired|not found)|not authorized|permission denied|access denied|unauthorized/i.test(message)) {
    return 'AUTH'
  }
  if (/already exists|duplicate|object.*exists/i.test(message)) return 'CONFLICT'
  if (/not found|does not exist|no such object|no object to delete|unknown object/i.test(message)) return 'NOT_FOUND'
  if (code === '12' || code === '13' || /not a valid|invalid value|invalid reference|is invalid|unexpected here|not an allowed keyword|should be equal/i.test(message)) {
    return 'VALIDATION'
  }
  return 'API'
}

export function classifyTransportError(error: unknown): PaError {
    if (error instanceof PaError) return error
    const err = error as NodeJS.ErrnoException | undefined
    const code = err?.code ?? ''
    const message = err?.message ?? '未知网络错误'
    if (
      TLS_ERROR_CODES.has(code) ||
      /certificate|self[- ]signed|unable to verify|cert_|altname|cert has expired/i.test(message)
    ) {
      const hint = /self.signed|depth zero|unable to verify/i.test(message)
        ? '防火墙使用了不受信任的 TLS 证书。如为 PA 默认自签名证书，请在登录页取消“校验 TLS 证书”。'
        : 'TLS 证书校验失败。'
      return new PaError('TLS', hint, [message])
    }
    if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
      return new PaError('TIMEOUT', '连接防火墙超时')
    }
    if (NETWORK_ERROR_CODES.has(code)) {
      return new PaError('NETWORK', `无法连接防火墙：${message}`, [code])
    }
    return new PaError('NETWORK', message, code ? [code] : undefined)}

export class PanosClient {
  readonly host: string
  readonly port: number
  readonly tlsVerify: boolean
  readonly timeoutMs: number
  readonly maxRetries: number
  readonly retryBaseDelayMs: number
  readonly userAgent: string
  private apiKey?: string
  private agent: http.Agent

  constructor(options: PanosClientOptions) {
    this.host = options.host
    this.port = options.port || 443
    this.tlsVerify = options.tlsVerify
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.maxRetries = Math.max(0, Math.min(8, options.maxRetries ?? 2))
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 300
    this.userAgent = options.userAgent ?? 'PA-Desktop-Console/1.0'
    this.apiKey = options.apiKey
    this.agent = createHttpsAgent(options.proxy ?? null, options.tlsVerify)
  }

  /** Swap the transport agent after proxy settings change. */
  setProxy(proxy: ProxyRuntime | null): void {
    const previous = this.agent
    this.agent = createHttpsAgent(proxy, this.tlsVerify)
    previous.destroy()
  }

  setApiKey(key: string): void {
    this.apiKey = key
  }

  hasApiKey(): boolean {
    return Boolean(this.apiKey)
  }

  private isRetryable(error: unknown): boolean {
    return error instanceof PaError && (error.code === 'NETWORK' || error.code === 'TIMEOUT')
  }

  private retryDelay(attempt: number): number {
    const base = Math.min(this.retryBaseDelayMs * 2 ** attempt, 4000)
    return base + Math.floor(Math.random() * Math.max(100, base * 0.5))
  }

  /**
   * Retry only transport failures on operations that are known to be
   * idempotent (reads, full-entry edits, deletes, moves, job polling).
   * Callers decide retryability; create/commit/keygen are handled explicitly.
   */
  private async post(
    params: Record<string, string>,
    timeoutMs = this.timeoutMs,
    retryable = false
  ): Promise<PanosApiResponse> {
    const attempts = retryable ? this.maxRetries + 1 : 1
    let lastError: unknown
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        return await this.postOnce(params, timeoutMs)
      } catch (error) {
        lastError = error
        if (!retryable || attempt >= attempts - 1 || !this.isRetryable(error)) throw error
        await new Promise((resolve) => setTimeout(resolve, this.retryDelay(attempt)))
      }
    }
    throw lastError
  }

  private postOnce(
    params: Record<string, string>,
    timeoutMs = this.timeoutMs
  ): Promise<PanosApiResponse> {
    return new Promise((resolve, reject) => {
      const body = new URLSearchParams(params).toString()
      const request = https.request(
        {
          host: this.host,
          port: this.port,
          path: '/api/',
          method: 'POST',
          agent: this.agent,
          rejectUnauthorized: this.tlsVerify,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(body),
            'Cache-Control': 'no-cache',
            'User-Agent': this.userAgent,
            Connection: 'keep-alive'
          }
        },
        (response) => {
          const chunks: Buffer[] = []
          let total = 0
          response.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > 32 * 1024 * 1024) {
              response.destroy()
              reject(new PaError('API', '防火墙响应超过 32 MB 限制'))
              return
            }
            chunks.push(chunk)
          })
          response.on('error', (error) => reject(this.mapRequestError(error)))
          response.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8')
            const status = response.statusCode ?? 0
            if (status === 401 || status === 403) {
              reject(new PaError('AUTH', `防火墙拒绝认证（HTTP ${status}）`))
              return
            }
            if (status >= 500 || status === 429) {
              reject(
                new PaError('NETWORK', `防火墙暂时不可用（HTTP ${status}）`, [raw.slice(0, 500)])
              )
              return
            }
            if (status < 200 || status >= 300) {
              reject(new PaError('API', `防火墙返回 HTTP ${status}`, [raw.slice(0, 500)]))
              return
            }
            try {
              const parsed = parseApiResponse(raw)
              if (parsed.status !== 'success') {
                const message =
                  parsed.lines.join('；') ||
                  `防火墙 API 返回错误${parsed.code ? `（代码 ${parsed.code}）` : ''}`
                const code = classifyApiError(parsed.code, message)
                reject(new PaError(code, message, parsed.lines))
                return
              }
              resolve(parsed)
            } catch (error) {
              reject(new PaError('API', '无法解析防火墙响应', [String((error as Error).message)]))
            }
          })
        }
      )

      request.setTimeout(timeoutMs, () => {
        request.destroy(
          new PaError('TIMEOUT', `请求防火墙超时（${Math.round(timeoutMs / 1000)} 秒）`)
        )
      })
      request.on('error', (error) => reject(this.mapRequestError(error)))
      request.write(body)
      request.end()
    })
  }

  private mapRequestError(error: unknown): PaError {
    return classifyTransportError(error)
  }

  private withKey(params: Record<string, string>): Record<string, string> {
    if (!this.apiKey) throw new PaError('AUTH', '尚未登录或 API 密钥已失效')
    return { ...params, key: this.apiKey }
  }

  async keygen(username: string, password: string): Promise<string> {
    const response = await this.post(
      { type: 'keygen', user: username, password },
      Math.min(this.timeoutMs, 20_000),
      true
    )
    const key = textOf(response.result?.key)
    if (!key) {
      throw new PaError('AUTH', '防火墙没有返回 API 密钥，请检查用户名和密码')
    }
    this.apiKey = key
    return key
  }

  async op(command: string, options: { retryable?: boolean; vsys?: string; timeoutMs?: number } = {}): Promise<PanosApiResponse> {
    const params: Record<string, string> = { type: 'op', cmd: command }
    if (options.vsys?.trim()) {
      params.vsys = options.vsys.trim()
      params['target-vsys'] = options.vsys.trim()
    }
    return this.post(this.withKey(params), options.timeoutMs ?? this.timeoutMs, options.retryable === true)
  }

  async configGet(xpath: string, running = false): Promise<PanosApiResponse> {
    const params: Record<string, string> = { type: 'config', action: 'get', xpath }
    if (running) params.running = 'yes'
    return this.post(this.withKey(params), this.timeoutMs, true)
  }

  async configSet(xpath: string, element: string): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'config', action: 'set', xpath, element }))
  }

  async configShow(xpath: string, running = false): Promise<PanosApiResponse> {
    const params: Record<string, string> = { type: 'config', action: 'show', xpath }
    if (running) params.running = 'yes'
    return this.post(this.withKey(params), this.timeoutMs, true)
  }

  async configComplete(xpath: string): Promise<PanosApiResponse> {
    return this.post(
      this.withKey({ type: 'config', action: 'complete', xpath }),
      this.timeoutMs,
      true
    )
  }

  async configEdit(xpath: string, element: string): Promise<PanosApiResponse> {
    // Full-entry edit is idempotent, so a transport retry is safe.
    return this.post(this.withKey({ type: 'config', action: 'edit', xpath, element }), this.timeoutMs, true)
  }

  async configDelete(xpath: string): Promise<PanosApiResponse> {
    // PAN-OS treats deleting an absent object as a successful no-op.
    return this.post(this.withKey({ type: 'config', action: 'delete', xpath }), this.timeoutMs, true)
  }

  async configRename(xpath: string, newName: string): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'config', action: 'rename', xpath, newname: newName }))
  }

  async configMove(xpath: string, where: string, destination?: string): Promise<PanosApiResponse> {
    const params: Record<string, string> = { type: 'config', action: 'move', xpath, where }
    if (destination) params.dst = destination
    return this.post(this.withKey(params), this.timeoutMs, true)
  }

  async configClone(xpath: string, from: string, newName: string): Promise<PanosApiResponse> {
    return this.post(
      this.withKey({ type: 'config', action: 'clone', xpath, from, newname: newName })
    )
  }

  async configOverride(xpath: string, element: string): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'config', action: 'override', xpath, element }))
  }

  async configMultiMove(xpath: string, element: string): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'config', action: 'multi-move', xpath, element }))
  }

  async configMultiClone(xpath: string, element: string): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'config', action: 'multi-clone', xpath, element }))
  }

  async version(): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'version' }), this.timeoutMs, true)
  }

  async userId(cmd: string, vsys?: string): Promise<PanosApiResponse> {
    const params: Record<string, string> = { type: 'user-id', cmd }
    if (vsys?.trim()) params.vsys = vsys.trim()
    return this.post(this.withKey(params), this.timeoutMs, false)
  }

  async report(params: Record<string, string>): Promise<PanosApiResponse> {
    return this.post(this.withKey({ type: 'report', ...params }), this.timeoutMs, false)
  }

  async getReportJob(jobId: string): Promise<PanosApiResponse> {
    return this.post(
      this.withKey({ type: 'report', action: 'get', 'job-id': jobId }),
      this.timeoutMs,
      true
    )
  }

  private requestBuffer(
    params: Record<string, string>,
    timeoutMs: number,
    maxBytes = 512 * 1024 * 1024
  ): Promise<{ buffer: Buffer; contentType: string }> {
    return new Promise((resolve, reject) => {
      const body = new URLSearchParams(params).toString()
      const request = https.request(
        {
          host: this.host,
          port: this.port,
          path: '/api/',
          method: 'POST',
          agent: this.agent,
          rejectUnauthorized: this.tlsVerify,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(body),
            'Cache-Control': 'no-cache',
            'User-Agent': this.userAgent,
            Connection: 'keep-alive'
          }
        },
        (response) => {
          const chunks: Buffer[] = []
          let total = 0
          response.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > maxBytes) {
              response.destroy()
              reject(new PaError('API', '防火墙文件响应超过大小限制'))
              return
            }
            chunks.push(chunk)
          })
          response.on('error', (error) => reject(this.mapRequestError(error)))
          response.on('end', () => {
            const buffer = Buffer.concat(chunks)
            const status = response.statusCode ?? 0
            if (status === 401 || status === 403) {
              reject(new PaError('AUTH', `防火墙拒绝认证（HTTP ${status}）`))
              return
            }
            if (status < 200 || status >= 300) {
              reject(
                new PaError('API', `防火墙返回 HTTP ${status}`, [
                  buffer.toString('utf8', 0, 500)
                ])
              )
              return
            }
            resolve({
              buffer,
              contentType: String(response.headers['content-type'] ?? '')
            })
          })
        }
      )
      request.setTimeout(timeoutMs, () => {
        request.destroy(
          new PaError('TIMEOUT', `文件传输超时（${Math.round(timeoutMs / 1000)} 秒）`)
        )
      })
      request.on('error', (error) => reject(this.mapRequestError(error)))
      request.write(body)
      request.end()
    })
  }

  async exportToFile(
    params: Record<string, string>,
    destination: string
  ): Promise<ExportFileResult> {
    const timeoutMs = Math.max(this.timeoutMs, 300_000)
    const requestExport = (extra: Record<string, string>): Promise<{ buffer: Buffer; contentType: string }> =>
      this.requestBuffer(
        this.withKey({ type: 'export', ...params, ...extra }),
        timeoutMs
      )

    const inspectXmlResponse = (
      buffer: Buffer
    ): { jobId: string; raw: string; summary: string } | null => {
      const head = buffer.toString('utf8', 0, 512).trimStart()
      if (!/^<response(?:\s|>)/i.test(head)) return null
      const raw = buffer.toString('utf8')
      const parsed = parseApiResponse(raw)
      if (parsed.status !== 'success') {
        const message =
          parsed.lines.join('；') ||
          `防火墙 API 返回错误${parsed.code ? `（代码 ${parsed.code}）` : ''}`
        throw new PaError(classifyApiError(parsed.code, message), message, parsed.lines)
      }
      const jobValue = parsed.result?.job
      let jobId = ''
      if (typeof jobValue === 'string' || typeof jobValue === 'number') {
        jobId = String(jobValue)
      } else if (jobValue && typeof jobValue === 'object') {
        jobId = String((jobValue as Record<string, unknown>).id ?? '')
      }
      return { jobId, raw, summary: parsed.lines[0] || '导出请求已完成' }
    }

    let response = await requestExport({})
    const initialXml = inspectXmlResponse(response.buffer)
    if (initialXml && !initialXml.jobId) {
      // List responses (for example PCAP directory listings) are data, not files.
      return {
        saved: false,
        raw: initialXml.raw,
        summary: initialXml.summary
      }
    }
    if (initialXml?.jobId) {
      const jobId = initialXml.jobId
      const deadline = Date.now() + 15 * 60_000
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 800))
        const statusResponse = await requestExport({ action: 'status', 'job-id': jobId })
        const statusXml = inspectXmlResponse(statusResponse.buffer)
        const parsed = parseApiResponse(statusResponse.buffer.toString('utf8'))
        const job = parsed.result?.job && typeof parsed.result.job === 'object'
          ? (parsed.result.job as Record<string, unknown>)
          : {}
        const status = String(job.status ?? statusXml?.summary ?? '').toUpperCase()
        if (status === 'FIN') break
        if (status === 'FAIL' || status === 'ERROR') {
          throw new PaError('API', '导出任务执行失败')
        }
        if (Date.now() > deadline) {
          throw new PaError('TIMEOUT', '等待导出任务完成超时')
        }
      }
      response = await requestExport({ action: 'get', 'job-id': jobId })
      const finalXml = inspectXmlResponse(response.buffer)
      if (finalXml && !finalXml.jobId) {
        return { saved: false, raw: finalXml.raw, summary: finalXml.summary }
      }
    }
    await fs.promises.writeFile(destination, response.buffer)
    return {
      saved: true,
      bytes: response.buffer.length,
      summary: `文件已导出到 ${destination}`
    }
  }

  async importFromFile(
    params: Record<string, string>,
    filePath: string
  ): Promise<ImportFileResult> {
    const timeoutMs = Math.max(this.timeoutMs, 600_000)
    const fields = this.withKey({ type: 'import', ...params })
    const boundary = `----PAConsole${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
    const escapeField = (value: string): string =>
      value.replace(/\r|\n/g, ' ').replace(/"/g, '%22')
    const preambleParts = Object.entries(fields).map(
      ([name, value]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${escapeField(name)}"\r\n\r\n${value}\r\n`
    )
    const filename = path.basename(filePath)
    preambleParts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${escapeField(filename)}"\r\nContent-Type: application/octet-stream\r\n\r\n`
    )
    const preamble = Buffer.from(preambleParts.join(''), 'utf8')
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
    const fileSize = fs.statSync(filePath).size
    const totalSize = preamble.length + fileSize + footer.length

    return new Promise((resolve, reject) => {
      const request = https.request(
        {
          host: this.host,
          port: this.port,
          path: '/api/',
          method: 'POST',
          agent: this.agent,
          rejectUnauthorized: this.tlsVerify,
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': totalSize,
            'Cache-Control': 'no-cache',
            'User-Agent': this.userAgent,
            Connection: 'keep-alive'
          }
        },
        (response) => {
          const chunks: Buffer[] = []
          let total = 0
          response.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > 32 * 1024 * 1024) {
              response.destroy()
              reject(new PaError('API', '防火墙响应超过 32 MB 限制'))
              return
            }
            chunks.push(chunk)
          })
          response.on('error', (error) => reject(this.mapRequestError(error)))
          response.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8')
            const status = response.statusCode ?? 0
            if (status === 401 || status === 403) {
              reject(new PaError('AUTH', `防火墙拒绝认证（HTTP ${status}）`))
              return
            }
            if (status >= 500 || status === 429) {
              reject(
                new PaError('NETWORK', `防火墙暂时不可用（HTTP ${status}）`, [raw.slice(0, 500)])
              )
              return
            }
            if (status < 200 || status >= 300) {
              reject(new PaError('API', `防火墙返回 HTTP ${status}`, [raw.slice(0, 500)]))
              return
            }
            try {
              const parsed = parseApiResponse(raw)
              if (parsed.status !== 'success') {
                const message =
                  parsed.lines.join('；') ||
                  `防火墙 API 返回错误${parsed.code ? `（代码 ${parsed.code}）` : ''}`
                reject(new PaError(classifyApiError(parsed.code, message), message, parsed.lines))
                return
              }
              resolve({ raw, lines: parsed.lines })
            } catch (error) {
              reject(new PaError('API', '无法解析防火墙响应', [String((error as Error).message)]))
            }
          })
        }
      )
      request.setTimeout(timeoutMs, () => {
        request.destroy(
          new PaError('TIMEOUT', `文件上传超时（${Math.round(timeoutMs / 1000)} 秒）`)
        )
      })
      request.on('error', (error) => reject(this.mapRequestError(error)))
      request.write(preamble)
      const fileStream = fs.createReadStream(filePath)
      fileStream.on('error', (error) => {
        request.destroy(error)
      })
      fileStream.on('end', () => {
        request.end(footer)
      })
      fileStream.pipe(request, { end: false })
    })
  }

  async commit(input?: string | CommitRequest): Promise<PanosApiResponse> {
    const options: CommitRequest = typeof input === 'string' ? { description: input } : (input ?? {})
    const description = (options.description ?? '').trim()
    const parts: string[] = []
    if (options.force) parts.push('<force></force>')
    if (options.partial) {
      const partial: string[] = []
      if (options.partial.deviceAndNetworkExcluded) {
        partial.push('<device-and-network>excluded</device-and-network>')
      }
      if (options.partial.sharedObjectsExcluded) {
        partial.push('<shared-object>excluded</shared-object>')
      }
      const admins = (options.partial.admins ?? []).map((name) => name.trim()).filter(Boolean)
      if (admins.length > 0) {
        partial.push(
          `<admin>${admins.map((name) => `<member>${escapeXml(name)}</member>`).join('')}</admin>`
        )
      }
      parts.push(`<partial>${partial.join('')}</partial>`)
    }
    if (description) parts.push(`<description>${escapeXml(description)}</description>`)
    const params: Record<string, string> = {
      type: 'commit',
      cmd: `<commit>${parts.join('')}</commit>`
    }
    if (options.partial) params.action = 'partial'
    return this.post(this.withKey(params), 60_000)
  }

  private normalizeJob(job: XmlNode, fallbackId = ''): PanosJob {
    const details = bufferLines(job.details?.line ?? job.details)
    const warnings = bufferLines(job.warnings?.line ?? job.warnings)
    const status = textOf(job.status) || 'UNKNOWN'
    const result = textOf(job.result) || 'PEND'
    return {
      id: textOf(job.id) || fallbackId,
      type: textOf(job.type),
      user: textOf(job.user),
      enqueuedAt: textOf(job.tenq),
      description: textOf(job.description),
      status,
      result,
      progress: Number.parseInt(textOf(job.progress), 10) || 0,
      details,
      warnings,
      raw: job,
      finished: status === 'FIN',
      succeeded: status === 'FIN' && result === 'OK'
    }
  }

  async getJob(id: string): Promise<PanosJob> {
    const response = await this.op(
      `<show><jobs><id>${escapeXml(id)}</id></jobs></show>`,
      { retryable: true }
    )
    return this.normalizeJob(toArray(response.result?.job)[0] ?? {}, id)
  }

  async listJobs(): Promise<PanosJob[]> {
    const response = await this.op('<show><jobs><all/></jobs></show>', { retryable: true })
    return toArray(response.result?.job).map((job) => this.normalizeJob(job as XmlNode))
  }

  /**
   * Enqueue a log query. The device returns a job id; poll it with
   * getLogJob() until the query job reaches FIN.
   */
  async queryLog(
    logType: string,
    query: string,
    count: number,
    options: { skip?: number; dir?: 'backward' | 'forward' } = {}
  ): Promise<PanosApiResponse> {
    const params: Record<string, string> = {
      type: 'log',
      'log-type': logType,
      nlogs: String(count),
      dir: options.dir === 'forward' ? 'forward' : 'backward'
    }
    if (options.skip) params.skip = String(options.skip)
    if (query.trim()) params.query = query.trim()
    return this.post(this.withKey(params), this.timeoutMs, false)
  }

  async getLogJob(jobId: string): Promise<PanosApiResponse> {
    return this.post(
      this.withKey({ type: 'log', action: 'get', 'job-id': jobId }),
      this.timeoutMs,
      true
    )
  }

  async getSystemInfo(): Promise<SystemInfo> {
    const response = await this.op('<show><system><info/></system></show>', { retryable: true })
    const info = normalizeSystemInfo(response.result)
    if (!info.hostname && !info.swVersion) {
      throw new PaError('API', '防火墙没有返回系统信息')
    }
    return info
  }

  private entriesFrom(response: PanosApiResponse, tag: string): XmlNode[] {
    const result = response.result as XmlNode | undefined
    if (!result || typeof result !== 'object') return []
    const container = result[tag]
    let entries: unknown
    if (container && typeof container === 'object' && (container as XmlNode).entry !== undefined) {
      entries = (container as XmlNode).entry
    } else if (Array.isArray(container)) {
      entries = container.flatMap((item: XmlNode) => toArray(item?.entry))
    } else if ((result as XmlNode).entry !== undefined) {
      entries = (result as XmlNode).entry
    }
    return toArray(entries).filter((entry): entry is XmlNode => Boolean(entry) && typeof entry === 'object')
  }

  async fetchAddresses(vsys: string): Promise<AddressObject[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/address`)
    return this.entriesFrom(response, 'address').map(normalizeAddress)
  }

  async fetchAddressGroups(vsys: string): Promise<AddressGroup[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/address-group`)
    return this.entriesFrom(response, 'address-group').map(normalizeAddressGroup)
  }

  async fetchServices(vsys: string): Promise<ServiceObject[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/service`)
    return this.entriesFrom(response, 'service').map(normalizeService)
  }

  async fetchServiceGroups(vsys: string): Promise<ServiceGroup[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/service-group`)
    return this.entriesFrom(response, 'service-group').map(normalizeServiceGroup)
  }

  async fetchTags(vsys: string): Promise<string[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/tag`)
    return this.entriesFrom(response, 'tag')
      .map((entry) => textOf(entry['@_name']))
      .filter(Boolean)
  }

  async fetchSecurityRules(vsys: string): Promise<SecurityRule[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/rulebase/security/rules`)
    return this.entriesFrom(response, 'rules').map(normalizeRule)
  }

  async fetchNatRules(vsys: string): Promise<NatRule[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/rulebase/nat/rules`)
    return this.entriesFrom(response, 'rules').map(normalizeNatRule)
  }

  async fetchZones(vsys: string): Promise<string[]> {
    const response = await this.configGet(`${vsysPath(vsys)}/zone`)
    return this.entriesFrom(response, 'zone')
      .map((entry) => textOf(entry['@_name']))
      .filter(Boolean)
  }

  async fetchVsysList(): Promise<string[]> {
    const response = await this.configGet(`${devicePath()}/vsys`)
    return this.entriesFrom(response, 'vsys')
      .map((entry) => textOf(entry['@_name']))
      .filter(Boolean)
  }

  async fetchInterfaces(): Promise<string[]> {
    const response = await this.configGet(`${devicePath()}/network/interface`)
    const found = new Set<string>()
    const walk = (value: unknown, depth = 0): void => {
      if (depth > 12 || value === null || value === undefined) return
      if (Array.isArray(value)) {
        for (const item of value) walk(item, depth + 1)
        return
      }
      if (typeof value !== 'object') return
      const node = value as XmlNode
      const name = textOf(node['@_name'])
      if (name && /^(ethernet|ae|aggregate-ethernet|loopback|tunnel|vlan|sdwan|hsci|mgt|wireless|cellular|usb)/i.test(name)) {
        found.add(name)
      }
      for (const [key, child] of Object.entries(node)) {
        if (key.startsWith('@_')) continue
        walk(child, depth + 1)
      }
    }
    walk(response.result?.interface)
    return [...found].sort()
  }

  getApiKey(): string | undefined {
    return this.apiKey
  }
}

export function devicePath(): string {
  return "/config/devices/entry[@name='localhost.localdomain']"
}

export function vsysPath(vsys: string): string {
  return `${devicePath()}/vsys/entry[@name='${vsys.replace(/'/g, "\\'")}']`
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function waitForCommitJob(
  client: PanosClient,
  jobId: string,
  onProgress?: (job: PanosJob) => void,
  options: { intervalMs?: number; timeoutMs?: number; onTransient?: (error: PaError) => void } = {}
): Promise<PanosJob> {
  const intervalMs = options.intervalMs ?? 1500
  const deadline = Date.now() + (options.timeoutMs ?? 15 * 60_000)
  const started = Date.now()
  let last: PanosJob | undefined
  let lastTransientAt = 0
  while (Date.now() < deadline) {
    let job: PanosJob
    try {
      job = await client.getJob(jobId)
    } catch (error) {
      // Polling is read-only and idempotent. If packet loss or a brief device
      // restart hides the job, keep trying until the wait deadline instead of
      // losing an already running commit.
      if (error instanceof PaError && (error.code === 'NETWORK' || error.code === 'TIMEOUT')) {
        if (Date.now() - lastTransientAt > 5000) {
          lastTransientAt = Date.now()
          options.onTransient?.(error)
        }
        const wait = Math.min(Math.max(intervalMs, 2500), 5000) + Math.floor(Math.random() * 500)
        await new Promise((resolve) => setTimeout(resolve, wait))
        continue
      }
      throw error
    }
    last = job
    onProgress?.(job)
    if (job.finished) return job
    const wait = Math.min(intervalMs + Math.min(1500, Math.floor((Date.now() - started) / 30_000) * 500), 5000)
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
  throw new PaError('TIMEOUT', `等待提交任务 ${jobId} 超时`, last ? [`最后状态：${last.status}/${last.result}`] : undefined)
}

export function jobToCommitResult(job: PanosJob, startedAt: number): CommitResult {
  return {
    jobId: job.id,
    status: job.status,
    result: job.result,
    progress: job.progress,
    details: job.details,
    warnings: job.warnings,
    durationMs: Date.now() - startedAt,
    message: job.succeeded ? '配置提交成功' : '配置提交失败'
  }
}
