/* État « séance en cours, pas de chronos en direct » : message clair + lien texte vers la page officielle. */
export const OFFICIAL_TIMING_URL = 'https://www.formula1.com/en/timing/f1-live'

export function OfficialTimingLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={OFFICIAL_TIMING_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-sm text-white underline underline-offset-4 decoration-white/30 transition-colors hover:decoration-white ${className}`}
    >
      Voir les chronos officiels
    </a>
  )
}

/** Carte ou page : jamais vide, jamais de logo / image / iframe officiels. */
export default function SessionLiveUnavailable({ variant = 'page', kicker = true }: { variant?: 'page' | 'panel'; kicker?: boolean }) {
  const title = 'Séance en cours'
  const text = 'Les chronos en direct ne sont pas disponibles pendant la séance.'
  if (variant === 'panel') {
    return (
      <div className="rounded-[1.75rem] border border-[#232425] bg-[#0c0d0e] flex min-h-56 flex-col items-center justify-center gap-5 px-6 py-16 text-center" role="status">
        <h2 className="text-white text-xl sm:text-2xl font-medium tracking-[-0.03em]">{title}</h2>
        <p className="text-[15px] text-[#939494] max-w-md leading-relaxed">{text}</p>
        <OfficialTimingLink />
      </div>
    )
  }
  return (
    <section className="app-wrap pt-10 sm:pt-14 pb-12" role="status">
      {kicker && <p className="kicker">Live</p>}
      <h2 className={`text-gradient text-[2.5rem] sm:text-[4rem] font-medium tracking-[-0.04em] leading-[1.04] ${kicker ? 'mt-5' : ''}`}>{title}</h2>
      <p className="mt-6 text-zinc-400 max-w-2xl text-base sm:text-lg leading-relaxed">{text}</p>
      <p className="mt-8"><OfficialTimingLink /></p>
    </section>
  )
}
