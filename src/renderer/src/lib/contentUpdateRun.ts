import {
  CONTENT_LIBRARIES,
  ContentUpdateOperationError,
  checkContentLibrary,
  contentLibraryMeta,
  downloadContentLibraryCommand,
  installContentLibraryCommand,
  runContentOperation,
  type ContentJob,
  type ContentLibraryId,
  type ContentUpdatePlan,
  type ContentUpdateStep
} from './contentUpdate'

export type ContentRunStepStatus = 'pending' | 'active' | 'done' | 'error'

export interface ContentRunStep extends ContentUpdateStep {
  status: ContentRunStepStatus
  detail?: string
  job?: ContentJob | null
}

export interface ContentUpdateRunState {
  /** Increments on each real run; used by the page to refresh versions when a run ends. */
  runId: number
  selectedLibraries: ContentLibraryId[]
  running: boolean
  completed: boolean
  error: string
  activeStepId: string
  /** Changes when a run ends, so a mounted Quick Actions page can refresh versions. */
  finishedAt: number
  steps: ContentRunStep[]
}

const initialLibraries = CONTENT_LIBRARIES.map((library) => library.id)
let state: ContentUpdateRunState = {
  runId: 0,
  selectedLibraries: [...initialLibraries],
  running: false,
  completed: false,
  error: '',
  activeStepId: '',
  finishedAt: 0,
  steps: []
}
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function updateState(patch: Partial<ContentUpdateRunState>): void {
  state = { ...state, ...patch }
  emit()
}

function patchStep(stepId: string, patch: Partial<ContentRunStep>): void {
  updateState({
    steps: state.steps.map((step) => (step.id === stepId ? { ...step, ...patch } : step))
  })
}

export function subscribeContentUpdateRun(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getContentUpdateRunSnapshot(): ContentUpdateRunState {
  return state
}

/** Clear finished/error progress when the device context changes. */
export function clearContentUpdateRun(): void {
  if (state.running) return
  updateState({
    steps: [],
    completed: false,
    error: '',
    activeStepId: '',
    finishedAt: 0
  })
}

function contentJobStatusText(job: ContentJob, isEnglish: boolean): string {
  const status = job.status.toUpperCase()
  let label = status
  if (status === 'FIN') {
    label = job.succeeded
      ? isEnglish
        ? 'completed'
        : '已完成'
      : isEnglish
        ? 'failed'
        : '失败'
  } else if (status === 'ACT' || status.endsWith('ACT')) {
    label = isEnglish ? 'active' : '进行中'
  } else if (status === 'PEND' || status.endsWith('PEND') || status === 'QUEUED') {
    label = isEnglish ? 'pending' : '等待中'
  }
  const progress = job.progress != null ? ` · ${job.progress}%` : ''
  return `${isEnglish ? 'Job' : '作业'} ${job.id} · ${label}${progress}`
}

function contentRunErrorMessage(error: unknown, isEnglish: boolean): string {
  if (error instanceof ContentUpdateOperationError) {
    if (error.code === 'job-timeout') {
      return isEnglish
        ? 'Timed out waiting for the content job. Check the device job list before retrying.'
        : '等待内容任务超时。重试前请检查设备任务列表。'
    }
    const details = error.details.filter(Boolean).slice(-2).join(' ')
    return `${isEnglish ? 'Content job failed.' : '内容任务失败。'}${details ? ` ${details}` : ''}`
  }
  return error instanceof Error ? error.message : String(error)
}

/** Toggle a library. Changing the selection clears the previous run result. */
export function toggleContentUpdateLibrary(library: ContentLibraryId): void {
  if (state.running) return
  const selected = new Set(state.selectedLibraries)
  if (selected.has(library)) selected.delete(library)
  else selected.add(library)
  updateState({
    selectedLibraries: CONTENT_LIBRARIES.map((item) => item.id).filter((id) => selected.has(id)),
    steps: [],
    activeStepId: '',
    error: '',
    completed: false
  })
}

export interface StartContentUpdateRunOptions {
  plan: ContentUpdatePlan
  isEnglish: boolean
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void
}

export interface ContentUpdateRunRuntime {
  checkContentLibrary: typeof checkContentLibrary
  runContentOperation: typeof runContentOperation
}

const defaultRuntime: ContentUpdateRunRuntime = {
  checkContentLibrary,
  runContentOperation
}

/**
 * Execute a plan in a module-level store rather than in the page component.
 * Navigation therefore does not discard progress; the runner keeps polling
 * device jobs and returning to Quick Actions shows the live state.
 */
export async function startContentUpdateRun({
  plan,
  isEnglish,
  notify,
  runtime = defaultRuntime
}: StartContentUpdateRunOptions & { runtime?: ContentUpdateRunRuntime }): Promise<void> {
  if (state.running || plan.steps.length === 0) return
  updateState({
    runId: state.runId + 1,
    running: true,
    completed: false,
    error: '',
    activeStepId: '',
    steps: plan.steps.map((step) => ({ ...step, status: 'pending' }))
  })

  try {
    for (const step of plan.steps) {
      updateState({ activeStepId: step.id })
      patchStep(step.id, { status: 'active', detail: '', job: null })
      try {
        if (step.kind === 'check') {
          const checked = await runtime.checkContentLibrary(step.library)
          if (checked.entries.length === 0) {
            const meta = contentLibraryMeta(step.library)
            throw new Error(
              isEnglish
                ? `No available updates were reported after checking ${meta.en}.`
                : `检查${meta.zh}后未报告任何可用更新。`
            )
          }
          patchStep(step.id, {
            status: 'done',
            detail: isEnglish
              ? `${checked.entries.length} update entry(ies) reported`
              : `报告 ${checked.entries.length} 个更新条目`
          })
        } else {
          const command =
            step.kind === 'download'
              ? downloadContentLibraryCommand(step.library)
              : installContentLibraryCommand(step.library)
          const { job } = await runtime.runContentOperation(command, {
            onJobUpdate: (next) => {
              patchStep(step.id, { job: next, detail: contentJobStatusText(next, isEnglish) })
            }
          })
          patchStep(step.id, {
            status: 'done',
            job,
            detail: job ? contentJobStatusText(job, isEnglish) : undefined
          })
        }
      } catch (error) {
        patchStep(step.id, {
          status: 'error',
          detail: contentRunErrorMessage(error, isEnglish)
        })
        throw error
      }
    }
    updateState({
      running: false,
      completed: true,
      activeStepId: '',
      finishedAt: Date.now()
    })
    notify(isEnglish ? 'Content library update completed.' : '内容库更新完成。', 'success')
  } catch (error) {
    updateState({
      running: false,
      completed: false,
      error: contentRunErrorMessage(error, isEnglish),
      activeStepId: '',
      finishedAt: Date.now()
    })
    notify(isEnglish ? 'Content library update failed.' : '内容库更新失败。', 'error')
  }
}
