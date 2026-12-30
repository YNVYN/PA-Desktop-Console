import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { DeviceSystemSettings, DeviceSystemSettingsPatch } from '@shared/types'
import {
  CheckCircle2,
  ChevronDown,
  Circle,
  Loader2,
  RotateCcw,
  Save,
  XCircle
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Button,
  Field,
  Notice,
  PageHeader,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import { resolveSchemaPath } from '../lib/configSchema'
import {
  getContentUpdateRunSnapshot,
  subscribeContentUpdateRun
} from '../lib/contentUpdateRun'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { loadSetupSchemaRoot } from './DeviceSetupData'
import { ManagementInterfaceFields } from './DeviceSetupInterfaceEditor'
import {
  validateManagementInterface,
  useManagementInterfaceEditor
} from './deviceSetupInterface'
import { QuickActionsContentUpdate } from './QuickActionsContentUpdate'
import { QuickActionsSchedules } from './QuickActionsSchedules'
import './DeviceSetupPage.css'
import './QuickActionsPage.css'

type SystemSettingField =
  | 'timezone'
  | 'locale'
  | 'dnsPrimary'
  | 'dnsSecondary'
  | 'ntpPrimary'
  | 'ntpSecondary'

const SYSTEM_SETTING_FIELDS: SystemSettingField[] = [
  'timezone',
  'locale',
  'dnsPrimary',
  'dnsSecondary',
  'ntpPrimary',
  'ntpSecondary'
]

const FALLBACK_TIMEZONES = [
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'US/Pacific',
  'US/Eastern',
  'Europe/London',
  'UTC'
]

const LOCALE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'zh_CN', label: '简体中文' },
  { value: 'zh_TW', label: '繁體中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' }
]

function groupTimezones(values: string[]): Array<[string, string[]]> {
  const groups = new Map<string, string[]>()
  for (const value of [...new Set(values)].sort((left, right) => left.localeCompare(right))) {
    const region = value.includes('/') ? value.slice(0, value.indexOf('/')) : 'Other'
    const list = groups.get(region) ?? []
    list.push(value)
    groups.set(region, list)
  }
  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))
}

function systemPatchFor(
  current: DeviceSystemSettings,
  baseline: DeviceSystemSettings
): DeviceSystemSettingsPatch {
  const patch: DeviceSystemSettingsPatch = {}
  for (const field of SYSTEM_SETTING_FIELDS) {
    if (current[field] !== baseline[field]) patch[field] = current[field]
  }
  return patch
}

