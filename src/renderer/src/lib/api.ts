import type { IpcError, IpcResult } from '@shared/types'

export class PaApiError extends Error {
  code: string
  details?: string[]

  constructor(error: IpcError) {
    super(error.message)
    this.name = 'PaApiError'
    this.code = error.code
    this.details = error.details
  }
}

export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise
  if (!result.ok) throw new PaApiError(result.error)
  return result.data
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return '操作失败，请稍后重试'
}

export function isAuthError(error: unknown): boolean {
  return error instanceof PaApiError && error.code === 'AUTH'
}
