import { getActiveLanguage } from './i18n'

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getActiveLanguage() === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date)
}

export function formatShortTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getActiveLanguage() === 'en' ? 'en-US' : 'zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date)
}

export function timeAgo(value?: string | null): string {
  const english = getActiveLanguage() === 'en'
  if (!value) return english ? 'Never' : '从未'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const seconds = Math.round((Date.now() - date.getTime()) / 1000)
  if (seconds < 10) return english ? 'Just now' : '刚刚'
  if (seconds < 60) return english ? `${seconds} sec ago` : `${seconds} 秒前`
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60)
    return english ? `${minutes} min ago` : `${minutes} 分钟前`
  }
  if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600)
    return english ? `${hours} hr ago` : `${hours} 小时前`
  }
  return formatShortTime(value)
}

export function formatMemory(raw: string): string {
  // PAN-OS reports vm-mem in KiB.
  const kib = Number(raw)
  if (!Number.isFinite(kib) || kib <= 0) return raw || "—"
  const gib = kib / (1024 * 1024)
  if (gib >= 1) return `${gib.toFixed(2)} GB`
  if (kib >= 1024) return `${(kib / 1024).toFixed(0)} MB`
  return `${kib} KB`
}

export function truncate(value: string, length = 42): string {
  if (value.length <= length) return value
  return `${value.slice(0, length - 1)}…`
}

export function plural(count: number, unit: string): string {
  return `${count} ${unit}`
}

export function downloadTextFile(fileName: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