export function QuickActionsPage(): JSX.Element {
  const {
    language,
    offline,
    session,
    notify,
    confirm
  } = useApp()
  const isEnglish = language === 'en'
  const contentRun = useSyncExternalStore(
    subscribeContentUpdateRun,
    getContentUpdateRunSnapshot,
    getContentUpdateRunSnapshot
  )
  const contentRunActiveStep = contentRun.steps.find((step) => step.id === contentRun.activeStepId)
  const contentRunDoneCount = contentRun.steps.filter((step) => step.status === 'done').length
  const contentRunPercent = contentRun.steps.length
    ? Math.round((contentRunDoneCount / contentRun.steps.length) * 100)
    : 0
  const contentRunTone = contentRun.running
    ? 'running'
    : contentRun.error
      ? 'error'
      : contentRun.completed
        ? 'done'
        : 'idle'
  const contentRunTitle = contentRun.running
    ? contentRunActiveStep
      ? isEnglish
        ? contentRunActiveStep.en
        : contentRunActiveStep.zh
      : isEnglish
        ? 'Preparing content update'
        : '正在准备内容库更新'
    : contentRun.error
      ? isEnglish
        ? 'Content library update stopped'
        : '内容库更新已停止'
      : contentRun.completed
        ? isEnglish
          ? 'Content library update completed'
          : '内容库更新完成'
        : isEnglish
          ? 'Content library update'
          : '内容库更新'
  const contentRunDetail = contentRun.running
    ? contentRunActiveStep?.detail ?? ''
    : contentRun.error
      ? contentRun.error
      : contentRun.completed
        ? isEnglish
          ? 'Current versions are refreshed.'
          : '当前版本已刷新。'
        : ''
  const iface = useManagementInterfaceEditor(isEnglish)
  const managementErrors = validateManagementInterface(iface.values, isEnglish)
  const managementInvalid = Boolean(
    managementErrors.ipAddress ||
      managementErrors.netmask ||
      managementErrors.defaultGateway ||
      managementErrors.ipv6Address ||
      managementErrors.ipv6DefaultGateway
  )
  const [savingInterface, setSavingInterface] = useState(false)
  const [interfaceSaveError, setInterfaceSaveError] = useState('')

  const [systemSettings, setSystemSettings] = useState<DeviceSystemSettings | null>(null)
  const [systemBaseline, setSystemBaseline] = useState<DeviceSystemSettings | null>(null)
  const [systemLoading, setSystemLoading] = useState(true)
  const [systemError, setSystemError] = useState('')
  const [systemSaving, setSystemSaving] = useState(false)
  const [systemSaveError, setSystemSaveError] = useState('')
  const [timezoneOptions, setTimezoneOptions] = useState<string[]>(FALLBACK_TIMEZONES)

  const loadSystemSettings = useCallback(async (): Promise<void> => {
    setSystemLoading(true)
    setSystemError('')
    try {
      const settings = await unwrap(window.pa.getDeviceSettings())
      setSystemSettings(settings)
      setSystemBaseline(settings)
    } catch (error) {
      setSystemError(messageOf(error))
    } finally {
      setSystemLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSystemSettings()
  }, [loadSystemSettings])

  useEffect(() => {
    let active = true
    const loadTimezones = async (): Promise<void> => {
      try {
        const schema = await loadSetupSchemaRoot()
        const path = 'devices.entry.deviceconfig.system.timezone'
        const steps = schemaPathToSteps(path, (session.vsys ?? '').trim() || 'vsys1')
        const node = steps ? resolveSchemaPath(schema, steps) : null
        const attr = node?.['@attr']
        const values = Array.isArray(attr?.enum)
          ? attr.enum
              .map((item) => item.value)
              .filter((value): value is string => typeof value === 'string')
          : []
        if (active && values.length > 0) setTimezoneOptions(values)
      } catch {
        // Keep the common timezone list when the local schema cannot be read.
      }
    }
    void loadTimezones()
    return () => {
      active = false
    }
  }, [session.vsys])

  const timezoneValues = useMemo(() => {
    const values = new Set(timezoneOptions)
    if (systemSettings?.timezone) values.add(systemSettings.timezone)
    return [...values].sort((left, right) => left.localeCompare(right))
  }, [systemSettings?.timezone, timezoneOptions])
  const timezoneGroups = useMemo(() => groupTimezones(timezoneValues), [timezoneValues])

  const systemPatch = useMemo(
    () =>
      systemSettings && systemBaseline
        ? systemPatchFor(systemSettings, systemBaseline)
        : {},
    [systemBaseline, systemSettings]
  )
  const systemDirty = Object.keys(systemPatch).length > 0
  const systemInvalid = !systemSettings?.timezone.trim()

  const updateSystem = (patch: Partial<DeviceSystemSettings>): void => {
    setSystemSettings((current) => (current ? { ...current, ...patch } : current))
    setSystemSaveError('')
  }

  const resetSystem = (): void => {
    if (systemBaseline) setSystemSettings(systemBaseline)
    setSystemSaveError('')
  }

  const saveInterface = async (): Promise<void> => {
    if (
      savingInterface ||
      iface.loading ||
      iface.offline ||
      !iface.dirty ||
      managementInvalid ||
      Boolean(iface.error)
    ) {
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Save Management Interface IP' : '保存管理接口 IP',
      message: isEnglish
        ? 'Write the management interface IPv4/IPv6 changes to the candidate configuration?'
        : '将管理接口 IPv4/IPv6 修改写入候选配置？',
      details: isEnglish
        ? [
            'Only management interface IP settings are saved here; speed, MTU, services and permitted IPs remain unchanged.',
            'This writes the candidate configuration only and does not commit it.',
            'Committing management address changes can interrupt remote access.'
          ]
        : [
            '此处仅保存管理接口 IP 设置；速率、MTU、服务与允许的 IP 保持不变。',
            '只会写入候选配置，不会自动提交。',
            '提交管理地址修改后可能导致远程管理连接中断。'
          ],
      confirmLabel: isEnglish ? 'Save' : '保存',
      cancelLabel: isEnglish ? 'Cancel' : '取消',
      danger: true
    })
    if (!ok) return
    setSavingInterface(true)
    setInterfaceSaveError('')
    const result = await iface.save()
    setSavingInterface(false)
    if (result.status === 'error') {
      const message = result.message ?? (isEnglish ? 'Save failed.' : '保存失败。')
      setInterfaceSaveError(message)
      notify((isEnglish ? 'Save failed: ' : '保存失败：') + message, 'error')
      return
    }
    if (result.status === 'saved') {
      notify(
        isEnglish
          ? 'Management interface IP changes written to the candidate configuration (not committed).'
          : '管理接口 IP 修改已写入候选配置（尚未提交）。',
        'success'
      )
      notify(
        isEnglish
          ? 'Commit the configuration to apply the interface changes.'
          : '请提交配置使接口修改生效。',
        'info'
      )
    }
  }

  const saveSystemSettings = async (): Promise<void> => {
    if (
      systemSaving ||
      systemLoading ||
      offline ||
      !systemDirty ||
      systemInvalid ||
      !systemSettings
    ) {
      return
    }
    setSystemSaving(true)
    setSystemSaveError('')
    try {
      const updated = await unwrap(window.pa.updateDeviceSettings(systemPatch))
      setSystemSettings(updated)
      setSystemBaseline(updated)
      notify(
        isEnglish
          ? 'System settings written to the candidate configuration (not committed).'
          : '系统设置已写入候选配置（尚未提交）。',
        'success'
      )
      notify(
        isEnglish
          ? 'Commit the configuration to apply the new system settings.'
          : '请提交配置使新的系统设置生效。',
        'info'
      )
    } catch (error) {
      setSystemSaveError(messageOf(error))
    } finally {
      setSystemSaving(false)
    }
  }

  return (
    <div className="page quick-actions-page">
      <PageHeader
        eyebrow={isEnglish ? 'Tools' : '工具'}
        title={isEnglish ? 'Quick Actions' : '快捷操作'}
        description={
          isEnglish
            ? 'Configure management interface addressing, system locale and resolvers, update schedules, and content library updates in one place.'
            : '集中配置管理接口 IP、系统区域与 DNS/NTP、全部更新计划，并更新内容库。'
        }
      />

      {contentRun.steps.length > 0 ? (
        <div
          className={`qa-run-banner qa-run-banner-${contentRunTone}`}
          role="status"
          aria-live="polite"
        >
          <span className="qa-run-banner-icon" aria-hidden="true">
            {contentRun.running ? (
              <Loader2 size={18} className="spin" />
            ) : contentRun.error ? (
              <XCircle size={18} />
            ) : contentRun.completed ? (
              <CheckCircle2 size={18} />
            ) : (
              <Circle size={18} />
            )}
          </span>
          <div className="qa-run-banner-main">
            <span className="qa-run-banner-eyebrow">
              {isEnglish ? 'Content update' : '内容库更新'}
            </span>
            <strong>{contentRunTitle}</strong>
            {contentRunDetail ? (
              <span className="qa-run-banner-detail" title={contentRunDetail}>
                {contentRunDetail}
              </span>
            ) : null}
          </div>
          <div className="qa-run-banner-meter" aria-hidden="true">
            <span style={{ width: `${contentRunPercent}%` }} />
          </div>
          <span className="qa-run-banner-count">
            {isEnglish
              ? `${contentRunDoneCount} / ${contentRun.steps.length}`
              : `${contentRunDoneCount} / ${contentRun.steps.length} 步`}
          </span>
          <button
            type="button"
            className="qa-run-banner-link"
            onClick={() => {
              document.querySelector('.qa-content-card')?.scrollIntoView({
                behavior: 'smooth',
                block: 'start'
              })
            }}
          >
            {isEnglish ? 'Details' : '查看详情'}
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: configuration changes and content updates are unavailable until the device reconnects.'
            : '当前离线：设备重连后才能保存配置或更新内容库。'}
        </Notice>
      ) : null}
      <Notice tone="info">
        {isEnglish
          ? 'Configuration changes here are written to the candidate configuration and take effect only after you commit. Installing content updates may automatically commit pending candidate changes.'
          : '此处的配置修改会写入候选配置，提交后生效。安装内容库更新可能会自动提交候选配置中尚未提交的更改。'}
      </Notice>

      <div className="qa-settings-grid">
        <section className="card qa-card qa-management-card">
          <div className="card-heading">
            <div>
              <h3>{isEnglish ? 'Management Interface IP' : '管理接口 IP'}</h3>
              <p>
                {isEnglish
                  ? 'Management interface IPv4/IPv6 addressing. Speed, MTU, services and permitted IPs remain in Setup > Interfaces.'
                  : '管理接口的 IPv4/IPv6 地址设置；速率、MTU、服务与允许的 IP 仍在“设置 > 接口”中编辑。'}
              </p>
            </div>
          </div>

          {iface.error ? (
            <Notice tone="danger">
              {isEnglish ? 'Failed to load the management interface: ' : '读取管理接口失败：'}
              {iface.error}
              <Button variant="secondary" size="sm" onClick={iface.reload}>
                {isEnglish ? 'Retry' : '重试'}
              </Button>
            </Notice>
          ) : null}
          {interfaceSaveError ? <Notice tone="danger">{interfaceSaveError}</Notice> : null}
          {offline ? (
            <Notice tone="warning">
              {isEnglish
                ? 'The device is offline; interface editing is disabled.'
                : '设备未连接，管理接口编辑已禁用。'}
            </Notice>
          ) : null}

          {iface.loading ? (
            <SkeletonRows rows={4} />
          ) : (
            <ManagementInterfaceFields
              editor={iface}
              isEnglish={isEnglish}
              disabled={offline || savingInterface || Boolean(iface.error)}
              errors={managementErrors}
              sections={['ipv4', 'ipv6']}
            />
          )}

          <div className="qa-card-footer">
            <span className="qa-save-status">
              {savingInterface
                ? isEnglish
                  ? 'Saving…'
                  : '正在保存…'
                : iface.dirty
                  ? isEnglish
                    ? 'Unsaved interface changes'
                    : '有未保存的接口修改'
                  : ''}
            </span>
            <Button
              variant="ghost"
              icon={<RotateCcw size={14} />}
              onClick={iface.reset}
              disabled={!iface.dirty || savingInterface}
            >
              {isEnglish ? 'Reset' : '重置'}
            </Button>
            <Button
              variant="primary"
              icon={<Save size={15} />}
              loading={savingInterface}
              disabled={
                !iface.dirty ||
                iface.loading ||
                offline ||
                savingInterface ||
                managementInvalid ||
                Boolean(iface.error)
              }
              onClick={() => void saveInterface()}
            >
              {isEnglish ? 'Save Management IP' : '保存管理接口 IP'}
            </Button>
          </div>
        </section>

        <section className="card qa-card qa-system-card">
          <div className="card-heading">
            <div>
              <h3>{isEnglish ? 'System Settings' : '系统设置'}</h3>
              <p>
                {isEnglish
                  ? 'Timezone, default locale, and primary/secondary DNS and NTP servers.'
                  : '时区、系统默认区域设置，以及主备 DNS 和主备 NTP 服务器。'}
              </p>
            </div>
          </div>

          {systemError ? (
            <Notice tone="danger">
              {isEnglish ? 'Failed to load system settings: ' : '读取系统设置失败：'}
              {systemError}
              <Button variant="secondary" size="sm" onClick={() => void loadSystemSettings()}>
                {isEnglish ? 'Retry' : '重试'}
              </Button>
            </Notice>
          ) : null}
          {systemSaveError ? <Notice tone="danger">{systemSaveError}</Notice> : null}

          {systemLoading ? (
            <SkeletonRows rows={5} />
          ) : systemSettings ? (
            <>
              <div className="qa-subsection">
                <h4 className="qa-subsection-title">{isEnglish ? 'Region and Time' : '区域与时间'}</h4>
                <div className="qa-form-grid">
                  <Field
                    label={isEnglish ? 'Timezone' : '时区'}
                    required
                    hint={
                      isEnglish
                        ? 'IANA timezone name returned by the device schema.'
                        : '使用设备架构中的 IANA 时区名称。'
                    }
                  >
                    <SelectInput
                      value={systemSettings.timezone}
                      disabled={systemSaving || offline || !systemSettings.timezone}
                      onChange={(event) => updateSystem({ timezone: event.target.value })}
                    >
                      {timezoneGroups.map(([region, values]) => (
                        <optgroup key={region} label={region}>
                          {values.map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Default Locale' : '系统默认区域设置'}
                    hint={
                      isEnglish
                        ? 'Locale used by the system, reports and WebUI.'
                        : '系统、报表与 WebUI 使用的默认区域设置。'
                    }
                  >
                    <SelectInput
                      value={systemSettings.locale}
                      disabled={systemSaving || offline}
                      onChange={(event) => updateSystem({ locale: event.target.value })}
                    >
                      {LOCALE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </SelectInput>
                  </Field>
                </div>
              </div>

              <div className="qa-subsection">
                <h4 className="qa-subsection-title">{isEnglish ? 'DNS Servers' : 'DNS 服务器'}</h4>
                <div className="qa-form-grid">
                  <Field
                    label={isEnglish ? 'Primary DNS' : '首选 DNS'}
                    hint={isEnglish ? 'IPv4 or IPv6 address. Leave blank to clear.' : 'IPv4 或 IPv6 地址；留空表示清除。'}
                  >
                    <TextInput
                      value={systemSettings.dnsPrimary}
                      disabled={systemSaving || offline}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateSystem({ dnsPrimary: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Secondary DNS' : '备用 DNS'}
                    hint={isEnglish ? 'Optional secondary server.' : '可选的备用服务器。'}
                  >
                    <TextInput
                      value={systemSettings.dnsSecondary}
                      disabled={systemSaving || offline}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateSystem({ dnsSecondary: event.target.value })}
                    />
                  </Field>
                </div>
              </div>

              <div className="qa-subsection">
                <h4 className="qa-subsection-title">{isEnglish ? 'NTP Servers' : 'NTP 服务器'}</h4>
                <div className="qa-form-grid">
                  <Field
                    label={isEnglish ? 'Primary NTP' : '首选 NTP'}
                    hint={isEnglish ? 'IP address or FQDN. Leave blank to clear.' : 'IP 地址或域名；留空表示清除。'}
                  >
                    <TextInput
                      value={systemSettings.ntpPrimary}
                      disabled={systemSaving || offline}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateSystem({ ntpPrimary: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Secondary NTP' : '备用 NTP'}
                    hint={isEnglish ? 'Optional secondary server.' : '可选的备用服务器。'}
                  >
                    <TextInput
                      value={systemSettings.ntpSecondary}
                      disabled={systemSaving || offline}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateSystem({ ntpSecondary: event.target.value })}
                    />
                  </Field>
                </div>
              </div>
            </>
          ) : null}

          <div className="qa-card-footer">
            <span className="qa-save-status">
              {systemSaving
                ? isEnglish
                  ? 'Saving…'
                  : '正在保存…'
                : systemDirty
                  ? isEnglish
                    ? 'Unsaved system settings'
                    : '有未保存的系统设置'
                  : ''}
            </span>
            <Button
              variant="ghost"
              icon={<RotateCcw size={14} />}
              onClick={resetSystem}
              disabled={!systemDirty || systemSaving}
            >
              {isEnglish ? 'Reset' : '重置'}
            </Button>
            <Button
              variant="primary"
              icon={<Save size={15} />}
              loading={systemSaving}
              disabled={
                systemLoading ||
                offline ||
                systemSaving ||
                !systemDirty ||
                systemInvalid ||
                !systemSettings
              }
              onClick={() => void saveSystemSettings()}
            >
              {isEnglish ? 'Save System Settings' : '保存系统设置'}
            </Button>
          </div>
        </section>
      </div>

      <QuickActionsSchedules />
      <QuickActionsContentUpdate />
    </div>
  )
}
