import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Boxes,
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { COMMON_APPLICATIONS } from '../lib/constants'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ApplicationGroupsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

interface GroupEditor {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readMembers(entry: XmlElement | null): string[] {
  const node = entry ? childOf(entry, 'members') : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function applyEditor(editor: GroupEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.children = entry.children.filter((child) => child.tag !== 'members')
  if (editor.members.length > 0) {
    const node = emptyElement('members')
    for (const member of editor.members) {
      const memberNode = emptyElement('member')
      memberNode.text = member
      node.children.push(memberNode)
    }
    entry.children.push(node)
  }
  return entry
}

export function ApplicationGroupsPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/application-group`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'application-group' }
    ],
    [vsys]
  )
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [configuredApps, setConfiguredApps] = useState<string[]>([])
  const [configuredFilters, setConfiguredFilters] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GroupEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']`
        const [groupResult, appResult, filterResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application` })).catch((appError) => {
            if (isMissingNodeError(appError)) return { raw: '' } as { raw: string }
            throw appError
          }),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/application-filter` })).catch((filterError) => {
            if (isMissingNodeError(filterError)) return { raw: '' } as { raw: string }
            throw filterError
          })
        ])
        if (cancelled) return
        const groupNode = parseConfigResponse(groupResult.raw, steps)
        setEntries(
          (groupNode?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const appSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsys },
          { key: 'application' }
        ]
        const filterSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsys },
          { key: 'application-filter' }
        ]
        const appNode = parseConfigResponse(appResult.raw, appSteps)
        const filterNode = parseConfigResponse(filterResult.raw, filterSteps)
        const namesOf = (node: XmlElement | null): string[] =>
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name)
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        setConfiguredApps(namesOf(appNode))
        setConfiguredFilters(namesOf(filterNode))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps, vsys])

  const applicationOptions = useMemo(() => {
    const values = new Set<string>()
    for (const app of COMMON_APPLICATIONS) if (app !== 'any') values.add(app)
    for (const app of configuredApps) values.add(app)
    for (const filter of configuredFilters) values.add(filter)
    if (editor) for (const member of editor.members) values.add(member)
    return [...values]
  }, [configuredApps, configuredFilters, editor])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) =>
      [entry.attributes.name ?? '', ...readMembers(entry)].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', members: [], entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      members: readMembers(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copyGroup = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    setEditor({
      isNew: true,
      originalName: '',
      name,
      members: readMembers(entry),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this application group will be lost on close.' : '当前应用程序组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an application group name.' : '请输入应用程序组名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Group name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '应用程序组名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A group with this name already exists.' : '已存在同名应用程序组。')
      return
    }
    if (editor.members.length === 0) {
      setFormError(isEnglish ? 'Add at least one application, filter or custom application.' : '请至少添加一个应用、应用程序过滤器或自定义应用。')
      return
    }
    for (const member of editor.members) {
      if (!/^[A-Za-z0-9._-]+$/.test(member)) {
        setFormError(isEnglish ? `Member “${member}” contains unsupported characters.` : `成员“${member}”包含不支持的字符。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Application group “${name}” created (not yet committed).` : `已创建应用程序组“${name}”（尚未提交）。`
          : isEnglish ? `Application group “${name}” saved (not yet committed).` : `已保存应用程序组“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeGroup = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Application Group' : '删除应用程序组',
      message: isEnglish ? `Delete group “${name}”?` : `确定删除应用程序组“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security rules referencing this group may need to be updated.']
        : ['删除会写入候选配置，提交后生效。', '引用此组的安全策略可能需要同步调整。'],
      confirmLabel: isEnglish ? 'Delete Group' : '删除应用程序组',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Application group “${name}” deleted (not yet committed).` : `已删除应用程序组“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page application-groups-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Application Groups' : '对象 > 应用程序组'}
        title={isEnglish ? 'Application Groups' : '应用程序组'}
        description={isEnglish ? 'Group applications, application filters and custom applications for use in security policies.' : '将常用应用、应用程序过滤器与自定义应用组合成应用程序组，供安全策略直接引用。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用程序组编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load application groups: ' : '应用程序组读取失败：'}
          {error}
          <button type="button" className="text-link application-group-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel application-group-panel">
        <div className="panel-toolbar application-group-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search groups or members...' : '搜索应用程序组或成员...'}
          />
          <div className="toolbar-meta application-group-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} group(s)` : `共 ${filteredEntries.length} 个应用程序组`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Application Group' : '新建应用程序组'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Boxes size={26} />}
            title={query ? (isEnglish ? 'No matching groups' : '没有匹配的应用程序组') : (isEnglish ? 'No application groups yet' : '还没有应用程序组')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a group by selecting common/existing applications or filters, or type another application name.'
                  : '新建组时直接勾选常用应用、设备上已有的自定义应用/过滤器；内置应用也可按名称搜索选择。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Application Group' : '新建应用程序组'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table application-group-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Group Name' : '组名称'}</th>
                  <th>{isEnglish ? 'Members' : '成员'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const members = readMembers(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="application-group-name">
                          <span className="application-group-icon"><Boxes size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        {members.length > 0 ? (
                          <div className="application-group-chips">
                            {members.slice(0, 5).map((member) => <code key={member}>{member}</code>)}
                            {members.length > 5 ? <span>+{members.length - 5}</span> : null}
                          </div>
                        ) : (
                          <span className="muted">{isEnglish ? 'No members' : '未添加成员'}</span>
                        )}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyGroup(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeGroup(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? 'Add Application Group' : '新建应用程序组'
              : isEnglish ? `Edit “${editor.name}”` : `编辑应用程序组“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={720}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="application-group-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Application Group' : '保存应用程序组'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="application-group-editor">
            <section className="application-group-section">
              <div className="application-group-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <Field
                label={isEnglish ? 'Group Name' : '组名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example WEB-APPS.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 WEB-APPS。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example WEB-APPS' : '例如 WEB-APPS'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <section className="application-group-section">
              <div className="application-group-section-head">
                <div>
                  <h3>{isEnglish ? 'Members' : '应用/过滤器成员'}</h3>
                  <p>
                    {isEnglish
                      ? `Select one or more applications, application filters or custom applications. Selected ${editor.members.length}.`
                      : `选择常用应用、设备上已有自定义应用或应用程序过滤器；已选 ${editor.members.length} 个。输入其他内置应用名也可按回车添加。`}
                  </p>
                </div>
                {editor.members.length > 0 ? <Badge tone="blue">{editor.members.length}</Badge> : null}
              </div>
              <MultiSelect
                value={editor.members}
                onChange={(members) => updateEditor({ members })}
                options={applicationOptions}
                allowCustom
                exclusiveAny={false}
                placeholder={isEnglish ? 'Search or type an application / filter name...' : '搜索或输入应用/过滤器名称...'}
              />
              <div className="application-group-hint">
                {isEnglish
                  ? `Options include common applications, ${configuredApps.length} custom application(s) and ${configuredFilters.length} application filter(s) on this device.`
                  : `候选包含常用应用、当前设备的 ${configuredApps.length} 个自定义应用和 ${configuredFilters.length} 个应用程序过滤器。`}
              </div>
              {configuredApps.length === 0 && configuredFilters.length === 0 ? (
                <Notice tone="info">
                  {isEnglish ? 'No custom applications or application filters exist on this device yet; common applications are still selectable.' : '当前设备尚未创建自定义应用或应用程序过滤器；仍可直接选择常用应用或输入其他内置应用名。'}
                </Notice>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="application-group-note">
              {isEnglish ? 'Application groups store member names only; the referenced applications and filters are not duplicated.' : '应用程序组仅保存成员引用，不会复制应用或过滤器本身的配置。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
