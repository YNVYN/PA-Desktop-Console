import treeJson from '../assets/webui-config-tree.json'
import pagesJson from '../assets/webui-config-pages.json'
import type { Route, WebUiRoute } from './app-context'

export const WEBUI_SCHEMA_VERSION = '11.1.4'

export const WEBUI_DEVICE_ENTRY = 'localhost.localdomain'

export interface WebUiConfigScope {
  label: string
  labelZh: string
  schema: string
}

export interface WebUiConfigPage {
  id: string
  title: string
  titleZh: string
  path: string
  pathZh: string
  handling: 'existing' | 'config' | 'exclude'
  route?: string
  scopes?: WebUiConfigScope[]
  reason?: string
  notes?: string
}

export interface WebUiConfigTree {
  id: string
  title: string
  titleZh: string
  children: WebUiConfigTree[]
}

interface PageFile {
  pages: WebUiConfigPage[]
}

const WEBUI_ROUTE_PREFIX = 'webui:'

export function isWebUiRoute(route: string): route is WebUiRoute {
  return route.startsWith(WEBUI_ROUTE_PREFIX)
}

export function webUiRoute(pageId: string): WebUiRoute {
  return `${WEBUI_ROUTE_PREFIX}${pageId}` as WebUiRoute
}

export function pageIdFromWebUiRoute(route: WebUiRoute): string {
  return route.slice(WEBUI_ROUTE_PREFIX.length)
}

export function getWebUiTree(): WebUiConfigTree[] {
  return treeJson as WebUiConfigTree[]
}

export function getWebUiPages(): WebUiConfigPage[] {
  return (pagesJson as PageFile).pages
}

export function findWebUiPage(pageId: string): WebUiConfigPage | undefined {
  return getWebUiPages().find((page) => page.id === pageId)
}

/** Route used for a mapped WebUI page, or null when it is not navigable. */
export function resolveWebUiPageRoute(page: WebUiConfigPage): Route | null {
  if (page.handling === 'existing' && page.route) return page.route as Route
  if (page.handling === 'config' && page.scopes && page.scopes.length > 0) {
    return webUiRoute(page.id)
  }
  return null
}

export function findWebUiPageByRoute(route: Route): WebUiConfigPage | undefined {
  if (!isWebUiRoute(route)) return undefined
  const page = findWebUiPage(pageIdFromWebUiRoute(route))
  return page && resolveWebUiPageRoute(page) === route ? page : undefined
}

/** Walk a cleaned schema path (without the leading "config."). */
export function resolveWebUiSchemaNode(root: unknown, schemaPath: string): unknown | null {
  let current: Record<string, unknown> | null =
    root && typeof root === 'object' && !Array.isArray(root) ? (root as Record<string, unknown>) : null
  for (const token of schemaPath.split('.').filter(Boolean)) {
    if (!current) return null
    const child = current[token]
    if (!child || typeof child !== 'object' || Array.isArray(child)) return null
    current = child as Record<string, unknown>
  }
  return current
}

/**
 * Convert a cleaned schema path such as
 * `devices.entry.vsys.entry.address` into the concrete XML PathSteps used by
 * the schema editor. Only the well-known device/vsys entry names are implicit;
 * every other entry needs to be reached through an array/list editor.
 */
export function schemaPathToSteps(schemaPath: string, vsysName: string): import('./configSchema').PathStep[] | null {
  const tokens = schemaPath.split('.').filter(Boolean)
  if (tokens.length === 0) return null
  const steps: import('./configSchema').PathStep[] = []
  let index = 0
  if (tokens[0] === 'devices' && tokens[1] === 'entry') {
    steps.push({ key: 'devices' }, { key: 'entry', name: WEBUI_DEVICE_ENTRY })
    index = 2
  } else if (tokens[0] === 'shared' || tokens[0] === 'mgt-config') {
    steps.push({ key: tokens[0] })
    index = 1
  } else {
    return null
  }
  for (; index < tokens.length; index += 1) {
    const token = tokens[index]
    const previous = tokens[index - 1]
    if (token === 'entry') {
      if (previous === 'vsys') {
        steps.push({ key: 'entry', name: vsysName })
      } else {
        // Mapping scopes must stop at a collection or a fixed sequence. A
        // nested entry cannot be resolved without choosing an entry name.
        return null
      }
    } else {
      steps.push({ key: token })
    }
  }
  return steps
}

