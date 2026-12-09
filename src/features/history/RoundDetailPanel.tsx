import { useId, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { formatShortDate } from '../../domain/dates'
import type { RoundDetail } from '../../domain/history'
import { describeRoundDue } from '../../domain/history-text'
import { partDisplayName } from '../../domain/task'
import { useLanguage } from '../../i18n/language-context'
import { PartDone } from './PartDone'

/**
 * US-58 · El detalle de una vuelta del histórico, plegado, con el mismo botón que las partes de
 * «Qué toca» (US-39): si la tarea tenía partes, la barra con lo que se llevó y su %; si no,
 * solo la flecha. Al pulsarlo: para cuándo era, el día en que se hizo (si se hizo) y cada parte
 * con su peso y si se hizo, como era al acabar la vuelta: hecha, con el día en que se hizo (US-59).
 */
export function RoundDetailPanel({ detail, taskName }: { detail: RoundDetail; taskName: string }) {
  const { language, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const hasParts = detail.parts.length > 0
  const label = t.history.detailLabel(taskName)

  return (
    <>
      {hasParts ? (
        <button
          type="button"
          className="progress-toggle history-detail-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${label} · ${detail.percent} %`}
          onClick={() => setOpen(!open)}
        >
          <progress aria-hidden="true" max={100} value={detail.percent} />
          <span className="progress" aria-hidden="true">
            {detail.percent} %
          </span>
          <LineIcon name="chevron" />
        </button>
      ) : (
        <button
          type="button"
          className="icon-button history-detail-icon"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={label}
          onClick={() => setOpen(!open)}
        >
          <LineIcon name="chevron" />
        </button>
      )}
      <div id={panelId} className="history-detail" hidden={!open}>
        <dl className="history-facts">
          <div>
            <dt>{t.history.dueFor}</dt>
            <dd>{describeRoundDue(detail.due, language)}</dd>
          </div>
          {detail.doneOn && (
            <div>
              <dt>{t.history.doneOn}</dt>
              <dd>{formatShortDate(detail.doneOn, language)}</dd>
            </div>
          )}
        </dl>
        {hasParts && (
          // `role="list"`: sin viñetas, VoiceOver deja de tratarla como una lista.
          <ul role="list" className="parts" aria-label={t.tasks.parts}>
            {detail.parts.map((part) => (
              <li key={part.id} className={part.done ? undefined : 'part-pending'}>
                <span>
                  {partDisplayName(part, language)} {part.weight} %
                </span>
                {part.done ? (
                  <PartDone doneOn={part.doneOn} />
                ) : (
                  <span className="part-status part-status-pending">
                    <LineIcon name="cross" />
                    {t.history.partNotDone}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
