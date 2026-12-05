/* Prévision 2027 du classement constructeurs : forme 2026, poids croissant en fin de saison. */
import { useEffect, useState } from 'react'
import { getConstructorStandings, type ConstructorStanding } from './f1api'
import { HistError, getAllSeasonRaces } from './jolpicaHist'

export interface ConstructorRoundPoints {
  round: number
  raceName: string
  /** Points constructeurs de la manche (course + sprint). */
  points: Record<string, number>
  names: Record<string, string>
}

export interface ConstructorRef {
  constructorId: string
  name: string
  position: number
  points: number
}

export interface ForecastRow {
  constructorId: string
  name: string
  predictedRank: number
  currentRank: number
  /** Écart de rang : positif = mieux que le classement 2026 actuel. */
  delta: number
  /** Moyenne pondérée des points par manche. */
  form: number
}

type ResultRow = { points?: string; Constructor?: { constructorId?: string; name?: string } }

function addRoundPoints(into: Map<number, ConstructorRoundPoints>, races: Array<Record<string, unknown>>, key: 'Results' | 'SprintResults') {
  for (const race of races) {
    const round = Number(race.round)
    if (!Number.isFinite(round) || round <= 0) continue
    let row = into.get(round)
    if (!row) {
      row = { round, raceName: String(race.raceName ?? `Manche ${round}`), points: {}, names: {} }
      into.set(round, row)
    }
    for (const res of (race[key] as ResultRow[] | undefined) ?? []) {
      const id = res.Constructor?.constructorId
      if (!id) continue
      const pts = Number(res.points ?? 0)
      row.points[id] = (row.points[id] ?? 0) + (Number.isFinite(pts) ? pts : 0)
      if (res.Constructor?.name) row.names[id] = res.Constructor.name
    }
  }
}

/** Charge les points constructeurs par manche (course + sprint), avec cache et respect du débit Jolpica. */
export async function loadConstructorRoundPoints(year: number, signal?: AbortSignal): Promise<ConstructorRoundPoints[]> {
  // Laisse les autres appels Jolpica de la page Stats se terminer, pour rester sous la limite de débit.
  await new Promise((r) => setTimeout(r, 600))
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  const races = await getAllSeasonRaces(`/${year}/results.json`, 'Results', signal)
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  await new Promise((r) => setTimeout(r, 400))
  const sprints = await getAllSeasonRaces(`/${year}/sprint.json`, 'SprintResults', signal)
  const byRound = new Map<number, ConstructorRoundPoints>()
  addRoundPoints(byRound, races, 'Results')
  addRoundPoints(byRound, sprints, 'SprintResults')
  return [...byRound.values()].sort((a, b) => a.round - b.round)
}

export function standingsToRefs(list: ConstructorStanding[]): ConstructorRef[] {
  return list.map((s) => ({
    constructorId: s.Constructor.constructorId,
    name: s.Constructor.name,
    position: Number(s.position) || 0,
    points: Number(s.points) || 0,
  }))
}

/**
 * Classe les écuries selon la moyenne pondérée des points par manche :
 * la manche k (dans l’ordre chronologique, 1…n) reçoit le poids k,
 * donc les dernières courses pèsent plus que les premières.
 * Égalité : points 2026 actuels, puis nom.
 */
export function forecastConstructors(rounds: ConstructorRoundPoints[], current: ConstructorRef[]): ForecastRow[] {
  const n = rounds.length
  if (n === 0) return []
  const weightSum = (n * (n + 1)) / 2
  const names = new Map<string, string>()
  const ids = new Set<string>()
  for (const t of current) {
    ids.add(t.constructorId)
    names.set(t.constructorId, t.name)
  }
  for (const r of rounds) {
    for (const [id, name] of Object.entries(r.names)) {
      ids.add(id)
      if (!names.has(id)) names.set(id, name)
    }
    for (const id of Object.keys(r.points)) ids.add(id)
  }
  const currentById = new Map(current.map((t) => [t.constructorId, t]))
  const scored = [...ids].map((id) => {
    let weighted = 0
    for (let i = 0; i < n; i++) weighted += (rounds[i].points[id] ?? 0) * (i + 1)
    const cur = currentById.get(id)
    return {
      constructorId: id,
      name: names.get(id) ?? cur?.name ?? id,
      form: weighted / weightSum,
      currentPoints: cur?.points ?? 0,
      currentRank: cur?.position && cur.position > 0 ? cur.position : Number.POSITIVE_INFINITY,
    }
  })
  scored.sort((a, b) => b.form - a.form || b.currentPoints - a.currentPoints || a.name.localeCompare(b.name, 'fr'))
  return scored.map((t, i) => ({
    constructorId: t.constructorId,
    name: t.name,
    predictedRank: i + 1,
    currentRank: Number.isFinite(t.currentRank) ? t.currentRank : i + 1,
    delta: Number.isFinite(t.currentRank) ? t.currentRank - (i + 1) : 0,
    form: t.form,
  }))
}

export type ForecastState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty'; rounds: 0 }
  | { status: 'ok'; rows: ForecastRow[]; rounds: number; year: number }

const isAbort = (e: unknown) =>
  (e instanceof DOMException && e.name === 'AbortError') || (e instanceof Error && e.name === 'AbortError')

/** Saison dont on lit la forme pour estimer le classement 2027. */
export const FORECAST_SOURCE_YEAR = 2026

export function useConstructorForecast(year = FORECAST_SOURCE_YEAR) {
  const [state, setState] = useState<ForecastState>({ status: 'loading' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const ac = new AbortController()
    let alive = true
    ;(async () => {
      try {
        const rounds = await loadConstructorRoundPoints(year, ac.signal)
        if (!alive) return
        if (!rounds.length) {
          setState({ status: 'empty', rounds: 0 })
          return
        }
        const standings = await getConstructorStandings(year)
        if (!alive) return
        setState({ status: 'ok', rows: forecastConstructors(rounds, standingsToRefs(standings.list)), rounds: rounds.length, year })
      } catch (e) {
        if (!alive || isAbort(e) || ac.signal.aborted) return
        const message = e instanceof HistError && /Trop de requêtes/i.test(e.message)
          ? 'Trop de requêtes, réessaie dans un instant.'
          : 'Impossible de charger la prévision. Vérifie ta connexion.'
        setState({ status: 'error', message })
      }
    })()
    return () => {
      alive = false
      ac.abort()
    }
  }, [year, tick])

  return { state, retry: () => { setState({ status: 'loading' }); setTick((n) => n + 1) } }
}
