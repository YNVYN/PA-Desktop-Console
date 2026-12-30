import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CLASSIC_MONITOR_LOG_MENU,
  CLASSIC_MONITOR_LOG_TYPES,
  classicLogFieldLabel,
  classicLogMenuEntry,
  getClassicLogColumns,
  getClassicLogFieldDefinition,
  hasClassicLogFieldDefinition,
  isClassicMonitorLogType
} from '../src/shared/classicLogs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)

test('classic Monitor exposes the 14 WebUI log pages supported by the XML API', () => {
  assert.deepEqual(
    CLASSIC_MONITOR_LOG_MENU.map((item) => item.logType),
    [
      'traffic',
      'threat',
      'url',
      'wildfire',
      'data',
      'hipmatch',
      'globalprotect',
      'iptag',
      'userid',
      'decryption',
      'tunnel',
      'config',
      'system',
      'auth'
    ]
  )
  assert.equal(CLASSIC_MONITOR_LOG_TYPES.length, 14)
  assert.equal(isClassicMonitorLogType('tunnel'), true)
  assert.equal(isClassicMonitorLogType('alarm'), false)
  assert.equal(isClassicMonitorLogType('unified'), false)
})

test('classic Monitor labels match the WebUI 日志 group', () => {
  assert.deepEqual(
    CLASSIC_MONITOR_LOG_MENU.map((item) => item.zh),
    [
      '通信',
      '威胁',
      'URL 过滤',
      'WildFire 提交内容',
      '数据过滤',
      'HIP 匹配',
      'GlobalProtect',
      'IP 标记',
      '用户 ID',
      '解密',
      '隧道检测',
      '配置',
      '系统',
      '身份验证'
    ]
  )
  assert.equal(classicLogMenuEntry('tunnel').en, 'Tunnel Inspection')
  assert.equal(classicLogMenuEntry('url').icon, 'url-filtering')
})

test('classic traffic columns follow WebUI storeColumns defaults', () => {
  const columns = getClassicLogColumns('traffic', 'en')
  assert.deepEqual(
    columns.map((column) => column.key),
    [
      'receive_time',
      'subtype',
      'from',
      'to',
      'src',
      'srcuser',
      'src_dag',
      'dst',
      'dst_dag',
      'dynusergroup_name',
      'dport',
      'app',
      'action',
      'rule',
      'session_end_reason',
      'bytes',
      'http2_connection',
      'sdwan_site',
      'link_change_count',
      'policy_id'
    ]
  )
  assert.equal(columns.find((column) => column.key === 'receive_time')?.label, 'Receive Time')
  assert.equal(columns.some((column) => column.key === 'details'), false)
  assert.equal(columns.some((column) => column.key === 'pcap-file'), false)
  assert.equal(columns.some((column) => column.key === 'fec_enabled'), false)
})

test('system and config columns keep their WebUI default visibility', () => {
  assert.deepEqual(
    getClassicLogColumns('system', 'en').map((column) => column.key),
    ['receive_time', 'subtype', 'severity', 'eventid', 'object', 'opaque']
  )
  assert.deepEqual(
    getClassicLogColumns('config', 'en').map((column) => column.key),
    [
      'receive_time',
      'admin',
      'host',
      'client',
      'cmd',
      'result',
      'path',
      'full-path',
      'before-change-preview',
      'after-change-preview',
      'seqno'
    ]
  )
})

test('classic log columns and detail fields are localized per log type', () => {
  assert.equal(classicLogFieldLabel('receive_time', 'traffic', 'zh-CN'), '接收时间')
  assert.equal(classicLogFieldLabel('src', 'traffic', 'zh-CN'), '源')
  assert.equal(classicLogFieldLabel('src', 'threat', 'zh-CN'), '源地址')
  assert.equal(classicLogFieldLabel('rule', 'tunnel', 'en'), 'Security Rule')
  assert.equal(classicLogFieldLabel('rule', 'tunnel', 'zh-CN'), '安全规则')
  assert.equal(classicLogFieldLabel('rule', 'traffic', 'en'), 'Rule')
  assert.equal(getClassicLogFieldDefinition('receive_time').width, 95)
  assert.equal(getClassicLogFieldDefinition('path', 'config').en, 'Configuration Path')
  assert.equal(hasClassicLogFieldDefinition('cookie'), false)
  assert.equal(hasClassicLogFieldDefinition('receive_time', 'traffic'), true)
})

test('every classic Monitor log type has at least one column and an icon', () => {
  for (const logType of CLASSIC_MONITOR_LOG_TYPES) {
    assert.ok(getClassicLogColumns(logType, 'en').length > 0, `${logType} has columns`)
    const icon = classicLogMenuEntry(logType).icon
    const iconFile = path.join(
      repositoryRoot,
      'src',
      'renderer',
      'src',
      'assets',
      'monitor-icons',
      `monitor--logs--${icon}.png`
    )
    assert.equal(fs.existsSync(iconFile), true, `${logType} icon exists`)
  }
})
