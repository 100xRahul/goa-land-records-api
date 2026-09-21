"use client"

import { useState } from "react"

import type { RecordPage } from "@/lib/record-pages"

export function RecordPages({ pages, mapUrl }: { pages: ReadonlyArray<RecordPage>; mapUrl: string | null }) {
  const [active, setActive] = useState<string | null>(null)

  if (pages.length === 0 && mapUrl === null) {
    return null
  }

  return (
    <div className="mt-3 space-y-3">
      {pages.length > 0 ? (
        <div className="flex snap-x gap-3 overflow-x-auto pb-1 md:grid md:grid-cols-2 md:overflow-visible">
          {pages.map((page) => (
            <button
              key={page.mediaId}
              type="button"
              className="min-w-[18rem] snap-start overflow-hidden rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] text-left shadow-sm md:min-w-0"
              onClick={() => setActive(page.mediaId)}
            >
              <img
                src={page.url}
                alt={`Record page ${page.page}`}
                className="h-auto w-full bg-[color:var(--wash)]"
              />
              <span className="block px-3 py-2 text-[11px] uppercase tracking-wide text-[color:var(--muted)]">
                Page {page.page}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {mapUrl ? (
        <a
          href={mapUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex text-sm text-[color:var(--laterite)] underline"
        >
          Open plot map PDF
        </a>
      ) : null}
      {active ? (
        <button
          type="button"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setActive(null)}
        >
          <img
            src={pages.find((page) => page.mediaId === active)?.url}
            alt="Record page"
            className="max-h-full max-w-full rounded-lg"
          />
        </button>
      ) : null}
    </div>
  )
}
