"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react"
import { useRouter } from "next/navigation"

import type { DeskChat, DeskProject, DeskSnapshot } from "@/lib/desk"
import { relativeTime } from "@/lib/relative-time"

const otherFolders = (projects: DeskProject[], projectId: string): DeskProject[] => {
  const destinations: DeskProject[] = []

  for (const project of projects) {
    if (project.id === projectId) {
      continue
    }

    destinations.push(project)
  }

  return destinations
}

function RenameField({
  name,
  onCommit,
  onCancel,
}: {
  name: string
  onCommit: (next: string) => void
  onCancel: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  const [draft, setDraft] = useState(name)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      onCommit(draft)
    },
    [draft, onCommit]
  )

  const handleBlur = useCallback(() => {
    if (!cancelled.current) {
      onCommit(draft)
    }
  }, [draft, onCommit])

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault()
        cancelled.current = true
        onCancel()
      }
    },
    [onCancel]
  )

  const handleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setDraft(event.target.value)
  }, [])

  return (
    <form className="min-w-0 flex-1" onSubmit={handleSubmit}>
      <input
        ref={inputRef}
        value={draft}
        aria-label="Folder name"
        className="w-full rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-sm outline-none"
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
    </form>
  )
}

function ChatRow({
  chat,
  active,
  destinations,
  onOpen,
  onMove,
}: {
  chat: DeskChat
  active: boolean
  destinations: DeskProject[]
  onOpen: (id: string) => void
  onMove: (chatId: string, projectId: string) => Promise<void>
}) {
  const handleOpen = useCallback(() => {
    onOpen(chat.id)
  }, [chat.id, onOpen])

  const handleMove = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const projectId = event.target.value

      event.target.value = ""

      if (projectId) {
        void onMove(chat.id, projectId)
      }
    },
    [chat.id, onMove]
  )

  return (
    <li className="group/chat relative">
      <button
        type="button"
        title={chat.title}
        aria-current={active ? "page" : undefined}
        className={`relative w-full rounded-xl px-3 py-2 pr-20 text-left ${active ? "bg-white/[0.09] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] before:absolute before:inset-y-1.5 before:left-1 before:w-[3px] before:rounded-full before:bg-[color:var(--laterite)]" : "hover:bg-white/[0.05]"}`}
        onClick={handleOpen}
      >
        <span className="block truncate text-sm">{chat.title}</span>
        <span className="mt-0.5 block text-[11px] text-[color:var(--gold)]/70">
          {relativeTime(chat.updatedAt)}
        </span>
      </button>
      {destinations.length > 0 ? (
        <select
          aria-label={`Move ${chat.title} to another folder`}
          defaultValue=""
          className="absolute top-1/2 right-2 max-w-[7.5rem] -translate-y-1/2 truncate rounded-full border-0 bg-white/5 py-0.5 pr-1 pl-2 text-[10px] text-[color:var(--gold)] opacity-0 ring-1 ring-inset ring-white/10 outline-none group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 max-md:opacity-100"
          onChange={handleMove}
          onClick={(event) => event.stopPropagation()}
        >
          <option value="" disabled>
            Move
          </option>
          {destinations.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      ) : null}
    </li>
  )
}

