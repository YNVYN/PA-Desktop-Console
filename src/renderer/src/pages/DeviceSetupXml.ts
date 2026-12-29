import type { SchemaAttr, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  localizeSchemaText
} from '../lib/configSchema'

/** XML-relative path. A leading array entry uses `name` or `index` to identify it. */
export interface SetupFieldSegment {
  tag: string
  name?: string
  index?: number
}

export type SetupFieldPath = SetupFieldSegment[]

export function pathKey(path: SetupFieldPath): string {
  if (path.length === 0) return 'root'
  return path
    .map((segment) => {
      if (segment.name !== undefined) return `${segment.tag}[${encodeURIComponent(segment.name)}]`
      if (segment.index !== undefined) return `${segment.tag}[${segment.index}]`
      return segment.tag
    })
    .join('/')
}

function shortHash(input: string): number {
  let value = 0
  for (let index = 0; index < input.length; index += 1) {
    value = (value * 31 + input.charCodeAt(index)) | 0
  }
  return Math.abs(value)
}

export function setupFieldId(prefix: string, path: SetupFieldPath, suffix: string): string {
  const key = pathKey(path)
  const safe = key.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)
  return `${prefix}-${suffix}-${safe}-${shortHash(key)}`
}

export function findChildBySegment(parent: XmlElement, segment: SetupFieldSegment): XmlElement | null {
  if (segment.name !== undefined) {
    return parent.children.find((child) => child.tag === segment.tag && child.attributes.name === segment.name) ?? null
  }
  if (segment.index !== undefined) {
    const matches = parent.children.filter((child) => child.tag === segment.tag)
    return matches[segment.index] ?? null
  }
  return parent.children.find((child) => child.tag === segment.tag) ?? null
}

export function findAtPath(root: XmlElement, path: SetupFieldPath): XmlElement | null {
  let current: XmlElement | null = root
  for (const segment of path) {
    if (!current) return null
    current = findChildBySegment(current, segment)
  }
  return current
}

export function ensureAtPath(root: XmlElement, path: SetupFieldPath): XmlElement {
  let current = root
  for (const segment of path) {
    let next = findChildBySegment(current, segment)
    if (!next) {
      next = emptyElement(segment.tag, segment.name !== undefined ? { name: segment.name } : {})
      current.children.push(next)
    }
    current = next
  }
  return current
}

export function removeAtPath(root: XmlElement, path: SetupFieldPath): boolean {
  if (path.length === 0) return false
  const parent = findAtPath(root, path.slice(0, -1))
  if (!parent) return false
  const last = path[path.length - 1]
  let index = -1
  if (last.name !== undefined) {
    index = parent.children.findIndex((child) => child.tag === last.tag && child.attributes.name === last.name)
  } else if (last.index !== undefined) {
    let seen = -1
    for (let childIndex = 0; childIndex < parent.children.length; childIndex += 1) {
      if (parent.children[childIndex].tag !== last.tag) continue
      seen += 1
      if (seen === last.index) {
        index = childIndex
        break
      }
    }
  } else {
    index = parent.children.findIndex((child) => child.tag === last.tag)
  }
  if (index < 0) return false
  parent.children.splice(index, 1)
  return true
}

export function applyChoiceSelectionAt(
  root: XmlElement,
  parentPath: SetupFieldPath,
  branches: string[],
  selected: string | null
): void {
  const parent = ensureAtPath(root, parentPath)
  const wanted = new Set(branches)
  const next: XmlElement[] = []
  let keptSelected = false
  for (const child of parent.children) {
    if (!wanted.has(child.tag)) {
      next.push(child)
      continue
    }
    if (selected !== null && child.tag === selected && !keptSelected) {
      next.push(child)
      keptSelected = true
    }
  }
  if (selected !== null && !keptSelected) next.push(emptyElement(selected))
  parent.children = next
}

export function updateLeafAtPath(
  root: XmlElement,
  baseline: XmlElement | null,
  path: SetupFieldPath,
  value: string,
  sensitive: boolean
): void {
  if (path.length === 0) {
    root.text = value
    return
  }
  const existing = findAtPath(root, path)
  if (value === '') {
    if (sensitive) {
      if (baseline && findAtPath(baseline, path)) {
        ensureAtPath(root, path).text = ''
      } else if (existing) {
        removeAtPath(root, path)
      }
    } else {
      const baselineElement = baseline ? findAtPath(baseline, path) : null
      if (baselineElement && baselineElement.text === '') {
        ensureAtPath(root, path).text = ''
      } else if (existing) {
        removeAtPath(root, path)
      }
    }
    return
  }
  ensureAtPath(root, path).text = value
}

