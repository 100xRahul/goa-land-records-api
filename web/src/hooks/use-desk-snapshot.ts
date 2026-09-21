"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"

import type { DeskSnapshot } from "@/lib/desk"

export const useDeskSnapshot = () => {
  const router = useRouter()
  const mounted = useRef(true)
  const [snapshot, setSnapshot] = useState<DeskSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const response = await fetch("/api/desk")

    if (!mounted.current) {
      return
    }

    if (response.status === 401) {
      router.replace("/")

      return
    }

    if (!response.ok) {
      setError("The desk could not load your folders.")

      return
    }

    // SAFETY: GET /api/desk returns the DeskSnapshot this client defined.
    const body = (await response.json()) as DeskSnapshot

    if (!mounted.current) {
      return
    }

    setSnapshot(body)
    setError(null)
  }, [router])

  useEffect(() => {
    mounted.current = true
    void refresh()

    return () => {
      mounted.current = false
    }
  }, [refresh])

  return { snapshot, error, refresh }
}
