import type { JSX } from 'react'
import { KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { useLicenseInfo } from '../lib/useLicenseInfo'
import {
  Badge,
  Button,
  EmptyState,
  Notice,
  PageHeader,
  SkeletonRows
} from '../components/ui'
import './LicensesPage.css'

export function LicensesPage(): JSX.Element {
  const { language, offline, snapshot } = useApp()
  const isEnglish = language === 'en'
  const { entries, loading, error, reload } = useLicenseInfo()
  const ordinal = (index: number): string => `license-${index + 1}`

  return (
    <div className="page license-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Licenses' : '设备 > 许可证'}
        title={isEnglish ? 'Licenses' : '许可证'}
        description={
          isEnglish
            ? 'Read the licenses reported by the firewall. Activation and deactivation remain available in the original Web UI.'
            : '查看防火墙当前报告的许可证；激活、停用或从许可证服务器获取许可证仍需使用原版 Web UI。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading || offline}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: license information cannot be read.' : '当前离线，无法读取许可证信息。'}
        </Notice>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <section className="panel">
        <div className="toolbar">
          <div className="toolbar-meta">
            <span>
              {isEnglish ? `${entries.length} license(s)` : `共 ${entries.length} 项许可证`}
            </span>
            {snapshot.info?.model || snapshot.info?.serial ? (
              <span>
                {[snapshot.info?.model, snapshot.info?.serial]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ) : null}
          </div>
        </div>
        {loading ? (
          <SkeletonRows rows={4} />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={26} />}
            title={isEnglish ? 'No license entries reported' : '设备未返回许可证条目'}
            description={
              isEnglish
                ? 'The firewall returned no installed license entries for this account. Subscriptions that are not installed or not visible to this administrator will not appear here.'
                : '防火墙未返回已安装的许可证条目。未安装或当前管理员不可见的订阅不会显示在这里。'
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table license-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Feature' : '功能'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Serial' : '序列号'}</th>
                  <th>{isEnglish ? 'Issued' : '签发日期'}</th>
                  <th>{isEnglish ? 'Expires' : '到期日期'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => {
                  const expired = entry.expired.toLowerCase() === 'yes'
                  const statusText = expired
                    ? isEnglish ? 'Expired' : '已过期'
                    : entry.expired.toLowerCase() === 'no'
                      ? isEnglish ? 'Valid' : '有效'
                      : '—'
                  return (
                    <tr key={`${ordinal(index)}:${entry.feature}:${entry.serial}`}>
                      <td>
                        <strong>{entry.feature || '—'}</strong>
                        {entry.fallback ? <div className="license-fallback">{entry.fallback}</div> : null}
                      </td>
                      <td>{entry.description || '—'}</td>
                      <td>{entry.serial || '—'}</td>
                      <td>{entry.issued || '—'}</td>
                      <td>{entry.expires || '—'}</td>
                      <td>
                        {entry.expired ? (
                          <Badge tone={expired ? 'red' : 'green'}>{statusText}</Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Notice tone="info">
        <ShieldCheck size={15} />
        {isEnglish
          ? 'License activation, deactivation, and retrieval from the license server are operational actions. Use the original Web UI for those actions.'
          : '许可证激活、停用或从许可证服务器获取属于设备操作，请在原版 Web UI 中执行。'}
      </Notice>
    </div>
  )
}
