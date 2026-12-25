import { strict as assert } from 'node:assert'
import test from 'node:test'
import { emptyElement, type XmlElement } from '../src/renderer/src/lib/configSchema'
import { applyGpAuthOverride, DEFAULT_GP_AUTH_OVERRIDE, readGpAuthOverride, validateGpAuthOverride } from '../src/renderer/src/lib/gpAuthOverride'

function node(tag: string): XmlElement {
  return emptyElement(tag)
}

test('readGpAuthOverride reads generate, accept-cookie lifetime, and certificate', () => {
  const entry = node('entry')
  const override = node('authentication-override')
  const generate = node('generate-cookie'); generate.text = 'yes'; override.children.push(generate)
  const accept = node('accept-cookie')
  const lifetime = node('cookie-lifetime')
  const days = node('lifetime-in-days'); days.text = '30'; lifetime.children.push(days)
  accept.children.push(lifetime); override.children.push(accept)
  const cert = node('cookie-encrypt-decrypt-cert'); cert.text = 'cert-one'; override.children.push(cert)
  entry.children.push(override)
  assert.deepEqual(readGpAuthOverride(entry), {
    generateCookie: true,
    acceptCookie: true,
    cookieLifetimeUnit: 'days',
    cookieLifetime: '30',
    certificate: 'cert-one'
  })
  assert.deepEqual(readGpAuthOverride(node('entry')), DEFAULT_GP_AUTH_OVERRIDE)
})

test('applyGpAuthOverride writes and clears authentication-override fields', () => {
  const entry = node('entry')
  applyGpAuthOverride(entry, { generateCookie: true, acceptCookie: true, cookieLifetimeUnit: 'minutes', cookieLifetime: '5', certificate: 'cert-one' })
  assert.equal(entry.children.length, 1)
  const override = entry.children[0]
  assert.equal(override.tag, 'authentication-override')
  assert.equal(override.children.find((item) => item.tag === 'generate-cookie')?.text, 'yes')
  const accept = override.children.find((item) => item.tag === 'accept-cookie')
  assert.equal(accept?.children.find((item) => item.tag === 'cookie-lifetime')?.children[0].tag, 'lifetime-in-minutes')
  assert.equal(override.children.find((item) => item.tag === 'cookie-encrypt-decrypt-cert')?.text, 'cert-one')

  applyGpAuthOverride(entry, { ...DEFAULT_GP_AUTH_OVERRIDE })
  assert.equal(entry.children.length, 0)
})

test('validateGpAuthOverride enforces per-unit lifetime ranges', () => {
  assert.equal(validateGpAuthOverride({ ...DEFAULT_GP_AUTH_OVERRIDE, acceptCookie: true, cookieLifetimeUnit: 'hours', cookieLifetime: '24' }, false), null)
  assert.ok(validateGpAuthOverride({ ...DEFAULT_GP_AUTH_OVERRIDE, acceptCookie: true, cookieLifetimeUnit: 'hours', cookieLifetime: '73' }, false))
  assert.ok(validateGpAuthOverride({ ...DEFAULT_GP_AUTH_OVERRIDE, acceptCookie: true, cookieLifetimeUnit: 'minutes', cookieLifetime: '0' }, false))
  assert.ok(validateGpAuthOverride({ ...DEFAULT_GP_AUTH_OVERRIDE, acceptCookie: true, cookieLifetimeUnit: 'days', cookieLifetime: '1.5' }, false))
})
