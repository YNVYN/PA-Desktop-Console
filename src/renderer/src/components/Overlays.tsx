import type { JSX } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import type { ConfirmOptions, ToastItem } from '../lib/app-context'
import { Button, Modal } from './ui'

export function ToastViewport({
  toasts,
  onDismiss
}: {
  toasts: ToastItem[]
  onDismiss: (id: string) => void
}): JSX.Element {
  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          <span className="toast-icon">
            {toast.tone === 'success' ? (
              <CheckCircle2 size={17} />
            ) : toast.tone === 'error' ? (
              <AlertCircle size={17} />
            ) : (
              <Info size={17} />
            )}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button type="button" aria-label="关闭提示" onClick={() => onDismiss(toast.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export function ConfirmDialog({
  options,
  onResolve
}: {
  options: ConfirmOptions | null
  onResolve: (value: boolean) => void
}): JSX.Element | null {
  if (!options) return null
  return (
    <Modal
      open
      title={options.title}
      overlayClassName="confirm-overlay"
      onClose={() => onResolve(false)}
      tone={options.danger ? 'danger' : 'default'}
      footer={
        <>
          <Button onClick={() => onResolve(false)}>{options.cancelLabel ?? '取消'}</Button>
          <Button
            variant={options.danger ? 'danger' : 'primary'}
            onClick={() => onResolve(true)}
            autoFocus
          >
            {options.confirmLabel ?? '确定'}
          </Button>
        </>
      }
    >
      <p className="modal-message">{options.message}</p>
      {options.details && options.details.length > 0 ? (
        <ul className="modal-details">
          {options.details.map((detail, index) => (
            <li key={index}>
              {options.danger ? <AlertTriangle size={14} /> : <Info size={14} />}
              <span>{detail}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Modal>
  )
}
