import type { FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'
import { Plus, Search, Tags, Trash2 } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import { referenceList, tagUsage } from '../lib/references'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'

export function TagsPage(): JSX.Element {
  const { snapshot, updatedAt, refreshing, offline, createRecord, deleteRecord, notify, confirm } = useApp()
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return snapshot.tags
    return snapshot.tags.filter((tag) => tag.toLowerCase().includes(needle))
  }, [snapshot.tags, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query)
  const loading = refreshing && !updatedAt.tags && snapshot.tags.length === 0

  const closeCreate = (): void => {
    if (saving) return
    setCreateOpen(false)
    setNewName('')
    setCreateError('')
  }

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setCreateError('')
    if (!newName.trim()) {
      setCreateError('请输入标签名称')
      return
    }
    setSaving(true)
    try {
      await createRecord('tags', newName.trim())
      notify(`已创建标签“${newName.trim()}”`, 'success')
      setSaving(false)
      setCreateOpen(false)
      setNewName('')
      setCreateError('')
    } catch (err) {
      setCreateError(messageOf(err))
      setSaving(false)
    }
  }

  const remove = async (tag: string): Promise<void> => {
    const usage = tagUsage(snapshot, tag)
    const ok = await confirm({
      title: '删除标签',
      message: `确定删除标签“${tag}”吗？`,
      details: ['删除会立即写入防火墙候选配置，提交后生效。', ...referenceList(usage)],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await deleteRecord('tags', tag)
      notify(`已删除标签“${tag}”`, 'success')
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="对象"
        title="标签"
        description="标签必须先存在，才能被地址对象、服务对象和策略引用。"
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => setCreateOpen(true)}
            disabled={offline}
          >
            新建标签
          </Button>
        }
      />

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder="搜索标签..." />
          <div className="toolbar-meta">
            {query ? <Badge tone="blue">筛选出 {total} 条</Badge> : <span>共 {snapshot.tags.length} 条</span>}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Tags size={24} />}
            title={query ? '没有匹配的标签' : '还没有标签'}
            description={
              query ? '请尝试调整搜索关键词。' : '标签可用于对象分类、静态地址组关联和动态地址组过滤。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreateOpen(true)} disabled={offline}>
                  新建标签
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
                    <th style={{ width: '45%' }}>标签名称</th>
                    <th style={{ width: '25%' }}>引用数量</th>
                    <th>说明</th>
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((tag) => {
                    const usage = tagUsage(snapshot, tag)
                    return (
                      <tr key={tag}>
                        <td>
                          <span className="tag-pill">{tag}</span>
                        </td>
                        <td>
                          {usage.count > 0 ? (
                            <Badge tone="amber">{usage.count} 处引用</Badge>
                          ) : (
                            <span className="muted">未引用</span>
                          )}
                        </td>
                        <td className="muted">可被地址、服务与策略引用</td>
                        <td className="col-actions">
                          <div className="row-actions">
                            <IconButton
                              label="删除"
                              tone="danger"
                              onClick={() => void remove(tag)}
                              disabled={offline}
                            >
                              <Trash2 size={16} />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </div>

      <Modal
        open={createOpen}
        title="新建标签"
        onClose={closeCreate}
        footer={
          <>
            <Button onClick={closeCreate} disabled={saving}>
              取消
            </Button>
            <Button variant="primary" type="submit" form="tag-create-form" loading={saving}>
              创建
            </Button>
          </>
        }
      >
        <form id="tag-create-form" className="form-stack" onSubmit={(event) => void create(event)}>
          {createError ? <Notice tone="danger">{createError}</Notice> : null}
          <p className="modal-description">
            标签名称必须唯一。创建后可在地址对象、服务对象和安全策略中选用。
          </p>
          <label className="field">
            <span className="field-label">
              标签名称<span className="required-mark">*</span>
            </span>
            <TextInput
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="例如 production、web、critical"
              autoFocus
              spellCheck={false}
              disabled={saving}
            />
          </label>
        </form>
      </Modal>
    </div>
  )
}
