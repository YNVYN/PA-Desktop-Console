import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import tls from 'node:tls'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { SocksClient } from 'socks'
import { SocksProxyAgent } from 'socks-proxy-agent'
import type { ProxyProtocol } from '../shared/types'
import { PaError } from './errors'

/** Main-process proxy runtime, including the decrypted password. Never expose to the renderer. */
export interface ProxyRuntime {
  protocol: ProxyProtocol
  host: string
  port: number
  username?: string
  password?: string
  /** Verify the HTTPS proxy's own TLS certificate. */
  verifyTls: boolean
}

function bracketHost(host: string): string {
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`
  return host
}

/** Build a proxy URL with encoded credentials (never logged). */
export function buildProxyUrl(proxy: ProxyRuntime): string {
  const scheme = proxy.protocol === 'socks5' ? 'socks5h' : proxy.protocol
  const auth = proxy.username
    ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password ?? '')}@`
    : ''
  return `${scheme}://${auth}${bracketHost(proxy.host)}:${proxy.port}`
}

/**
 * Create an HTTPS agent for firewall API or update requests.
 * `targetTlsVerify` applies to the destination; `proxy.verifyTls` applies to an HTTPS proxy.
 */
export function createHttpsAgent(proxy: ProxyRuntime | null, targetTlsVerify: boolean): http.Agent {
  if (!proxy) {
    return new https.Agent({ keepAlive: true, maxSockets: 8, rejectUnauthorized: targetTlsVerify })
  }
  const url = buildProxyUrl(proxy)
  if (proxy.protocol === 'socks5') {
    return new SocksProxyAgent(url, {
      keepAlive: true,
      rejectUnauthorized: targetTlsVerify
    } as ConstructorParameters<typeof SocksProxyAgent>[1])
  }
  return new HttpsProxyAgent(url, {
    keepAlive: true,
    rejectUnauthorized: proxy.verifyTls
  })
}

function proxyError(error: unknown): PaError {
  if (error instanceof PaError) return error
  const err = error as (NodeJS.ErrnoException & { name?: string }) | undefined
  const message = err?.message || '代理连接失败'
  const code = err?.code || ''
  if (/certificate|self[- ]signed|unable to verify|CERT_|altname|has expired/i.test(`${code} ${message}`)) {
    return new PaError('TLS', '代理 TLS 证书校验失败。', [message])
  }
  if (code === 'ETIMEDOUT' || /timed? ?out/i.test(message)) {
    return new PaError('TIMEOUT', '连接代理超时。')
  }
  if (/auth|not authorized|username.*password/i.test(`${code} ${message}`)) {
    return new PaError('AUTH', '代理认证失败，请检查用户名和密码。')
  }
  return new PaError('NETWORK', `无法连接代理：${message}`, code ? [code] : undefined)
}

/** Open a raw TCP tunnel through an HTTP, HTTPS, or SOCKS5 proxy (used by SSH). */
export async function openProxyTunnel(
  proxy: ProxyRuntime,
  targetHost: string,
  targetPort: number,
  timeoutMs = 15_000
): Promise<net.Socket> {
  try {
    if (proxy.protocol === 'socks5') {
      const userId = proxy.username || undefined
      const info = await SocksClient.createConnection({
        proxy: {
          host: proxy.host,
          port: proxy.port,
          type: 5,
          ...(userId ? { userId, password: proxy.password ?? '' } : {})
        },
        command: 'connect',
        destination: { host: targetHost, port: targetPort },
        timeout: timeoutMs
      })
      info.socket.setNoDelay(true)
      return info.socket
    }
    return await openHttpConnectTunnel(proxy, targetHost, targetPort, timeoutMs)
  } catch (error) {
    throw proxyError(error)
  }
}

function openHttpConnectTunnel(
  proxy: ProxyRuntime,
  targetHost: string,
  targetPort: number,
  timeoutMs: number
): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    let settled = false
    let buffer = Buffer.alloc(0)
    const isTlsProxy = proxy.protocol === 'https'
    const socket = isTlsProxy
      ? tls.connect({
          host: proxy.host,
          port: proxy.port,
          servername: net.isIP(proxy.host) ? undefined : proxy.host,
          rejectUnauthorized: proxy.verifyTls
        })
      : net.connect({ host: proxy.host, port: proxy.port })

    const cleanup = (): void => {
      clearTimeout(timer)
      socket.removeListener('data', onData)
      socket.removeListener('error', onError)
      if (isTlsProxy) socket.removeListener('secureConnect', onConnect)
      else socket.removeListener('connect', onConnect)
    }
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      cleanup()
      socket.destroy()
      reject(proxyError(error))
    }
    const onError = (error: Error): void => fail(error)
    const onData = (chunk: Buffer): void => {
      if (settled) return
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 64 * 1024) {
        fail(new PaError('NETWORK', '代理响应异常。'))
        return
      }
      const end = buffer.indexOf('\r\n\r\n')
      if (end < 0) return
      const head = buffer.subarray(0, end).toString('latin1').split('\r\n')
      const match = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/i.exec(head[0] || '')
      const status = match ? Number(match[1]) : 0
      if (status >= 200 && status < 300) {
        const rest = buffer.subarray(end + 4)
        cleanup()
        socket.pause()
        if (rest.length > 0) socket.unshift(rest)
        settled = true
        socket.setNoDelay(true)
        resolve(socket)
        return
      }
      if (status === 407) {
        fail(new PaError('AUTH', '代理认证失败（HTTP 407）。'))
      } else {
        fail(new PaError('NETWORK', `代理 CONNECT 失败（HTTP ${status || '未知'}）。`))
      }
    }
    const onConnect = (): void => {
      const destination = `${bracketHost(targetHost)}:${targetPort}`
      const lines = [
        `CONNECT ${destination} HTTP/1.1`,
        `Host: ${destination}`,
        'Proxy-Connection: Keep-Alive'
      ]
      if (proxy.username) {
        const auth = Buffer.from(`${proxy.username}:${proxy.password ?? ''}`, 'utf8').toString('base64')
        lines.push(`Proxy-Authorization: Basic ${auth}`)
      }
      socket.write(`${lines.join('\r\n')}\r\n\r\n`)
    }
    const timer = setTimeout(() => {
      fail(new PaError('TIMEOUT', '连接代理超时。'))
    }, timeoutMs)
    socket.once('error', onError)
    socket.once(isTlsProxy ? 'secureConnect' : 'connect', onConnect)
    socket.on('data', onData)
  })
}
