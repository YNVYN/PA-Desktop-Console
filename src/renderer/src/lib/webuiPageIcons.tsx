import type { LucideIcon } from 'lucide-react'
import { NATIVE_WEBUI_ICON_NAMES, webUiIconFileName } from './webuiPageIconNames'
import { getNativeWebUiPageIcon as getNativeIcon } from './webuiNativePageIcons'

/**
 * Classic WebUI style icons. Vite rewrites this eager glob into hashed asset
 * URLs at build time, one entry per downloaded `/images/treemenu/...` PNG.
 */
const WEBUI_ICON_URLS = import.meta.glob(
  '../assets/webui-icons/*.png',
  { eager: true, query: '?url', import: 'default' }
) as Record<string, string>

/**
 * Classic style: URL of the page's real WebUI menu icon, or undefined when the
 * page is not one of the mapped configuration pages (or its asset is absent).
 */
export function getWebUiMenuIconUrl(pageId: string): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(NATIVE_WEBUI_ICON_NAMES, pageId)) {
    return undefined
  }
  return WEBUI_ICON_URLS[`../assets/webui-icons/${webUiIconFileName(pageId)}`]
}

/**
 * Native style: the mapped page's unique Lucide icon component. Kept as a
 * wrapper here so callers only need this module; the component table lives in
 * webuiNativePageIcons.ts so Node tests can import it without Vite globals.
 */
export function getNativeWebUiPageIcon(pageId: string): LucideIcon {
  return getNativeIcon(pageId)
}

export { NATIVE_WEBUI_ICON_NAMES } from './webuiPageIconNames'
export { NATIVE_WEBUI_PAGE_ICONS } from './webuiNativePageIcons'
