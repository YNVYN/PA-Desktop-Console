import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TAG_COLOR_OPTIONS,
  findTagColor,
  tagColorHex,
  tagColorLabel
} from '../src/renderer/src/lib/tagColors'

test('PAN-OS tag colors preserve the real WebUI code-to-name mapping', () => {
  assert.equal(TAG_COLOR_OPTIONS.length, 42)
  assert.deepEqual(
    TAG_COLOR_OPTIONS.slice(1, 8).map((option) => [option.value, option.label]),
    [
      ['color1', 'Red'],
      ['color19', 'Maroon'],
      ['color42', 'Chestnut'],
      ['color5', 'Copper'],
      ['color20', 'Red-Orange'],
      ['color6', 'Orange'],
      ['color21', 'Yellow-Orange']
    ]
  )
  assert.equal(tagColorLabel('color2'), 'Green')
  assert.equal(tagColorLabel('color14'), 'Black')
  assert.equal(tagColorLabel('color11'), 'Light Gray')
  assert.equal(tagColorLabel('color2', false), '绿色')
  assert.equal(findTagColor('color18'), undefined)
  assert.equal(findTagColor('color19')?.hex, '#800000')
  assert.equal(tagColorHex(''), 'transparent')
})

test('every PAN-OS tag color has a unique non-empty label and code', () => {
  const values = TAG_COLOR_OPTIONS.map((option) => option.value)
  const labels = TAG_COLOR_OPTIONS.map((option) => option.label)
  assert.equal(new Set(values).size, values.length)
  assert.equal(new Set(labels).size, labels.length)
  assert.ok(values.every((value) => value === '' || value.startsWith('color')))
  assert.ok(labels.every((label) => label.length > 0))
})
