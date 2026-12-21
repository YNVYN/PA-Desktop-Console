import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ConfigFieldMeta,
  ConfigFieldValue,
  ConfigItem,
  ConfigSectionId,
  ConfigSectionMeta
} from '@shared/types'
import { CONFIG_SECTION_BY_ID } from '@shared/configSections'
import { Boxes, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'

function valueText(value: ConfigFieldValue | undefined): string {
  if (Array.isArray(value)) return value.join(', ')
  return value ?? ''
}

function isFieldVisible(field: ConfigFieldMeta, formValues: Record<string, string>): boolean {
  if (!field.visibleWhen) return true
  const current = formValues[field.visibleWhen.key] ?? ''
  return field.visibleWhen.values.includes(current)
}

function CellValue({ value }: { value: ConfigFieldValue | undefined }): JSX.Element {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="muted">—</span>
    return (
      <div className="chips">
        {value.slice(0, 2).map((item) => (
          <span className="mini-chip" key={item} title={item}>
            {item}
          </span>
        ))}
        {value.length > 2 ? <span className="more-count">+{value.length - 2}</span> : null}
      </div>
    )
  }
  const text = value ?? ''
  if (!text) return <span className="muted">—</span>
  return (
    <span className="cell-description" title={text}>
      {text}
    </span>
  )
}

interface SectionFormProps {
  meta: ConfigSectionMeta
  sectionId: ConfigSectionId
  record?: ConfigItem
  scope?: string
  onClose: () => void
  onSaved: () => void
}

