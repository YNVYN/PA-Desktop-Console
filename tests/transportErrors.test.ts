import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyTransportError } from '../src/main/panosClient'

test('connection reset before TLS is a retryable network error, not a certificate error', () => {
  const error = classifyTransportError({
    code: 'ECONNRESET',
    message: 'Client network socket disconnected before secure TLS connection was established'
  })
  assert.equal(error.code, 'NETWORK')
})

test('connection reset and socket timeout map to retryable transport errors', () => {
  assert.equal(classifyTransportError({ code: 'ECONNRESET', message: 'socket hang up' }).code, 'NETWORK')
  assert.equal(classifyTransportError({ code: 'ETIMEDOUT', message: 'connect ETIMEDOUT' }).code, 'TIMEOUT')
  assert.equal(classifyTransportError({ code: 'ESOCKETTIMEDOUT', message: 'socket timeout' }).code, 'TIMEOUT')
})

test('certificate failures remain non-retryable TLS errors with actionable guidance', () => {
  const error = classifyTransportError({
    code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
    message: 'self-signed certificate'
  })
  assert.equal(error.code, 'TLS')
  assert.match(error.message, /TLS/)
})

test('existing PaError values pass through unchanged', () => {
  const source = classifyTransportError({ code: 'ECONNRESET', message: 'socket hang up' })
  assert.equal(classifyTransportError(source), source)
})
