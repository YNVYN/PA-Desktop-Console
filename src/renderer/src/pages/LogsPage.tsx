import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { LogQueryResult, LogRecord, LogType } from '@shared/types'
import { FileSearch, RefreshCw, Search } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'

const LOG_TYPES: Array<{ value: LogType; label: string }> = [
  { value: 'system', label: '系统日志（system）' },
  { value: 'traffic', label: '流量日志（traffic）' },
  { value: 'threat', label: '威胁日志（threat）' },
  { value: 'config', label: '配置日志（config）' },
  { value: 'url', label: 'URL 日志（url）' },
  { value: 'wildfire', label: 'WildFire 日志（wildfire）' },
  { value: 'hipmatch', label: 'HIP 匹配日志（hipmatch）' },
  { value: 'globalprotect', label: 'GlobalProtect 日志（globalprotect）' },
  { value: 'data', label: '数据过滤日志（data）' },
  { value: 'corr', label: '关联事件日志（corr）' },
  { value: 'corr-detail', label: '关联事件详情（corr-detail）' },
  { value: 'corr-categ', label: '关联事件类别（corr-categ）' },
  { value: 'userid', label: 'User-ID 日志（userid）' },
  { value: 'auth', label: '认证日志（auth）' },
  { value: 'gtp', label: 'GTP 日志（gtp）' },
  { value: 'external', label: '外部日志（external）' },
  { value: 'iptag', label: 'IP 标签日志（iptag）' },
  { value: 'decryption', label: '解密日志（decryption）' },
  { value: 'tunnel', label: '隧道检测日志（tunnel）' }
]

