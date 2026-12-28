import type { JSX } from 'react'
import { useState } from 'react'
import { ArrowRight, Download, History, Image, Network, Power, RotateCcw, Save, Upload } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { downloadTextFile } from '../lib/format'
import { escapeXmlText } from '../lib/configSchema'
import { CwDialog, CwFormRow } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceSetupTabs.css'

export function ClassicDeviceOperationsPage(): JSX.Element {
  const { offline, language, snapshot, pendingEdits, navigate, confirm, notify, refresh, revertCandidateConfig } = useApp()
  const isEnglish = language === 'en'
  const [reverting, setReverting] = useState(false)
  const [revertingLastSaved, setRevertingLastSaved] = useState(false)
  const [deviceOperation, setDeviceOperation] = useState<'reboot' | 'shutdown' | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRows, setHistoryRows] = useState<Array<{ timestamp: string; from: string; to: string }>>([])
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState<'candidate' | 'running' | null>(null)
  const [namedDialogOpen, setNamedDialogOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [namedMode, setNamedMode] = useState<'save' | 'load'>('save')
  const [namedConfigName, setNamedConfigName] = useState('')
  const [namedError, setNamedError] = useState('')
  const [savingNamed, setSavingNamed] = useState(false)
  const info = snapshot.info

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

  const importConfiguration = async (): Promise<void> => {
    if (offline || importing) return
    const ok = await confirm({
      title: isEnglish ? 'Import Configuration' : '导入配置',
      message: isEnglish ? 'Import a configuration file into the candidate configuration?' : '确定将配置文件导入到候选配置吗？',
      details: isEnglish
        ? ['The imported configuration replaces the current candidate configuration.', 'The running configuration is not changed until commit.', 'Review the candidate and commit explicitly after import.']
        : ['导入的配置会替换当前候选配置。', '提交前不会修改运行配置。', '导入后请检查候选配置，并显式提交。'],
      confirmLabel: isEnglish ? 'Choose File' : '选择文件',
      danger: true
    })
    if (!ok) return
    setImporting(true)
    try {
      const result = await unwrap(window.pa.importFile({ category: 'configuration' }))
      if (result.canceled) return
      notify(isEnglish ? 'Configuration file imported into the candidate configuration.' : '配置文件已导入候选配置。', 'success')
      await refresh()
    } catch (importError) {
      notify(`${isEnglish ? 'Import failed: ' : '导入失败：'}${messageOf(importError)}`, 'error')
    } finally {
      setImporting(false)
    }
  }

  const exportConfig = async (running: boolean): Promise<void> => {
    if (offline || exporting) return
    const mode = running ? 'running' : 'candidate'
    setExporting(mode)
    try {
      const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config', running }))
      const configMatch = result.raw.match(/<config(?:\s[^>]*)?>[\s\S]*<\/config>/)
      downloadTextFile(`pa-${mode}-config.xml`, configMatch ? configMatch[0] : result.raw, 'application/xml')
      notify(isEnglish ? `${running ? 'Running' : 'Candidate'} configuration exported.` : `已导出${running ? '运行' : '候选'}配置。`, 'success')
    } catch (exportError) {
      notify(`${isEnglish ? 'Export failed: ' : '导出失败：'}${messageOf(exportError)}`, 'error')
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

  return (
    <div className="cwui-device-operations">
      <div className="cwui-setup-opcards">
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Configuration Management' : '配置管理'}</legend>
          <div className="cwui-operations-actions">
            <button type="button" className="cwui-btn cwui-btn-primary" onClick={() => navigate('commit')}>
              <ArrowRight size={14} />
              {isEnglish ? 'Open Commit Page' : '打开提交页面'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void saveCandidate()} disabled={offline || saving}>
              <Save size={14} />
              {isEnglish ? 'Save Candidate Configuration' : '保存候选配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => { setNamedMode('save'); setNamedDialogOpen(true); setNamedError('') }} disabled={offline}>
              <Save size={14} />
              {isEnglish ? 'Save Named Configuration' : '保存命名配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => { setNamedMode('load'); setNamedDialogOpen(true); setNamedError('') }} disabled={offline}>
              <Download size={14} />
              {isEnglish ? 'Load Named Configuration' : '加载命名配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void importConfiguration()} disabled={offline || importing}>
              <Upload size={14} />
              {isEnglish ? 'Import Configuration' : '导入配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void revertToLastSaved()} disabled={offline || revertingLastSaved}>
              <RotateCcw size={14} />
              {isEnglish ? 'Revert to Last Saved Configuration' : '回退到最后保存的配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void revertToRunning()} disabled={offline || reverting}>
              <RotateCcw size={14} />
              {isEnglish ? 'Revert to Running Configuration' : '回退到运行配置'}
            </button>
          </div>
          <div className="cwui-acl-help">
            {isEnglish
              ? `${pendingEdits.length} local pending edit(s). Revert discards candidate configuration changes; it does not change the running configuration.`
              : `本地待处理编辑 ${pendingEdits.length} 条。回退会丢弃候选配置更改，不会修改运行配置。`}
          </div>
          <div className="cwui-section-title">{isEnglish ? 'Configuration Export' : '配置导出'}</div>
          <div className="cwui-operations-actions">
            <button type="button" className="cwui-btn" onClick={() => void exportConfig(false)} disabled={offline || exporting !== null}>
              <Download size={14} />
              {isEnglish ? 'Export Candidate Configuration' : '导出候选配置'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void exportConfig(true)} disabled={offline || exporting !== null}>
              <Download size={14} />
              {isEnglish ? 'Export Running Configuration' : '导出运行配置'}
            </button>
          </div>
          <div className="cwui-acl-help">
            {isEnglish ? 'Exports the full configuration XML to a local file. This does not change device configuration.' : '将完整配置 XML 导出为本地文件，不会修改设备配置。'}
          </div>
        </fieldset>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Device Operations' : '设备操作'}</legend>
          <div className="cwui-operations-actions">
            <button type="button" className="cwui-btn" onClick={() => void runDeviceOperation('reboot')} disabled={offline || deviceOperation !== null}>
              <RotateCcw size={14} />
              {isEnglish ? 'Reboot Device' : '重启设备'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void runDeviceOperation('shutdown')} disabled={offline || deviceOperation !== null}>
              <Power size={14} />
              {isEnglish ? 'Shutdown Device' : '关闭设备'}
            </button>
            <button type="button" className="cwui-btn" onClick={() => void openDeviceHistory()} disabled={offline || historyLoading}>
              <History size={14} />
              {isEnglish ? 'Device History' : '设备历史'}
            </button>
          </div>
          <div className="cwui-acl-help">
            {isEnglish ? 'These actions affect the entire device. They require explicit confirmation and are not part of config commit.' : '这些操作会影响整个设备；需要显式确认，且不属于配置提交。'}
          </div>
        </fieldset>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Miscellaneous' : '其他'}</legend>
          <div className="cwui-operations-actions">
            <button type="button" className="cwui-btn" onClick={() => navigate('webui:device/setup', { name: 'snmp-setup' })}>
              <Network size={14} />
              {isEnglish ? 'SNMP Setup' : 'SNMP 设置'}
            </button>
            <button type="button" className="cwui-btn" disabled title={isEnglish ? 'Custom Logos is available in the original Web UI.' : 'Custom Logos 请使用原版 Web UI。'}>
              <Image size={14} />
              {isEnglish ? 'Custom Logos' : 'Custom Logos'}
            </button>
          </div>
          <div className="cwui-acl-help">
            {isEnglish ? 'SNMP Setup opens under Device > Setup > Management. Custom Logos is not available in this console.' : 'SNMP 设置位于 Device > Setup > Management 下；此控制台暂不提供 Custom Logos。'}
          </div>
          <div className="cwui-section-title">{isEnglish ? 'Software and Content' : '软件与内容'}</div>
          <div className="cwui-operations-grid">
            <CwFormRow label={isEnglish ? 'Software Version' : '软件版本'}><span>{info?.swVersion || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Application Version' : '应用版本'}><span>{info?.appVersion || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Threat Version' : '威胁版本'}><span>{info?.threatVersion || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Log DB Version' : '日志数据库版本'}><span>{info?.logdbVersion || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Uptime' : '运行时间'}><span>{info?.uptime || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Device Time' : '设备时间'}><span>{info?.time || '—'}</span></CwFormRow>
          </div>
          <div className="cwui-section-title">{isEnglish ? 'Device Information' : '设备信息'}</div>
          <div className="cwui-operations-grid">
            <CwFormRow label="Hostname"><span>{info?.hostname || '—'}</span></CwFormRow>
            <CwFormRow label="Model"><span>{info?.model || '—'}</span></CwFormRow>
            <CwFormRow label="Serial"><span>{info?.serial || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Management IP' : '管理 IP'}><span>{info?.ipAddress || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Netmask' : '子网掩码'}><span>{info?.netmask || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Default Gateway' : '默认网关'}><span>{info?.defaultGateway || '—'}</span></CwFormRow>
            <CwFormRow label="MAC"><span>{info?.macAddress || '—'}</span></CwFormRow>
            <CwFormRow label={isEnglish ? 'Operational Mode' : '运行模式'}><span>{info?.operationalMode || '—'}</span></CwFormRow>
          </div>
        </fieldset>
      </div>
      {namedDialogOpen ? (
        <CwDialog
          title={namedMode === 'load' ? (isEnglish ? 'Load Named Configuration' : '加载命名配置') : (isEnglish ? 'Save Named Configuration' : '保存命名配置')}
          isEnglish={isEnglish}
          width={480}
          onCancel={() => { setNamedDialogOpen(false); setNamedError('') }}
          onConfirm={() => void (namedMode === 'load' ? loadNamedConfiguration() : saveNamedConfiguration())}
          confirmDisabled={savingNamed}
          confirmLabel={namedMode === 'load' ? (isEnglish ? 'Load' : '加载') : (isEnglish ? 'Save' : '保存')}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Configuration Name' : '配置名称'}>
              <input id="cw-named-config-name" className="cwui-input" value={namedConfigName} maxLength={63} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example before-upgrade' : '例如 before-upgrade'} onChange={(event) => setNamedConfigName(event.target.value)} />
            </CwFormRow>
            <div className="cwui-acl-help">{namedMode === 'load' ? (isEnglish ? 'Loads the named configuration into the candidate configuration; the running configuration is not changed until commit.' : '将命名配置加载到候选配置；提交前不修改运行配置。') : (isEnglish ? 'Saves a named configuration snapshot. This does not change the candidate or running configuration.' : '保存命名配置快照，不修改候选配置或运行配置。')}</div>
            {namedError ? <div className="cwui-form-error">{namedError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {historyOpen ? (
        <CwDialog
          title={isEnglish ? 'Device History' : '设备历史'}
          isEnglish={isEnglish}
          width={640}
          onCancel={() => setHistoryOpen(false)}
          onConfirm={() => setHistoryOpen(false)}
          footer={<button type="button" className="cwui-btn cwui-btn-primary" onClick={() => setHistoryOpen(false)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-device-history">
            {historyLoading ? <div className="cwui-acl-help">{isEnglish ? 'Loading device history…' : '正在读取设备历史…'}</div> : null}
            {!historyLoading && historyError ? <div className="cwui-form-error">{isEnglish ? `Failed to load device history: ` : '读取设备历史失败：'}{historyError}</div> : null}
            {!historyLoading && !historyError && historyRows.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No upgrade history is available.' : '暂无升级历史。'}</div> : null}
            {!historyLoading && !historyError && historyRows.length > 0 ? (
              <table className="cwui-device-history-table">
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
            ) : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
