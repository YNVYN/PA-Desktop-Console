import type { FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'
import type { NatRule, NatTranslationType } from '@shared/types'
import { useApp } from '../../lib/app-context'
import { messageOf } from '../../lib/api'
import { COMMON_SERVICES, NAT_TRANSLATION_LABELS } from '../../lib/constants'
import { panosSupportsFeature } from '../../lib/panosVersion'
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
  const { snapshot, language, createRecord, updateRecord, notify } = useApp()
  const isEnglish = language === 'en'
  const persistentDippSupported = panosSupportsFeature(snapshot.info?.swVersion, 'nat.persistentDipp')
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
    (record?.sourceTranslation.type === 'dynamic-ip-and-port' ||
      record?.sourceTranslation.type === 'persistent-dynamic-ip-and-port') &&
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
  const [fallbackAddresses, setFallbackAddresses] = useState<string[]>(
    record?.sourceTranslation.fallbackTranslatedAddresses ?? []
  )
  const [fallbackInterface, setFallbackInterface] = useState(
    record?.sourceTranslation.fallbackInterfaceAddress ?? ''
  )
  const [natType, setNatType] = useState(record?.natType ?? 'ipv4')
  const [haBinding, setHaBinding] = useState(record?.haBinding ?? 'primary')
  const [groupTag, setGroupTag] = useState(record?.groupTag ?? '')
  const [destAddress, setDestAddress] = useState(record?.destinationTranslation.translatedAddress ?? '')
  const [destPort, setDestPort] = useState(record?.destinationTranslation.translatedPort ?? '')
  const [dnsRewrite, setDnsRewrite] = useState(record?.destinationTranslation.dnsRewrite ?? false)
  const [dnsDirection, setDnsDirection] = useState<'reverse' | 'forward'>(
    record?.destinationTranslation.dnsRewriteDirection === 'forward' ? 'forward' : 'reverse'
  )
  const [destMode, setDestMode] = useState<'none' | 'static' | 'dynamic'>(() => {
    const dynamic = record?.dynamicDestinationTranslation
    if (dynamic && (dynamic.translatedAddress || dynamic.translatedPort || dynamic.distribution)) {
      return 'dynamic'
    }
    const destination = record?.destinationTranslation
    if (destination?.translatedAddress || destination?.translatedPort || destination?.dnsRewrite) {
      return 'static'
    }
    return 'none'
  })
  const [dynamicDestAddress, setDynamicDestAddress] = useState(
    record?.dynamicDestinationTranslation?.translatedAddress ?? ''
  )
  const [dynamicDestPort, setDynamicDestPort] = useState(
    record?.dynamicDestinationTranslation?.translatedPort ?? ''
  )
  const [dynamicDistribution, setDynamicDistribution] = useState(
    record?.dynamicDestinationTranslation?.distribution ?? 'round-robin'
  )
  const [disabled, setDisabled] = useState(record?.disabled ?? false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const isDynamicPort =
    translationType === 'dynamic-ip-and-port' || translationType === 'persistent-dynamic-ip-and-port'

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

  const chooseNatType = (next: string): void => {
    setNatType(next)
    if (next === 'nptv6') {
      if (['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip'].includes(translationType)) {
        setTranslationType('none')
      }
      if (destMode === 'dynamic') setDestMode('none')
      setDnsRewrite(false)
    }
    if (next !== 'ipv4') {
      setDnsRewrite(false)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setError('')
    if (!name.trim()) {
      setError('请输入 NAT 策略名称')
      return
    }
    if (toZones.length === 0) {
      setError("目的区域不能为 any，请至少选择一个区域。")
      return
    }
    if (isDynamicPort && translationMode === 'interface' && !interfaceAddress.trim()) {
      setError('请选择或输入转换接口')
      return
    }
    if (
      (translationType === 'dynamic-ip' ||
        (isDynamicPort && translationMode === 'address')) &&
      translatedAddresses.length === 0
    ) {
      setError('请输入至少一个转换后地址')
      return
    }
    if (translationType === 'static-ip' && translatedAddresses.length !== 1) {
      setError('静态 IP 转换需要一个转换后地址')
      return
    }
    if (fallbackInterface.trim() && fallbackAddresses.length > 0) {
      setError('回退转换接口与回退转换后地址只能配置一种')
      return
    }
    if (translationType === 'none') {
      if (destMode === 'none') {
        setError('未配置源地址转换时，必须至少配置目的地址转换')
        return
      }
      if (destMode === 'static' && !destAddress.trim()) {
        setError('未配置源地址转换时，必须填写目的转换地址')
        return
      }
      if (destMode === 'dynamic' && !dynamicDestAddress.trim()) {
        setError('动态目的转换需要填写转换后目的地址')
        return
      }
    }
    if (destMode === 'dynamic' && natType !== 'ipv4') {
      setError('DNS Rewrite 与动态目的转换仅支持 IPv4 NAT')
      return
    }
    if (destMode === 'static' && dnsRewrite && natType !== 'ipv4') {
      setError('DNS Rewrite 仅支持 IPv4 NAT')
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
            isDynamicPort && translationMode === 'interface'
              ? interfaceAddress.trim()
              : undefined,
          translatedAddresses:
            translationType === 'none'
              ? []
              : translationType === 'static-ip'
                ? translatedAddresses.slice(0, 1)
                : isDynamicPort && translationMode === 'interface'
                  ? []
                  : translatedAddresses,
          fallbackTranslatedAddresses:
            translationType === 'dynamic-ip' && fallbackAddresses.length > 0
              ? fallbackAddresses
              : undefined,
          fallbackInterfaceAddress:
            translationType === 'dynamic-ip' && fallbackInterface.trim()
              ? fallbackInterface.trim()
              : undefined,
          biDirectional: translationType === 'static-ip' ? biDirectional : undefined
        },
        destinationTranslation: {
          translatedAddress:
            destMode === 'static' ? destAddress.trim() || undefined : undefined,
          translatedPort:
            destMode === 'static' && natType !== 'nptv6' ? destPort.trim() || undefined : undefined,
          dnsRewrite: destMode === 'static' && dnsRewrite && natType === 'ipv4',
          dnsRewriteDirection:
            destMode === 'static' && dnsRewrite && natType === 'ipv4' ? dnsDirection : undefined
        },
        dynamicDestinationTranslation:
          destMode === 'dynamic'
            ? {
                translatedAddress: dynamicDestAddress.trim() || undefined,
                translatedPort: natType !== 'nptv6' ? dynamicDestPort.trim() || undefined : undefined,
                distribution: dynamicDistribution
              }
            : undefined,
        natType,
        haBinding,
        groupTag: groupTag.trim(),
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
      description="支持源地址转换与目的端口转换。"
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
            尚未配置安全区域；请先在防火墙上添加区域。</Notice>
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

        <div className="form-grid-2">
          <Field label="NAT 类型" hint="NPTv6 不支持动态源地址转换与动态目的转换。">
            <SelectInput
              value={natType}
              onChange={(event) => chooseNatType(event.target.value)}
              disabled={saving}
            >
              <option value="ipv4">IPv4 (ipv4)</option>
              <option value="nat64">NAT64 (nat64)</option>
              <option value="nptv6">NPTv6 (nptv6)</option>
            </SelectInput>
          </Field>
          <Field label="HA 活动-活动绑定" hint="仅在 HA Active-Active 时生效，默认 primary。">
            <SelectInput
              value={haBinding}
              onChange={(event) => setHaBinding(event.target.value)}
              disabled={saving}
            >
              <option value="primary">Active-Primary (primary)</option>
              <option value="both">Both (both)</option>
              <option value="0">Device 0 (0)</option>
              <option value="1">Device 1 (1)</option>
            </SelectInput>
          </Field>
        </div>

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
          <Field label="出接口" hint="路由查询后的出接口，例如 ethernet1/2。">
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
            {(Object.keys(NAT_TRANSLATION_LABELS) as NatTranslationType[])
              .filter(
                (key) =>
                  (persistentDippSupported || key !== 'persistent-dynamic-ip-and-port' || translationType === 'persistent-dynamic-ip-and-port') &&
                  (natType !== 'nptv6' ||
                    !['dynamic-ip-and-port', 'persistent-dynamic-ip-and-port', 'dynamic-ip'].includes(key))
              )
              .map((key) => (
                <option key={key} value={key}>
                  {NAT_TRANSLATION_LABELS[key]}
                </option>
              ))}
          </SelectInput>
        </Field>
        {translationType === 'persistent-dynamic-ip-and-port' && !persistentDippSupported ? (
          <Notice tone="info">
            {isEnglish
              ? 'This rule uses Persistent Dynamic IP and Port, which requires PAN-OS 11.1.1 or later. The existing value is preserved and is not editable on this release.'
              : '该规则使用持久动态 IP 和端口，需要 PAN-OS 11.1.1 或更高版本；当前版本会保留已有值但不可修改。'}
          </Notice>
        ) : null}

        {isDynamicPort ? (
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
              <Field label="转换后地址" required hint="输入 IP 或范围后按 Enter，可添加多个。">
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
          <>
            <Field label="转换后地址" required hint="输入 IP 或范围后按 Enter，可添加多个。">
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
            <Field label="回退转换接口" hint="可选；回退到该接口地址，与回退转换后地址二选一。">
              <DatalistInput
                options={snapshot.interfaces}
                value={fallbackInterface}
                onChange={(event) => setFallbackInterface(event.target.value)}
                placeholder="例如 ethernet1/2"
                disabled={saving}
                spellCheck={false}
              />
            </Field>
            <Field label="回退转换后地址" hint="可选；回退到地址池，输入 IP 或范围后按 Enter。">
              <MultiSelect
                value={fallbackAddresses}
                onChange={setFallbackAddresses}
                options={[]}
                allowCustom
                exclusiveAny={false}
                placeholder="输入 IP 或范围后回车..."
                disabled={saving}
                emptyText="输入后按 Enter 添加"
              />
            </Field>
          </>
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
        <Field label="目的转换模式" hint="静态目的转换与动态目的转换互斥。">
          <SelectInput
            value={destMode}
            onChange={(event) => setDestMode(event.target.value as 'none' | 'static' | 'dynamic')}
            disabled={saving}
          >
            <option value="none">不转换目的地址</option>
            <option value="static">静态地址/端口转换</option>
            <option value="dynamic" disabled={natType !== 'ipv4'}>动态目的转换</option>
          </SelectInput>
        </Field>
        {destMode === 'static' ? (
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
            <Field label="转换后端口" hint={natType === 'nptv6' ? 'NPTv6 不支持目的端口转换。' : '可选，1-65535，仅填写数字。'}>
              <TextInput
                value={destPort}
                onChange={(event) => setDestPort(event.target.value.replace(/[^\d]/g, ''))}
                placeholder="例如 8080"
                disabled={saving || natType === 'nptv6'}
              />
            </Field>
            <Field label="DNS Rewrite" hint="仅 IPv4 NAT 可用；可指定反向或正向重写。">
              <div className="checkbox-stack">
                <Checkbox
                  checked={dnsRewrite}
                  onChange={(event) => setDnsRewrite(event.target.checked)}
                  label="启用 DNS Rewrite"
                  disabled={saving || natType !== 'ipv4'}
                />
                {dnsRewrite ? (
                  <SelectInput
                    value={dnsDirection}
                    onChange={(event) => setDnsDirection(event.target.value === 'forward' ? 'forward' : 'reverse')}
                    disabled={saving || natType !== 'ipv4'}
                  >
                    <option value="reverse">reverse</option>
                    <option value="forward">forward</option>
                  </SelectInput>
                ) : null}
              </div>
            </Field>
          </div>
        ) : null}
        {destMode === 'dynamic' ? (
          <div className="form-grid-2">
            <Field label="动态目的地址" hint="可选；动态目的转换的目标地址。">
              <TextInput
                value={dynamicDestAddress}
                onChange={(event) => setDynamicDestAddress(event.target.value)}
                placeholder="例如 10.0.0.100"
                disabled={saving}
                spellCheck={false}
              />
            </Field>
            <Field label="动态目的端口" hint="可选，1-65535，仅填写数字。">
              <TextInput
                value={dynamicDestPort}
                onChange={(event) => setDynamicDestPort(event.target.value.replace(/[^\d]/g, ''))}
                placeholder="例如 8080"
                disabled={saving}
              />
            </Field>
            <Field label="会话分发方式">
              <SelectInput
                value={dynamicDistribution}
                onChange={(event) => setDynamicDistribution(event.target.value)}
                disabled={saving}
              >
                <option value="round-robin">round-robin</option>
                <option value="source-ip-hash">source-ip-hash</option>
                <option value="ip-modulo">ip-modulo</option>
                <option value="ip-hash">ip-hash</option>
                <option value="least-sessions">least-sessions</option>
              </SelectInput>
            </Field>
          </div>
        ) : null}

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
