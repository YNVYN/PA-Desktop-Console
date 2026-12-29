import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { RotateCcw, Save, Settings } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwDialog, CwFormRow } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkRoutingProxy.css'

const DEVICE_NAME = 'localhost.localdomain'
const NETWORK_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network`
const PAGE_XPATH = `${NETWORK_XPATH}/secure-web-gateway`
const ENABLEMENT_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'secure-web-gateway' }
]

type ProxyType = 'none' | 'explicit-proxy' | 'transparent-proxy' | 'paloalto-networks-service-proxy'
const PROXY_TYPES: Array<{ value: ProxyType; en: string; zh: string }> = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'explicit-proxy', en: 'Explicit Proxy', zh: '显式代理' },
  { value: 'transparent-proxy', en: 'Transparent Proxy', zh: '透明代理' },
  { value: 'paloalto-networks-service-proxy', en: 'Palo Alto Networks Service Proxy', zh: 'Palo Alto Networks 服务代理' }
]
const PROXY_TYPE_VALUES = new Set<ProxyType>(PROXY_TYPES.map((item) => item.value))

type ProxyFieldKind = 'text' | 'int' | 'bool' | 'select'
interface ProxyFieldDef {
  path: string[]
  en: string
  zh: string
  kind?: ProxyFieldKind
  min?: number
  max?: number
  def?: string
  options?: Array<{ value: string; en: string; zh: string }>
  placeholder?: string
}

interface ProxyScopeDef {
  tag: string
  en: string
  zh: string
  fields: ProxyFieldDef[]
}

const AUTH_METHODS: Array<{ value: string; en: string; zh: string }> = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'saml-cas', en: 'SAML or CAS Authentication', zh: 'SAML 或 CAS 身份验证' },
  { value: 'kerberos-sso', en: 'Kerberos Single Sign-On', zh: 'Kerberos 单点登录' }
]

const PROXY_SCOPES: Record<Exclude<ProxyType, 'none'>, ProxyScopeDef> = {
  'explicit-proxy': {
    tag: 'explicit-web-gateway',
    en: 'Explicit Proxy',
    zh: '显式代理',
    fields: [
      { path: ['connect-timeout'], en: 'CONNECT Timeout (sec)', zh: 'CONNECT 超时（秒）', kind: 'int', min: 1, max: 60, def: '5' },
      { path: ['dns-proxy'], en: 'DNS Proxy', zh: 'DNS 代理' },
      { path: ['interface'], en: 'Interface', zh: '接口', placeholder: 'ethernet1/1 or loopback.1' },
      { path: ['proxy-ip', 'ipv4'], en: 'Proxy IPv4 Address', zh: '代理 IPv4 地址', placeholder: '192.168.1.10' },
      { path: ['upstream-interface'], en: 'Upstream Interface', zh: '上游接口', placeholder: 'loopback.1' },
      { path: ['authentication-profile'], en: 'Authentication Profile', zh: '身份验证配置文件' },
      { path: ['log-setting'], en: 'Authentication Log Forwarding', zh: '身份验证日志转发' },
      { path: ['authentication-method'], en: 'Authentication Method', zh: '身份验证方法', kind: 'select', def: 'saml-cas', options: AUTH_METHODS },
      { path: ['skip-auth-category'], en: 'Skip Authentication Category', zh: '跳过身份验证类别' },
      { path: ['swg-site-cookie'], en: 'SWG Site Cookie', zh: 'SWG 站点 Cookie' },
      { path: ['acs-return-path'], en: 'ACS Return Path', zh: 'ACS 返回路径' },
      { path: ['strip-alpn'], en: 'Strip ALPN in Client Hello', zh: '在 Client Hello 中剥离 ALPN', kind: 'bool', def: 'yes' },
      { path: ['sni-dest-check'], en: 'Reset if SNI Does Not Match HTTP CONNECT', zh: 'SNI 与 HTTP CONNECT 不匹配时重置', kind: 'bool', def: 'yes' }
    ]
  },
  'transparent-proxy': {
    tag: 'transparent-web-gateway',
    en: 'Transparent Proxy',
    zh: '透明代理',
    fields: [
      { path: ['connect-timeout'], en: 'CONNECT Timeout (sec)', zh: 'CONNECT 超时（秒）', kind: 'int', min: 1, max: 60, def: '5' },
      { path: ['dns-proxy'], en: 'DNS Proxy', zh: 'DNS 代理' },
      { path: ['upstream-interface'], en: 'Upstream Interface', zh: '上游接口' },
      { path: ['proxy-ip', 'ipv4'], en: 'Proxy IPv4 Address', zh: '代理 IPv4 地址' }
    ]
  },
  'paloalto-networks-service-proxy': {
    tag: 'paloalto-networks-service-gateway',
    en: 'Palo Alto Networks Service Proxy',
    zh: 'Palo Alto Networks 服务代理',
    fields: [
      { path: ['connect-timeout'], en: 'CONNECT Timeout (sec)', zh: 'CONNECT 超时（秒）', kind: 'int', min: 1, max: 60, def: '5' },
      { path: ['dns-proxy'], en: 'DNS Proxy', zh: 'DNS 代理' },
      { path: ['interface'], en: 'Interface', zh: '接口' },
      { path: ['proxy-ip', 'ipv4'], en: 'Proxy IPv4 Address', zh: '代理 IPv4 地址' },
      { path: ['upstream-interface'], en: 'Upstream Interface', zh: '上游接口' },
      { path: ['allowed-category'], en: 'Allowed Category', zh: '允许的类别' },
      { path: ['next-hop-proxy-server'], en: 'Next-Hop Proxy Server', zh: '下一跳代理服务器' },
      { path: ['next-hop-proxy-port'], en: 'Next-Hop Proxy Port', zh: '下一跳代理端口', kind: 'int', min: 1, max: 65535 }
    ]
  }
}

function proxyTypeFromNode(node: XmlElement | null): ProxyType {
  const enablement = node?.children.find((child) => child.tag === 'enablement')
  const selected = enablement?.children.find((child) => PROXY_TYPE_VALUES.has(child.tag as ProxyType))
  return (selected?.tag as ProxyType | undefined) ?? 'none'
}

function readPath(node: XmlElement | null, path: string[]): string {
  let current: XmlElement | null = node
  for (const tag of path) current = current?.children.find((child) => child.tag === tag) ?? null
  return current?.text?.trim() ?? ''
}

function setPath(node: XmlElement, path: string[], value: string): void {
  let current = node
  for (const tag of path.slice(0, -1)) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  const tag = path[path.length - 1]
  current.children = current.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (trimmed !== '') {
    const leaf = emptyElement(tag)
    leaf.text = trimmed
    current.children.push(leaf)
  }
}

function readFieldValue(node: XmlElement | null, field: ProxyFieldDef): string {
  const raw = readPath(node, field.path)
  if (field.kind === 'bool') return raw === 'no' ? 'no' : field.def === 'no' ? 'no' : 'yes'
  if (raw !== '') return raw
  return field.def ?? ''
}

function fieldLabel(field: ProxyFieldDef, isEnglish: boolean): string {
  return isEnglish ? field.en : field.zh
}

/**
 * WebUI shows a Proxy Enablement card first. Only the matching proxy sub-view
 * is exposed after a proxy type is enabled; the other scopes stay hidden. The
 * enablement gear edits the `<enablement>` union without touching the other
 * proxy configuration nodes.
 *
 * Each proxy type below has its own WebUI field set. Unknown XML children are
 * preserved by cloning the loaded node and patching only the visible leaves.
 */
export function ClassicSecureWebGatewayPage(): JSX.Element {
  const { language, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const [proxyType, setProxyType] = useState<ProxyType>('none')
  const [pageNode, setPageNode] = useState<XmlElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [editorOpen, setEditorOpen] = useState(false)
  const [draftType, setDraftType] = useState<ProxyType>('none')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [scopeValues, setScopeValues] = useState<Record<string, string>>({})
  const [scopeDirty, setScopeDirty] = useState(false)
  const [scopeSaving, setScopeSaving] = useState(false)
  const [scopeError, setScopeError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        let node: XmlElement | null = null
        try {
          const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: PAGE_XPATH }))
          node = parseConfigResponse(result.raw, ENABLEMENT_STEPS)
        } catch (loadError) {
          if (!isMissingNodeError(loadError)) throw loadError
        }
        if (cancelled) return
        setPageNode(node)
        setProxyType(proxyTypeFromNode(node))
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setPageNode(null)
        setProxyType('none')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const activeDef = proxyType === 'none' ? null : PROXY_SCOPES[proxyType] ?? null
  const activeNode = activeDef ? pageNode?.children.find((child) => child.tag === activeDef.tag) ?? null : null

  useEffect(() => {
    if (!activeDef) {
      setScopeValues({})
      setScopeDirty(false)
      setScopeError('')
      return
    }
    const next: Record<string, string> = {}
    for (const field of activeDef.fields) next[field.path.join('.')] = readFieldValue(activeNode, field)
    setScopeValues(next)
    setScopeDirty(false)
    setScopeError('')
  }, [activeDef, activeNode])

  const typeLabel = (value: ProxyType): string => {
    const item = PROXY_TYPES.find((entry) => entry.value === value)
    return item ? (isEnglish ? item.en : item.zh) : value
  }

  const saveEnablement = async (): Promise<void> => {
    if (saving || offline) return
    setSaving(true)
    setSaveError('')
    try {
      const enablement = emptyElement('enablement')
      enablement.children.push(emptyElement(draftType))
      if (pageNode) {
        await unwrap(window.pa.executeRawApi({
          action: 'set',
          xpath: PAGE_XPATH,
          element: serializeElement(enablement)
        }))
      } else {
        const root = emptyElement('secure-web-gateway')
        root.children.push(enablement)
        await unwrap(window.pa.executeRawApi({
          action: 'set',
          xpath: NETWORK_XPATH,
          element: serializeElement(root)
        }))
      }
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

  const updateScopeValue = (key: string, value: string): void => {
    setScopeValues((current) => ({ ...current, [key]: value }))
    setScopeDirty(true)
    setScopeError('')
  }

  const saveScope = async (): Promise<void> => {
    if (!activeDef || scopeSaving || offline) return
    const errors: string[] = []
    for (const field of activeDef.fields) {
      const key = field.path.join('.')
      const value = (scopeValues[key] ?? '').trim()
      if (field.kind === 'int') {
        const parsed = Number(value || field.def || '')
        if (!Number.isInteger(parsed) || (field.min !== undefined && parsed < field.min) || (field.max !== undefined && parsed > field.max)) {
          errors.push(isEnglish ? `${field.en} must be an integer within ${field.min ?? 0}–${field.max ?? 65535}.` : `${field.zh}必须是 ${field.min ?? 0}–${field.max ?? 65535} 之间的整数。`)
        }
      }
      if (field.kind === 'select' && field.options && value && !field.options.some((option) => option.value === value)) {
        errors.push(isEnglish ? `${field.en} has an invalid value.` : `${field.zh}取值无效。`)
      }
    }
    if (errors.length > 0) {
      setScopeError(errors[0])
      return
    }
    setScopeSaving(true)
    setScopeError('')
    try {
      const node = activeNode ? cloneElement(activeNode) : emptyElement(activeDef.tag)
      for (const field of activeDef.fields) {
        const key = field.path.join('.')
        if (field.kind === 'bool') setPath(node, field.path, scopeValues[key] === 'no' ? 'no' : 'yes')
        else setPath(node, field.path, scopeValues[key] ?? field.def ?? '')
      }
      await unwrap(window.pa.executeRawApi({
        action: 'set',
        xpath: PAGE_XPATH,
        element: serializeElement(node)
      }))
      notify(isEnglish ? `${activeDef.en} saved (not yet committed).` : `${activeDef.zh}已保存（尚未提交）。`, 'success')
      setScopeDirty(false)
      setReloadKey((value) => value + 1)
    } catch (saveFailure) {
      setScopeError(messageOf(saveFailure))
    } finally {
      setScopeSaving(false)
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
      {!loading && activeDef ? (
        <div className="cwui-proxy-scope-form">
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? activeDef.en : activeDef.zh}</legend>
            <div className="cwui-form">
              {activeDef.fields.map((field) => {
                const key = field.path.join('.')
                const value = scopeValues[key] ?? readFieldValue(activeNode, field)
                if (field.kind === 'bool') {
                  return (
                    <CwFormRow key={key} label="">
                      <label className="cwui-check">
                        <input
                          id={`cw-proxy-${key.replace(/[^a-z0-9]+/gi, '-')}`}
                          type="checkbox"
                          checked={value !== 'no'}
                          onChange={(event) => updateScopeValue(key, event.target.checked ? 'yes' : 'no')}
                        />
                        <span>{fieldLabel(field, isEnglish)}</span>
                      </label>
                    </CwFormRow>
                  )
                }
                if (field.kind === 'select') {
                  return (
                    <CwFormRow key={key} label={fieldLabel(field, isEnglish)}>
                      <select
                        id={`cw-proxy-${key.replace(/[^a-z0-9]+/gi, '-')}`}
                        className="cwui-select"
                        value={value}
                        onChange={(event) => updateScopeValue(key, event.target.value)}
                      >
                        {field.options?.map((option) => (
                          <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>
                        ))}
                      </select>
                    </CwFormRow>
                  )
                }
                return (
                  <CwFormRow key={key} label={fieldLabel(field, isEnglish)}>
                    <input
                      id={`cw-proxy-${key.replace(/[^a-z0-9]+/gi, '-')}`}
                      className={`cwui-input${field.kind === 'int' ? '' : ''}`}
                      value={value}
                      inputMode={field.kind === 'int' ? 'numeric' : undefined}
                      placeholder={field.placeholder}
                      spellCheck={false}
                      onChange={(event) => updateScopeValue(key, field.kind === 'int' ? event.target.value.replace(/[^\d]/g, '') : event.target.value)}
                    />
                  </CwFormRow>
                )
              })}
              {scopeError ? <div className="cwui-form-error">{scopeError}</div> : null}
              <div className="cwui-proxy-scope-actions">
                <button
                  type="button"
                  className="cwui-btn"
                  onClick={() => {
                    if (!activeDef) return
                    const next: Record<string, string> = {}
                    for (const field of activeDef.fields) next[field.path.join('.')] = readFieldValue(activeNode, field)
                    setScopeValues(next)
                    setScopeDirty(false)
                    setScopeError('')
                  }}
                >
                  <RotateCcw size={13} aria-hidden="true" />{isEnglish ? 'Reset' : '重置'}
                </button>
                <button
                  type="button"
                  className="cwui-btn cwui-btn-primary"
                  disabled={scopeSaving || offline || !scopeDirty}
                  onClick={() => void saveScope()}
                >
                  <Save size={13} aria-hidden="true" />{isEnglish ? 'Save' : '保存'}
                </button>
              </div>
            </div>
          </fieldset>
        </div>
      ) : null}
      {!loading && !activeDef && proxyType !== 'none' ? (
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
