"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { UIMessage } from "ai"

export const useChatMessages = (chatId: string | undefined) => {
  const router = useRouter()
  const [messages, setMessages] = useState<UIMessage[] | null>(chatId ? null : [])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!chatId) {
      setMessages([])
      setError(null)

      return
    }

    let cancelled = false

    const load = async () => {
      const response = await fetch(`/api/chats/${chatId}`)

      if (response.status === 401) {
        router.replace("/")

        return
      }

      if (!response.ok) {
        if (!cancelled) {
          setError("That chat could not be opened.")
        }

        return
      }

      // SAFETY: GET /api/chats/:id returns { messagesJson: string } from SQLite.
      const body = (await response.json()) as { messagesJson: string }

      // SAFETY: this desk persists UIMessage arrays as JSON in SQLite.
      const parsed = JSON.parse(body.messagesJson) as UIMessage[]

      if (!cancelled) {
        setMessages(parsed)
        setError(null)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [chatId, router])

  return { messages, error }
}
