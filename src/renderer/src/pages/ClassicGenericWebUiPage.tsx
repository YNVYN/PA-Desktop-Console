import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'

export function ClassicGenericWebUiPage({ pageId }: { pageId: string }): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage(pageId), [pageId])
  const scopes = useMemo(() => (page?.scopes ?? []).map((scope) => {
    const steps = schemaPathToSteps(scope.schema, vsys)
    return steps ? { label: language === 'en' ? scope.label : scope.labelZh || scope.label, schema: scope.schema, steps } : null
  }).filter((scope): scope is NonNullable<typeof scope> => Boolean(scope)), [page, language, vsys])
  const [selected, setSelected] = useState(0)
  useEffect(() => {
    setSelected(0)
  }, [pageId])
  const active = scopes[Math.min(selected, Math.max(scopes.length - 1, 0))]
  if (!page || !active) {
    return (
      <div className="cwui-page cwui-generic-page">
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? `Unable to map this WebUI page to a configuration scope: ${pageId}` : `无法将页面映射到配置作用域：${pageId}`}
        </div>
      </div>
    )
  }
  return (
    <div className="cwui-page cwui-generic-page">
      <CwPageTabs items={scopes.map((scope, index) => ({ key: String(index), label: scope.label }))} active={String(selected)} onChange={(key) => setSelected(Number(key))} />
      <WebUiScopeEditor key={`${pageId}:${active.schema}`} pageId={`${pageId}:${active.schema}`} scopeLabel={active.label} steps={active.steps} classic />
    </div>
  )
}
