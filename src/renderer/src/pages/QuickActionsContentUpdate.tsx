import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  CheckCircle2,
  Circle,
  CloudDownload,
  Loader2,
  RefreshCw,
  XCircle
} from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  CONTENT_LIBRARIES,
  buildContentUpdatePlan,
  contentLibraryMeta,
  currentLibraryVersion,
  getContentLibraryInfo,
  getContentSystemVersions,
  isAntivirusInstalled,
  isEmptyContentVersion,
  latestContentVersion,
  type ContentLibraryId,
  type ContentSystemVersions
} from '../lib/contentUpdate'
import {
  getContentUpdateRunSnapshot,
  startContentUpdateRun,
  subscribeContentUpdateRun,
  toggleContentUpdateLibrary
} from '../lib/contentUpdateRun'
import type { ContentUpdateInfo } from '../lib/panosOperations'
import { Button, Checkbox, Notice, SkeletonRows } from '../components/ui'
import './QuickActionsPage.css'

function planErrorText(
  code: 'no-selection' | 'antivirus-requires-content' | undefined,
  isEnglish: boolean
): string {
  if (code === 'no-selection') return isEnglish ? 'Select at least one library.' : '请至少选择一个内容库。'
  if (code === 'antivirus-requires-content') {
    return isEnglish
      ? 'The Antivirus library is empty. Select Applications and Threats as well so the base content can be installed first.'
      : '病毒库为空。请同时选择应用和威胁库，先安装基础内容后再更新病毒库。'
  }
  return ''
}

/**
 * Content library updates from Dynamic Updates. The run itself lives in a
 * module-level store, so navigating away does not stop job polling and coming
 * back to Quick Actions shows the live or completed state.
 */
