import type { JSX } from 'react'
import { useMemo, useState } from 'react'
import type { AddressGroup } from '@shared/types'
import { Layers3, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { AddressGroupForm } from '../components/forms/AddressGroupForm'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { addressGroupUsage, referenceList } from '../lib/references'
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

function matches(group: AddressGroup, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [group.name, group.filter, group.description, ...group.members, ...group.tags]
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

export function AddressGroupsPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ record?: AddressGroup } | null>(null)

  const filtered = useMemo(
    () => snapshot.addressGroups.filter((item) => matches(item, query)),
    [snapshot.addressGroups, query]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.addressGroups && snapshot.addressGroups.length === 0

  const remove = async (group: AddressGroup): Promise<void> => {
    const usage = addressGroupUsage(snapshot, group.name)
    const ok = await confirm({
      title: '删除地址组',
      message: `确定删除“${group.name}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', ...referenceList(usage)],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('addressGroups', group.name)
      notify(`已删除地址组“${group.name}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="地址组"
        description="将多个地址对象组合成静态组，或通过标签过滤器自动匹配动态组。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setForm({})}
            disabled={offline}
          >
            新建地址组
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索名称、成员、过滤器..."
          />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.addressGroups.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Layers3 size={24} />}
            title={query ? '没有匹配的地址组' : '还没有地址组'}
            description={
              query ? '请尝试调整搜索关键词。' : '地址组可以直接在安全策略和 NAT 策略中引用。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm({})} disabled={offline}>
                  新建地址组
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
                    <th style={{ width: '24%' }}>名称</th>
                    <th style={{ width: '10%' }}>类型</th>
                    <th style={{ width: '28%' }}>成员 / 过滤器</th>
                    <th style={{ width: '14%' }}>标签</th>
                    <th>描述</th>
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
                        <Badge tone={group.mode === 'dynamic' ? 'violet' : 'cyan'}>
                          {group.mode === 'dynamic' ? '动态' : '静态'}
                        </Badge>
                      </td>
                      <td>
                        {group.mode === 'dynamic' ? (
                          <span className="mono" title={group.filter}>
                            {group.filter || '—'}
                          </span>
                        ) : (
                          <div className="chips">
                            {group.members.slice(0, 2).map((member) => (
                              <span className="mini-chip" key={member}>
                                {member}
                              </span>
                            ))}
                            {group.members.length > 2 ? (
                              <span className="more-count">+{group.members.length - 2}</span>
                            ) : null}
                            {group.members.length === 0 ? <span className="muted">—</span> : null}
                          </div>
                        )}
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
                      <td>
                        <span className="cell-description" title={group.description}>
                          {group.description || '—'}
                        </span>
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
        <AddressGroupForm
          key={form.record?.name ?? 'new'}
          record={form.record}
          onClose={() => setForm(null)}
        />
      ) : null}
    </div>
  )
}
