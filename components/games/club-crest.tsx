"use client"

import { useState } from "react"

// A club crest from public/crests (downloaded from Transfermarkt, see scripts/fetch-club-crests.mjs),
// or the club name when there is none.
export function ClubCrest({
  id,
  name,
  className = "h-11 w-11 sm:h-14 sm:w-14",
}: {
  id: number
  name: string
  className?: string
}) {
  const [missing, setMissing] = useState(false)
  if (missing) {
    return <span className="text-[11px] sm:text-sm font-bold text-sky-200 leading-tight break-words">{name}</span>
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/crests/${id}.png`}
      alt={name}
      title={name}
      onError={() => setMissing(true)}
      className={`${className} object-contain drop-shadow-md`}
    />
  )
}
