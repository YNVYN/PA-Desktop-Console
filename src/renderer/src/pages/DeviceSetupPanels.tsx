import type { JSX } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { History, Image as ImageIcon, Network, Power, RefreshCw, RotateCcw } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { escapeXmlText } from '../lib/configSchema'
import {
  Button,
  Checkbox,
  Drawer,
  Field,
  Modal,
  Notice,
  SkeletonRows,
  TextInput
} from '../components/ui'
import { enabledManagementServiceLabels, useManagementInterfaceEditor } from './deviceSetupInterface'
import { ManagementInterfaceFields, validateManagementInterfaceFields } from './DeviceSetupInterfaceEditor'

/* -------------------------------------------------------------------------- */
/* Device certificate (read-only runtime status)                              */
/* -------------------------------------------------------------------------- */

interface DeviceCertificateStatus {
  validity: string
  notValidBefore: string
  notValidAfter: string
  message: string
  status: string
  timestamp: string
}

const EMPTY_CERTIFICATE_STATUS: DeviceCertificateStatus = {
  validity: '',
  notValidBefore: '',
  notValidAfter: '',
  message: '',
  status: '',
  timestamp: ''
}

export function DeviceCertificatePanel(): JSX.Element {
  const { offline, language } = useApp()
  const isEnglish = language === 'en'
  const [status, setStatus] = useState<DeviceCertificateStatus>(EMPTY_CERTIFICATE_STATUS)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refreshStatus = useCallback(async (): Promise<void> => {
    if (offline) {
      setError(isEnglish ? 'Device is offline.' : '设备未连接。')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await unwrap(
        window.pa.executeRawApi({
          action: 'op',
          command: '<show><device-certificate><status/></device-certificate></show>'
        })
      )
      const doc = new DOMParser().parseFromString(result.raw ?? '', 'application/xml')
      const root = doc.querySelector('device-certificate')
      const read = (tag: string): string => root?.querySelector(tag)?.textContent?.trim() ?? ''
      setStatus({
        validity: read('validity'),
        notValidBefore: read('not-valid-before'),
        notValidAfter: read('not-valid-after'),
        message: read('msg'),
        status: read('status'),
        timestamp: read('timestamp')
      })
    } catch (failure) {
      setStatus(EMPTY_CERTIFICATE_STATUS)
      setError(messageOf(failure))
    } finally {
      setLoading(false)
    }
  }, [isEnglish, offline])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const rows: Array<[string, string]> = [
    [isEnglish ? 'Current Device Certificate Status' : '当前设备证书状态', status.validity],
    [isEnglish ? 'Not Valid Before' : '生效时间', status.notValidBefore],
    [isEnglish ? 'Not Valid After' : '到期时间', status.notValidAfter],
    [isEnglish ? 'Last Fetched Message' : '最近获取消息', status.message],
    [isEnglish ? 'Last Fetched Status' : '最近获取状态', status.status],
    [isEnglish ? 'Last Fetched Timestamp' : '最近获取时间', status.timestamp]
  ]

  return (
    <div className="ds-certificate">
      <div className="ds-panel-head">
        <p className="ds-panel-note">
          {isEnglish
            ? 'Read-only device certificate status from the device. Certificate fetch and revoke are not available here.'
            : '设备证书状态只读展示；此处不执行证书获取或吊销。'}
        </p>
        <Button
          size="sm"
          variant="secondary"
          icon={<RefreshCw size={14} aria-hidden="true" />}
          loading={loading}
          disabled={loading || offline}
          onClick={() => void refreshStatus()}
        >
          {isEnglish ? 'Refresh' : '刷新'}
        </Button>
      </div>
      {error ? (
        <Notice tone="danger">{error}</Notice>
      ) : (
        <div className="ds-table-scroll">
          <table className="data-table ds-certificate-table">
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{value || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Interfaces                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Device > Setup > Interfaces. The WebUI lists the management interface and
 * opens a full editor when its name is clicked. The local schema only exposes
 * the management interface (Aux-1/Aux-2 nodes are not present), so the table
 * shows Management and edits `deviceconfig.system` directly here rather than
 * sending the user to Network > Interfaces.
 */
export function SetupInterfacesPanel({ refreshToken = 0 }: { refreshToken?: number }): JSX.Element {
  const { language, session, snapshot, confirm, notify } = useApp()
  const isEnglish = language === 'en'
  const iface = useManagementInterfaceEditor(isEnglish, refreshToken)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const errors = validateManagementInterfaceFields(iface, isEnglish)
  const errorMessages = Object.values(errors).filter((value): value is string => Boolean(value))
  const fallbackAddress = snapshot.info?.ipAddress || session.host
  const address = iface.values.ipAddress || fallbackAddress
  const serviceSummary = enabledManagementServiceLabels(iface.values, isEnglish)
    .join(isEnglish ? ', ' : '、')

  const openEditor = (): void => {
    setSaveError('')
    setEditing(true)
  }

  const closeEditor = async (): Promise<void> => {
    if (saving) return
    if (iface.dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'The management interface changes have not been saved and will be lost.'
          : '管理接口的修改尚未保存，关闭后将丢失。',
        confirmLabel: isEnglish ? 'Discard and close' : '放弃并关闭',
        danger: true
      })
      if (!ok) return
      iface.reset()
    }
    setSaveError('')
    setEditing(false)
  }

  const saveInterface = async (): Promise<void> => {
    if (saving) return
    if (iface.offline) {
      notify(isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。', 'error')
      return
    }
    if (!iface.dirty) {
      notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
      return
    }
    if (errorMessages.length > 0) {
      setSaveError(errorMessages.join('；'))
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Save management interface changes' : '保存管理接口修改',
      message: isEnglish
        ? 'Write the management interface changes to the candidate configuration?'
        : '确定将管理接口修改写入候选配置吗？',
      details: isEnglish
        ? [
            'Only the candidate configuration is written; it is not committed automatically.',
            'Changing the management address or services can interrupt remote access after commit.'
          ]
        : [
            '仅写入候选配置，不会自动提交。',
            '修改管理地址或服务后，提交配置可能导致远程访问中断。'
          ],
      confirmLabel: isEnglish ? 'Save' : '保存',
      danger: true
    })
    if (!ok) return
    setSaving(true)
    setSaveError('')
    const result = await iface.save()
    setSaving(false)
    if (result.status === 'error') {
      const message = result.message ?? (isEnglish ? 'Save failed.' : '保存失败。')
      setSaveError(message)
      notify((isEnglish ? 'Save failed: ' : '保存失败：') + message, 'error')
      return
    }
    if (result.status === 'saved') {
      notify(
        isEnglish
          ? 'Management interface changes written to the candidate configuration (not committed).'
          : '管理接口修改已写入候选配置（尚未提交）。',
        'success'
      )
      setEditing(false)
      return
    }
    notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
  }

  const statusText = saving
    ? (isEnglish ? 'Saving…' : '正在保存…')
    : iface.dirty
      ? (isEnglish ? 'Unsaved changes' : '有未保存的修改')
      : ''

  return (
    <div className="panel ds-interface-panel">
      <div className="ds-panel-head">
        <div>
          <h3 className="ds-panel-title">
            {isEnglish ? 'Interfaces' : '接口'}
          </h3>
          <p className="ds-panel-note">
            {isEnglish
              ? 'Click an interface name to edit its management address, IPv4/IPv6 settings and enabled services.'
              : '点击接口名称可编辑管理地址、IPv4/IPv6 设置和启用的服务。'}
          </p>
        </div>
      </div>
      {iface.offline ? (
        <Notice tone="warning">
          {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
        </Notice>
      ) : null}
      {iface.loading ? (
        <div className="ds-interface-loading">
          <SkeletonRows rows={2} />
        </div>
      ) : iface.error ? (
        <div className="ds-interface-loading">
          <Notice tone="danger">
            {isEnglish ? 'Failed to load the management interface: ' : '读取管理接口失败：'}
            {iface.error}
            <Button variant="secondary" size="sm" onClick={iface.reload}>
              {isEnglish ? 'Retry' : '重试'}
            </Button>
          </Notice>
        </div>
      ) : (
        <div className="ds-table-scroll">
          <table className="data-table ds-interface-table">
            <thead>
              <tr>
                <th>{isEnglish ? 'Interface Name' : '接口名称'}</th>
                <th>{isEnglish ? 'Enabled' : '启用'}</th>
                <th>{isEnglish ? 'Speed' : '速率'}</th>
                <th>{isEnglish ? 'IP Address' : 'IP 地址'}</th>
                <th>{isEnglish ? 'Services Enabled' : '启用的服务'}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <button type="button" className="ds-interface-link" onClick={openEditor}>
                    {isEnglish ? 'Management' : '管理接口'}
                  </button>
                </td>
                <td>
                  <Checkbox
                    checked
                    readOnly
                    disabled
                    aria-label={isEnglish ? 'Enabled' : '启用'}
                  />
                </td>
                <td>{iface.values.speedDuplex}</td>
                <td>{address || '—'}</td>
                <td>{serviceSummary || '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={editing}
        title={isEnglish ? 'Edit Management Interface' : '编辑管理接口'}
        description={isEnglish
          ? 'Configure the management interface of the device.'
          : '配置设备的管理接口。'}
        width={760}
        onClose={() => void closeEditor()}
        footer={(
          <div className="ds-edit-footer">
            <span className="ds-edit-footer-status">{statusText}</span>
            <Button
              variant="primary"
              disabled={!iface.dirty || saving || iface.offline || errorMessages.length > 0}
              onClick={() => void saveInterface()}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
            <Button variant="secondary" disabled={saving} onClick={() => void closeEditor()}>
              {isEnglish ? 'Close' : '关闭'}
            </Button>
          </div>
        )}
      >
        <div className="ds-edit-body">
          {iface.offline ? (
            <Notice tone="warning">
              {isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'}
            </Notice>
          ) : null}
          {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
          {errorMessages.length > 0 && !saveError ? (
            <Notice tone="danger">{errorMessages.join('；')}</Notice>
          ) : null}
          <Notice tone="info">
            {isEnglish
              ? 'Changes are written to the candidate configuration and take effect after commit. Unknown fields are preserved.'
              : '修改将写入候选配置，提交后生效。未显示的字段会保留。'}
          </Notice>
          {iface.loading ? (
            <SkeletonRows rows={8} />
          ) : iface.error ? (
            <Notice tone="danger">{iface.error}</Notice>
          ) : (
            <ManagementInterfaceFields
              editor={iface}
              isEnglish={isEnglish}
              disabled={saving}
              errors={errors}
            />
          )}
        </div>
      </Drawer>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Operations                                                                 */
/* -------------------------------------------------------------------------- */

export function SetupOperationsPanel(): JSX.Element {
  const { offline, language, navigate, confirm, notify, refresh, revertCandidateConfig } = useApp()
  const isEnglish = language === 'en'
  const [reverting, setReverting] = useState(false)
  const [revertingLastSaved, setRevertingLastSaved] = useState(false)
  const [deviceOperation, setDeviceOperation] = useState<'reboot' | 'shutdown' | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRows, setHistoryRows] = useState<Array<{ timestamp: string; from: string; to: string }>>([])
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState<'named-snapshot' | 'device-state' | null>(null)
  const [namedDialogOpen, setNamedDialogOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [namedMode, setNamedMode] = useState<'save' | 'load'>('save')
  const [namedConfigName, setNamedConfigName] = useState('')
  const [namedError, setNamedError] = useState('')
  const [savingNamed, setSavingNamed] = useState(false)

  const saveCandidate = async (): Promise<void> => {
    if (offline || saving) return
    const ok = await confirm({
      title: isEnglish ? 'Save Candidate Configuration' : '保存候选配置',
      message: isEnglish ? 'Save the candidate configuration to the device?' : '确定将候选配置保存到设备吗？',
      details: isEnglish
        ? ['This saves the candidate configuration; it does not commit or change the running configuration.']
        : ['此操作保存候选配置，不会提交或修改运行配置。'],
      confirmLabel: isEnglish ? 'Save' : '保存'
    })
    if (!ok) return
    setSaving(true)
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: '<save><config></config></save>' }))
      notify(isEnglish ? 'Candidate configuration saved.' : '候选配置已保存。', 'success')
    } catch (saveError) {
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const loadNamedConfiguration = async (): Promise<void> => {
    if (offline || savingNamed) return
    const name = namedConfigName.trim()
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setNamedError(isEnglish ? 'Use 1-63 letters, digits, dots, underscores, or hyphens.' : '请输入 1-63 位字母、数字、点、下划线或连字符。')
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Load Named Configuration' : '加载命名配置',
      message: isEnglish ? `Load configuration “${name}” into the candidate configuration?` : `确定将命名配置“${name}”加载到候选配置吗？`,
      details: isEnglish
        ? ['This replaces the current candidate configuration; the running configuration is not changed until commit.', 'Review the candidate and commit explicitly after loading.']
        : ['此操作会替换当前候选配置；提交前不会修改运行配置。', '加载后请检查候选配置，并显式提交。'],
      confirmLabel: isEnglish ? 'Load' : '加载',
      danger: true
    })
    if (!ok) return
    setSavingNamed(true)
    setNamedError('')
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: `<load><config><from>${escapeXmlText(name)}</from></config></load>` }))
      notify(isEnglish ? `Named configuration “${name}” loaded into the candidate configuration.` : `已将命名配置“${name}”加载到候选配置。`, 'success')
      setNamedDialogOpen(false)
      setNamedConfigName('')
      await refresh()
    } catch (loadError) {
      setNamedError(`${isEnglish ? 'Load failed: ' : '加载失败：'}${messageOf(loadError)}`)
    } finally {
      setSavingNamed(false)
    }
  }

  const saveNamedConfiguration = async (): Promise<void> => {
    if (offline || savingNamed) return
    const name = namedConfigName.trim()
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setNamedError(isEnglish ? 'Use 1-63 letters, digits, dots, underscores, or hyphens.' : '请输入 1-63 位字母、数字、点、下划线或连字符。')
      return
    }
    setSavingNamed(true)
    setNamedError('')
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: `<save><config><to>${escapeXmlText(name)}</to></config></save>` }))
      notify(isEnglish ? `Named configuration “${name}” saved.` : `已保存命名配置“${name}”。`, 'success')
      setNamedDialogOpen(false)
      setNamedConfigName('')
    } catch (saveError) {
      setNamedError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSavingNamed(false)
    }
  }

  const importFromFile = async (category: 'configuration' | 'device-state'): Promise<void> => {
    if (offline || importing) return
    const deviceState = category === 'device-state'
    const ok = await confirm({
      title: deviceState ? (isEnglish ? 'Import Device State' : '导入设备状态') : (isEnglish ? 'Import Named Configuration Snapshot' : '导入命名配置快照'),
      message: deviceState
        ? (isEnglish ? 'Import a device-state file into the device?' : '确定将设备状态文件导入设备吗？')
        : (isEnglish ? 'Import a configuration file into the candidate configuration?' : '确定将配置文件导入候选配置吗？'),
      details: deviceState
        ? (isEnglish ? ['Device-state import can replace state outside the configuration, including keys and certificates.', 'Review the device state and commit explicitly after import.'] : ['导入设备状态可能替换配置之外的设备状态（包括密钥和证书）。', '导入后请检查设备状态并显式提交。'])
        : (isEnglish ? ['The imported configuration replaces the current candidate configuration.', 'The running configuration is not changed until commit.', 'Review the candidate and commit explicitly after import.'] : ['导入的配置会替换当前候选配置。', '提交前不会修改运行配置。', '导入后请检查候选配置，并显式提交。']),
      confirmLabel: isEnglish ? 'Choose File' : '选择文件',
      danger: true
    })
    if (!ok) return
    setImporting(true)
    try {
      const result = await unwrap(window.pa.importFile({ category }))
      if (result.canceled) return
      notify(deviceState
        ? (isEnglish ? 'Device state imported.' : '设备状态已导入。')
        : (isEnglish ? 'Named configuration snapshot imported into the candidate configuration.' : '命名配置快照已导入候选配置。'), 'success')
      await refresh()
    } catch (importError) {
      notify(`${deviceState ? (isEnglish ? 'Device-state import failed: ' : '设备状态导入失败：') : (isEnglish ? 'Import failed: ' : '导入失败：')}${messageOf(importError)}`, 'error')
    } finally {
      setImporting(false)
    }
  }

  const exportFile = async (kind: 'named-snapshot' | 'device-state'): Promise<void> => {
    if (offline || exporting) return
    setExporting(kind)
    try {
      const category = kind === 'device-state' ? 'device-state' : 'configuration'
      const result = await unwrap(window.pa.exportFile({ category }))
      if (result.canceled) return
      notify(kind === 'device-state'
        ? (isEnglish ? 'Device state exported.' : '设备状态已导出。')
        : (isEnglish ? 'Named configuration snapshot exported.' : '命名配置快照已导出。'), 'success')
    } catch (exportError) {
      notify(`${kind === 'device-state' ? (isEnglish ? 'Device-state export failed: ' : '设备状态导出失败：') : (isEnglish ? 'Export failed: ' : '导出失败：')}${messageOf(exportError)}`, 'error')
    } finally {
      setExporting(null)
    }
  }

  const openDeviceHistory = async (): Promise<void> => {
    if (offline) return
    setHistoryOpen(true)
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command: '<show><upgrade-history/></show>' }))
      const doc = new DOMParser().parseFromString(result.raw ?? '', 'application/xml')
      const rows = [...doc.querySelectorAll('change')].map((node) => ({
        timestamp: node.getAttribute('time_stamp') ?? node.getAttribute('timestamp') ?? '',
        from: node.getAttribute('from') ?? '',
        to: node.getAttribute('to') ?? ''
      }))
      setHistoryRows(rows)
    } catch (historyFailure) {
      setHistoryRows([])
      setHistoryError(messageOf(historyFailure))
    } finally {
      setHistoryLoading(false)
    }
  }

  const runDeviceOperation = async (kind: 'reboot' | 'shutdown'): Promise<void> => {
    if (offline || deviceOperation) return
    const reboot = kind === 'reboot'
    const ok = await confirm({
      title: reboot ? (isEnglish ? 'Reboot Device' : '重启设备') : (isEnglish ? 'Shutdown Device' : '关闭设备'),
      message: reboot
        ? (isEnglish ? 'Reboot the firewall now?' : '确定立即重启防火墙吗？')
        : (isEnglish ? 'Shut down the firewall now?' : '确定立即关闭防火墙吗？'),
      details: reboot
        ? (isEnglish ? ['Active sessions and management access will be interrupted.', 'The device will restart after shutdown completes.'] : ['活动会话和管理访问将中断。', '关机完成后设备将重新启动。'])
        : (isEnglish ? ['All traffic and management access will stop until the device is powered on again.', 'This operation cannot be undone from the console.'] : ['所有流量和管理访问将停止，直到设备重新上电。', '此操作无法从控制台撤销。']),
      confirmLabel: reboot ? (isEnglish ? 'Reboot' : '重启') : (isEnglish ? 'Shutdown' : '关闭'),
      danger: true
    })
    if (!ok) return
    setDeviceOperation(kind)
    try {
      await unwrap(window.pa.executeRawApi({
        action: 'op',
        command: reboot ? '<request><restart><system/></restart></request>' : '<request><shutdown><system/></shutdown></request>'
      }))
      notify(reboot
        ? (isEnglish ? 'Reboot request accepted. The device is restarting.' : '重启请求已接受，设备正在重启。')
        : (isEnglish ? 'Shutdown request accepted. The device is shutting down.' : '关机请求已接受，设备正在关机。'), 'success')
    } catch (operationError) {
      notify(`${reboot ? (isEnglish ? 'Reboot failed: ' : '重启失败：') : (isEnglish ? 'Shutdown failed: ' : '关机失败：')}${messageOf(operationError)}`, 'error')
    } finally {
      setDeviceOperation(null)
    }
  }

  const revertToLastSaved = async (): Promise<void> => {
    if (offline || revertingLastSaved) return
    const ok = await confirm({
      title: isEnglish ? 'Revert to Last Saved Configuration' : '回退到最后保存的配置',
      message: isEnglish ? 'Load the last saved configuration into the candidate configuration?' : '确定将最后保存的配置加载到候选配置吗？',
      details: isEnglish
        ? ['Only the candidate configuration is loaded; the running configuration is not changed until commit.', 'Review the candidate and commit explicitly after reverting.']
        : ['仅加载候选配置；提交前不会修改运行配置。', '回退后请检查候选配置并显式提交。'],
      confirmLabel: isEnglish ? 'Revert' : '回退',
      danger: true
    })
    if (!ok) return
    setRevertingLastSaved(true)
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: '<load><config><last-saved/></config></load>' }))
      notify(isEnglish ? 'Candidate configuration loaded from the last saved configuration (not committed).' : '已从最后保存的配置加载候选配置（尚未提交）。', 'success')
    } catch (revertError) {
      notify(`${isEnglish ? 'Revert to last saved failed: ' : '回退到最后保存配置失败：'}${messageOf(revertError)}`, 'error')
    } finally {
      setRevertingLastSaved(false)
    }
  }

  const revertToRunning = async (): Promise<void> => {
    if (offline || reverting) return
    const ok = await confirm({
      title: isEnglish ? 'Revert to Running Configuration' : '回退到运行配置',
      message: isEnglish ? 'Discard candidate configuration changes and revert to the running configuration?' : '确定放弃候选配置更改并回退到运行配置吗？',
      details: isEnglish
        ? ['This operation cannot be undone from this page.', 'Only the candidate configuration is discarded; the running configuration is not changed.']
        : ['此操作无法在本页面撤销。', '只丢弃候选配置，不会修改运行配置。'],
      confirmLabel: isEnglish ? 'Revert' : '回退',
      danger: true
    })
    if (!ok) return
    setReverting(true)
    try {
      await revertCandidateConfig()
    } catch {
      // The app context reports the failure to the user.
    } finally {
      setReverting(false)
    }
  }

  const versionUnavailable = isEnglish
    ? 'Selecting configuration versions is not available in this console; use the original Web UI.'
    : '配置版本选择在当前控制台不可用，请使用原版 Web UI。'

  const namedTitle = namedMode === 'load'
    ? (isEnglish ? 'Load Named Configuration Snapshot' : '加载命名配置快照')
    : (isEnglish ? 'Save Named Configuration Snapshot' : '保存命名配置快照')

  return (
    <div className="ds-operations">
      <div className="ds-op-grid">
        <section className="panel ds-op-card">
          <header className="ds-op-card-head">
            <h3>{isEnglish ? 'Configuration Management' : '配置管理'}</h3>
            <p>
              {isEnglish
                ? 'Save, load, import, export, or revert configuration snapshots. Changes only affect the candidate configuration unless noted.'
                : '保存、加载、导入、导出或回退配置快照。除非另有说明，操作仅影响候选配置。'}
            </p>
          </header>
          <div className="ds-op-body">
            <div className="ds-op-group">
              <span className="ds-op-group-label">{isEnglish ? 'Revert' : '回退'}</span>
              <div className="ds-op-actions">
                <Button variant="ghost" size="sm" disabled={offline || revertingLastSaved} onClick={() => void revertToLastSaved()}>
                  {isEnglish ? 'Revert to last saved configuration' : '回退到最后保存的配置'}
                </Button>
                <Button variant="ghost" size="sm" disabled={offline || reverting} onClick={() => void revertToRunning()}>
                  {isEnglish ? 'Revert to running configuration' : '回退到运行配置'}
                </Button>
              </div>
            </div>
            <div className="ds-op-group">
              <span className="ds-op-group-label">{isEnglish ? 'Save' : '保存'}</span>
              <div className="ds-op-actions">
                <Button variant="ghost" size="sm" disabled={offline || savingNamed} onClick={() => { setNamedMode('save'); setNamedDialogOpen(true); setNamedError('') }}>
                  {isEnglish ? 'Save named configuration snapshot' : '保存命名配置快照'}
                </Button>
                <Button variant="ghost" size="sm" disabled={offline || saving} onClick={() => void saveCandidate()}>
                  {isEnglish ? 'Save candidate configuration' : '保存候选配置'}
                </Button>
              </div>
            </div>
            <div className="ds-op-group">
              <span className="ds-op-group-label">{isEnglish ? 'Load' : '加载'}</span>
              <div className="ds-op-actions">
                <Button variant="ghost" size="sm" disabled={offline || savingNamed} onClick={() => { setNamedMode('load'); setNamedDialogOpen(true); setNamedError('') }}>
                  {isEnglish ? 'Load named configuration snapshot' : '加载命名配置快照'}
                </Button>
                <Button variant="ghost" size="sm" disabled title={versionUnavailable}>
                  {isEnglish ? 'Load configuration version' : '加载配置版本'}
                </Button>
              </div>
            </div>
            <div className="ds-op-group">
              <span className="ds-op-group-label">{isEnglish ? 'Export' : '导出'}</span>
              <div className="ds-op-actions">
                <Button variant="ghost" size="sm" disabled={offline || exporting !== null} onClick={() => void exportFile('named-snapshot')}>
                  {isEnglish ? 'Export named configuration snapshot' : '导出命名配置快照'}
                </Button>
                <Button variant="ghost" size="sm" disabled title={versionUnavailable}>
                  {isEnglish ? 'Export configuration version' : '导出配置版本'}
                </Button>
                <Button variant="ghost" size="sm" disabled={offline || exporting !== null} onClick={() => void exportFile('device-state')}>
                  {isEnglish ? 'Export device state' : '导出设备状态'}
                </Button>
              </div>
            </div>
            <div className="ds-op-group">
              <span className="ds-op-group-label">{isEnglish ? 'Import' : '导入'}</span>
              <div className="ds-op-actions">
                <Button variant="ghost" size="sm" disabled={offline || importing} onClick={() => void importFromFile('configuration')}>
                  {isEnglish ? 'Import named configuration snapshot' : '导入命名配置快照'}
                </Button>
                <Button variant="ghost" size="sm" disabled={offline || importing} onClick={() => void importFromFile('device-state')}>
                  {isEnglish ? 'Import device state' : '导入设备状态'}
                </Button>
              </div>
            </div>
          </div>
        </section>
        <div className="ds-op-side">
          <section className="panel ds-op-card">
            <header className="ds-op-card-head">
              <h3>{isEnglish ? 'Device Operations' : '设备操作'}</h3>
            </header>
            <div className="ds-op-body ds-op-actions">
              <Button
                variant="ghost"
                size="sm"
                icon={<RotateCcw size={14} aria-hidden="true" />}
                disabled={offline || deviceOperation !== null}
                onClick={() => void runDeviceOperation('reboot')}
              >
                {isEnglish ? 'Reboot Device' : '重启设备'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Power size={14} aria-hidden="true" />}
                disabled={offline || deviceOperation !== null}
                onClick={() => void runDeviceOperation('shutdown')}
              >
                {isEnglish ? 'Shutdown Device' : '关闭设备'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<History size={14} aria-hidden="true" />}
                disabled={offline || historyLoading}
                onClick={() => void openDeviceHistory()}
              >
                {isEnglish ? 'Device History' : '设备历史'}
              </Button>
            </div>
          </section>
          <section className="panel ds-op-card">
            <header className="ds-op-card-head">
              <h3>{isEnglish ? 'Miscellaneous' : '其他'}</h3>
            </header>
            <div className="ds-op-body ds-op-actions">
              <Button
                variant="ghost"
                size="sm"
                icon={<ImageIcon size={14} aria-hidden="true" />}
                disabled
                title={isEnglish ? 'Custom Logos is available in the original Web UI.' : 'Custom Logos 请使用原版 Web UI。'}
              >
                Custom Logos
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon={<Network size={14} aria-hidden="true" />}
                onClick={() => navigate('webui:device/setup', { name: 'snmp-setup' })}
              >
                {isEnglish ? 'SNMP Setup' : 'SNMP 设置'}
              </Button>
            </div>
          </section>
        </div>
      </div>

      <Modal
        open={namedDialogOpen}
        title={namedTitle}
        width={480}
        onClose={() => {
          if (savingNamed) return
          setNamedDialogOpen(false)
          setNamedError('')
        }}
        footer={(
          <>
            <Button
              variant="primary"
              loading={savingNamed}
              disabled={savingNamed}
              onClick={() => void (namedMode === 'load' ? loadNamedConfiguration() : saveNamedConfiguration())}
            >
              {namedMode === 'load' ? (isEnglish ? 'Load' : '加载') : (isEnglish ? 'Save' : '保存')}
            </Button>
            <Button
              variant="secondary"
              disabled={savingNamed}
              onClick={() => {
                setNamedDialogOpen(false)
                setNamedError('')
              }}
            >
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
          </>
        )}
      >
        <div className="ds-form">
          <Field label={isEnglish ? 'Configuration Name' : '配置名称'} htmlFor="ds-named-config-name">
            <TextInput
              id="ds-named-config-name"
              value={namedConfigName}
              maxLength={63}
              spellCheck={false}
              autoComplete="off"
              placeholder={isEnglish ? 'for example before-upgrade' : '例如 before-upgrade'}
              onChange={(event) => setNamedConfigName(event.target.value)}
            />
          </Field>
          <p className="ds-form-note">
            {namedMode === 'load'
              ? (isEnglish
                  ? 'Loads the named configuration into the candidate configuration; the running configuration is not changed until commit.'
                  : '将命名配置加载到候选配置；提交前不修改运行配置。')
              : (isEnglish
                  ? 'Saves a named configuration snapshot. This does not change the candidate or running configuration.'
                  : '保存命名配置快照，不修改候选配置或运行配置。')}
          </p>
          {namedError ? <Notice tone="danger">{namedError}</Notice> : null}
        </div>
      </Modal>

      <Modal
        open={historyOpen}
        title={isEnglish ? 'Device History' : '设备历史'}
        width={640}
        onClose={() => setHistoryOpen(false)}
        footer={(
          <Button variant="primary" onClick={() => setHistoryOpen(false)}>
            {isEnglish ? 'Close' : '关闭'}
          </Button>
        )}
      >
        <div className="ds-history">
          {historyLoading ? <SkeletonRows rows={4} /> : null}
          {!historyLoading && historyError ? (
            <Notice tone="danger">
              {isEnglish ? 'Failed to load device history: ' : '读取设备历史失败：'}
              {historyError}
            </Notice>
          ) : null}
          {!historyLoading && !historyError && historyRows.length === 0 ? (
            <p className="ds-form-note">
              {isEnglish ? 'No upgrade history is available.' : '暂无升级历史。'}
            </p>
          ) : null}
          {!historyLoading && !historyError && historyRows.length > 0 ? (
            <div className="ds-table-scroll">
              <table className="data-table ds-history-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Timestamp' : '时间'}</th>
                    <th>{isEnglish ? 'From Version' : '原版本'}</th>
                    <th>{isEnglish ? 'To Version' : '目标版本'}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((row, index) => (
                    <tr key={`${row.timestamp}-${index}`}>
                      <td>{row.timestamp || '—'}</td>
                      <td>{row.from || '—'}</td>
                      <td>{row.to || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  )
}
