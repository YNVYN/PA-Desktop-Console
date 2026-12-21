import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, FileCog } from 'lucide-react'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import { useApp } from '../lib/app-context'
import {
  findWebUiPage,
  schemaPathToSteps,
  type WebUiConfigPage as WebUiConfigPageDef,
  type WebUiConfigScope
} from '../lib/webuiConfig'
import { Badge, Button, Notice, PageHeader } from '../components/ui'
import './WebUiConfigPage.css'

interface WebUiConfigPageProps {
  pageId: string
}

interface ReadyScope {
  label: string
  schema: string
  steps: NonNullable<ReturnType<typeof schemaPathToSteps>>
}

function samePageId(left: string, right: string): boolean {
  return left === right
}

export function WebUiConfigPage({ pageId }: WebUiConfigPageProps): JSX.Element {
  const { session, language, navigate, offline } = useApp()
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page: WebUiConfigPageDef | undefined = useMemo(() => findWebUiPage(pageId), [pageId])
  const [selected, setSelected] = useState(0)

  useEffect(() => {
    setSelected(0)
  }, [pageId])

  const scopes = useMemo<ReadyScope[]>(() => {
    if (!page || page.handling !== 'config' || !page.scopes) return []
    const ready: ReadyScope[] = []
    for (const scope of page.scopes) {
      const steps = schemaPathToSteps(scope.schema, vsys)
      if (!steps) continue
      ready.push({
        label: language === 'en' ? scope.label : scope.labelZh || scope.label,
        schema: scope.schema,
        steps
      })
    }
    return ready
  }, [language, page, vsys])

  if (!page) {
    return (
      <div className="page webui-feature-page">
        <Notice tone="warning">
          未找到对应的 WebUI 配置页面：<code>{pageId}</code>
        </Notice>
      </div>
    )
  }

  if (page.handling === 'existing' && page.route) {
    return (
      <div className="page webui-feature-page">
        <PageHeader
          eyebrow={language === 'en' ? page.path : page.pathZh}
          title={language === 'en' ? page.title : page.titleZh}
          description="该页面由现有的原生专用页面提供。"
        />
        <Notice tone="info">
          此 WebUI 页面已映射到原生页面。
        </Notice>
        <div className="webui-feature-actions">
          <Button variant="secondary" icon={<FileCog size={15} />} onClick={() => navigate(page.route as never)}>
            打开
          </Button>
        </div>
      </div>
    )
  }

  if (page.handling === 'exclude' || scopes.length === 0) {
    return (
      <div className="page webui-feature-page">
        <PageHeader
          eyebrow={language === 'en' ? page.path : page.pathZh}
          title={language === 'en' ? page.title : page.titleZh}
          description="该 WebUI 页面不对应可直接编辑的 PAN-OS 候选配置。"
        />
        <Notice tone="info">{page.reason || page.notes || '此页面不是 XML 配置表单。'}</Notice>
      </div>
    )
  }

  const active = scopes[Math.min(selected, scopes.length - 1)]

  return (
    <div className="page webui-feature-page">
      <PageHeader
        eyebrow={language === 'en' ? page.path : page.pathZh}
        title={language === 'en' ? page.title : page.titleZh}
        description="修改写入 PAN-OS 候选配置，提交后生效。"
        actions={
          <div className="webui-feature-badges">
            {offline ? <Badge tone="amber">离线</Badge> : null}
            <Badge tone="blue">Web UI</Badge>
          </div>
        }
      />
      {scopes.length > 1 ? (
        <div className="webui-scope-tabs" role="tablist" aria-label="配置子页面">
          {scopes.map((scope, index) => {
            const isActive = scope === active
            return (
              <button
                key={`${scope.schema}-${scope.label}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`webui-scope-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span>{scope.label}</span>
                {isActive ? <ChevronRight size={13} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
      <section
        className="webui-feature-scope"
        role="tabpanel"
        aria-label={active.label}
        key={`${page.id}:${active.schema}`}
      >
        <ConfigSchemaPage
          key={`${page.id}:${active.schema}:${vsys}`}
          initialSteps={active.steps}
          rootLabel={active.label}
          embedded
        />
      </section>
    </div>
  )
}
