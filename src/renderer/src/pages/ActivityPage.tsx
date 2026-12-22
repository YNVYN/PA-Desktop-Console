import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ActivityRecord } from '@shared/types'
import { History, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { formatDateTime } from '../lib/format'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows
} from '../components/ui'

export function ActivityPage(): JSX.Element {
  const { activitiesVersion, bumpActivities, notify, confirm } = useApp()
  const [records, setRecords] = useState<ActivityRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const items = await unwrap(window.pa.getActivities())
      setRecords(items)
    } catch (err) {
      notify(messageOf(err), 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void load()
  }, [load, activitiesVersion])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return records
    return records.filter((record) =>
      [record.action, record.summary, record.dataset ?? '', record.name ?? '', record.hostname ?? '']
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [records, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)

  const clear = async (): Promise<void> => {
    const ok = await confirm({
      title: '清空操作记录',
      message: '确定清空本客户端保存的全部操作记录吗？',
      details: ["仅清除本地记录，不影响设备配置或提交任务。"],
      confirmLabel: '清空',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.clearActivities())
      setRecords([])
      bumpActivities()
      notify('已清空操作记录', 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="系统"
        title="操作记录"
        description="仅记录本客户端发起的操作。"
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={() => void load()}>
              刷新
            </Button>
            <Button
              variant="secondary"
              icon={<Trash2 size={16} />}
              onClick={() => void clear()}
              disabled={records.length === 0}
            >
              清空记录
            </Button>
          </>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder="搜索操作、对象名称..." />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {records.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <History size={24} />}
            title={query ? '没有匹配的操作记录' : '还没有操作记录'}
            description={
              query
                ? '请尝试调整搜索关键词。'
                : "创建、修改、删除或提交后在此显示。"
            }
            action={query ? <Button onClick={() => setQuery('')}>清除搜索</Button> : undefined}
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table activity-table">
                <thead>
                  <tr>
                    <th style={{ width: '22%' }}>时间</th>
                    <th style={{ width: '12%' }}>操作</th>
                    <th>摘要</th>
                    <th style={{ width: '11%' }}>状态</th>
                    <th style={{ width: '22%' }}>设备</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((record) => (
                    <tr key={record.id}>
                      <td className="muted">{formatDateTime(record.time)}</td>
                      <td>{record.action}</td>
                      <td className="activity-summary-cell">{record.summary}</td>
                      <td>
                        <Badge tone={record.status === 'success' ? 'green' : 'red'}>
                          {record.status === 'success' ? '成功' : '失败'}
                        </Badge>
                      </td>
                      <td className="muted">{record.hostname || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>
    </div>
  )
}
