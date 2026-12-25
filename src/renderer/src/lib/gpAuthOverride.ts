import type { XmlElement } from './configSchema'
import { cloneElement, emptyElement } from './configSchema'

export type GpCookieLifetimeUnit = 'days' | 'hours' | 'minutes'

export interface GpAuthOverrideValues {
  generateCookie: boolean
  acceptCookie: boolean
  cookieLifetimeUnit: GpCookieLifetimeUnit
  cookieLifetime: string
  certificate: string
}

export const DEFAULT_GP_AUTH_OVERRIDE: GpAuthOverrideValues = {
  generateCookie: false,
  acceptCookie: false,
  cookieLifetimeUnit: 'hours',
  cookieLifetime: '24',
  certificate: ''
}

const LIFETIME_UNITS: Array<{ tag: string; unit: GpCookieLifetimeUnit; fallback: string }> = [
  { tag: 'lifetime-in-days', unit: 'days', fallback: '365' },
  { tag: 'lifetime-in-hours', unit: 'hours', fallback: '24' },
  { tag: 'lifetime-in-minutes', unit: 'minutes', fallback: '5' }
]

function child(node: XmlElement | null, tag: string): XmlElement | null {
  return node?.children.find((item) => item.tag === tag) ?? null
}

function removeChildren(node: XmlElement, tag: string): void {
  node.children = node.children.filter((item) => item.tag !== tag)
}

function setText(node: XmlElement, tag: string, value: string): void {
  removeChildren(node, tag)
  const element = emptyElement(tag)
  element.text = value
  node.children.push(element)
}

function setBool(node: XmlElement, tag: string, value: boolean): void {
  setText(node, tag, value ? 'yes' : 'no')
}

function readText(node: XmlElement | null, tag: string): string {
  return child(node, tag)?.text.trim() ?? ''
}

function readBool(node: XmlElement | null, tag: string): boolean {
  return readText(node, tag) === 'yes'
}

export function readGpAuthOverride(entry: XmlElement | null): GpAuthOverrideValues {
  const override = child(entry, 'authentication-override')
  const accept = child(override, 'accept-cookie')
  const lifetime = child(accept, 'cookie-lifetime')
  const selected = lifetime ? LIFETIME_UNITS.find((item) => child(lifetime, item.tag)) : undefined
  const unit = selected?.unit ?? 'hours'
  const cookieLifetime = selected ? readText(lifetime, selected.tag) || selected.fallback : '24'
  return {
    generateCookie: readBool(override, 'generate-cookie'),
    acceptCookie: Boolean(accept),
    cookieLifetimeUnit: unit,
    cookieLifetime,
    certificate: readText(override, 'cookie-encrypt-decrypt-cert')
  }
}

export function applyGpAuthOverride(entry: XmlElement, values: GpAuthOverrideValues): void {
  const existingOverride = child(entry, 'authentication-override')
  const override = existingOverride ? cloneElement(existingOverride) : emptyElement('authentication-override')
  removeChildren(override, 'generate-cookie')
  removeChildren(override, 'accept-cookie')
  removeChildren(override, 'cookie-encrypt-decrypt-cert')

  if (values.generateCookie) setBool(override, 'generate-cookie', true)

  if (values.acceptCookie) {
    const existingAccept = child(override, 'accept-cookie')
    const accept = existingAccept ? cloneElement(existingAccept) : emptyElement('accept-cookie')
    removeChildren(accept, 'cookie-lifetime')
    const selected = LIFETIME_UNITS.find((item) => item.unit === values.cookieLifetimeUnit) ?? LIFETIME_UNITS[1]
    const lifetime = emptyElement('cookie-lifetime')
    const value = values.cookieLifetime.trim() || selected.fallback
    setText(lifetime, selected.tag, value)
    accept.children.push(lifetime)
    override.children.push(accept)
  }

  const certificate = values.certificate.trim()
  if (certificate) setText(override, 'cookie-encrypt-decrypt-cert', certificate)

  removeChildren(entry, 'authentication-override')
  if (override.children.length > 0) entry.children.push(override)
}

export function validateGpAuthOverride(values: GpAuthOverrideValues, isEnglish: boolean): string | null {
  if (!values.acceptCookie) return null
  const raw = values.cookieLifetime.trim()
  if (!/^\d+$/.test(raw)) {
    return isEnglish ? 'Cookie lifetime must be a whole number.' : 'Cookie 生命周期必须是整数。'
  }
  const value = Number(raw)
  const limits: Record<GpCookieLifetimeUnit, { min: number; max: number; label: string; labelZh: string }> = {
    days: { min: 1, max: 365, label: 'days', labelZh: '天' },
    hours: { min: 1, max: 72, label: 'hours', labelZh: '小时' },
    minutes: { min: 1, max: 59, label: 'minutes', labelZh: '分钟' }
  }
  const limit = limits[values.cookieLifetimeUnit]
  if (value < limit.min || value > limit.max) {
    return isEnglish
      ? `Cookie lifetime must be between ${limit.min} and ${limit.max} ${limit.label}.`
      : `Cookie 生命周期必须在 ${limit.min} 到 ${limit.max} ${limit.labelZh}之间。`
  }
  return null
}
