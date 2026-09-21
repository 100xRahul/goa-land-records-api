"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { UIMessage } from "ai"

export const useChatMessages = (chatId: string | undefined) => {
  const router = useRouter()
  const [trackedChatId, setTrackedChatId] = useState(chatId)
  const [messages, setMessages] = useState<UIMessage[] | null>(chatId ? null : [])
  const [error, setError] = useState<string | null>(null)

  if (trackedChatId !== chatId) {
    setTrackedChatId(chatId)
    setMessages(chatId ? null : [])
    setError(null)
  }

  useEffect(() => {
    if (!chatId) {
      return
    }

    let cancelled = false

    const load = async () => {
      const response = await fetch(`/api/chats/${chatId}`)

      if (cancelled) {
        return
      }

      if (response.status === 401) {
        router.replace("/")

        return
      }

      if (!response.ok) {
        setError("That chat could not be opened.")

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
