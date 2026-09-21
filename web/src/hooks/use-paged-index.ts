"use client"

import { useCallback, useEffect, useState } from "react"

const clampIndex = (value: number, length: number): number => {
  if (length <= 0) {
    return 0
  }

  if (value < 0) {
    return 0
  }

  const last = length - 1

  if (value > last) {
    return last
  }

  return value
}

export const usePagedIndex = (length: number, initial = 0) => {
  const [index, setIndexState] = useState(() => clampIndex(initial, length))

  useEffect(() => {
    setIndexState((current) => clampIndex(current, length))
  }, [length])

  const setIndex = useCallback((next: number) => {
    setIndexState(clampIndex(next, length))
  }, [length])

  const goNext = useCallback(() => {
    setIndexState((current) => clampIndex(current + 1, length))
  }, [length])

  const goPrev = useCallback(() => {
    setIndexState((current) => clampIndex(current - 1, length))
  }, [length])

  return { index, goNext, goPrev, setIndex }
}
