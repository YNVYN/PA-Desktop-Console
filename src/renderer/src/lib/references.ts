import type { Snapshot } from '@shared/types'

export interface UsageInfo {
  count: number
  examples: string[]
}

export function addressUsage(snapshot: Snapshot, name: string): UsageInfo {
  const uses: string[] = []
  for (const rule of snapshot.securityRules) {
    if (rule.sources.includes(name) || rule.destinations.includes(name)) uses.push(rule.name)
  }
  for (const group of snapshot.addressGroups) {
    if (group.members.includes(name)) uses.push(group.name)
  }
  for (const nat of snapshot.natRules) {
    if (nat.sources.includes(name) || nat.destinations.includes(name)) uses.push(nat.name)
  }
  const unique = [...new Set(uses)]
  return {
    count: unique.length,
    examples: unique.slice(0, 5)
  }
}

export function addressGroupUsage(snapshot: Snapshot, name: string): UsageInfo {
  const uses: string[] = []
  for (const rule of snapshot.securityRules) {
    if (rule.sources.includes(name) || rule.destinations.includes(name)) uses.push(rule.name)
  }
  for (const group of snapshot.addressGroups) {
    if (group.name !== name && group.members.includes(name)) uses.push(group.name)
  }
  for (const nat of snapshot.natRules) {
    if (nat.sources.includes(name) || nat.destinations.includes(name)) uses.push(nat.name)
  }
  const unique = [...new Set(uses)]
  return {
    count: unique.length,
    examples: unique.slice(0, 5)
  }
}

export function serviceUsage(snapshot: Snapshot, name: string): UsageInfo {
  const uses: string[] = []
  for (const rule of snapshot.securityRules) {
    if (rule.services.includes(name)) uses.push(rule.name)
  }
  for (const group of snapshot.serviceGroups) {
    if (group.name !== name && group.members.includes(name)) uses.push(group.name)
  }
  for (const nat of snapshot.natRules) {
    if (nat.service === name) uses.push(nat.name)
  }
  const unique = [...new Set(uses)]
  return {
    count: unique.length,
    examples: unique.slice(0, 5)
  }
}

export function serviceGroupUsage(snapshot: Snapshot, name: string): UsageInfo {
  const uses: string[] = []
  for (const rule of snapshot.securityRules) {
    if (rule.services.includes(name)) uses.push(rule.name)
  }
  for (const nat of snapshot.natRules) {
    if (nat.service === name) uses.push(nat.name)
  }
  const unique = [...new Set(uses)]
  return {
    count: unique.length,
    examples: unique.slice(0, 5)
  }
}

export function tagUsage(snapshot: Snapshot, name: string): UsageInfo {
  const uses: string[] = []
  for (const object of snapshot.addresses) if (object.tags.includes(name)) uses.push(object.name)
  for (const group of snapshot.addressGroups) if (group.tags.includes(name)) uses.push(group.name)
  for (const object of snapshot.services) if (object.tags.includes(name)) uses.push(object.name)
  for (const group of snapshot.serviceGroups) if (group.tags.includes(name)) uses.push(group.name)
  for (const rule of snapshot.securityRules) if (rule.tags.includes(name)) uses.push(rule.name)
  for (const nat of snapshot.natRules) if (nat.tags.includes(name)) uses.push(nat.name)
  const unique = [...new Set(uses)]
  return {
    count: unique.length,
    examples: unique.slice(0, 5)
  }
}

export function referenceList(usage: UsageInfo): string[] {
  if (usage.count === 0) return []
  const examples = usage.examples.join('、')
  const more = usage.count > usage.examples.length ? ` 等 ${usage.count} 处` : ''
  return [`仍被 ${examples}${more} 引用。删除后可能导致配置无法提交。`]
}
