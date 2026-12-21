import type { FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'
import type { SecurityRule } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { COMMON_APPLICATIONS, COMMON_SERVICES, RULE_ACTION_OPTIONS } from '../../lib/constants'
import {
  Button,
  Checkbox,
  Drawer,
  Field,
  MultiSelect,
  Notice,
  SelectInput,
  TextInput,
  Textarea
} from '../ui'

interface RuleFormProps {
  record?: SecurityRule
  onClose: () => void
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

export function RuleForm({ record, onClose }: RuleFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [description, setDescription] = useState(record?.description ?? '')
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [fromZones, setFromZones] = useState<string[]>(
    record?.fromZones.length ? record.fromZones : ['any']
  )
  const [toZones, setToZones] = useState<string[]>(record?.toZones.length ? record.toZones : ['any'])
  const [sources, setSources] = useState<string[]>(
    record?.sources.length ? record.sources : ['any']
  )
  const [destinations, setDestinations] = useState<string[]>(
    record?.destinations.length ? record.destinations : ['any']
  )
  const [applications, setApplications] = useState<string[]>(
    record?.applications.length ? record.applications : ['any']
  )
  const [services, setServices] = useState<string[]>(
    record?.services.length ? record.services : ['application-default']
  )
  const [action, setAction] = useState(record?.action ?? 'allow')
  const [disabled, setDisabled] = useState(record?.disabled ?? false)
  const [sourceUsers, setSourceUsers] = useState<string[]>(
    record?.sourceUsers.length ? record.sourceUsers : ['any']
  )
  const [categories, setCategories] = useState<string[]>(
    record?.categories.length ? record.categories : ['any']
  )
  const [logSetting, setLogSetting] = useState(record?.logSetting ?? '')
  const [schedule, setSchedule] = useState(record?.schedule ?? '')
  const [negateSource, setNegateSource] = useState(record?.negateSource ?? false)
  const [negateDestination, setNegateDestination] = useState(record?.negateDestination ?? false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const zoneOptions = unique(['any', ...snapshot.zones])
  const addressOptions = unique([
    'any',
    ...snapshot.addresses.map((item) => item.name),
    ...snapshot.addressGroups.map((item) => item.name)
  ])
  const applicationOptions = useMemo(
    () =>
      unique([
        ...COMMON_APPLICATIONS,
        ...snapshot.securityRules.flatMap((rule) => rule.applications)
      ]),
    [snapshot.securityRules]
  )
  const serviceOptions = unique([
    'any',
    'application-default',
    ...COMMON_SERVICES,
    ...snapshot.services.map((item) => item.name),
    ...snapshot.serviceGroups.map((item) => item.name)
  ])
  const sourceUserOptions = unique([
    'any',
    ...snapshot.securityRules.flatMap((rule) => rule.sourceUsers)
  ])
  const categoryOptions = unique([
    'any',
    ...snapshot.securityRules.flatMap((rule) => rule.categories)
  ])

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入安全策略名称')
      return
    }
    if (fromZones.length === 0 || toZones.length === 0) {
      setError('源区域和目的区域至少需要填写一项')
      return
    }
    if (
      sources.length === 0 ||
      destinations.length === 0 ||
      applications.length === 0 ||
      services.length === 0
    ) {
      setError('源地址、目的地址、应用和服务均为必填项')
      return
    }
    setSaving(true)
    try {
      const payload: SecurityRule = {
        name: name.trim(),
        description: description.trim(),
        tags,
        fromZones,
        toZones,
        sources,
        destinations,
        sourceUsers,
        categories,
        applications,
        services,
        action,
        logSetting: logSetting.trim(),
        schedule: schedule.trim(),
        disabled,
        negateSource,
        negateDestination
      }
      if (isEdit && record) {
        await updateRecord('securityRules', record.name, payload)
        notify(`已更新安全策略“${payload.name}”`, 'success')
      } else {
        await createRecord('securityRules', payload)
        notify(`已创建安全策略“${payload.name}”`, 'success')
      }
      onClose()
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open
      width={790}
      title={isEdit ? '编辑安全策略' : '新建安全策略'}
      eyebrow="策略 / 安全"
      description="规则顺序决定匹配优先级。保存后可在列表中上移、下移；提交后才会生效。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="rule-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="rule-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}

        <div className="form-grid-2">
          <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 allow-office-to-internet。'}>
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="输入唯一名称"
              disabled={isEdit || saving}
              autoFocus={!isEdit}
              spellCheck={false}
            />
          </Field>
          <Field label="动作" required>
            <SelectInput value={action} onChange={(event) => setAction(event.target.value)} disabled={saving}>
              {RULE_ACTION_OPTIONS.some((option) => option.value === action) ? null : (
                <option value={action}>{action}</option>
              )}
              {RULE_ACTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        <Field label="描述">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="可选，说明此策略的业务用途"
            rows={2}
            disabled={saving}
          />
        </Field>

        <div className="form-section-title">匹配条件</div>
        <div className="form-grid-2">
          <Field label="源区域" required>
            <MultiSelect
              value={fromZones}
              onChange={setFromZones}
              options={zoneOptions}
              allowCustom
              placeholder="any 或选择区域..."
              disabled={saving}
              emptyText="没有可选区域；可输入自定义区域名。"
            />
          </Field>
          <Field label="目的区域" required>
            <MultiSelect
              value={toZones}
              onChange={setToZones}
              options={zoneOptions}
              allowCustom
              placeholder="any 或选择区域..."
              disabled={saving}
              emptyText="没有可选区域；可输入自定义区域名。"
            />
          </Field>
          <Field label="源地址" required>
            <MultiSelect
              value={sources}
              onChange={setSources}
              options={addressOptions}
              placeholder="any 或选择地址..."
              disabled={saving}
              emptyText="没有可用地址对象，可先创建地址对象。"
            />
          </Field>
          <Field label="目的地址" required>
            <MultiSelect
              value={destinations}
              onChange={setDestinations}
              options={addressOptions}
              placeholder="any 或选择地址..."
              disabled={saving}
              emptyText="没有可用地址对象，可先创建地址对象。"
            />
          </Field>
          <Field label="应用" required hint="可从常用应用中选择，也可输入其他 PAN-OS 应用名称。">
            <MultiSelect
              value={applications}
              onChange={setApplications}
              options={applicationOptions}
              allowCustom
              placeholder="any 或选择应用..."
              disabled={saving}
            />
          </Field>
          <Field label="服务" required hint="可选择自定义服务、服务组或输入预定义服务名称。">
            <MultiSelect
              value={services}
              onChange={setServices}
              options={serviceOptions}
              allowCustom
              placeholder="application-default 或选择服务..."
              disabled={saving}
            />
          </Field>
        </div>

        <Field label="标签" hint="只能使用已在防火墙上定义的标签。">
          <MultiSelect
            value={tags}
            onChange={setTags}
            options={snapshot.tags}
            placeholder="选择标签..."
            disabled={saving}
            emptyText="防火墙尚未定义标签，可在“标签”页面创建。"
          />
        </Field>

        <details className="advanced-section">
          <summary>高级匹配、日志与状态</summary>
          <div className="form-stack advanced-body">
            <div className="form-grid-2">
              <Field label="源用户" hint="默认 any；可按 User-ID 用户或用户组匹配。">
                <MultiSelect
                  value={sourceUsers}
                  onChange={setSourceUsers}
                  options={sourceUserOptions}
                  allowCustom
                  placeholder="any 或输入用户..."
                  disabled={saving}
                />
              </Field>
              <Field label="URL 类别" hint="默认 any；可按 URL 过滤类别匹配。">
                <MultiSelect
                  value={categories}
                  onChange={setCategories}
                  options={categoryOptions}
                  allowCustom
                  placeholder="any 或输入类别..."
                  disabled={saving}
                />
              </Field>
              <Field label="日志转发配置文件" hint="可选，留空使用设备默认设置。">
                <TextInput
                  value={logSetting}
                  onChange={(event) => setLogSetting(event.target.value)}
                  placeholder="留空使用默认"
                  disabled={saving}
                  spellCheck={false}
                />
              </Field>
              <Field label="时间计划" hint="可选，例如 business-hours；留空表示 any。">
                <TextInput
                  value={schedule}
                  onChange={(event) => setSchedule(event.target.value)}
                  placeholder="any（默认）"
                  disabled={saving}
                  spellCheck={false}
                />
              </Field>
              <div className="field">
                <div className="field-label">状态与地址取反</div>
                <div className="checkbox-stack">
                  <Checkbox
                    checked={!disabled}
                    onChange={(event) => setDisabled(!event.target.checked)}
                    label="启用此策略"
                    disabled={saving}
                  />
                  <Checkbox
                    checked={negateSource}
                    onChange={(event) => setNegateSource(event.target.checked)}
                    label="源地址取反"
                    disabled={saving}
                  />
                  <Checkbox
                    checked={negateDestination}
                    onChange={(event) => setNegateDestination(event.target.checked)}
                    label="目的地址取反"
                    disabled={saving}
                  />
                </div>
              </div>
            </div>
          </div>
        </details>
      </form>
    </Drawer>
  )
}
