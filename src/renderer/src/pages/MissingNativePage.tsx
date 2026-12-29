import type { JSX } from 'react'
import { useApp } from '../lib/app-context'
import { Notice, PageHeader } from '../components/ui'

/**
 * Final native-mode fallback for an unknown WebUI page id. Every mapped
 * configuration page has a dedicated native component; this view only guards
 * against stale navigation data instead of silently dropping into the classic
 * WebUI renderer.
 */
export function MissingNativePage({ pageId }: { pageId: string }): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'PA Desktop Console' : 'PA Desktop Console'}
        title={isEnglish ? 'Page unavailable' : '页面不可用'}
        description={
          isEnglish
            ? 'This navigation entry does not have a mapped native page in this build.'
            : '当前导航项在此版本中没有对应的原生页面。'
        }
      />
      <Notice tone="warning">
        {isEnglish ? `Unmapped WebUI page: ${pageId}` : `未映射的 WebUI 页面：${pageId}`}
      </Notice>
    </div>
  )
}
