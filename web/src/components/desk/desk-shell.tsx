"use client"

import { useCallback, useMemo, useState } from "react"

import { ChatHeader } from "./chat-header"
import { ChatPane } from "./chat-pane"
import { EmptyDesk } from "./empty-desk"
import { Sidebar } from "./sidebar"
import { DeskSkeleton } from "./skeletons"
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

  const activeChat = useMemo(
    () => snapshot?.chats.find((chat) => chat.id === chatId),
    [snapshot, chatId]
  )

  const activeFolder = useMemo(
    () => snapshot?.projects.find((project) => project.id === activeChat?.projectId),
    [snapshot, activeChat]
  )

  if (snapshot === null) {
    return <DeskSkeleton />
  }

  const error = snapshotError ?? chatError

  return (
    <div className="flex h-dvh flex-col bg-[color:var(--wash)] p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] md:p-3">
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-[1.75rem] border border-[color:var(--line)] bg-[color:var(--paper)] shadow-[0_24px_80px_rgba(28,20,16,0.12)]">
        <Sidebar
          snapshot={snapshot}
          chatId={chatId}
          open={drawer}
          onClose={closeDrawer}
          onRefresh={refresh}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {chatId ? (
            <ChatHeader
              folderName={activeFolder?.name ?? "Client"}
              chatTitle={activeChat?.title ?? "Lookup"}
              onOpenFolders={openDrawer}
            />
          ) : (
            <div className="flex h-11 shrink-0 items-center gap-3 px-3 md:hidden">
              <button
                type="button"
                className="rounded-full px-2.5 py-1 text-xs text-[color:var(--muted)] ring-1 ring-inset ring-[color:var(--line)]"
                onClick={openDrawer}
              >
                Folders
              </button>
              <span className="font-serif text-lg tracking-tight">RoR Desk</span>
            </div>
          )}
          {error ? (
            <p className="px-4 py-2 text-sm text-red-800" role="alert">
              {error}
            </p>
          ) : null}
          {chatId && messages !== null ? (
            <ChatPane
              key={chatId}
              chatId={chatId}
              initialMessages={messages}
              onRefresh={refresh}
            />
          ) : chatId ? (
            <div className="flex flex-1 items-center justify-center text-sm text-[color:var(--muted)]">
              Opening lookup…
            </div>
          ) : (
            <EmptyDesk />
          )}
        </div>
      </div>
    </div>
  )
}
