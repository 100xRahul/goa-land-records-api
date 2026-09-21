"use client"

import { useCallback, useEffect } from "react"

import { useEscape } from "@/hooks/use-escape"
import { usePagedIndex } from "@/hooks/use-paged-index"

type FilmUrl = {
  id: string
  url: string
  label: string
}

const frameIndex = (urls: ReadonlyArray<FilmUrl>, activeId: string | null): number => {
  if (activeId === null) {
    return 0
  }

  const found = urls.findIndex((item) => item.id === activeId)

  if (found < 0) {
    return 0
  }

  return found
}

export function FilmLightbox({
  urls,
  activeId,
  onClose,
  onActive,
}: {
  urls: ReadonlyArray<FilmUrl>
  activeId: string | null
  onClose: () => void
  onActive: (id: string) => void
}) {
  const start = frameIndex(urls, activeId)
  const { index, goNext, goPrev, setIndex } = usePagedIndex(urls.length, start)
  const frame = urls[index]
  const paged = urls.length > 1

  useEscape(onClose)

  useEffect(() => {
    if (activeId === null) {
      return
    }

    setIndex(start)
  }, [activeId, setIndex, start])

  const handlePrev = useCallback(() => {
    const previousIndex = index - 1
    const next = urls[previousIndex]

    if (next === undefined) {
      return
    }

    goPrev()
    onActive(next.id)
  }, [goPrev, index, onActive, urls])

  const handleNext = useCallback(() => {
    const nextIndex = index + 1
    const next = urls[nextIndex]

    if (next === undefined) {
      return
    }

    goNext()
    onActive(next.id)
  }, [goNext, index, onActive, urls])

  useEffect(() => {
    if (activeId === null) {
      return
    }

    const previousOverflow = document.body.style.overflow

    document.body.style.overflow = "hidden"

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        handlePrev()

        return
      }

      if (event.key === "ArrowRight") {
        event.preventDefault()
        handleNext()
      }
    }

    window.addEventListener("keydown", onKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [activeId, handleNext, handlePrev])

  if (activeId === null || frame === undefined) {
    return null
  }

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={frame.label}
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/75 backdrop-blur-md"
        aria-label="Close record page"
        onClick={onClose}
      />
      <div className="pointer-events-none relative flex h-full items-center justify-center p-4">
        <figure className="pointer-events-auto flex max-h-full max-w-full flex-col items-center gap-3">
          <img
            src={frame.url}
            alt={frame.label}
            draggable={false}
            className="max-h-[min(85dvh,100%)] max-w-[min(56rem,92vw)] rounded-lg object-contain shadow-2xl"
          />
          <figcaption className="text-[11px] uppercase tracking-wide text-[color:var(--gold)]">
            Page {index + 1} of {urls.length}
          </figcaption>
          {paged ? (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={index === 0}
                className="rounded-2xl border border-white/15 bg-black/20 px-4 py-2 text-sm text-[color:var(--paper)] disabled:opacity-40"
                onClick={handlePrev}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={index >= urls.length - 1}
                className="rounded-2xl border border-white/15 bg-black/20 px-4 py-2 text-sm text-[color:var(--paper)] disabled:opacity-40"
                onClick={handleNext}
              >
                Next
              </button>
            </div>
          ) : null}
        </figure>
      </div>
    </div>
  )
}
