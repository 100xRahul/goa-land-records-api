"use client"

import { useChat } from "@ai-sdk/react"
import { DefaultChatTransport, type ChatStatus, type UIMessage } from "ai"
import { useCallback, useEffect, useMemo, useRef } from "react"

import type { PromptInputMessage } from "@/components/ai-elements/prompt-input"
import { Composer } from "./composer"
import { MessageBubble } from "./message-bubble"

const starters = [
  "Form I & XIV for Durbhat in Ponda, survey 15 subdiv 1",
  "Which villages are in Bardez?",
  "Property Register for a plot in Mapusa",
]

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
    const node = document.getElementById("ror-thread")

    node?.scrollTo({ top: node.scrollHeight, behavior: "smooth" })
  }, [messages, status])

  useEffect(() => {
    const previous = previousStatus.current

    previousStatus.current = status

    if ((previous === "submitted" || previous === "streaming") && status === "ready") {
      void onRefresh()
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        id="ror-thread"
        className="flex-1 space-y-6 overflow-y-auto px-4 py-6 md:px-8"
        role="log"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="mx-auto max-w-xl pt-10">
            <p className="font-serif text-3xl text-[color:var(--ink)]">Look up a Goa land record</p>
            <p className="mt-3 text-sm leading-6 text-[color:var(--muted)]">
              Ask for Form I & XIV or the Property Register, or attach a paid copy you already
              downloaded. Page images stay in this thread.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              {starters.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] px-4 py-3 text-left text-sm hover:border-[color:var(--laterite)]"
                  onClick={() => handleStarter(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => <MessageBubble key={message.id} message={message} />)
        )}
        {error ? (
          <p className="text-sm text-red-800" role="alert">
            {error.message}
          </p>
        ) : null}
      </div>
      <Composer status={status} onSend={handleSend} onStop={stop} />
      {isBusy(status) ? (
        <p className="sr-only" aria-live="polite">
          Looking up the record
        </p>
      ) : null}
    </div>
  )
}
