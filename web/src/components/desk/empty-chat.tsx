"use client"

const starters = [
  "Form I & XIV for Durbhat in Ponda, survey 15 subdiv 1",
  "Which villages are in Bardez?",
  "Property Register for a plot in Mapusa",
] as const

export function EmptyChat({
  onStarter,
}: {
  onStarter: (prompt: string) => void
}) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <p className="font-serif text-[clamp(2.1rem,5vw,3.15rem)] leading-[1.08] tracking-tight text-[color:var(--ink)]">
        Look up a Goa land record
      </p>
      <div className="mt-8 flex flex-wrap gap-2">
        {starters.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="rounded-full border border-[color:var(--line)] bg-[color:var(--wash)]/80 px-4 py-2 text-left text-sm text-[color:var(--ink)] transition-colors hover:border-[color:var(--laterite)] hover:bg-[color:var(--paper)]"
            onClick={() => onStarter(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  )
}