export function xmlChild(element: XmlElement | null, key: string): XmlElement | null {
  return element?.children.find((child) => child.tag === key) ?? null
}

function attributesEqual(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) return false
  for (const key of leftKeys) {
    if (left[key] !== right[key]) return false
  }
  return true
}

export function xmlEqual(left: XmlElement | null | undefined, right: XmlElement | null | undefined): boolean {
  if (left === right) return true
  if (!left || !right) return false
  if (left.tag !== right.tag || left.text !== right.text) return false
  if (!attributesEqual(left.attributes, right.attributes)) return false
  if (left.children.length !== right.children.length) return false
  for (let index = 0; index < left.children.length; index += 1) {
    if (!xmlEqual(left.children[index], right.children[index])) return false
  }
  return true
}

export interface IndexedChild {
  key: string
  child: XmlElement
}

/**
 * Match children by name when present (named array entries), otherwise by
 * occurrence among siblings with the same tag (member lists / unnamed entries).
 */
export function indexedChildren(children: XmlElement[]): IndexedChild[] {
  const counters = new Map<string, number>()
  const out: IndexedChild[] = []
  for (const child of children) {
    const occurrence = counters.get(child.tag) ?? 0
    counters.set(child.tag, occurrence + 1)
    const name = child.attributes.name
    out.push({
      key: name !== undefined ? `${child.tag}\u0000${name}` : `${child.tag}\u0000#${occurrence}`,
      child
    })
  }
  return out
}

/**
 * Merge the user's changes (draft vs baseline) into a freshly fetched tree so
 * unknown fields, non-edited sensitive values and concurrent changes survive.
 */
export function applyTreeDiff(target: XmlElement, baseline: XmlElement, draft: XmlElement): boolean {
  let changed = false
  if (baseline.text !== draft.text) {
    target.text = draft.text
    changed = true
  }

  const baselineEntries = indexedChildren(baseline.children)
  const draftEntries = indexedChildren(draft.children)
  const baselineKeys = new Set(baselineEntries.map((entry) => entry.key))
  const draftKeys = new Set(draftEntries.map((entry) => entry.key))

  let targetEntries = indexedChildren(target.children)
  for (let index = targetEntries.length - 1; index >= 0; index -= 1) {
    const { key } = targetEntries[index]
    if (baselineKeys.has(key) && !draftKeys.has(key)) {
      target.children.splice(index, 1)
      changed = true
    }
  }

  targetEntries = indexedChildren(target.children)
  const targetByKey = new Map(targetEntries.map((entry) => [entry.key, entry.child]))
  const baselineByKey = new Map(baselineEntries.map((entry) => [entry.key, entry.child]))

  for (const entry of draftEntries) {
    const baselineChild = baselineByKey.get(entry.key)
    const targetChild = targetByKey.get(entry.key)
    if (baselineChild) {
      if (targetChild) {
        if (applyTreeDiff(targetChild, baselineChild, entry.child)) changed = true
      } else if (!xmlEqual(baselineChild, entry.child)) {
        // Only recreate a child the fresh tree no longer has when this form
        // actually changed it; an untouched concurrent deletion stays deleted.
        target.children.push(cloneElement(entry.child))
        changed = true
      }
      continue
    }
    if (targetChild) {
      const emptyBaseline: XmlElement = {
        tag: entry.child.tag,
        attributes: { ...entry.child.attributes },
        text: '',
        children: []
      }
      if (applyTreeDiff(targetChild, emptyBaseline, entry.child)) changed = true
      continue
    }
    target.children.push(cloneElement(entry.child))
    changed = true
  }
  return changed
}

export interface SetupEnumOption {
  value: string
  help?: string
}

export function enumOptions(attr: SchemaAttr): SetupEnumOption[] {
  if (!Array.isArray(attr.enum)) return []
  const out: SetupEnumOption[] = []
  for (const item of attr.enum) {
    if (!item || typeof item !== 'object') continue
    const value = (item as { value?: unknown }).value
    if (typeof value !== 'string') continue
    const help = (item as { 'help-string'?: unknown })['help-string']
    out.push({ value, help: typeof help === 'string' ? help : undefined })
  }
  return out
}

export function enumLabel(attr: SchemaAttr, value: string): string {
  if (!value) return value
  const option = enumOptions(attr).find((item) => item.value === value)
  return option?.help ? localizeSchemaText(option.help) : value
}

export function maxLengthOf(attr: SchemaAttr): number | undefined {
  if (attr.maxlen === undefined) return undefined
  const value = Number(attr.maxlen)
  return Number.isFinite(value) && value > 0 ? value : undefined
}
