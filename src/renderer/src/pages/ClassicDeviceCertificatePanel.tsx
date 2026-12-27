import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'

interface DeviceCertificateStatus {
  validity: string
  notValidBefore: string
  notValidAfter: string
  message: string
  status: string
  timestamp: string
}

const EMPTY_STATUS: DeviceCertificateStatus = {
  validity: '',
  notValidBefore: '',
  notValidAfter: '',
  message: '',
  status: '',
  timestamp: ''
}

export function ClassicDeviceCertificatePanel(): JSX.Element {
  const { offline, language } = useApp()
  const isEnglish = language === 'en'
  const [status, setStatus] = useState<DeviceCertificateStatus>(EMPTY_STATUS)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refreshStatus = useCallback(async (): Promise<void> => {
    if (offline) {
      setError(isEnglish ? 'Device is offline.' : '设备未连接。')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command: '<show><device-certificate><status/></device-certificate></show>' }))
      const doc = new DOMParser().parseFromString(result.raw ?? '', 'application/xml')
      const root = doc.querySelector('device-certificate')
      const read = (tag: string): string => root?.querySelector(tag)?.textContent?.trim() ?? ''
      setStatus({
        validity: read('validity'),
        notValidBefore: read('not-valid-before'),
        notValidAfter: read('not-valid-after'),
        message: read('msg'),
        status: read('status'),
        timestamp: read('timestamp')
      })
    } catch (failure) {
      setStatus(EMPTY_STATUS)
      setError(messageOf(failure))
    } finally {
      setLoading(false)
    }
  }, [isEnglish, offline])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const rows: Array<[string, string]> = [
    [isEnglish ? 'Current Device Certificate Status' : '当前设备证书状态', status.validity],
    [isEnglish ? 'Not Valid Before' : '生效时间', status.notValidBefore],
    [isEnglish ? 'Not Valid After' : '到期时间', status.notValidAfter],
    [isEnglish ? 'Last Fetched Message' : '最近获取消息', status.message],
    [isEnglish ? 'Last Fetched Status' : '最近获取状态', status.status],
    [isEnglish ? 'Last Fetched Timestamp' : '最近获取时间', status.timestamp]
  ]

  return (
    <div className="cwui-device-certificate">
      <div className="cwui-device-certificate-head">
        <div className="cwui-acl-help">
          {isEnglish ? 'Read-only device certificate status from the device. Certificate fetch and revoke are not available here.' : '设备证书状态只读展示；此处不执行证书获取或吊销。'}
        </div>
        <button type="button" className="cwui-btn" onClick={() => void refreshStatus()} disabled={loading || offline}>
          <RefreshCw size={13} />
          {isEnglish ? 'Refresh' : '刷新'}
        </button>
      </div>
      {error ? <div className="cwui-form-error">{error}</div> : null}
      {!error ? (
        <table className="cwui-device-certificate-table">
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label}>
                <th>{label}</th>
                <td>{value || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}
