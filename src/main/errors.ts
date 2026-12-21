import type { ErrorCode, IpcError, IpcResult } from '../shared/types'

export class PaError extends Error {
  code: ErrorCode | string
  details?: string[]

  constructor(code: ErrorCode | string, message: string, details?: string[]) {
    super(message)
    this.name = 'PaError'
    this.code = code
    this.details = details
  }

  toIpcError(): IpcError {
    return { code: this.code, message: this.message, details: this.details }
  }
}

export function errorToIpc(error: unknown): IpcError {
  if (error instanceof PaError) return error.toIpcError()
  const err = error as NodeJS.ErrnoException | undefined
  const message = err?.message || '未知错误'
  const code = err?.code
  if (code && /^(ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|EAI_AGAIN|EPIPE|ENOTCONN|ECONNABORTED)$/.test(code)) {
    return { code: 'NETWORK', message: `无法连接防火墙：${message}` }
  }
  if (code && /TIMEOUT|ESOCKETTIMEDOUT/i.test(code)) {
    return { code: 'TIMEOUT', message: '连接防火墙超时' }
  }
  return { code: 'UNKNOWN', message }
}

export async function runIpc<T>(fn: () => Promise<T> | T): Promise<IpcResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (error) {
    return { ok: false, error: errorToIpc(error) }
  }
}
