import type { JSX } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage } from '../lib/webuiConfig'
import { ClassicWebUiConfigPage, isClassicWebUiPage } from './ClassicWebUiConfigPage'
import './NativeClassicWebUiPage.css'

/**
 * Native-mode fallback for WebUI pages without a dedicated native component.
 * It reuses the dedicated classic editors (never the generic Schema/Scope
 * form) inside a native page header and frame, so native mode still gets a
 * page-specific graphical editor and candidate-configuration safety.
 */
export function NativeClassicWebUiPage({ pageId }: { pageId: string }): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const page = findWebUiPage(pageId)
  if (!page || !isClassicWebUiPage(pageId)) {
    return (
      <div className="page native-classic-page">
        <div className="native-classic-missing">
          {isEnglish
            ? `No graphical native page is available for ${pageId}.`
            : `该页面暂无可用的原生图形界面：${pageId}`}
        </div>
      </div>
    )
  }
  return (
    <div className="page native-classic-page">
      <div className="page-header native-classic-header">
        <div>
          <div className="eyebrow">{isEnglish ? page.path : page.pathZh}</div>
          <h1>{isEnglish ? page.title : page.titleZh}</h1>
          <p>
            {isEnglish
              ? 'Native graphical editor. Changes are written to the PAN-OS candidate configuration and take effect after commit.'
              : '原生图形界面；修改写入 PAN-OS 候选配置，提交后生效。'}
          </p>
        </div>
      </div>
      <div className="native-classic-frame">
        <ClassicWebUiConfigPage pageId={pageId} />
      </div>
    </div>
  )
}
