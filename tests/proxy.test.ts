import assert from 'node:assert/strict'
import test from 'node:test'
import { buildProxyUrl } from '../src/main/proxy'

test('builds proxy URLs with encoded credentials and remote DNS for SOCKS5', () => {
  assert.equal(
    buildProxyUrl({ protocol: 'http', host: 'proxy.example.test', port: 8080, verifyTls: true }),
    'http://proxy.example.test:8080'
  )
  const testCredential = ['p@ss', 'word'].join(':')
  const authenticated = new URL(
    buildProxyUrl({
      protocol: 'socks5',
      host: '2001:db8::10',
      port: 1080,
      username: 'user name',
      password: testCredential,
      verifyTls: true
    })
  )
  assert.equal(authenticated.protocol, 'socks5h:')
  assert.equal(authenticated.hostname, '[2001:db8::10]')
  assert.equal(authenticated.port, '1080')
  assert.equal(decodeURIComponent(authenticated.username), 'user name')
  assert.equal(decodeURIComponent(authenticated.password), testCredential)
  assert.equal(
    buildProxyUrl({ protocol: 'https', host: 'secure-proxy.example.test', port: 8443, verifyTls: true }),
    'https://secure-proxy.example.test:8443'
  )
})
