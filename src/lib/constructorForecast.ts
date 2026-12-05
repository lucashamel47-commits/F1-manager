/* Prévision 2027 du classement constructeurs : simulation Monte Carlo
   déterministe, à partir des points par manche 2026 (Jolpica-F1). */
import { useEffect, useState } from 'react'
import { getCalendar, getConstructorStandings, type ConstructorStanding, type Race } from './f1api'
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
  /** Médiane des points de la saison simulée. */
  medianPoints: number
  /** 25e et 75e centiles (fourchette). */
  lowPoints: number
  highPoints: number
  /** Proportion de saisons remportées (0–1). */
  titleShare: number
}

export interface ForecastSchedule {
  /** Nombre de manches (week-ends) simulées. */
  rounds: number
  /** Nombre de ces manches qui incluent un sprint. */
  sprints: number
  /** '2027' si le calendrier officiel est publié, sinon repli sur 2026. */
  source: '2027' | '2026'
  /** Numéros de manche qui ont un sprint, pour séparer les bassins de tirage. */
  sprintRounds: number[]
}

export type ForecastState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty'; rounds: 0 }
  | {
      status: 'ok'
      rows: ForecastRow[]
      simulations: number
      schedule: ForecastSchedule
      completedRounds: number
      year: number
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

function scheduleFrom(races: Race[], source: ForecastSchedule['source']): ForecastSchedule | null {
  if (!races.length) return null
  const sprintRounds = races.filter((r) => r.Sprint != null).map((r) => Number(r.round))
  return { rounds: races.length, sprints: sprintRounds.length, source, sprintRounds }
}

/** Calendrier 2027 s’il est déjà publié (Jolpica) ; sinon le calendrier 2026. */
export async function loadForecastSchedule(sourceYear: number, signal?: AbortSignal): Promise<ForecastSchedule> {
  try {
    const official = scheduleFrom(await getCalendar(2027), '2027')
    if (official) return official
  } catch {
    /* calendrier 2027 absent ou erreur : on retombe sur 2026 */
  }
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  const fallback = scheduleFrom(await getCalendar(sourceYear), '2026')
  if (fallback) return fallback
  return { rounds: 0, sprints: 0, source: '2026', sprintRounds: [] }
}

/* -------------------------------------------------------------------------- */
/* Simulation                                                                  */
/* -------------------------------------------------------------------------- */

/** Nombre de saisons simulées : assez pour des % stables, assez léger sur téléphone. */
export const SIMULATIONS = 8000
/** Graine fixe : les chiffres ne changent pas d’une visite à l’autre (mêmes données). */
export const FORECAST_SEED = 20270107

/**
 * Choix de la simulation, documentés pour rester transparents :
 *
 * - SHRINK = 0,18 : chaque score de manche est attiré à 18 % vers la moyenne
 *   du plateau 2026 (régression vers la moyenne). Une écurie en fond de grille
 *   n’est plus bloquée à 0 point, sans pour autant devenir une candidate au titre.
 * - SEASON_SIGMA = 0,22 : choc de forme d’une saison entière, log-normal,
 *   tiré une fois par écurie et par saison. Un écart-type correspond à environ
 *   ±22 % de points sur l’année — l’ordre de grandeur d’une progression ou
 *   d’un recul typique d’une écurie d’un hiver à l’autre.
 * - WEEKEND_SIGMA = 4 : bruit gaussien en points par manche, pour la
 *   variabilité course à course qui n’est pas déjà dans le rééchantillonnage.
 *
 * Les week-ends historiques sont tirés avec un poids croissant (la manche k
 * dans l’ordre chronologique a le poids k). On tire le même week-end pour
 * tout le plateau, afin de garder la cohérence des points d’une manche.
 * Les week-ends avec sprint et sans sprint ont chacun leur bassin.
 */
export const SHRINK = 0.18
export const SEASON_SIGMA = 0.22
export const WEEKEND_SIGMA = 4
const CAP_REGULAR = 43 // 25 + 18
const CAP_SPRINT = 58 // 25 + 18 + 8 + 7

/** Saison dont on lit la forme pour estimer 2027. */
export const FORECAST_SOURCE_YEAR = 2026

/** PRNG déterministe mulberry32 (32 bits). */
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) >>> 0
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gauss(rng: () => number) {
  const u = Math.max(rng(), 1e-12)
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function sampleIndex(weights: number[], rng: () => number) {
  const total = weights.reduce((s, w) => s + w, 0)
  let x = rng() * total
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i]
    if (x <= 0) return i
  }
  return weights.length - 1
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0
  const i = (sorted.length - 1) * p
  const lo = Math.floor(i)
  const hi = Math.min(lo + 1, sorted.length - 1)
  const f = i - lo
  return sorted[lo] * (1 - f) + sorted[hi] * f
}

