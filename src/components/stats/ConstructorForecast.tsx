import { useConstructorForecast, type ForecastRow } from '../../lib/constructorForecast'
import { teamByName } from '../../data/grid'

const fmtForm = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

const ordinal = (n: number) => (n === 1 ? '1re' : `${n}e`)

function trendLabel(row: ForecastRow) {
  if (row.delta === 0) return 'même rang qu’en 2026'
  const places = Math.abs(row.delta) === 1 ? 'place' : 'places'
  return row.delta > 0
    ? `en hausse de ${row.delta} ${places} par rapport au classement 2026`
    : `en baisse de ${Math.abs(row.delta)} ${places} par rapport au classement 2026`
}

function Trend({ delta }: { delta: number }) {
  if (delta === 0) return <span className="w-10 shrink-0 text-right text-xs tabular-nums text-zinc-600">—</span>
  const up = delta > 0
  return (
    <span className="w-10 shrink-0 text-right text-xs tabular-nums text-zinc-400">
      {up ? '↑' : '↓'} {Math.abs(delta)}
    </span>
  )
}

export default function ConstructorForecast() {
  const { state, retry } = useConstructorForecast()
  const teamColor = (id: string, name: string) => teamByName(id)?.color ?? teamByName(name)?.color ?? '#a1a1aa'

  return (
    <section aria-labelledby="prevision-2027" className="col-span-full min-w-0 border-t border-white/[0.07] pt-16">
      <div className="mb-8">
        <p className="kicker">Prévision 2027</p>
        <h2 id="prevision-2027" className="text-gradient mt-3 text-2xl sm:text-3xl font-semibold tracking-[-0.035em] leading-[1.1]">
          Classement des écuries
        </h2>
        <p className="mt-3 text-sm text-zinc-500">Estimation basée sur la forme 2026</p>
      </div>

      {state.status === 'loading' && (
        <div className="space-y-3" aria-busy="true" aria-label="Chargement de la prévision">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-14 bg-zinc-950 border border-white/[0.06] rounded-2xl animate-pulse" />
          ))}
        </div>
      )}

      {state.status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-white/[0.08] bg-zinc-950 rounded-2xl px-5 py-4" role="alert">
          <p className="text-sm text-zinc-300">{state.message}</p>
          <button onClick={retry} className="btn-primary min-h-11 px-5 rounded-full text-sm font-semibold">Réessayer</button>
        </div>
      )}

      {state.status === 'empty' && (
        <p className="text-sm text-zinc-500">Pas encore de course disputée cette saison.</p>
      )}

      {state.status === 'ok' && (
        <>
          <ol className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
            {state.rows.map((row) => (
              <li key={row.constructorId}>
                <div
                  className="flex items-center gap-3 min-h-14 py-4"
                  aria-label={`${row.name}, ${ordinal(row.predictedRank)}, forme ${fmtForm(row.form)} points par course, ${trendLabel(row)}`}
                >
                  <span className="w-6 shrink-0 text-xs text-zinc-600 tabular-nums">{row.predictedRank}</span>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: teamColor(row.constructorId, row.name) }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.name}</span>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums">{fmtForm(row.form)}</p>
                    <p className="text-[11px] text-zinc-500">pts / course</p>
                  </div>
                  <Trend delta={row.delta} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-xs text-zinc-600 leading-relaxed max-w-3xl">
            Moyenne des points par manche (course et sprint), avec un poids plus élevé sur les dernières courses.
            {state.rounds > 0 ? ` Après ${state.rounds} manche${state.rounds > 1 ? 's' : ''}.` : ''}
            {' '}Les flèches comparent ce rang estimé au classement constructeurs 2026 actuel.
          </p>
        </>
      )}
    </section>
  )
}