function SectionForm({
  meta,
  sectionId,
  record,
  scope,
  onClose,
  onSaved
}: SectionFormProps): JSX.Element {
  const { notify, bumpActivities } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [formValues, setFormValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const field of meta.fields) {
      const raw = record?.values[field.key]
      initial[field.key] = Array.isArray(raw)
        ? raw.join('\n')
        : raw !== undefined
          ? raw
          : (field.defaultValue ?? '')
    }
    return initial
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const setValue = (key: string, value: string): void => {
    setFormValues((current) => ({ ...current, [key]: value }))
  }

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError(`请输入${meta.nameLabel ?? meta.title}名称`)
      return
    }
    const values: Record<string, ConfigFieldValue> = {}
    for (const field of meta.fields) {
      const visible = isFieldVisible(field, formValues)
      const raw = (formValues[field.key] ?? '').trim()
      if (visible && field.required && !raw) {
        setError(`${field.label}不能为空`)
        return
      }
      if (field.kind === 'list') {
        values[field.key] = visible
          ? raw
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
          : []
      } else {
        values[field.key] = visible ? raw : ''
      }
    }
    setSaving(true)
    try {
      const payload = { name: trimmedName, values }
      if (isEdit && record) {
        await unwrap(window.pa.updateExtraConfig(sectionId, record.name, payload, scope))
        notify(`已更新${meta.title}“${trimmedName}”`, 'success')
      } else {
        await unwrap(window.pa.createExtraConfig(sectionId, payload, scope))
        notify(`已创建${meta.title}“${trimmedName}”`, 'success')
      }
      bumpActivities()
      onSaved()
      onClose()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  const formId = `config-section-form-${sectionId}`

  return (
    <Drawer
      open
      width={660}
      title={isEdit ? `编辑${meta.title}` : `新建${meta.title}`}
      eyebrow={meta.eyebrow}
      description="保存会写入防火墙候选配置，提交后才会生效。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id={formId} className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Field
          label="名称"
          required
          hint={isEdit ? '名称创建后不可修改。' : meta.nameHint}
        >
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={meta.namePlaceholder}
            disabled={isEdit || saving}
            autoFocus={!isEdit}
            spellCheck={false}
          />
        </Field>
        {meta.fields.map((field) => {
          if (!isFieldVisible(field, formValues)) return null
          const value = formValues[field.key] ?? ''
          return (
            <Field
              key={field.key}
              label={field.label}
              required={field.required}
              hint={field.hint}
            >
              {field.kind === 'select' ? (
                <SelectInput
                  value={value}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  disabled={saving}
                >
                  {field.options?.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              ) : field.kind === 'list' ? (
                <Textarea
                  value={value}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  rows={4}
                  disabled={saving}
                  spellCheck={false}
                  className="mono-area"
                />
              ) : field.kind === 'textarea' ? (
                <Textarea
                  value={value}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  rows={3}
                  disabled={saving}
                />
              ) : (
                <TextInput
                  value={value}
                  onChange={(event) => setValue(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  inputMode={field.kind === 'number' ? 'numeric' : undefined}
                  disabled={saving}
                  spellCheck={false}
                />
              )}
            </Field>
          )
        })}
      </form>
    </Drawer>
  )
}

export function ConfigSectionPage({ sectionId }: { sectionId: ConfigSectionId }): JSX.Element {
  const meta = CONFIG_SECTION_BY_ID[sectionId] as ConfigSectionMeta
  const { offline, notify, confirm, bumpActivities } = useApp()
  const isScoped = Boolean(meta.scopeLabel)
  const [items, setItems] = useState<ConfigItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('')
  const [vrOptions, setVrOptions] = useState<string[]>([])
  const [vrError, setVrError] = useState('')
  const [form, setForm] = useState<{ record?: ConfigItem } | null>(null)

  const loadItems = useCallback(
    async (scopeArg?: string): Promise<void> => {
      if (isScoped && !scopeArg) return
      setLoading(true)
      setError('')
      try {
        const data = await unwrap(window.pa.listExtraConfig(sectionId, isScoped ? scopeArg : undefined))
        setItems(data)
      } catch (err) {
        setError(messageOf(err))
      } finally {
        setLoading(false)
      }
    },
    [sectionId, isScoped]
  )

  useEffect(() => {
    setItems([])
    setQuery('')
    setError('')
    setScope('')
    setVrOptions([])
    setVrError('')
    setForm(null)
    if (!isScoped) {
      void loadItems()
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const routers = await unwrap(window.pa.listExtraConfig('virtualRouters'))
        if (cancelled) return
        const names = routers.map((item) => item.name).sort((a, b) => a.localeCompare(b))
        setVrOptions(names)
        if (names.length === 0) {
          setVrError("未发现虚拟路由器，将尝试使用 default。")
          setScope('default')
        } else {
          setScope(names.includes('default') ? 'default' : names[0])
        }
      } catch (err) {
        if (cancelled) return
        setVrError(`读取虚拟路由器失败：${messageOf(err)}`)
        setScope('default')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sectionId, isScoped, loadItems])

  useEffect(() => {
    if (!isScoped || !scope) return
    void loadItems(scope)
  }, [isScoped, scope, loadItems])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return items
    return items.filter((item) =>
      [item.name, ...Object.values(item.values).map(valueText)].join(' ').toLowerCase().includes(needle)
    )
  }, [items, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filtered, query, 12)

  const remove = async (item: ConfigItem): Promise<void> => {
    const ok = await confirm({
      title: `删除${meta.title}`,
      message: `确定删除“${item.name}”吗？`,
      details: [
        '删除会立即写入防火墙候选配置，提交后生效。',
        ...(meta.scopeLabel && scope ? [`作用域：${scope}`] : [])
      ],
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.deleteExtraConfig(sectionId, item.name, isScoped ? scope : undefined))
      notify(`已删除${meta.title}“${item.name}”`, 'success')
      bumpActivities()
      await loadItems(isScoped ? scope : undefined)
    } catch (err) {
      notify(messageOf(err), 'error')
    }
  }

  const refresh = (): void => {
    void loadItems(isScoped ? scope : undefined)
  }

  return (
    <div className="page config-section-page">
      <PageHeader
        eyebrow={meta.eyebrow}
        title={meta.title}
        description={meta.description}
        actions={
          <div className="config-page-actions">
            <Button
              variant="secondary"
              icon={<RefreshCw size={16} />}
              onClick={refresh}
              disabled={loading || offline}
            >
              刷新
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={() => setForm({})}
              disabled={offline || (isScoped && !scope)}
            >
              新建{meta.title}
            </Button>
          </div>
        }
      />

      {meta.note ? <Notice tone="info">{meta.note}</Notice> : null}

      {isScoped ? (
        <div className="config-scope-bar">
          <Field label={meta.scopeLabel ?? '作用域'} hint="只列出并修改所选虚拟路由器下的静态路由。">
            <SelectInput
              value={scope}
              onChange={(event) => {
                setScope(event.target.value)
                setQuery('')
              }}
              disabled={vrOptions.length === 0 || loading}
              aria-label={meta.scopeLabel}
            >
              {vrOptions.length === 0 ? <option value="default">default</option> : null}
              {vrOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </SelectInput>
          </Field>
          {vrError ? <Notice tone="warning">{vrError}</Notice> : null}
        </div>
      ) : null}

      {error ? <Notice tone="danger">{error}</Notice> : null}

      <div className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={`搜索${meta.title}...`}
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">筛选出 {total} 条</Badge>
            ) : (
              <span>共 {items.length} 条</span>
            )}
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={7} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Boxes size={24} />}
            title={query ? `没有匹配的${meta.title}` : `还没有${meta.title}`}
            description={
              query
                ? '请尝试调整搜索关键词。'
                : offline
                  ? '当前离线，无法从设备读取配置。'
                  : `新建的${meta.title}会写入候选配置，点击顶部“提交”后才会生效。`
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>清除搜索</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => setForm({})}
                  disabled={offline || (isScoped && !scope)}
                >
                  新建{meta.title}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table config-data-table">
                <thead>
                  <tr>
                    <th style={{ width: '24%' }}>名称</th>
                    {meta.listColumns.map((column) => (
                      <th key={column.key}>{column.label}</th>
                    ))}
                    <th className="col-actions">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item) => (
                    <tr key={item.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => setForm({ record: item })}
                          disabled={offline}
                        >
                          {item.name}
                        </button>
                      </td>
                      {meta.listColumns.map((column) => (
                        <td key={column.key}>
                          <CellValue value={item.values[column.key]} />
                        </td>
                      ))}
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label="编辑"
                            onClick={() => setForm({ record: item })}
                            disabled={offline}
                          >
                            <Pencil size={16} />
                          </IconButton>
                          <IconButton
                            label="删除"
                            tone="danger"
                            onClick={() => void remove(item)}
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
        <SectionForm
          key={form.record?.name ?? `new-${sectionId}`}
          meta={meta}
          sectionId={sectionId}
          record={form.record}
          scope={isScoped ? scope : undefined}
          onClose={() => setForm(null)}
          onSaved={() => void loadItems(isScoped ? scope : undefined)}
        />
      ) : null}
    </div>
  )
}