function FolderSection({
  project,
  chats,
  chatId,
  renaming,
  destinations,
  onRename,
  onCancelRename,
  onCommitRename,
  onCreateChat,
  onOpenChat,
  onMoveChat,
}: {
  project: DeskProject
  chats: DeskChat[]
  chatId: string | undefined
  renaming: boolean
  destinations: DeskProject[]
  onRename: (projectId: string) => void
  onCancelRename: () => void
  onCommitRename: (projectId: string, name: string) => Promise<void>
  onCreateChat: (projectId: string) => Promise<void>
  onOpenChat: (id: string) => void
  onMoveChat: (chatId: string, projectId: string) => Promise<void>
}) {
  const handleRename = useCallback(() => {
    onRename(project.id)
  }, [onRename, project.id])

  const handleCommit = useCallback(
    (name: string) => {
      void onCommitRename(project.id, name)
    },
    [onCommitRename, project.id]
  )

  const handleNewLookup = useCallback(() => {
    void onCreateChat(project.id)
  }, [onCreateChat, project.id])

  return (
    <section className="mb-4">
      <div className="group/folder mb-1.5 flex items-center gap-2 px-1">
        {renaming ? (
          <RenameField name={project.name} onCommit={handleCommit} onCancel={onCancelRename} />
        ) : (
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium" title={project.name}>
            {project.name}
          </h2>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {renaming ? null : (
            <button
              type="button"
              className="rounded-full px-2 py-0.5 text-[10px] tracking-wide text-[color:var(--gold)]/80 opacity-0 group-focus-within/folder:opacity-100 group-hover/folder:opacity-100 max-md:opacity-100"
              onClick={handleRename}
            >
              Rename
            </button>
          )}
          <button
            type="button"
            className="rounded-full px-2.5 py-0.5 text-[10px] tracking-wide text-[color:var(--gold)]/85 ring-1 ring-inset ring-white/10 hover:bg-white/5"
            onClick={handleNewLookup}
          >
            New
          </button>
        </div>
      </div>
      {chats.length === 0 ? (
        <p className="px-3 py-2 text-xs text-[color:var(--gold)]/55">No lookups yet</p>
      ) : (
        <ul className="space-y-0.5">
          {chats.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              active={chat.id === chatId}
              destinations={destinations}
              onOpen={onOpenChat}
              onMove={onMoveChat}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

export function Sidebar({
  snapshot,
  chatId,
  open,
  onClose,
  onRefresh,
}: {
  snapshot: DeskSnapshot
  chatId: string | undefined
  open: boolean
  onClose: () => void
  onRefresh: () => Promise<void>
}) {
  const router = useRouter()
  const renameLock = useRef(false)
  const [folderName, setFolderName] = useState("")
  const [renamingId, setRenamingId] = useState<string | null>(null)

  const chatsByProject = useMemo(() => {
    const grouped = new Map<string, DeskChat[]>()

    for (const chat of snapshot.chats) {
      const existing = grouped.get(chat.projectId)

      if (existing) {
        existing.push(chat)
      } else {
        grouped.set(chat.projectId, [chat])
      }
    }

    return grouped
  }, [snapshot.chats])

  const createProject = useCallback(async () => {
    if (!folderName.trim()) {
      return
    }

    await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: folderName }),
    })
    setFolderName("")
    await onRefresh()
  }, [folderName, onRefresh])

  const createChat = useCallback(
    async (projectId: string) => {
      const response = await fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      })

      // SAFETY: POST /api/chats returns { id, projectId, title } on success.
      const body = (await response.json()) as { id?: string }

      if (body.id) {
        onClose()
        router.push(`/desk/${body.id}`)
        await onRefresh()
      }
    },
    [onClose, onRefresh, router]
  )

  const signOut = useCallback(async () => {
    await fetch("/api/auth", { method: "DELETE" })
    router.push("/")
  }, [router])

  const handleAddFolder = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      void createProject()
    },
    [createProject]
  )

  const handleFolderName = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setFolderName(event.target.value)
  }, [])

  const openChat = useCallback(
    (id: string) => {
      onClose()
      router.push(`/desk/${id}`)
    },
    [onClose, router]
  )

  const startRename = useCallback((projectId: string) => {
    setRenamingId(projectId)
  }, [])

  const cancelRename = useCallback(() => {
    setRenamingId(null)
  }, [])

  const commitRename = useCallback(
    async (projectId: string, nextName: string) => {
      if (renameLock.current) {
        return
      }

      const name = nextName.trim()
      const current = snapshot.projects.find((project) => project.id === projectId)

      if (!name || current?.name === name) {
        setRenamingId(null)

        return
      }

      renameLock.current = true

      try {
        const response = await fetch(`/api/projects/${projectId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        })

        if (!response.ok) {
          return
        }

        setRenamingId(null)
        await onRefresh()
      } finally {
        renameLock.current = false
      }
    },
    [onRefresh, snapshot.projects]
  )

  const moveChat = useCallback(
    async (id: string, projectId: string) => {
      await fetch(`/api/chats/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      })
      await onRefresh()
    },
    [onRefresh]
  )

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/35 backdrop-blur-md md:hidden"
          aria-label="Close folders"
          onClick={onClose}
        />
      ) : null}
      <aside
        aria-label="Client folders"
        className={`fixed top-[max(0.5rem,env(safe-area-inset-top))] bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-[max(0.5rem,env(safe-area-inset-left))] z-40 flex w-[min(18.75rem,calc(100vw-1.25rem))] min-h-0 shrink-0 flex-col overflow-hidden rounded-[1.5rem] bg-[color:var(--sidebar)] text-[color:var(--paper)] shadow-[inset_1px_1px_0_rgba(255,255,255,0.08),inset_-12px_0_28px_rgba(0,0,0,0.22)] ring-1 ring-white/10 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:static md:inset-auto md:h-full md:w-[18.5rem] md:rounded-none md:translate-x-0 md:shadow-[inset_-18px_0_32px_rgba(0,0,0,0.18),inset_1px_0_0_rgba(255,255,255,0.06)] md:ring-0 ${open ? "translate-x-0" : "max-md:-translate-x-[calc(100%+1.25rem)] max-md:pointer-events-none"}`}
      >
        <div className="relative bg-[linear-gradient(180deg,rgba(255,255,255,0.07)_0%,transparent_42%)] px-4 pt-5 pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] tracking-[0.22em] text-[color:var(--gold)]/80 uppercase">
                Goa
              </p>
              <p className="font-serif text-[1.65rem] leading-tight">RoR Desk</p>
              <p className="mt-1 truncate text-xs text-[color:var(--gold)]/70">{snapshot.clerkName}</p>
            </div>
            <button
              type="button"
              className="rounded-full px-2 py-1 text-[11px] text-[color:var(--gold)]/80 md:hidden"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
        <div className="mx-2 mb-2 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl bg-black/20 px-2 py-3 shadow-[inset_0_1px_10px_rgba(0,0,0,0.28)]">
          {snapshot.projects.length === 0 ? (
            <p className="px-2 text-sm text-[color:var(--gold)]/80">
              Make a client folder, then start a lookup inside it.
            </p>
          ) : null}
          {snapshot.projects.map((project) => (
            <FolderSection
              key={project.id}
              project={project}
              chats={chatsByProject.get(project.id) ?? []}
              chatId={chatId}
              renaming={renamingId === project.id}
              destinations={otherFolders(snapshot.projects, project.id)}
              onRename={startRename}
              onCancelRename={cancelRename}
              onCommitRename={commitRename}
              onCreateChat={createChat}
              onOpenChat={openChat}
              onMoveChat={moveChat}
            />
          ))}
        </div>
        <div className="space-y-2 border-t border-white/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3">
          <form className="flex gap-2" onSubmit={handleAddFolder}>
            <input
              value={folderName}
              placeholder="Client name"
              className="min-w-0 flex-1 rounded-full border border-white/12 bg-black/25 px-3 py-2 text-sm outline-none"
              onChange={handleFolderName}
            />
            <button type="submit" className="rounded-full bg-[color:var(--laterite)] px-3 text-sm">
              Add
            </button>
          </form>
          <button
            type="button"
            className="w-full px-1 py-1.5 text-left text-xs text-[color:var(--gold)]/80"
            onClick={signOut}
          >
            Sign out
          </button>
        </div>
      </aside>
    </>
  )
}