export interface WebUiNavNode {
  id: string
  title: string
  titleZh: string
  route: Route | null
  children: WebUiNavNode[]
}

function buildTree(
  nodes: WebUiConfigTree[],
  pagesById: Map<string, WebUiConfigPage>
): WebUiNavNode[] {
  const result: WebUiNavNode[] = []
  for (const node of nodes) {
    const children = buildTree(node.children, pagesById)
    if (node.children.length === 0) {
      const page = pagesById.get(node.id)
      const route = page ? resolveWebUiPageRoute(page) : null
      if (!route) continue
      result.push({
        id: node.id,
        title: page?.title || node.title,
        titleZh: page?.titleZh || node.titleZh,
        route,
        children: []
      })
    } else if (children.length > 0) {
      result.push({
        id: node.id,
        title: node.title,
        titleZh: node.titleZh,
        route: null,
        children
      })
    }
  }
  return result
}

/** Navigation tree restricted to pages that resolve to a native route. */
export function getMappedWebUiNav(): WebUiNavNode[] {
  const pagesById = new Map(getWebUiPages().map((page) => [page.id, page]))
  return buildTree(getWebUiTree(), pagesById)
}

export interface WebUiNavigationGroup {
  id: string
  title: string
  titleZh: string
  nodes: WebUiNavNode[]
}

export function getMappedWebUiNavigationGroups(): WebUiNavigationGroup[] {
  const byRoot = new Map(getWebUiPages().map((page) => [page.id, page]))
  const groups: WebUiNavigationGroup[] = []
  for (const root of getWebUiTree()) {
    const nodes = buildTree(root.children, byRoot)
    if (nodes.length > 0) {
      groups.push({ id: root.id, title: root.title, titleZh: root.titleZh, nodes })
    }
  }
  return groups
}

/** Flattened mapped pages for the Classic-style section sidebars. */
export interface WebUiClassicPage {
  id: string
  route: Route
  title: string
  titleZh: string
  depth: number
}

export function getClassicWebUiPages(): WebUiClassicPage[] {
  const pagesById = new Map(getWebUiPages().map((page) => [page.id, page]))
  const result: WebUiClassicPage[] = []
  const walk = (nodes: WebUiNavNode[], depth: number): void => {
    for (const node of nodes) {
      if (node.route) {
        result.push({
          id: node.id,
          route: node.route,
          title: node.title,
          titleZh: node.titleZh,
          depth
        })
      }
      if (node.children.length > 0) walk(node.children, node.route ? depth : depth + 1)
    }
  }
  walk(getMappedWebUiNav(), 0)
  return result
}

/** Flattened all pages, including excluded files, for audit/tests. */
export function flattenWebUiTreeWithPages(): Array<{
  node: WebUiConfigTree
  page?: WebUiConfigPage
  route: Route | null
  path: string
  pathZh: string
}> {
  const pagesById = new Map(getWebUiPages().map((page) => [page.id, page]))
  const result: Array<{
    node: WebUiConfigTree
    page?: WebUiConfigPage
    route: Route | null
    path: string
    pathZh: string
  }> = []
  const walk = (nodes: WebUiConfigTree[], path: string[], pathZh: string[]): void => {
    for (const node of nodes) {
      const nextPath = [...path, node.title]
      const nextPathZh = [...pathZh, node.titleZh]
      if (node.children.length === 0) {
        const page = pagesById.get(node.id)
        result.push({
          node,
          page,
          route: page ? resolveWebUiPageRoute(page) : null,
          path: nextPath.join(' > '),
          pathZh: nextPathZh.join(' > ')
        })
      } else {
        walk(node.children, nextPath, nextPathZh)
      }
    }
  }
  for (const root of getWebUiTree()) walk(root.children, [root.title], [root.titleZh])
  return result
}
