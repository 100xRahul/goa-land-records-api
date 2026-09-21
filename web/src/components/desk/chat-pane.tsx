"use client"

import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport, type ChatStatus, type UIMessage } from "ai"
import { useCallback, useEffect, useMemo, useRef } from "react"

import type { PromptInputMessage } from "@/components/ai-elements/prompt-input"
import { Composer } from "./composer"
import { EmptyChat } from "./empty-chat"
import { MessageBubble } from "./message-bubble"
import { ThreadStatus } from "./thread-status"

const isBusy = (status: ChatStatus): boolean =>
  status === "submitted" || status === "streaming"

export function ChatPane({
  chatId,
  initialMessages,
  onRefresh,
}: {
  chatId: string
  initialMessages: UIMessage[]
  onRefresh: () => Promise<void>
}) {
  const threadRef = useRef<HTMLDivElement>(null)

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest({ messages, id }) {
          return {
            body: {
              id,
              message: messages[messages.length - 1],
            },
          }
        },
      }),
    []
  )

  const { messages, sendMessage, status, stop, error } = useChat({
    id: chatId,
    messages: initialMessages,
    transport,
  })

  const previousStatus = useRef(status)

  useEffect(() => {
    const node = threadRef.current

    if (node === null) {
      return
    }

    const frame = window.requestAnimationFrame(() => {
      node.scrollTo({ top: node.scrollHeight, behavior: "smooth" })
    })

    return () => {
      window.cancelAnimationFrame(frame)
    }
  }, [messages, status])

  useEffect(() => {
    const previous = previousStatus.current

    previousStatus.current = status

    let cancelled = false

    if ((previous === "submitted" || previous === "streaming") && status === "ready") {
      void onRefresh().then(() => {
        if (cancelled) {
          return
        }
      })
    }

    return () => {
      cancelled = true
    }
  }, [status, onRefresh])

  const handleSend = useCallback(
    async (message: PromptInputMessage) => {
      const text = message.text.trim()
      const files = message.files

      await sendMessage({
        text: text.length > 0 ? text : "Please read the attached land record.",
        files,
      })
    },
    [sendMessage]
  )

  const handleStarter = useCallback(
    (prompt: string) => {
      void sendMessage({ text: prompt })
    },
    [sendMessage]
  )

  const lastMessage = messages[messages.length - 1]

  const waitingForAssistant =
    messages.length > 0 && isBusy(status) && (lastMessage === undefined || lastMessage.role === "user")

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-[color:var(--paper)]">
      <div
        ref={threadRef}
        id="ror-thread"
        className="min-h-0 flex-1 overflow-y-auto"
        role="log"
        aria-live="polite"
      >
        <div className="mx-auto w-full max-w-3xl space-y-10 px-5 py-10 pb-36 md:px-8">
          {messages.length === 0 ? (
            <div className="flex min-h-[min(28rem,68vh)] items-center">
              <EmptyChat onStarter={handleStarter} />
            </div>
          ) : (
            messages.map((message) => <MessageBubble key={message.id} message={message} />)
          )}
          {waitingForAssistant ? <ThreadStatus label="Looking up" wait="20–40s" /> : null}
          {error ? (
            <p className="text-sm text-red-800" role="alert">
              {error.message}
            </p>
          ) : null}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[color:var(--paper)] from-35% via-[color:var(--paper)]/80 to-transparent pt-16">
        <div className="pointer-events-auto px-4 pb-4 md:px-8 md:pb-6">
          <Composer status={status} onSend={handleSend} onStop={stop} />
        </div>
      </div>
      {isBusy(status) ? (
        <p className="sr-only" aria-live="polite">
          Looking up the record
        </p>
      ) : null}
    </div>
  )
}
