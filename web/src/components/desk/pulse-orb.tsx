const pulseOrbStyles = `
@keyframes pulse-orb {
  0%,
  100% {
    opacity: 0.64;
    transform: scale(0.92);
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--laterite) 42%, transparent);
  }

  50% {
    opacity: 1;
    transform: scale(1);
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--laterite) 0%, transparent);
  }
}

.pulse-orb {
  display: inline-block;
  width: 10px;
  height: 10px;
  flex-shrink: 0;
  border-radius: 9999px;
  background: var(--laterite);
  animation: pulse-orb 2s ease-in-out infinite;
  transform-origin: center;
}

@media (prefers-reduced-motion: reduce) {
  .pulse-orb {
    animation: none;
    opacity: 1;
    transform: none;
    box-shadow: none;
  }
}
`

type PulseOrbProps = {
  label: string
}

export function PulseOrb({ label }: PulseOrbProps) {
  return (
    <div
      className="flex items-center gap-2.5 text-sm text-[color:var(--muted)]"
      role="status"
    >
      <style href="pulse-orb" precedence="default">
        {pulseOrbStyles}
      </style>
      <span className="pulse-orb" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}