export function LogsPage({ initialLogType = 'system' }: { initialLogType?: LogType } = {}): JSX.Element {
  const { offline } = useApp()
  const [logType, setLogType] = useState<LogType>(initialLogType)
  const [query, setQuery] = useState('')
  const [count, setCount] = useState('20')
  const [skip, setSkip] = useState('0')
  const [dir, setDir] = useState<'backward' | 'forward'>('backward')
  const [result, setResult] = useState<LogQueryResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<LogRecord | null>(null)

  const runQuery = useCallback(
    async (next?: {
      logType?: LogType
      query?: string
      count?: string
      skip?: string
      dir?: 'backward' | 'forward'
    }): Promise<void> => {
      const targetType = next?.logType ?? logType
      const targetQuery = next?.query ?? query
      const targetCount = Number(next?.count ?? count)
      const targetSkip = (next?.skip ?? skip).trim() === '' ? 0 : Number(next?.skip ?? skip)
      const targetDir = next?.dir ?? dir
      if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 5000) {
        setError('日志条数必须是 1-5000 之间的整数')
        return
      }
      if (!Number.isInteger(targetSkip) || targetSkip < 0 || targetSkip > 1_000_000) {
        setError('跳过条数必须是 0-1000000 之间的整数')
        return
      }
      setLoading(true)
      setError('')
      try {
        const data = await unwrap(
          window.pa.queryLogs({
            logType: targetType,
            query: targetQuery,
            count: targetCount,
            skip: targetSkip,
            dir: targetDir
          })
        )
        setResult(data)
      } catch (err) {
        setResult(null)
        setError(messageOf(err))
      } finally {
        setLoading(false)
      }
    },
    [logType, query, count, skip, dir]
  )

  useEffect(() => {
    void runQuery()
    // Initial load only; subsequent queries are explicit form submissions.
  }, [])

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void runQuery()
  }

  const openDetail = (record: LogRecord): void => {
    setSelected(record)
  }

  return (
    <div className="page logs-page">
      <PageHeader
        eyebrow="监控"
        title="日志查询"
        description="查询设备日志；只读，不修改配置。"
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={16} />}
            loading={loading}
            onClick={() => void runQuery()}
            disabled={offline}
          >
            重新查询
          </Button>
        }
      />

      <div className="panel log-query-panel">
        <form className="log-query-form" onSubmit={submit}>
          <Field label="日志类型">
            <SelectInput
              value={logType}
              onChange={(event) => setLogType(event.target.value as LogType)}
              disabled={loading}
              aria-label="日志类型"
            >
              {LOG_TYPES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="查询条件" hint="PAN-OS 日志查询语法，可留空。">
            <TextInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="例如 (addr.src in 10.0.0.1) 或 (action eq deny)"
              className="mono"
              spellCheck={false}
              disabled={loading}
            />
          </Field>
          <Field label="返回条数 (nlogs)" hint="1-5000。">
            <SelectInput
              value={count}
              onChange={(event) => setCount(event.target.value)}
              disabled={loading}
              aria-label="返回条数"
            >
              {['20', '50', '100', '200', '500', '1000', '5000'].map((value) => (
                <option key={value} value={value}>
                  {value} 条
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="跳过条数 (skip)" hint="默认 0。">
            <TextInput
              value={skip}
              onChange={(event) => setSkip(event.target.value.replace(/[^\d]/g, ''))}
              placeholder="0"
              inputMode="numeric"
              disabled={loading}
              aria-label="跳过条数"
            />
          </Field>
          <Field label="排序 (dir)">
            <SelectInput
              value={dir}
              onChange={(event) => setDir(event.target.value as 'backward' | 'forward')}
              disabled={loading}
              aria-label="排序方向"
            >
              <option value="backward">最新优先（backward）</option>
              <option value="forward">最早优先（forward）</option>
            </SelectInput>
          </Field>
          <div className="log-query-submit">
            <Button
              variant="primary"
              type="submit"
              icon={<Search size={16} />}
              loading={loading}
              disabled={offline}
            >
              查询日志
            </Button>
          </div>
        </form>
        <div className="log-query-tip">
          <FileSearch size={14} />
          <span>
            日志查询可能需要数秒；留空返回最近日志。</span>
        </div>
      </div>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      <div className="panel log-results-panel">
        <div className="panel-toolbar">
          <div className="toolbar-meta">
            {result ? (
              <>
                <Badge tone="blue">返回 {result.records.length} 条</Badge>
                <span>
                  {LOG_TYPES.find((item) => item.value === result.logType)?.label ?? result.logType}
                </span>
                {result.query ? <span className="log-query-active">条件：{result.query}</span> : null}
              </>
            ) : (
              <span>日志结果</span>
            )}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={7} />
        ) : !result ? (
          <EmptyState
            icon={<FileSearch size={24} />}
            title="尚未获取日志"
            description={error ? '请确认设备可达并调整查询条件后重试。' : '点击查询日志查看结果。'}
          />
        ) : result.records.length === 0 ? (
          <EmptyState
            icon={<FileSearch size={24} />}
            title="没有匹配的日志"
            description="没有匹配的日志；请调整查询条件后重试。"
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table log-table">
              <thead>
                <tr>
                  <th style={{ width: '170px' }}>接收时间</th>
                  <th>摘要</th>
                  <th className="col-actions">详情</th>
                </tr>
              </thead>
              <tbody>
                {result.records.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <span className="mono log-time">{record.time || '—'}</span>
                    </td>
                    <td>
                      <span className="log-summary" title={record.summary}>
                        {record.summary || '—'}
                      </span>
                    </td>
                    <td className="col-actions">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openDetail(record)}
                      >
                        查看字段
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected ? (
        <Drawer
          open
          width={680}
          title="日志详情"
          eyebrow={LOG_TYPES.find((item) => item.value === (result?.logType ?? 'system'))?.label}
          description={selected.summary}
          onClose={() => setSelected(null)}
          footer={
            <Button onClick={() => setSelected(null)}>关闭</Button>
          }
        >
          <div className="log-detail-list">
            <div className="log-detail-item">
              <span>接收时间</span>
              <strong className="mono">{selected.time || '—'}</strong>
            </div>
            {selected.fields.map((field, index) => (
              <div className="log-detail-item" key={`${field.label}-${index}`}>
                <span>{field.label}</span>
                <strong>{field.value}</strong>
              </div>
            ))}
          </div>
        </Drawer>
      ) : null}
    </div>
  )
}
