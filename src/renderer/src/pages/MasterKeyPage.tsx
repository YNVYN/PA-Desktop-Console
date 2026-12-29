import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { KeyRound, RefreshCw, Settings } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Button,
  Checkbox,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SkeletonRows
} from '../components/ui'
import './MasterKeyPage.css'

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
  const autoRenew =
    firstText(doc, 'auto-renew-mkey') || firstText(doc, 'auto-renew-mkey-lifetime')
  return {
    onHsm: onHsm === 'yes' || onHsm === 'true',
    autoRenew,
    expireAt: firstText(doc, 'expire-at'),
    remindAt: firstText(doc, 'remind-at'),
    hoursToExpiry: firstText(doc, 'hours-to-expiry'),
    hoursToReminder: firstText(doc, 'hours-to-reminder')
  }
}

export function MasterKeyPage(): JSX.Element {
  const { language, offline } = useApp()
  const isEnglish = language === 'en'
  const [info, setInfo] = useState<MasterKeyInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({
            action: 'op',
            command: '<show><system><masterkey-properties/></system></show>'
          })
        )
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
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const autoRenewLabel = info?.autoRenew
    ? info.autoRenew === 'yes' || info.autoRenew === 'true'
      ? isEnglish
        ? 'Enabled'
        : '已启用'
      : isEnglish
        ? 'Disabled'
        : '已禁用'
    : '—'

  const reload = (): void => setReloadKey((value) => value + 1)

  return (
    <div className="page master-key-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Master Key' : '设备 > 主密钥'}
        title={isEnglish ? 'Master Key' : '主密钥'}
        description={
          isEnglish
            ? 'Inspect the master key lifetime, reminder, auto-renew and HSM status reported by the device.'
            : '查看设备报告的主密钥有效期、提醒时间、自动续期与 HSM 存储状态。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Master key status could not be read: ' : '主密钥状态读取失败：'}
          {error}
          <button type="button" className="text-link master-key-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section
        className="panel master-key-panel"
        aria-label={isEnglish ? 'Master Key' : '主密钥'}
      >
        <div className="panel-toolbar master-key-toolbar">
          <div className="master-key-heading">
            <span className="master-key-icon">
              <KeyRound size={17} />
            </span>
            <div>
              <strong>{isEnglish ? 'Master Key' : '主密钥'}</strong>
              <span>
                {isEnglish
                  ? 'Master key properties reported by the device'
                  : '设备报告的主密钥属性'}
              </span>
            </div>
          </div>
          <IconButton
            label={isEnglish ? 'Master key details' : '主密钥详情'}
            onClick={() => setDialogOpen(true)}
          >
            <Settings size={16} />
          </IconButton>
        </div>

        {loading ? (
          <div className="master-key-body">
            <SkeletonRows rows={4} />
          </div>
        ) : info ? (
          <div className="master-key-body">
            <div className="master-key-row">
              <span>{isEnglish ? 'Stored on HSM' : '存储在 HSM 上'}</span>
              <span>
                <Checkbox
                  checked={info.onHsm}
                  disabled
                  readOnly
                  aria-label={isEnglish ? 'Stored on HSM' : '存储在 HSM 上'}
                />
              </span>
            </div>
            <div className="master-key-row">
              <span>{isEnglish ? 'Lifetime' : '有效期'}</span>
              <span>{info.expireAt || info.hoursToExpiry || '—'}</span>
            </div>
            <div className="master-key-row">
              <span>{isEnglish ? 'Time for Reminder' : '提醒时间'}</span>
              <span>{info.remindAt || info.hoursToReminder || '—'}</span>
            </div>
            <div className="master-key-row">
              <span>
                {isEnglish ? 'Auto Renew With Same Master Key' : '使用同一主密钥自动续期'}
              </span>
              <span>{autoRenewLabel}</span>
            </div>
          </div>
        ) : (
          <div className="master-key-body">
            <div className="master-key-unavailable">
              {isEnglish
                ? 'Master key properties are unavailable.'
                : '无法读取主密钥状态。'}
            </div>
          </div>
        )}
      </section>

      <Modal
        open={dialogOpen}
        title={isEnglish ? 'Master Key' : '主密钥'}
        width={480}
        onClose={() => setDialogOpen(false)}
        footer={
          <Button onClick={() => setDialogOpen(false)}>
            {isEnglish ? 'Close' : '关闭'}
          </Button>
        }
      >
        {offline ? (
          <Notice tone="warning">
            {isEnglish
              ? 'Offline: master key details are read-only.'
              : '当前离线：主密钥信息为只读。'}
          </Notice>
        ) : null}
        <div className="master-key-detail">
          <div className="master-key-row">
            <span>{isEnglish ? 'Auto Renew Master Key' : '自动续期主密钥'}</span>
            <span>
              {isEnglish
                ? 'Auto Renew With Same Master Key'
                : '使用同一主密钥自动续期'}
              ：{autoRenewLabel}
            </span>
          </div>
          <div className="master-key-row">
            <span>{isEnglish ? 'Expires' : '到期时间'}</span>
            <span>{info?.expireAt || '—'}</span>
          </div>
          <div className="master-key-row">
            <span>{isEnglish ? 'Reminder' : '提醒时间'}</span>
            <span>{info?.remindAt || '—'}</span>
          </div>
        </div>
        <Notice tone="info">
          {isEnglish
            ? 'Changing the master key invalidates the current API key and requires re-authentication. This console keeps master key rotation read-only; use the original Web UI or CLI to create or update it.'
            : '更改主密钥会使当前 API 密钥失效并需要重新认证。本控制台将主密钥轮换保持为只读；如需创建或更新，请使用原版 Web UI 或 CLI。'}
        </Notice>
      </Modal>
    </div>
  )
}
