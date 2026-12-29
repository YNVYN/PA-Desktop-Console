import type { JSX } from 'react'
import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { useLicenseInfo } from '../lib/useLicenseInfo'
import { CwActionBar, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'

interface LicenseRow {
  key: string
  feature: string
  description: string
  serial: string
  issued: string
  expires: string
  expiredLabel: string
  fallback: string
}

export function ClassicLicensesPage(): JSX.Element {
  const { language, offline } = useApp()
  const isEnglish = language === 'en'
  const { entries, loading, error, reload } = useLicenseInfo()
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const rows: LicenseRow[] = entries.map((entry, index) => {
    const expired = entry.expired.toLowerCase() === 'yes'
    return {
      key: `license-${index + 1}`,
      feature: entry.feature,
      description: entry.description,
      serial: entry.serial,
      issued: entry.issued,
      expires: entry.expires,
      expiredLabel: expired
        ? isEnglish ? 'Expired' : '已过期'
        : entry.expired.toLowerCase() === 'no'
          ? isEnglish ? 'Valid' : '有效'
          : '—',
      fallback: entry.fallback
    }
  })
  const needle = query.trim().toLowerCase()
  const visibleRows = rows.filter((row) => !needle || [
    row.feature,
    row.description,
    row.serial,
    row.issued,
    row.expires,
    row.expiredLabel,
    row.fallback
  ].some((value) => value.toLowerCase().includes(needle)))
  const columns = [
    {
      key: 'feature',
      label: isEnglish ? 'Feature' : '功能',
      width: 170,
      render: (row: LicenseRow): JSX.Element => (
        <span title={row.fallback ? `${row.feature} · ${row.fallback}` : row.feature}>
          {row.feature || '—'}
        </span>
      )
    },
    { key: 'description', label: isEnglish ? 'Description' : '描述', width: 310 },
    { key: 'serial', label: isEnglish ? 'Serial' : '序列号', width: 140 },
    { key: 'issued', label: isEnglish ? 'Issued' : '签发日期', width: 130 },
    { key: 'expires', label: isEnglish ? 'Expires' : '到期日期', width: 130 },
    { key: 'expiredLabel', label: isEnglish ? 'Status' : '状态', width: 90 }
  ]
  return (
    <div className="cwui-page cwui-license-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: licenses cannot be read.' : '当前离线，无法读取许可证信息。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={visibleRows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
        showCheckboxes={false}
        rowClassName={(row) => row.expiredLabel === (isEnglish ? 'Expired' : '已过期') ? 'cwui-license-expired' : ''}
      />
      <div className="cwui-license-note">
        {isEnglish
          ? 'Activation, deactivation and retrieval from the license server remain available in the original Web UI.'
          : '许可证激活、停用或从许可证服务器获取仍需使用原版 Web UI。'}
      </div>
      <CwActionBar actions={[
        {
          key: 'refresh',
          label: isEnglish ? 'Refresh' : '刷新',
          icon: <RefreshCw size={14} className={loading ? 'spin' : ''} />,
          onClick: reload,
          disabled: loading || offline
        }
      ]} />
    </div>
  )
}
