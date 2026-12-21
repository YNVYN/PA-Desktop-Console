import { Fragment, createElement } from 'react'
import { translateText } from './i18n'

const LOCALIZED_ATTRS = ['title', 'placeholder', 'aria-label', 'alt'] as const

function isPrimitiveChild(value: unknown): value is string | number | boolean | null | undefined {
  return (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
}

function joinPrimitiveChildren(children: unknown[]): string | null {
  let output = ''
  let hasContent = false
  for (const child of children) {
    if (typeof child === 'string') {
      output += child
      hasContent = true
    } else if (typeof child === 'number') {
      output += String(child)
      hasContent = true
    } else if (child === null || child === undefined || typeof child === 'boolean') {
      continue
    } else if (Array.isArray(child)) {
      const nested = joinPrimitiveChildren(child)
      if (nested === null) return null
      output += nested
      hasContent = true
    } else {
      return null
    }
  }
  return hasContent ? output : null
}

function localizeChildren(children: unknown): unknown {
  if (typeof children === 'string') return translateText(children)
  if (!Array.isArray(children)) return children

  const joined = joinPrimitiveChildren(children)
  if (joined !== null) {
    const translated = translateText(joined)
    if (translated !== joined) return translated
  }

  let changed = false
  const mapped = children.map((child) => {
    if (typeof child === 'string') {
      const translated = translateText(child)
      if (translated !== child) changed = true
      return translated
    }
    if (Array.isArray(child)) {
      const nested = localizeChildren(child)
      if (nested !== child) changed = true
      return nested
    }
    return child
  })
  return changed ? mapped : children
}

function localizeProps(props: Record<string, unknown> | null | undefined): Record<string, unknown> | null | undefined {
  if (!props || typeof props !== 'object') return props
  let output: Record<string, unknown> | null = null
  const ensure = (): Record<string, unknown> => {
    if (!output) output = { ...props }
    return output
  }

  if ('children' in props) {
    const nextChildren = localizeChildren(props.children)
    if (nextChildren !== props.children) ensure().children = nextChildren
  }
  for (const attr of LOCALIZED_ATTRS) {
    const value = props[attr]
    if (typeof value === 'string') {
      const translated = translateText(value)
      if (translated !== value) ensure()[attr] = translated
    }
  }
  return output ?? props
}

export { Fragment }
function createLocalizedElement(type: unknown, props: unknown, key?: unknown): unknown {
  const localized = localizeProps(props as Record<string, unknown> | null | undefined)
  const config = key === undefined ? localized : { ...(localized ?? {}), key }
  return createElement(type as never, config as never)
}
export function jsx(type: unknown, props: unknown, key?: unknown): unknown {
  return createLocalizedElement(type, props, key)
}
export const jsxs = jsx
