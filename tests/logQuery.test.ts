import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getClassicLogColumnCatalog,
  getClassicLogColumns,
  getClassicLogFieldDefinition,
  resolveClassicLogColumnSelection,
  CLASSIC_LOG_VISIBLE_COLUMNS
} from '../src/shared/classicLogs'
import {
  appendLogQuery,
  buildLogFilterExpression,
  buildLogFilterFromColumn,
  getLogFilterFields,
  getLogFilterOperators,
  isLogFilterField,
  logQueryFieldLabel,
  logQueryOperatorLabel,
  quoteLogQueryValue,
  resolveLogColumnFilter
} from '../src/shared/logQuery'

test('column catalog adds WebUI hidden fields after the default columns', () => {
  assert.deepEqual(
    getClassicLogColumns('system', 'en').map((column) => column.key),
    ['receive_time', 'subtype', 'severity', 'eventid', 'object', 'opaque']
  )
  assert.deepEqual(
    getClassicLogColumnCatalog('system', 'en').map((column) => column.key),
    ['receive_time', 'subtype', 'severity', 'eventid', 'object', 'opaque', 'time_generated', 'logtype']
  )
  assert.deepEqual(
    getClassicLogColumns('system', 'en', ['time_generated', 'receive_time']).map((column) => column.key),
    ['receive_time', 'time_generated']
  )
  assert.equal(
    getClassicLogColumnCatalog('traffic', 'en').some((column) => column.key === 'sport'),
    true
  )
  assert.equal(
    getClassicLogColumnCatalog('traffic', 'en').some((column) => column.key === 'details'),
    false
  )
})

test('column selection rejects unknown keys and preserves WebUI catalog order', () => {
  assert.deepEqual(resolveClassicLogColumnSelection('traffic', ['sport', 'does-not-exist', 'src']), [
    'src',
    'sport'
  ])
  assert.deepEqual(
    resolveClassicLogColumnSelection('system', null),
    CLASSIC_LOG_VISIBLE_COLUMNS.system
  )
  assert.deepEqual(resolveClassicLogColumnSelection('system', []), [])
  for (const columns of [getClassicLogColumnCatalog('traffic', 'en'), getClassicLogColumnCatalog('system', 'zh-CN')]) {
    for (const column of columns) {
      assert.ok(column.label.length > 0, `${column.key} has a label`)
    }
  }
})

test('PAN-OS filter terms quote values and escape apostrophes like the WebUI', () => {
  assert.equal(buildLogFilterExpression('addr.src', 'in', '10.0.0.1'), '( addr.src in 10.0.0.1 )')
  assert.equal(buildLogFilterExpression('app', 'eq', 'web-browsing'), '( app eq web-browsing )')
  assert.equal(buildLogFilterExpression('rule', 'eq', 'Allow Web'), "( rule eq 'Allow Web' )")
  assert.equal(
    buildLogFilterExpression('receive_time', 'leq', '2026/12/30 14:32:08'),
    "( receive_time leq '2026/12/30 14:32:08' )"
  )
  assert.equal(buildLogFilterExpression('srcloc', 'eq', 'IN'), "( srcloc eq 'IN' )")
  assert.equal(buildLogFilterExpression('device_name', 'eq', 'PA-VM'), "( device_name eq 'PA-VM' )")
  assert.equal(buildLogFilterExpression('description', 'contains', "it's"), "( description contains 'it\\'s' )")
  assert.equal(buildLogFilterExpression('severity', 'eq', '4'), '( severity eq high )')
  assert.equal(buildLogFilterExpression('subtype', 'exists'), "( subtype neq '' )")
  assert.equal(buildLogFilterExpression('subtype', 'exists', '', { negate: true }), "not ( subtype neq '' )")
  assert.equal(buildLogFilterExpression('app', 'eq', 'x', { negate: true }), 'not ( app eq x )')
})

test('quoted values follow the WebUI character set', () => {
  assert.equal(quoteLogQueryValue('app', 'ssl'), 'ssl')
  assert.equal(quoteLogQueryValue('app', 'web-browsing'), 'web-browsing')
  assert.equal(quoteLogQueryValue('app', 'web browsing'), "'web browsing'")
  assert.equal(quoteLogQueryValue('receive_time', '2026/12/30 14:32:08'), "'2026/12/30 14:32:08'")
  assert.equal(quoteLogQueryValue('dstloc', 'US'), "'US'")
  assert.equal(quoteLogQueryValue('description', ''), "''")
})

test('appending a condition mirrors WebUI cell-click behavior', () => {
  const term = '( addr.src in 10.0.0.1 )'
  assert.equal(appendLogQuery('', term), term)
  assert.equal(appendLogQuery('( action eq deny )', term), '( action eq deny ) and ( addr.src in 10.0.0.1 )')
  assert.equal(appendLogQuery('( action eq deny )', term, 'or'), '( action eq deny ) or ( addr.src in 10.0.0.1 )')
  assert.equal(appendLogQuery('( action eq deny )', '   '), '( action eq deny )')
})