export function splitPools(rounds: ConstructorRoundPoints[], sprintRounds: number[]) {
  const sprintSet = new Set(sprintRounds)
  const regular = rounds.filter((r) => !sprintSet.has(r.round))
  const sprint = rounds.filter((r) => sprintSet.has(r.round))
  return { regular, sprint }
}

export function simulateConstructors(
  rounds: ConstructorRoundPoints[],
  current: ConstructorRef[],
  schedule: ForecastSchedule,
  options?: { simulations?: number; seed?: number },
): ForecastRow[] {
  const n = rounds.length
  if (n === 0 || schedule.rounds <= 0) return []
  const simulations = options?.simulations ?? SIMULATIONS
  const seed = options?.seed ?? FORECAST_SEED

  const names = new Map<string, string>()
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (id: string, name?: string) => {
    if (!seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
    if (name && !names.has(id)) names.set(id, name)
  }
  for (const t of current) add(t.constructorId, t.name)
  for (const r of rounds) {
    for (const [id, name] of Object.entries(r.names)) add(id, name)
    for (const id of Object.keys(r.points)) add(id)
  }
  for (const t of current) names.set(t.constructorId, t.name)

  const { regular, sprint } = splitPools(rounds, schedule.sprintRounds)
  const recency = (pool: ConstructorRoundPoints[]) => pool.map((r) => rounds.findIndex((x) => x.round === r.round) + 1)
  const nSprint = Math.min(schedule.sprints, schedule.rounds)
  const nRegular = Math.max(0, schedule.rounds - nSprint)
  const useSprint = sprint.length > 0
  const regPool = regular.length ? regular : rounds
  const sprPool = useSprint ? sprint : rounds
  const regW = recency(regPool)
  const sprW = recency(sprPool)

  let observed = 0
  let observedN = 0
  for (const r of rounds) {
    for (const id of ids) {
      observed += r.points[id] ?? 0
      observedN++
    }
  }
  const mean = observedN ? observed / observedN : 0

  const rng = mulberry32(seed)
  const seasonPts = new Map<string, number[]>(ids.map((id) => [id, []]))
  const title = new Map<string, number>(ids.map((id) => [id, 0]))
  const rankSum = new Map<string, number>(ids.map((id) => [id, 0]))
  const slots: { pool: ConstructorRoundPoints[]; weights: number[]; cap: number }[] = [
    ...Array.from({ length: nRegular }, () => ({ pool: regPool, weights: regW, cap: CAP_REGULAR })),
    ...Array.from({ length: nSprint }, () => ({ pool: sprPool, weights: sprW, cap: CAP_SPRINT })),
  ]

  for (let s = 0; s < simulations; s++) {
    const shock = new Map<string, number>()
    for (const id of ids) shock.set(id, Math.exp(SEASON_SIGMA * gauss(rng)))
    const tot = new Map<string, number>(ids.map((id) => [id, 0]))
    for (const slot of slots) {
      const pick = slot.pool[sampleIndex(slot.weights, rng)]
      for (const id of ids) {
        const raw = pick.points[id] ?? 0
        const shrunk = (1 - SHRINK) * raw + SHRINK * mean
        let pts = shrunk * (shock.get(id) ?? 1) + WEEKEND_SIGMA * gauss(rng)
        if (pts < 0) pts = 0
        if (pts > slot.cap) pts = slot.cap
        tot.set(id, (tot.get(id) ?? 0) + pts)
      }
    }
    const order = [...ids].sort((a, b) => (tot.get(b) ?? 0) - (tot.get(a) ?? 0) || (names.get(a) ?? a).localeCompare(names.get(b) ?? b, 'fr'))
    title.set(order[0], (title.get(order[0]) ?? 0) + 1)
    for (let i = 0; i < order.length; i++) {
      const id = order[i]
      rankSum.set(id, (rankSum.get(id) ?? 0) + (i + 1))
      seasonPts.get(id)!.push(tot.get(id) ?? 0)
    }
  }

  const rows = ids.map((id) => {
    const pts = (seasonPts.get(id) ?? []).slice().sort((a, b) => a - b)
    return {
      constructorId: id,
      name: names.get(id) ?? id,
      predictedRank: 0,
      medianPoints: percentile(pts, 0.5),
      lowPoints: percentile(pts, 0.25),
      highPoints: percentile(pts, 0.75),
      titleShare: (title.get(id) ?? 0) / simulations,
      meanRank: (rankSum.get(id) ?? 0) / simulations,
    }
  })
  rows.sort((a, b) => a.meanRank - b.meanRank || b.medianPoints - a.medianPoints || a.name.localeCompare(b.name, 'fr'))
  return rows.map(({ meanRank: _meanRank, ...row }, i) => ({ ...row, predictedRank: i + 1 }))
}

const isAbort = (e: unknown) =>
  (e instanceof DOMException && e.name === 'AbortError') || (e instanceof Error && e.name === 'AbortError')

const CACHE_KEY = 'f1-forecast-2027-v2'

function fingerprint(rounds: ConstructorRoundPoints[], schedule: ForecastSchedule, current: ConstructorRef[]) {
  const body = JSON.stringify({
    v: 2,
    simulations: SIMULATIONS,
    seed: FORECAST_SEED,
    shrink: SHRINK,
    season: SEASON_SIGMA,
    weekend: WEEKEND_SIGMA,
    schedule,
    current: current.map((t) => [t.constructorId, t.position, t.points]),
    rounds: rounds.map((r) => [r.round, r.points]),
  })
  let h = 2166136261
  for (let i = 0; i < body.length; i++) {
    h ^= body.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16)
}

function readCache(key: string): ForecastRow[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { key: string; rows: ForecastRow[] }
    return parsed.key === key ? parsed.rows : null
  } catch {
    return null
  }
}

function writeCache(key: string, rows: ForecastRow[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, rows }))
  } catch {
    /* stockage plein ou indisponible */
  }
}

export function useConstructorForecast(year = FORECAST_SOURCE_YEAR) {
  const [state, setState] = useState<ForecastState>({ status: 'loading' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const ac = new AbortController()
    let alive = true
    ;(async () => {
      try {
        const [rounds, schedule, standings] = await Promise.all([
          loadConstructorRoundPoints(year, ac.signal),
          loadForecastSchedule(year, ac.signal),
          getConstructorStandings(year),
        ])
        if (!alive) return
        if (!rounds.length) {
          setState({ status: 'empty', rounds: 0 })
          return
        }
        const current = standingsToRefs(standings.list)
        const key = fingerprint(rounds, schedule, current)
        const cached = readCache(key)
        if (!cached) await new Promise((r) => setTimeout(r, 0))
        if (!alive || ac.signal.aborted) return
        const rows = cached ?? simulateConstructors(rounds, current, schedule)
        if (!alive) return
        if (!cached) writeCache(key, rows)
        setState({
          status: 'ok',
          rows,
          simulations: SIMULATIONS,
          schedule,
          completedRounds: rounds.length,
          year,
        })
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
