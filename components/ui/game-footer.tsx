import { HomeLink } from "@/components/ui/home-link"
import { ILK10_PATH, ILK11_PATH } from "@/lib/routes"

export interface GameFooterProps {
  currentGame: "ilk11" | "ilk10"
}

const FOOTER_LINK_CLASS =
  "inline-flex min-h-6 items-center gap-1.5 py-1 hover:text-white transition-colors"

export function GameFooter({ currentGame }: GameFooterProps) {
  const sibling =
    currentGame === "ilk11"
      ? {
          href: ILK10_PATH,
          badge: "10",
          label: "İlk10",
          badgeClass: "border-emerald-400/50 text-emerald-300",
        }
      : {
          href: ILK11_PATH,
          badge: "11",
          label: "İlk11",
          badgeClass: "border-sky-400/50 text-sky-300",
        }

  return (
    <footer className="w-full pt-2 pb-1 flex justify-center">
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-1.5 rounded-2xl sm:rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-sm leading-none text-slate-200 backdrop-blur-sm">
        <HomeLink variant="inline" native className="min-h-6 py-1" />
        <a href={sibling.href} className={FOOTER_LINK_CLASS}>
          <span
            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${sibling.badgeClass}`}
          >
            {sibling.badge}
          </span>
          {sibling.label}
        </a>
        <a
          href="https://github.com/otaliptus/ilk11"
          target="_blank"
          rel="noopener noreferrer"
          className={FOOTER_LINK_CLASS}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-current">
            <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2.2c-3.2.69-3.87-1.35-3.87-1.35-.52-1.32-1.28-1.67-1.28-1.67-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.72-1.54-2.56-.29-5.25-1.28-5.25-5.72 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.24 2.76.12 3.05.73.81 1.17 1.84 1.17 3.1 0 4.45-2.69 5.43-5.26 5.72.41.36.78 1.06.78 2.14v3.17c0 .31.21.66.8.55A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
          </svg>
          otaliptus/ilk11
        </a>
        <a
          href="https://x.com/otaliptus"
          target="_blank"
          rel="noopener noreferrer"
          className={FOOTER_LINK_CLASS}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-current">
            <path d="M18.901 1.153h3.68l-8.04 9.188L24 22.847h-7.406l-5.8-7.584-6.639 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932 6.064-6.933zM17.61 20.644h2.039L6.486 3.24H4.298l13.312 17.404z" />
          </svg>
          @otaliptus
        </a>
      </div>
    </footer>
  )
}
