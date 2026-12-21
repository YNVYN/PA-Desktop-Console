import type { FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'
import type { NatRule, NatTranslationType } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { COMMON_SERVICES, NAT_TRANSLATION_LABELS } from '../../lib/constants'
import {
  Button,
  Checkbox,
  DatalistInput,
  Drawer,
  Field,
  MultiSelect,
  Notice,
  SelectInput,
  TextInput,
  Textarea
} from '../ui'

interface NatFormProps {
  record?: NatRule
  onClose: () => void
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))]
}

export function NatForm({ record, onClose }: NatFormProps): JSX.Element {
  const { snapshot, createRecord, updateRecord, notify } = useApp()
  const isEdit = Boolean(record)
  const [name, setName] = useState(record?.name ?? '')
  const [description, setDescription] = useState(record?.description ?? '')
  const [tags, setTags] = useState<string[]>(record?.tags ?? [])
  const [fromZones, setFromZones] = useState<string[]>(
    record?.fromZones.length ? record.fromZones : ['any']
  )
  const [toZones, setToZones] = useState<string[]>(record?.toZones ?? [])
  const [sources, setSources] = useState<string[]>(
    record?.sources.length ? record.sources : ['any']
  )
  const [destinations, setDestinations] = useState<string[]>(
    record?.destinations.length ? record.destinations : ['any']
  )
  const [service, setService] = useState(record?.service ?? 'any')
  const [toInterface, setToInterface] = useState(record?.toInterface ?? '')
  const [translationType, setTranslationType] = useState<NatTranslationType>(
    record?.sourceTranslation.type ?? 'dynamic-ip-and-port'
  )
  const [translationMode, setTranslationMode] = useState<'interface' | 'address'>(
    record?.sourceTranslation.type === 'dynamic-ip-and-port' &&
      record.sourceTranslation.interfaceAddress
      ? 'interface'
      : 'address'
  )
  const [interfaceAddress, setInterfaceAddress] = useState(
    record?.sourceTranslation.interfaceAddress ?? ''
  )
  const [translatedAddresses, setTranslatedAddresses] = useState<string[]>(
    record?.sourceTranslation.translatedAddresses ?? []
  )
  const [biDirectional, setBiDirectional] = useState(
    record?.sourceTranslation.biDirectional ?? false
  )
  const [destAddress, setDestAddress] = useState(record?.destinationTranslation.translatedAddress ?? '')
  const [destPort, setDestPort] = useState(record?.destinationTranslation.translatedPort ?? '')
  const [disabled, setDisabled] = useState(record?.disabled ?? false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const zoneOptions = useMemo(() => unique(['any', ...snapshot.zones]), [snapshot.zones])
  const toZoneOptions = useMemo(() => unique(snapshot.zones), [snapshot.zones])
  const addressOptions = unique([
    'any',
    ...snapshot.addresses.map((item) => item.name),
    ...snapshot.addressGroups.map((item) => item.name)
  ])
  const serviceOptions = unique([
    'any',
    ...COMMON_SERVICES.filter((item) => item !== 'application-default'),
    ...snapshot.services.map((item) => item.name),
    ...snapshot.serviceGroups.map((item) => item.name)
  ])

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入 NAT 策略名称')
      return
    }
    if (toZones.length === 0) {
      setError('请选择至少一个目的区域。NAT 策略不支持目的区域 any。')
      return
    }
    if (translationType === 'dynamic-ip-and-port' && translationMode === 'interface' && !interfaceAddress.trim()) {
      setError('请选择或输入转换接口')
      return
    }
    if (
      (translationType === 'dynamic-ip' ||
        (translationType === 'dynamic-ip-and-port' && translationMode === 'address')) &&
      translatedAddresses.length === 0
    ) {
      setError('请输入至少一个转换后地址')
      return
    }
    if (translationType === 'static-ip' && translatedAddresses.length !== 1) {
      setError('静态 IP 转换需要一个转换后地址')
      return
    }
    if (translationType === 'none' && !destAddress.trim()) {
      setError('未配置源地址转换时，必须填写目的转换地址')
      return
    }
    setSaving(true)
    try {
      const payload: NatRule = {
        name: name.trim(),
        description: description.trim(),
        tags,
        fromZones,
        toZones,
        sources,
        destinations,
        service: service.trim() || 'any',
        toInterface: toInterface.trim(),
        sourceTranslation: {
          type: translationType,
          interfaceAddress:
            translationType === 'dynamic-ip-and-port' && translationMode === 'interface'
              ? interfaceAddress.trim()
              : undefined,
          translatedAddresses:
            translationType === 'none'
              ? []
              : translationType === 'static-ip'
                ? translatedAddresses.slice(0, 1)
                : translationType === 'dynamic-ip-and-port' && translationMode === 'interface'
                  ? []
                  : translatedAddresses,
          biDirectional: translationType === 'static-ip' ? biDirectional : undefined
        },
        destinationTranslation: {
          translatedAddress: destAddress.trim() || undefined,
          translatedPort: destPort.trim() || undefined
        },
        disabled
      }
      if (isEdit && record) {
        await updateRecord('natRules', record.name, payload)
        notify(`已更新 NAT 策略“${payload.name}”`, 'success')
      } else {
        await createRecord('natRules', payload)
        notify(`已创建 NAT 策略“${payload.name}”`, 'success')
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
      title={isEdit ? '编辑 NAT 策略' : '新建 NAT 策略'}
      eyebrow="策略 / NAT"
      description="支持源地址转换（动态 IP 和端口、动态 IP、静态 IP）以及目的端口转换。"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" type="submit" form="nat-form" loading={saving}>
            保存
          </Button>
        </>
      }
    >
      <form id="nat-form" className="form-stack" onSubmit={(event) => void submit(event)}>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {snapshot.zones.length === 0 ? (
          <Notice tone="warning">
            当前没有发现安全区域。NAT 策略至少需要一个目的区域，请先在防火墙上配置区域后刷新数据。
          </Notice>
        ) : null}

        <div className="form-grid-2">
          <Field label="名称" required hint={isEdit ? '名称创建后不可修改。' : '例如 office-snat、web-dnat。'}>
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="输入唯一名称"
              disabled={isEdit || saving}
              autoFocus={!isEdit}
              spellCheck={false}
            />
          </Field>
          <Field label="服务" hint="可使用 any、自定义服务或预定义服务名称。">
            <DatalistInput
              options={serviceOptions}
              value={service}
              onChange={(event) => setService(event.target.value)}
              placeholder="any"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
        </div>
        <Field label="描述">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="可选，说明此 NAT 策略的用途"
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
            />
          </Field>
          <Field label="目的区域" required hint="NAT 策略不支持目的区域 any。">
            <MultiSelect
              value={toZones}
              onChange={setToZones}
              options={toZoneOptions}
              allowCustom
              placeholder="选择区域..."
              disabled={saving}
              emptyText="请先在防火墙配置安全区域。"
            />
          </Field>
          <Field label="源地址" required>
            <MultiSelect
              value={sources}
              onChange={setSources}
              options={addressOptions}
              placeholder="any 或选择地址..."
              disabled={saving}
            />
          </Field>
          <Field label="目的地址" required>
            <MultiSelect
              value={destinations}
              onChange={setDestinations}
              options={addressOptions}
              placeholder="any 或选择地址..."
              disabled={saving}
            />
          </Field>
          <Field label="出接口" hint="可选，匹配路由查询后的出接口，例如 ethernet1/2。">
            <DatalistInput
              options={snapshot.interfaces}
              value={toInterface}
              onChange={(event) => setToInterface(event.target.value)}
              placeholder="留空表示任意"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
        </div>

        <div className="form-section-title">源地址转换</div>
        <Field label="转换类型" required>
          <SelectInput
            value={translationType}
            onChange={(event) => setTranslationType(event.target.value as NatTranslationType)}
            disabled={saving}
          >
            {(Object.keys(NAT_TRANSLATION_LABELS) as NatTranslationType[]).map((key) => (
              <option key={key} value={key}>
                {NAT_TRANSLATION_LABELS[key]}
              </option>
            ))}
          </SelectInput>
        </Field>

        {translationType === 'dynamic-ip-and-port' ? (
          <>
            <Field label="转换方式">
              <div className="segmented">
                <button
                  type="button"
                  className={translationMode === 'interface' ? 'is-active' : ''}
                  onClick={() => setTranslationMode('interface')}
                  disabled={saving}
                >
                  转换到出接口地址
                </button>
                <button
                  type="button"
                  className={translationMode === 'address' ? 'is-active' : ''}
                  onClick={() => setTranslationMode('address')}
                  disabled={saving}
                >
                  转换为地址池
                </button>
              </div>
            </Field>
            {translationMode === 'interface' ? (
              <Field label="转换接口" required hint="转换到该接口的地址。">
                <DatalistInput
                  options={snapshot.interfaces}
                  value={interfaceAddress}
                  onChange={(event) => setInterfaceAddress(event.target.value)}
                  placeholder="例如 ethernet1/2"
                  disabled={saving}
                  spellCheck={false}
                />
              </Field>
            ) : (
              <Field label="转换后地址" required hint="输入 IP 地址或范围后按 Enter，支持多个地址。">
                <MultiSelect
                  value={translatedAddresses}
                  onChange={setTranslatedAddresses}
                  options={[]}
                  allowCustom
                  exclusiveAny={false}
                  placeholder="输入 IP 或范围后回车..."
                  disabled={saving}
                  emptyText="输入后按 Enter 添加"
                />
              </Field>
            )}
          </>
        ) : null}

        {translationType === 'dynamic-ip' ? (
          <Field label="转换后地址" required hint="输入 IP 地址或范围后按 Enter，支持多个地址。">
            <MultiSelect
              value={translatedAddresses}
              onChange={setTranslatedAddresses}
              options={[]}
              allowCustom
              exclusiveAny={false}
              placeholder="输入 IP 或范围后回车..."
              disabled={saving}
              emptyText="输入后按 Enter 添加"
            />
          </Field>
        ) : null}

        {translationType === 'static-ip' ? (
          <>
            <Field label="转换后地址" required hint="静态源地址转换的目标 IP。">
              <TextInput
                value={translatedAddresses[0] ?? ''}
                onChange={(event) =>
                  setTranslatedAddresses(event.target.value ? [event.target.value] : [])
                }
                placeholder="例如 203.0.113.10"
                disabled={saving}
                spellCheck={false}
              />
            </Field>
            <Checkbox
              checked={biDirectional}
              onChange={(event) => setBiDirectional(event.target.checked)}
              label="双向转换（bi-directional）"
              disabled={saving}
            />
          </>
        ) : null}

        <div className="form-section-title">目的地址转换</div>
        <div className="form-grid-2">
          <Field label="转换后目的地址" hint="可选，例如将公网地址转换为内网服务器地址。">
            <TextInput
              value={destAddress}
              onChange={(event) => setDestAddress(event.target.value)}
              placeholder="例如 10.0.0.100"
              disabled={saving}
              spellCheck={false}
            />
          </Field>
          <Field label="转换后端口" hint="可选，1-65535，仅填写数字。">
            <TextInput
              value={destPort}
              onChange={(event) => setDestPort(event.target.value.replace(/[^\d]/g, ''))}
              placeholder="例如 8080"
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

        <Checkbox
          checked={!disabled}
          onChange={(event) => setDisabled(!event.target.checked)}
          label="启用此策略"
          disabled={saving}
        />
      </form>
    </Drawer>
  )
}
