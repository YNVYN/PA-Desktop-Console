import test from 'node:test'
import assert from 'node:assert/strict'
import { PaService } from '../src/main/service'

interface RevertInternals {
  profile: unknown
  client: unknown
  cache: { pendingEdits: Array<{ description: string }>; hostname?: string }
}

function makeService(store: Record<string, unknown>): PaService {
  return new PaService(store as never, '0.0.0-test')
}

test('restore-to-running sends the operational revert command and clears local pending edits', async () => {
  const captured: {
    opCall?: unknown[]
    savedCache?: { pendingEdits: unknown[] }
    activity?: Record<string, unknown>
  } = {}
  const service = makeService({
    saveCache: async (cache: { pendingEdits: unknown[] }) => {
      captured.savedCache = cache
    },
    addActivity: async (record: Record<string, unknown>) => {
      captured.activity = record
    }
  })
  const internals = service as unknown as RevertInternals
  internals.profile = { label: 'test-firewall' }
  internals.client = {
    op: async (...args: unknown[]) => {
      captured.opCall = args
      return { ok: true }
    }
  }
  internals.cache = {
    pendingEdits: [{ description: 'a' }, { description: 'b' }],
    hostname: 'PA-VM'
  }

  const result = await service.revertCandidateConfig()

  assert.deepEqual(captured.opCall, ['<revert><config/></revert>', { retryable: false }])
  assert.deepEqual(result, { clearedEdits: 2 })
  assert.deepEqual(internals.cache.pendingEdits, [])
  assert.deepEqual(captured.savedCache, {
    pendingEdits: [],
    hostname: 'PA-VM'
  })
  assert.equal(captured.activity?.action, '恢复运行配置')
  assert.equal(captured.activity?.status, 'success')
  assert.equal(captured.activity?.dataset, 'commit')
})

test('restore-to-running keeps local pending edits when the firewall call fails', async () => {
  let saved = false
  let recorded = false
  const pending = [{ description: 'keep' }]
  const service = makeService({
    saveCache: async () => {
      saved = true
    },
    addActivity: async () => {
      recorded = true
    }
  })
  const internals = service as unknown as RevertInternals
  internals.profile = { label: 'test-firewall' }
  internals.client = {
    op: async () => {
      throw new Error('revert rejected')
    }
  }
  internals.cache = { pendingEdits: pending }

  await assert.rejects(() => service.revertCandidateConfig(), /revert rejected/)
  assert.equal(internals.cache.pendingEdits, pending)
  assert.equal(saved, false)
  assert.equal(recorded, false)
})

test('restore-to-running requires an authenticated device session', async () => {
  const service = makeService({})
  await assert.rejects(() => service.revertCandidateConfig(), /尚未连接到防火墙/)
})
