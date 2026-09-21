"use client"

import { useCallback, useMemo, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"

import type { DeskChat, DeskSnapshot } from "@/lib/desk"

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
  const [folderName, setFolderName] = useState("")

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

  const openChat = useCallback(
    (id: string) => {
      onClose()
      router.push(`/desk/${id}`)
    },
    [onClose, router]
  )

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          aria-label="Close folders"
          onClick={onClose}
        />
      ) : null}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[18.5rem] flex-col border-r border-[color:var(--line)] bg-[color:var(--sidebar)] text-[color:var(--paper)] transition-transform md:static md:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="px-4 py-5">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--gold)]">Goa</p>
          <h1 className="font-serif text-2xl">RoR Desk</h1>
          <p className="mt-1 text-xs text-[color:var(--gold)]">{snapshot.clerkName}</p>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {snapshot.projects.length === 0 ? (
            <p className="px-1 text-sm text-[color:var(--gold)]">
              Make a client folder, then start a lookup inside it.
            </p>
          ) : null}
          {snapshot.projects.map((project) => (
            <section key={project.id} className="mb-5">
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <h2 className="text-sm font-medium">{project.name}</h2>
                <button
                  type="button"
                  className="text-[11px] uppercase tracking-wide text-[color:var(--gold)]"
                  onClick={() => createChat(project.id)}
                >
                  New
                </button>
              </div>
              <ul className="space-y-1">
                {(chatsByProject.get(project.id) ?? []).map((chat) => (
                  <li key={chat.id}>
                    <button
                      type="button"
                      className={`w-full rounded-xl px-3 py-2 text-left text-sm ${chat.id === chatId ? "bg-[color:var(--laterite)]" : "hover:bg-white/10"}`}
                      onClick={() => openChat(chat.id)}
                    >
                      {chat.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="space-y-2 border-t border-white/10 p-3">
          <form className="flex gap-2" onSubmit={handleAddFolder}>
            <input
              value={folderName}
              placeholder="Client name"
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm outline-none"
              onChange={(event) => setFolderName(event.target.value)}
            />
            <button type="submit" className="rounded-xl bg-[color:var(--laterite)] px-3 text-sm">
              Add
            </button>
          </form>
          <button type="button" className="w-full px-1 py-2 text-left text-xs text-[color:var(--gold)]" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>
    </>
  )
}
