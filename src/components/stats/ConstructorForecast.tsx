import { useConstructorForecast, type ForecastRow } from '../../lib/constructorForecast'
import { teamByName } from '../../data/grid'

const fmtPts = (n: number) => Math.round(n).toLocaleString('fr-FR')

const fmtTitle = (share: number) => (share * 100 < 1 ? '<1\u202f%' : `${Math.round(share * 100)}\u202f%`)

const fmtSims = (n: number) => n.toLocaleString('fr-FR')

const ordinal = (n: number) => (n === 1 ? '1re' : `${n}e`)

function ariaFor(row: ForecastRow) {
  const title = row.titleShare * 100 < 1 ? 'moins de 1 % de chances de titre' : `${Math.round(row.titleShare * 100)} % de chances de titre`
  return `${row.name}, ${ordinal(row.predictedRank)}, ${fmtPts(row.medianPoints)} points estimés, fourchette ${fmtPts(row.lowPoints)} à ${fmtPts(row.highPoints)}, ${title}`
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
        <p className="mt-3 text-sm text-zinc-500">Estimation — simulation de la saison 2027 à partir des résultats 2026</p>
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
                <div className="flex items-center gap-3 min-h-14 py-4 pr-2 sm:pr-3" aria-label={ariaFor(row)}>
                  <span className="w-6 shrink-0 text-xs text-zinc-600 tabular-nums">{row.predictedRank}</span>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: teamColor(row.constructorId, row.name) }} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.name}</span>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums">{fmtPts(row.medianPoints)} pts</p>
                    <p className="text-[11px] text-zinc-500 tabular-nums whitespace-nowrap">{fmtPts(row.lowPoints)} – {fmtPts(row.highPoints)}</p>
                  </div>
                  <div className="w-[4.75rem] shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums whitespace-nowrap">{fmtTitle(row.titleShare)}</p>
                    <p className="text-[11px] text-zinc-500">de titre</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-6 pr-2 sm:pr-3 text-xs text-zinc-600 leading-relaxed max-w-3xl">
            {fmtSims(state.simulations)} saisons simulées
            {state.schedule.source === '2027'
              ? `, selon le calendrier officiel 2027 (${state.schedule.rounds} manches, ${state.schedule.sprints} sprint${state.schedule.sprints > 1 ? 's' : ''}).`
              : `, sur ${state.schedule.rounds} manches et ${state.schedule.sprints} sprint${state.schedule.sprints > 1 ? 's' : ''} comme en 2026 (le calendrier 2027 n’est pas encore publié).`}
            {' '}Rééchantillonnage des résultats 2026, avec plus de poids sur les dernières courses.
          </p>
        </>
      )}
    </section>
  )
}
