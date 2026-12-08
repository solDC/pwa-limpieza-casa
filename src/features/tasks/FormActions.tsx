import type { ReactNode, Ref } from 'react'

/**
 * El pie de los formularios de una tarea: el botón para cerrar sin guardar («Cancelar» o
 * «No») y el de guardar, que dice `savingLabel` mientras se guarda. Mientras, no se puede
 * pulsar ninguno. `children` son botones más, entre los dos (como «Quitar fecha»).
 */
export function FormActions({
  saving,
  onClose,
  closeLabel,
  submitLabel,
  savingLabel,
  submitClassName,
  closeRef,
  submitRef,
  children,
}: {
  saving: boolean
  onClose: () => void
  closeLabel: string
  submitLabel: string
  savingLabel: string
  submitClassName?: string
  closeRef?: Ref<HTMLButtonElement>
  submitRef?: Ref<HTMLButtonElement>
  children?: ReactNode
}) {
  return (
    <div className="form-actions">
      <button ref={closeRef} type="button" className="button-secondary" onClick={onClose} disabled={saving}>
        {closeLabel}
      </button>
      {children}
      <button ref={submitRef} type="submit" className={submitClassName} disabled={saving}>
        {saving ? savingLabel : submitLabel}
      </button>
    </div>
  )
}
