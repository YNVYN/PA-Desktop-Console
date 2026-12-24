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
  const [ruleType, setRuleType] = useState(record?.ruleType ?? 'universal')
  const [logStart, setLogStart] = useState(record?.logStart ?? false)
  const [logEnd, setLogEnd] = useState(record?.logEnd ?? true)
  const [icmpUnreachable, setIcmpUnreachable] = useState(record?.icmpUnreachable ?? false)
  const [disableServerResponseInspection, setDisableServerResponseInspection] = useState(
    record?.disableServerResponseInspection ?? false
  )
  const [groupTag, setGroupTag] = useState(record?.groupTag ?? '')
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
    if (fromZones.length === 0 || (ruleType !== 'intrazone' && toZones.length === 0)) {
      setError('源区域和目的区域至少需要填写一项')
      return
    }
    if (groupTag.trim() && !snapshot.tags.includes(groupTag.trim())) {
      setError('分组标记必须引用已定义的标签')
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
        negateDestination,
        ruleType,
        logStart,
        logEnd,
        icmpUnreachable,
        disableServerResponseInspection,
        groupTag: groupTag.trim()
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
      description="列表顺序即匹配优先级；提交后生效。"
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
            <SelectInput
              value={action}
              onChange={(event) => {
                const next = event.target.value
                setAction(next)
                if (next === 'allow' || next === 'deny') setIcmpUnreachable(false)
              }}
              disabled={saving}
            >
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

        <div className="form-grid-2">
          <Field
            label="规则类型"
            hint="区域内规则保存时目的区域自动等于源区域。"
          >
            <SelectInput
              value={ruleType}
              onChange={(event) => {
                const next = event.target.value
                setRuleType(next)
                if (next === 'intrazone') setToZones(fromZones)
              }}
              disabled={saving}
            >
              <option value="universal">通用 (universal)</option>
              <option value="intrazone">区域内 (intrazone)</option>
              <option value="interzone">区域间 (interzone)</option>
            </SelectInput>
          </Field>
          <Field label="按标记分组规则" hint="可选，选择已定义的标签作为分组标记。">
            <SelectInput
              value={groupTag}
              onChange={(event) => setGroupTag(event.target.value)}
              disabled={saving}
            >
              <option value="">无</option>
              {groupTag && !snapshot.tags.includes(groupTag) ? (
                <option value={groupTag}>{groupTag}</option>
              ) : null}
              {snapshot.tags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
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
              onChange={(next) => {
                setFromZones(next)
                if (ruleType === 'intrazone') setToZones(next)
              }}
              options={zoneOptions}
              allowCustom
              placeholder="any 或选择区域..."
              disabled={saving}
              emptyText="没有可选区域；可输入自定义区域名。"
            />
          </Field>
          {ruleType !== 'intrazone' ? (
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
          ) : null}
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
          <Field label="应用" required hint="选择常用应用，或输入其他 PAN-OS 应用名称。">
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
              <Field label="时间计划" hint="例如 business-hours；留空为 any。">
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
              <div className="field">
                <div className="field-label">日志与会话选项</div>
                <div className="checkbox-stack">
                  <Checkbox
                    checked={logStart}
                    onChange={(event) => setLogStart(event.target.checked)}
                    label="会话开始时记录日志"
                    disabled={saving}
                  />
                  <Checkbox
                    checked={logEnd}
                    onChange={(event) => setLogEnd(event.target.checked)}
                    label="会话结束时记录日志"
                    disabled={saving}
                  />
                  {['drop', 'reset-client', 'reset-server', 'reset-both'].includes(action) ? (
                    <Checkbox
                      checked={icmpUnreachable}
                      onChange={(event) => setIcmpUnreachable(event.target.checked)}
                      label="发送 ICMP 不可达"
                      disabled={saving}
                    />
                  ) : null}
                  <Checkbox
                    checked={disableServerResponseInspection}
                    onChange={(event) => setDisableServerResponseInspection(event.target.checked)}
                    label="禁用服务器响应检查"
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
