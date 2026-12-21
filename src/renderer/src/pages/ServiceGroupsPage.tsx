import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { ServiceGroup } from '@shared/types'
import { Boxes, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { ServiceGroupForm } from '../components/forms/ServiceGroupForm'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { referenceList, serviceGroupUsage } from '../lib/references'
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

function matches(group: ServiceGroup, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [group.name, ...group.members, ...group.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function ServiceGroupsPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ record?: ServiceGroup } | null>(null)

  const filtered = useMemo(
    () => snapshot.serviceGroups.filter((item) => matches(item, query)),
    [snapshot.serviceGroups, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.serviceGroups && snapshot.serviceGroups.length === 0

  const remove = async (group: ServiceGroup): Promise<void> => {
    const usage = serviceGroupUsage(snapshot, group.name)
    const ok = await confirm({
      title: '删除服务组',
      message: `确定删除“${group.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', ...referenceList(usage)],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('serviceGroups', group.name)
      notify(`已删除服务组“${group.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="服务组"
        description="将多个服务对象聚合为一个组，便于策略复用并减少规则数量。"
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={() => setForm({})} disabled={offline}>
            新建服务组
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder="搜索名称、成员、描述..." />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.serviceGroups.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Boxes size={24} />}
            title={query ? '没有匹配的服务组' : '还没有服务组'}
            description={query ? '请尝试调整搜索关键词。' : '服务组可以被安全策略直接引用。'}
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建服务组
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '26%' }}>名称</th>
                    <th style={{ width: '34%' }}>成员</th>
                    <th>标签</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((group) => (
                    <tr key={group.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => setForm({ record: group })}
                          disabled={offline}
                        >
                          {group.name}
                        </button>
                      </td>
                      <td>
                        <div className="chips">
                          {group.members.slice(0, 3).map((member) => (
                            <span className="mini-chip" key={member}>
                              {member}
                            </span>
                          ))}
                          {group.members.length > 3 ? (
                            <span className="more-count">+{group.members.length - 3}</span>
                          ) : null}
                          {group.members.length === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td>
                        <div className="chips">
                          {group.tags.slice(0, 2).map((tag) => (
                            <span className="mini-chip" key={tag}>
                              {tag}
                            </span>
                          ))}
                          {group.tags.length > 2 ? (
                            <span className="more-count">+{group.tags.length - 2}</span>
                          ) : null}
                          {group.tags.length === 0 ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label="编辑"
                            onClick={() => setForm({ record: group })}
                            disabled={offline}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void remove(group)}
                            disabled={offline}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>

      {form ? (
        <ServiceGroupForm
          key={form.record?.name ?? 'new'}
          record={form.record}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  )
}
