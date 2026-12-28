import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Settings } from 'lucide-react'
import type { PathStep } from '../lib/configSchema'
import { isMissingNodeError, parseConfigResponse } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwDialog, CwFormRow, CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const PAGE_ID = 'network/secure-web-gateway'
const DEVICE_NAME = 'localhost.localdomain'
const PAGE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/secure-web-gateway`
const ENABLEMENT_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'secure-web-gateway' }
]
const SCOPES = [
  { key: 'explicit', en: 'Explicit Proxy', zh: '显式代理', schema: 'devices.entry.network.secure-web-gateway.explicit-web-gateway', enablement: 'explicit-proxy' },
  { key: 'transparent', en: 'Transparent Proxy', zh: '透明代理', schema: 'devices.entry.network.secure-web-gateway.transparent-web-gateway', enablement: 'transparent-proxy' },
  { key: 'service', en: 'Palo Alto Networks Service Proxy', zh: 'Palo Alto Networks 服务代理', schema: 'devices.entry.network.secure-web-gateway.paloalto-networks-service-gateway', enablement: 'paloalto-networks-service-proxy' }
] as const

type ProxyType = 'none' | 'explicit-proxy' | 'transparent-proxy' | 'paloalto-networks-service-proxy'
const PROXY_TYPES: Array<{ value: ProxyType; en: string; zh: string }> = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'explicit-proxy', en: 'Explicit Proxy', zh: '显式代理' },
  { value: 'transparent-proxy', en: 'Transparent Proxy', zh: '透明代理' },
  { value: 'paloalto-networks-service-proxy', en: 'Palo Alto Networks Service Proxy', zh: 'Palo Alto Networks 服务代理' }
]
const PROXY_TYPE_VALUES = new Set<ProxyType>(PROXY_TYPES.map((item) => item.value))

function proxyTypeFromNode(node: ReturnType<typeof parseConfigResponse>): ProxyType {
  const enablement = node?.children.find((child) => child.tag === 'enablement')
  const selected = enablement?.children.find((child) => PROXY_TYPE_VALUES.has(child.tag as ProxyType))
  return (selected?.tag as ProxyType | undefined) ?? 'none'
}

/**
 * WebUI shows a Proxy Enablement card first. Only the matching proxy sub-view
 * is exposed after a proxy type is enabled; the other scopes stay hidden. The
 * enablement gear edits the `<enablement>` union without touching the other
 * proxy configuration nodes.
 */
export function ClassicSecureWebGatewayPage(): JSX.Element {
  const { language, offline, session, notify } = useApp()
  const isEnglish = language === 'en'
  const [proxyType, setProxyType] = useState<ProxyType>('none')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [editorOpen, setEditorOpen] = useState(false)
  const [draftType, setDraftType] = useState<ProxyType>('none')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const scopes = useMemo(() => SCOPES.map((scope) => {
    const steps = schemaPathToSteps(scope.schema, (session.vsys ?? '').trim() || 'vsys1')
    return { ...scope, steps }
  }).filter((scope): scope is typeof scope & { steps: NonNullable<typeof scope.steps> } => Boolean(scope.steps)), [session.vsys])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        let node: ReturnType<typeof parseConfigResponse> = null
        try {
          const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: PAGE_XPATH }))
          node = parseConfigResponse(result.raw, ENABLEMENT_STEPS)
        } catch (loadError) {
          if (!isMissingNodeError(loadError)) throw loadError
        }
        if (cancelled) return
        setProxyType(proxyTypeFromNode(node))
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setProxyType('none')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const activeScope = proxyType === 'none' ? null : scopes.find((scope) => scope.enablement === proxyType) ?? null
  const typeLabel = (value: ProxyType): string => {
    const item = PROXY_TYPES.find((entry) => entry.value === value)
    return item ? (isEnglish ? item.en : item.zh) : value
  }
  const scopeLabelFor = (scope: (typeof scopes)[number]): string => (isEnglish ? scope.en : scope.zh)

  const saveEnablement = async (): Promise<void> => {
    if (saving || offline) return
    setSaving(true)
    setSaveError('')
    try {
      await unwrap(window.pa.executeRawApi({
        action: 'set',
        xpath: `${PAGE_XPATH}/enablement`,
        element: `<enablement><${draftType}/></enablement>`
      }))
      setProxyType(draftType)
      setEditorOpen(false)
      notify(isEnglish ? `Proxy type set to ${typeLabel(draftType)} (not yet committed).` : `代理类型已设为“${typeLabel(draftType)}”（尚未提交）。`, 'success')
      setReloadKey((value) => value + 1)
    } catch (saveFailure) {
      setSaveError(messageOf(saveFailure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cwui-page cwui-network-scope-page cwui-secure-web-gateway-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? `Failed to load proxy settings: ${error}` : `代理设置读取失败：${error}`}</div> : null}
      <div className="cwui-proxy-enablement-card">
        <div className="cwui-proxy-enablement-head">
          <span>{isEnglish ? 'Proxy Enablement' : '代理启用'}</span>
          <button
            type="button"
            className="cwui-proxy-enablement-gear"
            title={isEnglish ? 'Edit Proxy Type' : '编辑代理类型'}
            aria-label={isEnglish ? 'Edit Proxy Type' : '编辑代理类型'}
            onClick={() => {
              setDraftType(proxyType)
              setSaveError('')
              setEditorOpen(true)
            }}
          >
            <Settings size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="cwui-proxy-enablement-body">
          {loading ? (
            <span>{isEnglish ? 'Loading…' : '正在加载…'}</span>
          ) : (
            <>
              <span>{isEnglish ? 'Proxy Type' : '代理类型'}</span>
              <strong>{typeLabel(proxyType)}</strong>
            </>
          )}
        </div>
      </div>
      {!loading && activeScope ? (
        <>
          <CwPageTabs
            items={[{ key: activeScope.key, label: scopeLabelFor(activeScope) }]}
            active={activeScope.key}
            onChange={() => undefined}
          />
          <div className="cwui-network-scope-body">
            <WebUiScopeEditor
              key={`${PAGE_ID}:${activeScope.key}`}
              pageId={`${PAGE_ID}:${activeScope.key}`}
              scopeLabel={scopeLabelFor(activeScope)}
              steps={activeScope.steps}
              classic
            />
          </div>
        </>
      ) : null}
      {!loading && !activeScope && proxyType !== 'none' ? (
        <div className="cwui-banner">{isEnglish ? 'No proxy sub-view is available for the selected proxy type.' : '当前代理类型没有可用的子配置视图。'}</div>
      ) : null}
      {editorOpen ? (
        <CwDialog
          title={isEnglish ? 'Proxy Enablement' : '代理启用'}
          width={675}
          isEnglish={isEnglish}
          onCancel={() => {
            if (saving) return
            setEditorOpen(false)
            setSaveError('')
          }}
          onConfirm={() => void saveEnablement()}
          confirmDisabled={saving || offline}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Proxy Type' : '代理类型'}>
              <select id="cw-proxy-type" className="cwui-select" value={draftType} onChange={(event) => setDraftType(event.target.value as ProxyType)}>
                {PROXY_TYPES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.en : item.zh}</option>)}
              </select>
            </CwFormRow>
            <div className="cwui-form-note">
              {isEnglish ? 'Enablement type controls which proxy sub-view is available. Other proxy settings are preserved.' : '启用类型决定可用的代理子视图；其他代理配置会被保留。'}
            </div>
            {saveError ? <div className="cwui-form-error">{saveError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
