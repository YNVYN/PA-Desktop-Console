import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { AppWindow, ChevronDown, ChevronRight, CircleMinus, FileText, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Route } from '../lib/app-context'
import { useApp } from '../lib/app-context'
import { unwrap } from '../lib/api'
import { parseConfigResponse } from '../lib/configSchema'
import { clearPolicyUsageFilter, setPolicyUsageFilter, usePolicyUsageFilter } from '../lib/policyUsageFilter'
import type { PolicyUsageFilter } from '../lib/policyUsageFilter'

type PolicyCounts = Record<string, string>

const SECURITY_ITEMS: Array<{ key: string; label: string; icon: JSX.Element }> = [
  { key: 'new_apps_detected', label: 'New App Viewer', icon: <AppWindow size={12} /> },
  { key: 'no_app_specified', label: 'Rules Without App Controls', icon: <CircleMinus size={12} /> },
  { key: 'unused_apps', label: 'Unused Apps', icon: <CircleMinus size={12} /> },
  { key: 'apply_log_forwarding', label: 'Log Forwarding for Security Services', icon: <FileText size={12} /> }
]

const USAGE_ITEMS: Array<{ key: string; label: string; filter: PolicyUsageFilter }> = [
  { key: 'unused_in_30_days', label: 'Unused in 30 days', filter: 'unused30' },
  { key: 'unused_in_90_days', label: 'Unused in 90 days', filter: 'unused90' },
  { key: 'unused', label: 'Unused', filter: 'unused' }
]

function displayCount(key: string, value: string | undefined): string {
  if (value === undefined || value === '') return '—'
  if (key === 'new_apps_detected') return value === 'yes' ? '1+' : value === 'no' ? '0' : value
  return value
}

export function PolicyOptimizerPanel({ route }: { route: Route }): JSX.Element | null {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const isSecurity = route === 'webui:policies/security-rulebase'
  const isNat = route === 'webui:policies/nat-rulebase'
  const policyPage = isSecurity || isNat
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [open, setOpen] = useState(true)
  const [counts, setCounts] = useState<PolicyCounts | null>(null)
  const [failed, setFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const usageType = isSecurity ? 'security' : isNat ? 'nat' : null
  const activeFilter = usePolicyUsageFilter(usageType)

  useEffect(() => {
    if (!policyPage) {
      setCounts(null)
      setFailed(false)
      return
    }
    let cancelled = false
    setFailed(false)
    setCounts(null)
    void (async () => {
      try {
        const type = isSecurity ? 'security' : 'nat'
        const command = `<show><policy-app-statistics><vsysName>${vsys}</vsysName><type>${type}</type><position>main</position></policy-app-statistics></show>`
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
        const root = parseConfigResponse(result.raw, [])
        if (!root) throw new Error('empty policy statistics')
        const next: PolicyCounts = {}
        for (const entry of root.children) {
          if (entry.tag === 'entry' && entry.attributes.name) next[entry.attributes.name] = entry.text.trim()
        }
        if (!cancelled) setCounts(next)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isSecurity, policyPage, reloadKey, vsys])

  if (!policyPage) return null

  const hasCounts = counts !== null && !failed
  return (
    <section className="panos-optimizer" aria-label="Policy Optimizer">
      <div className="panos-optimizer-header">
        <button type="button" className="panos-optimizer-title" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>Policy Optimizer</span>
        </button>
        <button type="button" className="panos-optimizer-refresh" aria-label={isEnglish ? 'Refresh policy usage' : '刷新策略使用统计'} onClick={() => setReloadKey((value) => value + 1)} title={isEnglish ? 'Refresh' : '刷新'}>
          <RefreshCw size={11} />
        </button>
      </div>
      {open ? (
        <div className="panos-optimizer-body">
          {!hasCounts ? (
            <div className="panos-optimizer-empty">{failed ? (isEnglish ? 'Usage data unavailable.' : '使用统计不可用。') : (isEnglish ? 'Loading policy usage…' : '正在加载策略使用统计…')}</div>
          ) : (
            <>
              {isSecurity ? SECURITY_ITEMS.map((item) => (
                <div key={item.key} className="panos-optimizer-item" title={item.label}>
                  <span className="panos-optimizer-icon">{item.icon}</span>
                  <span className="panos-optimizer-label">{item.label}</span>
                  <span className="panos-optimizer-count">{displayCount(item.key, counts?.[item.key])}</span>
                </div>
              )) : null}
              <div className="panos-optimizer-group">
                <div className="panos-optimizer-group-title"><ChevronDown size={12} /><ShieldCheck size={12} /><span>Rule Usage</span></div>
                {USAGE_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`panos-optimizer-subitem ${activeFilter === item.filter ? 'is-active' : ''}`}
                    aria-pressed={activeFilter === item.filter}
                    onClick={() => {
                      if (!usageType) return
                      if (activeFilter === item.filter) clearPolicyUsageFilter()
                      else setPolicyUsageFilter(usageType, item.filter)
                    }}
                  >
                    <span className="panos-optimizer-icon"><CircleMinus size={12} /></span>
                    <span className="panos-optimizer-label">{item.label}</span>
                    <span className="panos-optimizer-count">{displayCount(item.key, counts?.[item.key])}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}
