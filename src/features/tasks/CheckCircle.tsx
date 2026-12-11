import { LineIcon } from '../../components/LineIcon'

/**
 * US-65 · El círculo para marcar una tarea sin partes o una parte, y para deshacer una parte
 * hecha: vacío, con el borde verde (por hacer), o verde con «✓» (hecha). Mientras se guarda,
 * gira un arco (con «menos movimiento», solo se atenúa). No tiene texto que se vea: lo que hace
 * lo dice `label`, con la tarea (US-61: «Marcar Baño como hecha», «Marcar Cocina de Superficies
 * como hecha», «Deshacer Cocina de Superficies»), y lo que está guardando,
 * el aviso de la tarjeta («Marcando…», «Deshaciendo…»). El área que se pulsa mide 44 × 44 px.
 */
export function CheckCircle({
  done,
  label,
  busy,
  disabled,
  onClick,
}: {
  done: boolean
  label: string
  /** Si se está guardando lo que se ha pulsado en este círculo. */
  busy: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={done ? 'check-circle check-circle-done' : 'check-circle'}
      aria-label={label}
      aria-busy={busy}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="check-circle-mark" aria-hidden="true">
        {done && <LineIcon name="check" />}
        {busy && <span className="check-circle-spinner" />}
      </span>
    </button>
  )
}
