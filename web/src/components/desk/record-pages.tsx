"use client"

import { useCallback, useMemo, useState } from "react"

import type { RecordPage } from "@/lib/record-pages"
import { FilmLightbox } from "./film-lightbox"

export function RecordPages({
  pages,
  mapUrl,
}: {
  pages: ReadonlyArray<RecordPage>
  mapUrl: string | null
}) {
  const [activeId, setActiveId] = useState<string | null>(null)

  const frames = useMemo(() => {
    const urls: Array<{ id: string; url: string; label: string }> = []

    for (const page of pages) {
      urls.push({
        id: page.mediaId,
        url: page.url,
        label: `Record page ${String(page.page)}`,
      })
    }

    return urls
  }, [pages])

  const closeLightbox = useCallback(() => {
    setActiveId(null)
  }, [])

  const openLightbox = useCallback((mediaId: string) => {
    setActiveId(mediaId)
  }, [])

  if (pages.length === 0 && mapUrl === null) {
    return null
  }

  return (
    <div className="mt-4 space-y-3">
      {pages.length > 0 ? (
        <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
          {pages.map((page) => {
            const selected = activeId === page.mediaId

            return (
              <button
                key={page.mediaId}
                type="button"
                className={`w-36 shrink-0 snap-start overflow-hidden rounded-xl border text-left shadow-sm transition-colors ${
                  selected
                    ? "border-[color:var(--laterite)]"
                    : "border-[color:var(--line)] hover:border-[color:var(--laterite)]"
                }`}
                onClick={() => openLightbox(page.mediaId)}
              >
                <img
                  src={page.url}
                  alt={`Record page ${String(page.page)}`}
                  className="aspect-[3/4] h-auto w-full bg-[color:var(--wash)] object-cover"
                />
                <span className="block px-2.5 py-1.5 text-[11px] uppercase tracking-wide text-[color:var(--muted)]">
                  Page {page.page}
                </span>
              </button>
            )
          })}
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
      <FilmLightbox
        urls={frames}
        activeId={activeId}
        onClose={closeLightbox}
        onActive={setActiveId}
      />
    </div>
  )
}
