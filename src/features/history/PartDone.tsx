import { LineIcon } from '../../components/LineIcon'
import { formatShortDate } from '../../domain/dates'
import type { LocalDate } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'

/**
 * US-59 · Una parte hecha, en el detalle de cada vuelta del histórico: «✓» y el día en que se
 * hizo («✓ sáb 5 dic»), sin «Hecha el», para que no ocupe tanto en el móvil; el lector de
 * pantalla sí lo dice («Hecha el sáb 5 dic»). Si no se sabe el día (una vuelta marcada entera
 * antes de la US-39), «✓ Hecha». En «Qué toca», desde la US-65, la parte hecha tiene un círculo
 * verde con «✓» y el día debajo del nombre (`TaskPartsPanel`).
 */
export function PartDone({ doneOn }: { doneOn: LocalDate | null }) {
  const { language, t } = useLanguage()
  return (
    <span className="part-status">
      <LineIcon name="check" />
      {doneOn ? (
        <>
          <span className="visually-hidden">{t.tasks.partDoneOn} </span>
          {formatShortDate(doneOn, language)}
        </>
      ) : (
        t.tasks.partDone
      )}
    </span>
  )
}
