import type { JSX } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage } from '../lib/webuiConfig'
import './classic/cwui.css'

/**
 * Safety-net route for a WebUI mapping that has not yet received a dedicated
 * classic page. All current mapped config pages are handled by dedicated
 * components; this route intentionally does not render a generic schema form.
 */
export function ClassicGenericWebUiPage({ pageId }: { pageId: string }): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const page = findWebUiPage(pageId)
  return (
    <div className="cwui-page cwui-generic-page">
      <div className="cwui-banner cwui-banner-error">
        {isEnglish
          ? `This WebUI page does not have a dedicated classic page yet: ${pageId}`
          : `此 WebUI 页面尚未提供专属经典页面：${page ? page.titleZh || page.title : pageId}`}
      </div>
    </div>
  )
}