test('table cell clicks translate WebUI columns to native fields and operators', () => {
  assert.deepEqual(resolveLogColumnFilter('traffic', 'src', '10.0.0.1'), {
    field: 'addr.src',
    operator: 'in',
    value: '10.0.0.1'
  })
  assert.deepEqual(resolveLogColumnFilter('traffic', 'from', 'trust'), {
    field: 'zone.src',
    operator: 'eq',
    value: 'trust'
  })
  assert.deepEqual(resolveLogColumnFilter('traffic', 'dport', '443'), {
    field: 'port.dst',
    operator: 'eq',
    value: '443'
  })
  assert.equal(buildLogFilterFromColumn('traffic', 'src', '10.0.0.1'), '( addr.src in 10.0.0.1 )')
  assert.equal(buildLogFilterFromColumn('traffic', 'from', 'trust'), '( zone.src eq trust )')
  assert.equal(buildLogFilterFromColumn('traffic', 'dport', '443'), '( port.dst eq 443 )')
  assert.equal(
    buildLogFilterFromColumn('traffic', 'receive_time', '2026/12/30 14:32:08'),
    "( receive_time leq '2026/12/30 14:32:08' )"
  )
  assert.equal(buildLogFilterFromColumn('traffic', 'srcuser', 'alice'), '( user.src eq alice )')
  assert.equal(buildLogFilterFromColumn('traffic', 'http_headers', 'Host: example.com'), null)
  assert.equal(buildLogFilterFromColumn('traffic', 'flag-nat', 'yes'), null)
  assert.equal(buildLogFilterFromColumn('traffic', 'src', ''), null)
  assert.equal(buildLogFilterFromColumn('traffic', 'src', null), null)
})

test('cell clicks handle log-type specific aliases', () => {
  assert.equal(buildLogFilterFromColumn('system', 'opaque', 'general'), '( description contains general )')
  assert.equal(buildLogFilterFromColumn('globalprotect', 'opaque', 'GP desc'), "( opaque contains 'GP desc' )")
  assert.equal(buildLogFilterFromColumn('url', 'misc', 'https://example.com/a'), "( url eq 'https://example.com/a' )")
  assert.equal(buildLogFilterFromColumn('data', 'misc', 'file.exe'), '( filename eq file.exe )')
  assert.equal(buildLogFilterFromColumn('config', 'admin', 'admin'), '( admin eq admin )')
  assert.equal(buildLogFilterFromColumn('threat', 'severity', '4'), '( severity eq high )')
  assert.equal(buildLogFilterFromColumn('threat', 'threatid', '12345'), '( threatid eq 12345 )')
  assert.equal(
    buildLogFilterFromColumn('threat', 'threatid', 'evil.exe'),
    '( name-of-threatid eq evil.exe )'
  )
  assert.equal(buildLogFilterFromColumn('traffic', 'device_name', 'PA-VM'), "( device_name eq 'PA-VM' )")
  assert.equal(buildLogFilterFromColumn('hipmatch', 'src', '10.0.0.5'), '( addr.src in 10.0.0.5 )')
})

test('detail fields can use raw native query fields that are not display columns', () => {
  assert.equal(
    buildLogFilterFromColumn('system', 'description', 'general'),
    '( description contains general )'
  )
  assert.equal(buildLogFilterFromColumn('traffic', 'addr.src', '10.0.0.9'), '( addr.src in 10.0.0.9 )')
  assert.equal(buildLogFilterFromColumn('system', 'module', 'general'), null)
})

test('filter builder fields and operators follow the WebUI expression catalog', () => {
  const system = getLogFilterFields('system', 'zh-CN')
  assert.deepEqual(
    system.map((field) => field.key),
    ['object', 'receive_time', 'subtype', 'time_generated', 'eventid', 'description', 'severity']
  )
  assert.deepEqual(getLogFilterOperators('system', 'severity'), ['eq', 'neq', 'geq', 'leq'])
  assert.deepEqual(getLogFilterOperators('traffic', 'addr.src'), ['in', 'notin'])
  assert.deepEqual(getLogFilterOperators('system', 'description'), ['contains'])
  assert.deepEqual(getLogFilterOperators('userid', 'ip'), ['in', 'notin'])
  assert.equal(isLogFilterField('system', 'severity'), true)
  assert.equal(isLogFilterField('system', 'module'), false)
  assert.deepEqual(getLogFilterOperators('system', 'unknown'), [])
})

test('filter labels match the active language and operator syntax', () => {
  assert.equal(logQueryFieldLabel('receive_time', 'system', 'zh-CN'), '接收时间')
  assert.equal(logQueryFieldLabel('addr.src', 'traffic', 'en'), 'Source IP')
  assert.equal(logQueryFieldLabel('dangerous-field', 'traffic', 'en'), 'Dangerous Field')
  assert.equal(logQueryOperatorLabel('in', 'zh-CN'), '包含于')
  assert.equal(logQueryOperatorLabel('eq', 'en'), 'equal to')
  assert.equal(getClassicLogFieldDefinition('severity').zh, '严重性')
})
