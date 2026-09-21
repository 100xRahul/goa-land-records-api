import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type StageProps = {
  children: ReactNode
  className?: string
}

export function Stage({ children, className }: StageProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[2rem] bg-[color-mix(in_srgb,var(--paper)_80%,transparent)] shadow-inner",
        className
      )}
    >
      {children}
    </div>
  )
}
