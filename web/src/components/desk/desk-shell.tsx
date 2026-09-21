"use client"

import { useCallback, useState } from "react"

import { ChatPane } from "./chat-pane"
import { Sidebar } from "./sidebar"
import { useChatMessages } from "@/hooks/use-chat-messages"
import { useDeskSnapshot } from "@/hooks/use-desk-snapshot"

export function DeskShell({ chatId }: { chatId?: string }) {
  const { snapshot, error: snapshotError, refresh } = useDeskSnapshot()
  const { messages, error: chatError } = useChatMessages(chatId)
  const [drawer, setDrawer] = useState(false)

  const closeDrawer = useCallback(() => {
    setDrawer(false)
  }, [])

  const openDrawer = useCallback(() => {
    setDrawer(true)
  }, [])

  if (snapshot === null || messages === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[color:var(--wash)] text-sm text-[color:var(--muted)]">
        Opening the desk…
      </div>
    )
  }

  const error = snapshotError ?? chatError

  return (
    <div className="flex min-h-dvh bg-[color:var(--wash)] text-[color:var(--ink)]">
      <Sidebar
        snapshot={snapshot}
        chatId={chatId}
        open={drawer}
        onClose={closeDrawer}
        onRefresh={refresh}
      />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-[color:var(--line)] px-4 py-3 md:hidden">
          <button
            type="button"
            className="rounded-lg border border-[color:var(--line)] px-3 py-1 text-sm"
            onClick={openDrawer}
          >
            Folders
          </button>
          <span className="font-serif text-lg">RoR Desk</span>
        </header>
        {error ? (
          <p className="px-4 py-2 text-sm text-red-800" role="alert">
            {error}
          </p>
        ) : null}
        {chatId ? (
          <ChatPane
            key={chatId}
            chatId={chatId}
            initialMessages={messages}
            onRefresh={refresh}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <p className="font-serif text-3xl">Client folders on the left</p>
            <p className="mt-3 max-w-md text-sm leading-6 text-[color:var(--muted)]">
              Group lookups by client, then open a chat. Attach paid copies or let the desk fetch
              Form I & XIV. Record pages stay in the thread after you leave.
            </p>
            <p className="mt-4 text-sm text-[color:var(--muted)] md:hidden">
              Tap Folders to add a client and start a lookup.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
