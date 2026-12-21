import type { Language } from '../../../shared/types'
import catalog from './locales/en.json'

interface CatalogPattern {
  source: string
  target: string
}

interface CompiledPattern {
  regex: RegExp
  target: string
  groups: Record<string, number>
  length: number
}

const strings = (catalog.strings ?? {}) as Record<string, string>
const sourcePatterns = ((catalog.patterns ?? []) as CatalogPattern[]).slice()
const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/
const PLACEHOLDER_RE = /__PA(\d+)__/g
const OUTER_WS_RE = /^(\s*)([\s\S]*?)(\s*)$/

let activeLanguage: Language = 'zh-CN'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compilePattern(source: string, target: string): CompiledPattern | null {
  const groups: Record<string, number> = {}
  let regexSource = '^'
  let lastIndex = 0
  let groupIndex = 1
  PLACEHOLDER_RE.lastIndex = 0
  for (let match = PLACEHOLDER_RE.exec(source); match; match = PLACEHOLDER_RE.exec(source)) {
    regexSource += escapeRegExp(source.slice(lastIndex, match.index))
    regexSource += '(.*?)'
    groups[match[1]] = groupIndex
    groupIndex += 1
    lastIndex = match.index + match[0].length
  }
  regexSource += escapeRegExp(source.slice(lastIndex)) + '$'
  try {
    return {
      regex: new RegExp(regexSource, 's'),
      target,
      groups,
      length: source.length
    }
  } catch {
    return null
  }
}

const patterns: CompiledPattern[] = sourcePatterns
  .map((item) => compilePattern(item.source, item.target))
  .filter((item): item is CompiledPattern => item !== null)
  .sort((a, b) => b.length - a.length)

/** Set the active runtime language; called synchronously by App before rendering. */
export function setActiveLanguage(language: Language): void {
  activeLanguage = language === 'en' ? 'en' : 'zh-CN'
}

export function getActiveLanguage(): Language {
  return activeLanguage
}

/**
 * Localize a rendered UI string. Source text stays Simplified Chinese in code;
 * English copy comes from the catalog built from official PAN-OS WebUI terms
 * plus app-authored English UI copy.
 */
function translateAtDepth(input: string, depth: number): string {
  if (activeLanguage !== 'en' || !input || !CJK_RE.test(input)) return input
  const outer = OUTER_WS_RE.exec(input)
  if (!outer) return input
  const lead = outer[1] ?? ''
  const core = outer[2] ?? input
  const trail = outer[3] ?? ''
  if (!core || !CJK_RE.test(core)) return input

  const direct = strings[core]
  if (direct !== undefined) return lead + direct + trail

  if (depth < 3) {
    for (const pattern of patterns) {
      const match = pattern.regex.exec(core)
      if (!match) continue
      let output = pattern.target
      for (const [tokenIndex, group] of Object.entries(pattern.groups)) {
        const rawValue = match[group] ?? ''
        // Captured values can themselves be Chinese labels (e.g. meta.title from
        // shared config metadata). Localize them recursively without touching
        // arbitrary user data that is not in the catalog.
        const value = translateAtDepth(rawValue.trim(), depth + 1)
        output = output.split(`__PA${tokenIndex}__`).join(value)
      }
      return lead + output + trail
    }
  }
  return input
}

export function translateText(input: string): string {
  return translateAtDepth(input, 0)
}
