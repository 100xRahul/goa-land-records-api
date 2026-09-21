"use client"

export function ChatHeader({
  folderName,
  chatTitle,
  onOpenFolders,
}: {
  folderName: string
  chatTitle: string
  onOpenFolders: () => void
}) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-[color:var(--line)]/80 bg-[color:var(--paper)]/55 px-3 backdrop-blur-xl">
      <button
        type="button"
        className="rounded-full px-2.5 py-1 text-xs text-[color:var(--muted)] ring-1 ring-inset ring-[color:var(--line)] md:hidden"
        onClick={onOpenFolders}
      >
        Folders
      </button>
      <div className="flex min-w-0 items-center gap-2">
        <span className="max-w-[40%] truncate text-xs text-[color:var(--muted)]">{folderName}</span>
        <span className="text-[color:var(--line)]" aria-hidden="true">
          /
        </span>
        <p className="truncate text-sm font-medium tracking-tight">{chatTitle}</p>
      </div>
    </header>
  )
}
