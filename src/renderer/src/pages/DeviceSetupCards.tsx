import type { JSX, ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { Check, Settings } from 'lucide-react'
import { IconButton, Notice, SkeletonRows } from '../components/ui'
import { messageOf } from '../lib/api'
import type { SetupCardData, SetupSummaryRow } from './DeviceSetupData'
import { loadCardRows, scopeSignature } from './DeviceSetupData'

export interface DeviceSetupCardProps {
  card: SetupCardData
  isEnglish: boolean
  refreshToken: number
  onEdit: (card: SetupCardData) => void
  customBody?: ReactNode
  hideGear?: boolean
}

/**
 * Native Setup card. It reads the mapped XML scope(s) and renders a compact
 * summary; the gear opens the native scope editor drawer.
 */
export function DeviceSetupCard({
  card,
  isEnglish,
  refreshToken,
  onEdit,
  customBody,
  hideGear = false
}: DeviceSetupCardProps): JSX.Element {
  const [rows, setRows] = useState<SetupSummaryRow[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const scopes = card.scopes
  const hasCustomBody = Boolean(customBody)
  const signature = useMemo(() => scopeSignature(scopes), [scopes])

  useEffect(() => {
    if (hasCustomBody || scopes.length === 0) {
      setRows([])
      setErrors([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setErrors([])
    void loadCardRows(scopes)
      .then((result) => {
        if (cancelled) return
        setRows(result.rows)
        setErrors(result.errors)
      })
      .catch((error) => {
        if (cancelled) return
        setRows([])
        setErrors([messageOf(error)])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // scopes are represented by signature so persisting arrays do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, refreshToken, isEnglish, hasCustomBody])

  const editLabel = isEnglish ? `Edit ${card.label}` : `编辑${card.label}`

  return (
    <section className="panel ds-card" data-setup-card={card.key}>
      <header className="ds-card-head">
        <h3 className="ds-card-title">{card.label}</h3>
        {!hideGear ? (
          <IconButton label={editLabel} onClick={() => onEdit(card)}>
            <Settings size={15} aria-hidden="true" />
          </IconButton>
        ) : null}
      </header>
      <div className="ds-card-body">
        {customBody ? (
          customBody
        ) : loading ? (
          <SkeletonRows rows={4} />
        ) : errors.length > 0 && rows.length === 0 ? (
          <Notice tone="danger">{errors.join('；')}</Notice>
        ) : rows.length === 0 ? (
          <div className="ds-card-note">
            {card.note ?? (isEnglish ? 'No mapped fields.' : '暂无可显示的字段。')}
          </div>
        ) : (
          <>
            {errors.length > 0 ? <Notice tone="warning">{errors.join('；')}</Notice> : null}
            <dl className="ds-field-list">
              {rows.map((row) => (
                <div className="ds-field-row" key={row.id}>
                  <dt className="ds-field-label">{row.label}</dt>
                  <dd className="ds-field-value">
                    {row.boolean ? (
                      <span
                        className={`ds-bool${row.checked ? ' is-checked' : ''}`}
                        aria-label={row.checked ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}
                      >
                        {row.checked ? <Check size={11} aria-hidden="true" /> : null}
                      </span>
                    ) : (
                      row.value || ''
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </section>
  )
}
