import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Settings } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import { CwDialog, CwFormRow } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceMisc.css'

const PAGE_ID = 'device/master-key'
const PATH = 'devices.entry.deviceconfig.setting.management.common-criteria.self-test-schedule'
interface MasterKeyInfo {
  onHsm: boolean
  autoRenew: string
  expireAt: string
  remindAt: string
  hoursToExpiry: string
  hoursToReminder: string
}
function firstText(doc: Document, ...tags: string[]): string {
  for (const tag of tags) {
    const node = doc.getElementsByTagName(tag)[0]
    const value = node?.textContent?.trim()
    if (value) return value
  }
  return ''
}
function parseMasterKey(raw: string): MasterKeyInfo {
  const doc = new DOMParser().parseFromString(raw, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Unable to parse master key properties.')
  }
  const onHsm = firstText(doc, 'on-hsm')
  const autoRenew = firstText(doc, 'auto-renew-mkey') || firstText(doc, 'auto-renew-mkey-lifetime')
  return {
    onHsm: onHsm === 'yes' || onHsm === 'true',
    autoRenew,
    expireAt: firstText(doc, 'expire-at'),
    remindAt: firstText(doc, 'remind-at'),
    hoursToExpiry: firstText(doc, 'hours-to-expiry'),
    hoursToReminder: firstText(doc, 'hours-to-reminder')
  }
}

export function ClassicMasterKeyPage(): JSX.Element {
  const { language, session, offline } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [info, setInfo] = useState<MasterKeyInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const steps = useMemo(() => {
    const page = findWebUiPage(PAGE_ID)
    const scope = page?.scopes?.find((item) => item.schema === PATH)
    return schemaPathToSteps(scope?.schema ?? PATH, vsys)
  }, [vsys])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'op', command: '<show><system><masterkey-properties/></system></show>' }))
        if (!cancelled) setInfo(parseMasterKey(result.raw))
      } catch (loadError) {
        if (!cancelled) {
          setInfo(null)
          setError(messageOf(loadError))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey])
  const autoRenewLabel = info?.autoRenew
    ? info.autoRenew === 'yes' || info.autoRenew === 'true'
      ? (isEnglish ? 'Enabled' : '已启用')
      : (isEnglish ? 'Disabled' : '已禁用')
    : '—'
  return (
    <div className="cwui-page cwui-device-misc-page cwui-master-key-page">
      <section className="cwui-master-key-card" aria-label={isEnglish ? 'Master Key' : '主密钥'}>
        <div className="cwui-master-key-head">
          <span>{isEnglish ? 'Master Key' : '主密钥'}</span>
          <button type="button" className="cwui-master-key-gear" title={isEnglish ? 'Master key details' : '主密钥详情'} onClick={() => setDialogOpen(true)}>
            <Settings size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="cwui-master-key-body">
          {loading ? <div className="cwui-master-key-loading">{isEnglish ? 'Loading…' : '正在加载…'}</div> : info ? (
            <>
              <div className="cwui-master-key-row"><span>{isEnglish ? 'Stored on HSM' : '存储在 HSM 上'}</span><input type="checkbox" checked={info.onHsm} readOnly disabled aria-label={isEnglish ? 'Stored on HSM' : '存储在 HSM 上'} /></div>
              <div className="cwui-master-key-row"><span>{isEnglish ? 'Lifetime' : '有效期'}</span><span>{info.expireAt || info.hoursToExpiry || '—'}</span></div>
              <div className="cwui-master-key-row"><span>{isEnglish ? 'Time for Reminder' : '提醒时间'}</span><span>{info.remindAt || info.hoursToReminder || '—'}</span></div>
              <div className="cwui-master-key-row"><span>{isEnglish ? 'Auto Renew With Same Master Key' : '使用同一主密钥自动续期'}</span><span>{autoRenewLabel}</span></div>
            </>
          ) : (
            <div className="cwui-master-key-loading">{isEnglish ? 'Master key properties are unavailable.' : '无法读取主密钥状态。'}</div>
          )}
        </div>
      </section>
      {error ? <div className="cwui-device-misc-note">{isEnglish ? `Master key status could not be read: ${error}` : `主密钥状态读取失败：${error}`}</div> : null}
      <div className="cwui-redistribution-section-title">{isEnglish ? 'Scheduled Self-Tests' : '计划自检'}</div>
      {steps ? <WebUiScopeEditor pageId={PAGE_ID} scopeLabel={isEnglish ? 'Scheduled Self-Tests' : '计划自检'} steps={steps} classic /> : null}
      {dialogOpen ? (
        <CwDialog
          title={isEnglish ? 'Master Key' : '主密钥'}
          isEnglish={isEnglish}
          width={480}
          onCancel={() => setDialogOpen(false)}
          onConfirm={() => setDialogOpen(false)}
          footer={<button type="button" className="cwui-btn" onClick={() => setDialogOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-form">
            {offline ? <div className="cwui-form-note">{isEnglish ? 'Offline: master key details are read-only.' : '当前离线：主密钥信息为只读。'}</div> : null}
            <CwFormRow label={isEnglish ? 'Auto Renew Master Key' : '自动续期主密钥'}>
              <span>{isEnglish ? 'Auto Renew With Same Master Key' : '使用同一主密钥自动续期'}：{autoRenewLabel}</span>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Expires' : '到期时间'}><span>{info?.expireAt || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Reminder' : '提醒时间'}><span>{info?.remindAt || '—'}</span></CwFormRow>
            <div className="cwui-device-misc-note">
              {isEnglish
                ? 'Changing the master key invalidates the current API key and requires re-authentication. This console keeps master key rotation read-only; use the original Web UI or CLI to create or update it.'
                : '更改主密钥会使当前 API 密钥失效并需要重新认证。本控制台将主密钥轮换保持为只读；如需创建或更新，请使用原版 Web UI 或 CLI。'}
            </div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
