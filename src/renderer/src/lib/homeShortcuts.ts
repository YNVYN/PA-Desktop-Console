import type { Route } from './app-context'
import {
  findWebUiPage,
  getMappedWebUiNavigationGroups,
  type WebUiNavNode
} from './webuiConfig'

/** A selectable home shortcut backed by one native WebUI configuration page. */
export interface HomeShortcut {
  id: string
  title: string
  titleZh: string
  path: string
  pathZh: string
  route: Route
  groupId: string
  groupTitle: string
  groupTitleZh: string
}

let cachedCatalog: HomeShortcut[] | null = null

function flattenNode(
  node: WebUiNavNode,
  group: { id: string; title: string; titleZh: string },
  out: HomeShortcut[]
): void {
  if (node.route) {
    const page = findWebUiPage(node.id)
    out.push({
      id: node.id,
      title: page?.title || node.title,
      titleZh: page?.titleZh || node.titleZh,
      path: page?.path ?? node.title,
      pathZh: page?.pathZh ?? node.titleZh,
      route: node.route,
      groupId: group.id,
      groupTitle: group.title,
      groupTitleZh: group.titleZh
    })
    return
  }
  for (const child of node.children) flattenNode(child, group, out)
}

/** Every navigable WebUI configuration page, in navigation order. */
export function getHomeShortcutCatalog(): HomeShortcut[] {
  if (cachedCatalog) return cachedCatalog
  const out: HomeShortcut[] = []
  for (const group of getMappedWebUiNavigationGroups()) {
    for (const node of group.nodes) {
      flattenNode(node, { id: group.id, title: group.title, titleZh: group.titleZh }, out)
    }
  }
  cachedCatalog = out
  return out
}
