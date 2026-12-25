import { useSyncExternalStore } from 'react'
import type { RuleUsageType } from './ruleUsage'

interface ActiveTagFilter {
  type: RuleUsageType
  tag: string
}

let active: ActiveTagFilter | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function setPolicyTagFilter(type: RuleUsageType, tag: string): void {
  active = { type, tag }
  emit()
}

export function clearPolicyTagFilter(): void {
  if (!active) return
  active = null
  emit()
}

export function subscribePolicyTagFilter(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePolicyTagFilter(type: RuleUsageType | null): string | null {
  return useSyncExternalStore(subscribePolicyTagFilter, () => (type && active?.type === type ? active.tag : null))
}
