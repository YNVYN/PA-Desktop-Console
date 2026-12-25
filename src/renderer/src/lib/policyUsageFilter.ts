import { useSyncExternalStore } from 'react'
import type { RuleHitUsage, RuleUsageType } from './ruleUsage'

export type PolicyUsageFilter = 'unused30' | 'unused90' | 'unused'

interface ActiveFilter {
  type: RuleUsageType
  filter: PolicyUsageFilter
}

let active: ActiveFilter | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function setPolicyUsageFilter(type: RuleUsageType, filter: PolicyUsageFilter): void {
  active = { type, filter }
  emit()
}

export function clearPolicyUsageFilter(): void {
  if (!active) return
  active = null
  emit()
}

export function ruleNamesForUsageFilter(usage: Map<string, RuleHitUsage>, filter: PolicyUsageFilter, nowSeconds = Date.now() / 1000): Set<string> {
  const names = new Set<string>()
  for (const entry of usage.values()) {
    const days = filter === 'unused30' ? 30 : filter === 'unused90' ? 90 : 0
    const idle = entry.hitCount <= 0 || entry.lastHit <= 0 || (days > 0 && nowSeconds - entry.lastHit > days * 86400)
    if (filter === 'unused' ? entry.hitCount <= 0 : idle) names.add(entry.name)
  }
  return names
}

export function subscribePolicyUsageFilter(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePolicyUsageFilter(type: RuleUsageType | null): PolicyUsageFilter | null {
  return useSyncExternalStore(subscribePolicyUsageFilter, () => (type && active?.type === type ? active.filter : null))
}