export function QuickActionsContentUpdate(): JSX.Element {
  const { language, offline, confirm, notify } = useApp()
  const isEnglish = language === 'en'
  const run = useSyncExternalStore(
    subscribeContentUpdateRun,
    getContentUpdateRunSnapshot,
    getContentUpdateRunSnapshot
  )
  const selectedLibraries = run.selectedLibraries
  const runSteps = run.steps
  const running = run.running
  const runError = run.error
  const runCompleted = run.completed
  const activeStepId = run.activeStepId
  const [versions, setVersions] = useState<ContentSystemVersions | null>(null)
  const [contentInfo, setContentInfo] = useState<ContentUpdateInfo | null>(null)
  const [avInfo, setAvInfo] = useState<ContentUpdateInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [infoError, setInfoError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [startError, setStartError] = useState('')
  const waitingRef = useRef(false)
  const preparingRef = useRef(false)
  const requestSeq = useRef(0)
  const lastFinishedAt = useRef(run.finishedAt)

  const loadContentState = useCallback(async (quiet = false): Promise<void> => {
    const seq = ++requestSeq.current
    if (!quiet) {
      setLoading(true)
      setLoadError('')
      setInfoError('')
    }
    const [versionsResult, contentResult, avResult] = await Promise.allSettled([
      getContentSystemVersions(),
      getContentLibraryInfo('content'),
      getContentLibraryInfo('anti-virus')
    ])
    if (seq !== requestSeq.current) return
    if (versionsResult.status === 'fulfilled') {
      setVersions(versionsResult.value)
      setLoadError('')
    } else {
      setLoadError(messageOf(versionsResult.reason))
    }
    if (contentResult.status === 'fulfilled') setContentInfo(contentResult.value)
    if (avResult.status === 'fulfilled') setAvInfo(avResult.value)
    const errors: string[] = []
    if (contentResult.status === 'rejected') errors.push(messageOf(contentResult.reason))
    if (avResult.status === 'rejected') errors.push(messageOf(avResult.reason))
    setInfoError(errors.join(' '))
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadContentState()
    return () => {
      requestSeq.current += 1
    }
  }, [loadContentState])

  // A run can finish while the page is mounted. Refresh the version panels
  // when that happens; a run that ends while the page is away is picked up by
  // the normal load on the next visit.
  useEffect(() => {
    if (running) return
    if (run.finishedAt === 0 || run.finishedAt === lastFinishedAt.current) return
    lastFinishedAt.current = run.finishedAt
    void loadContentState(true)
  }, [loadContentState, run.finishedAt, running])

  const plan = useMemo(
    () =>
      buildContentUpdatePlan({
        selectedLibraries,
        antivirusInstalled: versions ? isAntivirusInstalled(versions) : true
      }),
    [selectedLibraries, versions]
  )
  const planError = planErrorText(plan.error?.code, isEnglish)
  const antivirusEmpty = versions ? !isAntivirusInstalled(versions) : false
  const antivirusSelected = selectedLibraries.includes('anti-virus')
  const contentSelected = selectedLibraries.includes('content')
  const runningStep = runSteps.find((step) => step.id === activeStepId)
  const completedCount = runSteps.filter((step) => step.status === 'done').length
  const progressPercent = runSteps.length
    ? Math.round((completedCount / runSteps.length) * 100)
    : 0

  const toggleLibrary = (library: ContentLibraryId): void => {
    if (running || preparing) return
    setStartError('')
    toggleContentUpdateLibrary(library)
  }

  const startUpdate = async (): Promise<void> => {
    if (preparingRef.current || waitingRef.current || running || loading || offline) return
    preparingRef.current = true
    setPreparing(true)
    setStartError('')
    try {
      let freshVersions: ContentSystemVersions
      try {
        freshVersions = await getContentSystemVersions()
        setVersions(freshVersions)
      } catch (error) {
        setStartError(messageOf(error))
        return
      }
      const freshPlan = buildContentUpdatePlan({
        selectedLibraries,
        antivirusInstalled: isAntivirusInstalled(freshVersions)
      })
      if (freshPlan.error) {
        setStartError(planErrorText(freshPlan.error.code, isEnglish))
        return
      }
      const selectedLabels = selectedLibraries
        .map((library) => {
          const meta = contentLibraryMeta(library)
          return isEnglish ? meta.en : meta.zh
        })
        .join(isEnglish ? ', ' : '、')
      const antivirusInitiallyEmpty = !isAntivirusInstalled(freshVersions)
      const ok = await confirm({
        title: isEnglish ? 'Start Content Update' : '开始内容库更新',
        message: isEnglish
          ? `Check, download and install the selected libraries: ${selectedLabels}.`
          : `将检查、下载并安装所选内容库：${selectedLabels}。`,
        details: [
          isEnglish
            ? 'Applications and Threats is processed before Antivirus.'
            : '会先处理应用和威胁库，再处理病毒库。',
          ...(antivirusInitiallyEmpty && antivirusSelected
            ? [
                isEnglish
                  ? 'Antivirus is empty. The latest Applications and Threats content will be installed first, then Antivirus is checked and installed.'
                  : '病毒库当前为空。会先安装最新应用和威胁库，然后再次检查并安装病毒库。'
              ]
            : []),
          isEnglish
            ? 'Only one download/install job runs at a time. Checks and installs can take several minutes.'
            : '同一时间只会执行一个下载或安装任务；检查与安装可能需要数分钟。',
          isEnglish
            ? 'Installing content updates may automatically commit pending candidate configuration changes.'
            : '安装内容库更新可能会自动提交候选配置中尚未提交的更改。',
          isEnglish
            ? 'You can leave this page while the update runs and return here to see the latest progress.'
            : '更新期间可以离开本页面，返回后仍可查看最新进度。'
        ],
        confirmLabel: isEnglish ? 'Start Update' : '开始更新',
        cancelLabel: isEnglish ? 'Cancel' : '取消',
        danger: true
      })
      if (!ok) return
      waitingRef.current = true
      void startContentUpdateRun({ plan: freshPlan, isEnglish, notify }).finally(() => {
        waitingRef.current = false
      })
    } finally {
      preparingRef.current = false
      setPreparing(false)
    }
  }

  const refresh = (): void => {
    if (running || preparing) return
    void loadContentState()
  }

  const contentCurrent = versions ? currentLibraryVersion('content', versions) : ''
  const avCurrent = versions ? currentLibraryVersion('anti-virus', versions) : ''
  const contentLatest = contentInfo ? latestContentVersion(contentInfo) : ''
  const avLatest = avInfo ? latestContentVersion(avInfo) : ''
  const busy = running || preparing
  const startDisabled =
    busy ||
    loading ||
    offline ||
    selectedLibraries.length === 0 ||
    Boolean(plan.error)

  return (
    <section className="card qa-card qa-content-card">
      <div className="card-heading">
        <div>
          <h3>{isEnglish ? 'Content Library Updates' : '内容库更新'}</h3>
          <p>
            {isEnglish
              ? 'Choose libraries to check, download and install. Applications and Threats is always handled before Antivirus.'
              : '选择要检查、下载和安装的内容库；应用和威胁库始终先于病毒库处理。'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />}
          onClick={refresh}
          disabled={loading || busy}
        >
          {isEnglish ? 'Refresh' : '刷新'}
        </Button>
      </div>

      {loadError ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to read content versions: ' : '读取内容版本失败：'}
          {loadError}
        </Notice>
      ) : null}
      {infoError ? (
        <Notice tone="warning">
          {isEnglish ? 'Available versions could not be read: ' : '无法读取可用版本：'}
          {infoError}
        </Notice>
      ) : null}
      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: content updates are unavailable.' : '当前离线，无法更新内容库。'}
        </Notice>
      ) : null}

      <Notice tone="warning">
        {isEnglish
          ? 'Installing content updates may automatically commit pending candidate configuration changes. Only one download/install job runs at a time.'
          : '安装内容库更新可能会自动提交候选配置中尚未提交的更改；同一时间只会执行一个下载或安装任务。'}
      </Notice>

      {runSteps.length > 0 ? (
        <div className="qa-progress" role="status" aria-live="polite">
          <div className="qa-progress-head">
            <div>
              <span className="qa-progress-eyebrow">{isEnglish ? 'Progress' : '进度'}</span>
              <strong>
                {runningStep
                  ? isEnglish
                    ? runningStep.en
                    : runningStep.zh
                  : runCompleted
                    ? isEnglish
                      ? 'Content library update completed'
                      : '内容库更新完成'
                    : runError
                      ? isEnglish
                        ? 'Update stopped'
                        : '更新已停止'
                      : isEnglish
                        ? 'Preparing update'
                        : '正在准备更新'}
              </strong>
            </div>
            <span>
              {isEnglish
                ? `${completedCount} / ${runSteps.length} steps`
                : `${completedCount} / ${runSteps.length} 步`}
            </span>
          </div>
          <div className="qa-progress-bar" aria-hidden="true">
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <ol className="qa-step-list">
            {runSteps.map((step) => (
              <li
                key={step.id}
                className={`qa-step qa-step-${step.status}${step.id === activeStepId ? ' is-current' : ''}`}
              >
                <span className="qa-step-icon" aria-hidden="true">
                  {step.status === 'done' ? (
                    <CheckCircle2 size={15} />
                  ) : step.status === 'active' ? (
                    <Loader2 size={15} className="spin" />
                  ) : step.status === 'error' ? (
                    <XCircle size={15} />
                  ) : (
                    <Circle size={15} />
                  )}
                </span>
                <span className="qa-step-body">
                  <span className="qa-step-title">{isEnglish ? step.en : step.zh}</span>
                  {step.detail ? <span className="qa-step-detail">{step.detail}</span> : null}
                </span>
              </li>
            ))}
          </ol>
          {runError ? <Notice tone="danger">{runError}</Notice> : null}
          {runCompleted && !runError ? (
            <Notice tone="success">
              {isEnglish
                ? 'Content library update completed. Current versions are refreshed below.'
                : '内容库更新完成，当前版本会在下方刷新。'}
            </Notice>
          ) : null}
        </div>
      ) : null}

      {startError ? <Notice tone="danger">{startError}</Notice> : null}

      {loading ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          <div className="qa-library-list">
            {CONTENT_LIBRARIES.map((meta) => {
              const selected = selectedLibraries.includes(meta.id)
              const current = meta.id === 'content' ? contentCurrent : avCurrent
              const latest = meta.id === 'content' ? contentLatest : avLatest
              const empty = isEmptyContentVersion(current)
              return (
                <div className="qa-library-row" key={meta.id}>
                  <Checkbox
                    label={isEnglish ? meta.en : meta.zh}
                    checked={selected}
                    disabled={busy}
                    onChange={() => toggleLibrary(meta.id)}
                  />
                  <div className="qa-library-versions">
                    <span>
                      {isEnglish ? 'Current: ' : '当前：'}
                      <code className={empty ? 'is-empty' : undefined}>
                        {empty
                          ? isEnglish
                            ? 'Not installed'
                            : '未安装'
                          : current}
                      </code>
                    </span>
                    <span>
                      {isEnglish ? 'Latest available: ' : '最新可用：'}
                      <code className={!latest ? 'is-empty' : undefined}>{latest || '—'}</code>
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          {antivirusEmpty && antivirusSelected && contentSelected ? (
            <Notice tone="info">
              {isEnglish
                ? 'Antivirus is empty. The update will install Applications and Threats first, then check for and install Antivirus.'
                : '病毒库当前为空。更新时会先安装应用和威胁库，然后再次检查并安装病毒库。'}
            </Notice>
          ) : null}
          {planError ? <Notice tone="warning">{planError}</Notice> : null}

          <div className="qa-content-actions">
            <Button
              variant="primary"
              icon={<CloudDownload size={15} />}
              loading={busy}
              disabled={startDisabled}
              onClick={() => void startUpdate()}
            >
              {preparing
                ? isEnglish
                  ? 'Preparing...'
                  : '正在准备…'
                : running
                  ? isEnglish
                    ? 'Updating...'
                    : '正在更新…'
                  : isEnglish
                    ? 'Start Update'
                    : '开始更新'}
            </Button>
            <span className="qa-content-hint">
              {isEnglish
                ? 'You can leave this page while the update runs; the progress is kept when you return.'
                : '更新期间可以离开本页面，返回后仍可查看进度。'}
            </span>
          </div>
        </>
      )}
    </section>
  )
}
