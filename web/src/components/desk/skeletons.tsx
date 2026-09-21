const shimmerStyles = `
@keyframes desk-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}

.desk-shimmer {
  background-color: var(--paper);
  background-image: linear-gradient(
    105deg,
    var(--paper) 0%,
    var(--wash) 42%,
    var(--paper) 84%
  );
  background-size: 200% 100%;
  animation: desk-shimmer 1.8s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .desk-shimmer {
    animation-play-state: paused;
  }
}
`

function Shimmer({ className }: { className: string }) {
  return (
    <div
      className={`desk-shimmer border border-[color:var(--line)] bg-[color:var(--paper)] ${className}`}
    />
  )
}

function ThreadPlaceholders() {
  return (
    <div className="space-y-6">
      <Shimmer className="ml-auto h-14 w-[min(24rem,70%)] rounded-2xl" />
      <div className="space-y-3">
        <Shimmer className="h-3 w-36 rounded-full" />
        <Shimmer className="h-28 w-[min(40rem,92%)] rounded-2xl" />
      </div>
      <Shimmer className="h-20 w-[min(32rem,80%)] rounded-2xl" />
    </div>
  )
}

export function ThreadSkeleton() {
  return (
    <div role="status" aria-label="Loading the thread" aria-busy="true">
      <style href="desk-shimmer" precedence="default">
        {shimmerStyles}
      </style>
      <ThreadPlaceholders />
    </div>
  )
}

export function DeskSkeleton() {
  return (
    <div
      className="flex min-h-dvh bg-[color:var(--wash)]"
      role="status"
      aria-label="Opening the desk"
      aria-busy="true"
    >
      <style href="desk-shimmer" precedence="default">
        {shimmerStyles}
      </style>
      <aside className="hidden w-[18.5rem] shrink-0 flex-col gap-3 border-r border-[color:var(--line)] bg-[color:var(--paper)] p-4 md:flex">
        <Shimmer className="h-8 w-28 rounded-xl" />
        <Shimmer className="mt-6 h-10 w-full rounded-xl" />
        <Shimmer className="h-10 w-full rounded-xl" />
        <Shimmer className="h-10 w-full rounded-xl" />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 px-4 py-6 md:px-8">
          <ThreadPlaceholders />
        </div>
        <div className="border-t border-[color:var(--line)] bg-[color:var(--paper)] p-3 md:p-4">
          <Shimmer className="mx-auto h-14 max-w-3xl rounded-2xl" />
        </div>
      </div>
    </div>
  )
}
