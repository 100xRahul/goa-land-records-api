"use client"

import { PulseOrb } from "./pulse-orb"

export function ThreadStatus({
  label,
  wait,
}: {
  label: string
  wait: string | null
}) {
  const caption = wait === null ? label : `${label} · ${wait}`

  return <PulseOrb label={caption} />
}
