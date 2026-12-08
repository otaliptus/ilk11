import { flagCode } from "@/lib/games/flags"

// A small SVG flag, or the country name when there is none.
export function Flag({ country, className = "h-3 w-4" }: { country: string; className?: string }) {
  const code = flagCode(country)
  if (!code) return <span className="text-[10px] text-slate-300">{country}</span>
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/flags/${code}.svg`} alt={country} title={country} className={`${className} rounded-[2px] object-cover shadow`} />
}
