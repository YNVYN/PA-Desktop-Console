import test from 'node:test'
import assert from 'node:assert/strict'
import {
  UPDATE_SCHEDULE_TYPES,
  UPDATE_SCHEDULE_TYPE_BY_ID,
  applyDraftToRoot,
  emptyUpdateScheduleDraft,
  scheduleSummary,
  updateScheduleDraftFor,
  validateUpdateScheduleDraft
} from '../src/renderer/src/lib/updateSchedule'
import { emptyElement, serializeElement, type XmlElement } from '../src/renderer/src/lib/configSchema'

function textElement(tag: string, value: string): XmlElement {
  const node = emptyElement(tag)
  node.text = value
  return node
}

const meta = (type: string) => UPDATE_SCHEDULE_TYPE_BY_ID[type as keyof typeof UPDATE_SCHEDULE_TYPE_BY_ID]

test('update schedule menus use the real WebUI recurrence choices', () => {
  const options = (type: string) => meta(type).branches.map((branch) => branch.zh)
  assert.deepEqual(options('anti-virus'), ['无 (手动)', '每小时', '日常', '每周'])
  assert.deepEqual(options('threats'), ['无 (手动)', '每 30 分钟', '每小时', '日常', '每周'])
  assert.deepEqual(options('global-protect-clientless-vpn'), ['无 (手动)', '每小时', '日常', '每周'])
  assert.deepEqual(options('global-protect-datafile'), ['无 (手动)', '每小时', '日常', '每周'])
  assert.deepEqual(options('wildfire'), ['无 (手动)', '实时', '每分钟', '每 15 分钟', '每 30 分钟', '每小时'])
  assert.deepEqual(options('wf-private'), ['无 (手动)', '每 5 分钟', '每 15 分钟', '每 30 分钟', '每小时'])
  assert.equal(UPDATE_SCHEDULE_TYPES.length, 6)
})

test('update schedule draft parsing matches the firewall recurring branch', () => {
  const root = emptyElement('update-schedule')
  const threats = emptyElement('threats')
  const recurring = emptyElement('recurring')
  const daily = emptyElement('daily')
  daily.children.push(
    textElement('at', '02:00'),
    textElement('action', 'download-and-install'),
    textElement('disable-new-content', 'yes')
  )
  recurring.children.push(
    daily,
    textElement('threshold', '4'),
    textElement('new-app-threshold', '12'),
    textElement('sync-to-peer', 'yes')
  )
  threats.children.push(recurring)
  root.children.push(threats)

  const draft = updateScheduleDraftFor(root, meta('threats'))
  assert.equal(draft.branch, 'daily')
  assert.equal(draft.time, '02:00')
  assert.equal(draft.action, 'download-and-install')
  assert.equal(draft.disableNewContent, true)
  assert.equal(draft.threshold, '4')
  assert.equal(draft.newAppThreshold, '12')
  assert.equal(draft.syncToPeer, 'yes')
  assert.equal(updateScheduleDraftFor(root, meta('wildfire')).branch, 'none')
})

test('saving a weekly schedule replaces the branch and preserves unknown data', () => {
  const root = emptyElement('update-schedule')
  const custom = textElement('statistics-service', 'keep-me')
  root.children.push(custom)
  const threats = emptyElement('threats')
  const recurring = emptyElement('recurring')
  const daily = emptyElement('daily')
  daily.children.push(textElement('at', '02:00'), textElement('action', 'download-and-install'))
  recurring.children.push(daily, textElement('threshold', '2'), textElement('custom-field', 'keep'))
  threats.children.push(recurring)
  root.children.push(threats)

  const draft = {
    ...updateScheduleDraftFor(root, meta('threats')),
    branch: 'weekly' as const,
    day: 'monday',
    time: '04:30',
    action: 'download-and-install',
    disableNewContent: true,
    threshold: '5',
    newAppThreshold: '6'
  }
  applyDraftToRoot(root, meta('threats'), draft)

  const xml = serializeElement(root)
  assert.match(xml, /<day-of-week>monday<\/day-of-week>/)
  assert.match(xml, /<at>04:30<\/at>/)
  assert.match(xml, /<disable-new-content>yes<\/disable-new-content>/)
  assert.match(xml, /<threshold>5<\/threshold>/)
  assert.match(xml, /<new-app-threshold>6<\/new-app-threshold>/)
  assert.match(xml, /<custom-field>keep<\/custom-field>/)
  assert.match(xml, /<statistics-service>keep-me<\/statistics-service>/)
  assert.doesNotMatch(xml, /<daily>/)
  const threatsNode = root.children.find((node) => node.tag === 'threats')
  assert.ok(threatsNode)
  assert.ok(threatsNode.children.some((node) => node.tag === 'recurring'))
  assert.ok(root.children.some((node) => node.tag === 'statistics-service'))
})

test('setting recurrence to none removes the old branch', () => {
  const root = emptyElement('update-schedule')
  const wildfire = emptyElement('wildfire')
  const recurring = emptyElement('recurring')
  recurring.children.push(textElement('real-time', ''))
  wildfire.children.push(recurring)
  root.children.push(wildfire)

  const draft = { ...emptyUpdateScheduleDraft(meta('wildfire')), branch: 'none' as const }
  applyDraftToRoot(root, meta('wildfire'), draft)
  const xml = serializeElement(root)
  assert.match(xml, /<none\/>/)
  assert.doesNotMatch(xml, /<real-time\/>/)
})

test('update schedule validation enforces WebUI ranges', () => {
  const threats = meta('threats')
  const base = emptyUpdateScheduleDraft(threats)
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, branch: 'every-30-mins', minute: '30' }, true)?.property, 'minute')
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, branch: 'every-30-mins', minute: '29' }, true), null)
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, branch: 'daily', time: '24:00' }, true)?.property, 'time')
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, branch: 'daily', time: '23:59' }, true), null)
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, threshold: '0' }, true)?.property, 'threshold')
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, threshold: '337' }, true)?.property, 'threshold')
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, threshold: '336' }, true), null)
  assert.equal(validateUpdateScheduleDraft(threats, { ...base, newAppThreshold: 'abc' }, false)?.property, 'newAppThreshold')
  const wildfire = meta('wildfire')
  assert.equal(validateUpdateScheduleDraft(wildfire, { ...emptyUpdateScheduleDraft(wildfire), branch: 'real-time' }, true), null)
  assert.equal(validateUpdateScheduleDraft(wildfire, { ...emptyUpdateScheduleDraft(wildfire), branch: 'every-min', minute: '1' }, true), null)
})

test('schedule summaries mirror the selected branch', () => {
  const threats = meta('threats')
  assert.equal(scheduleSummary(threats, emptyUpdateScheduleDraft(threats), false), '无')
  assert.equal(
    scheduleSummary(threats, { ...emptyUpdateScheduleDraft(threats), branch: 'daily', time: '02:00', action: 'download-and-install' }, false),
    '02:00 (download-and-install)'
  )
  assert.equal(
    scheduleSummary(threats, { ...emptyUpdateScheduleDraft(threats), branch: 'every-30-mins', minute: '15', action: 'download-only' }, false),
    '每 30 分钟 :15 (download-only)'
  )
  const wildfire = meta('wildfire')
  assert.equal(
    scheduleSummary(wildfire, { ...emptyUpdateScheduleDraft(wildfire), branch: 'real-time' }, false),
    '实时'
  )
})
