import { emptyDesk, paidCopyHint } from "@/lib/desk-copy"

import { Stage } from "./stage"

type EmptyLandingProps = {
  mobileHint?: boolean
}

export function EmptyLanding({ mobileHint }: EmptyLandingProps) {
  return (
    <Stage className="flex flex-1 flex-col items-center justify-center px-10 py-24 text-center md:px-16 md:py-32">
      <div className="max-w-lg">
        <h1 className="font-serif text-[clamp(2.2rem,4vw,3.4rem)] tracking-tight text-[color:var(--ink)]">
          The folder is the client
        </h1>
        <p className="mt-8 text-[15px] leading-7 text-[color:var(--ink)]">{emptyDesk}</p>
        <p className="mt-6 text-sm leading-6 text-[color:var(--muted)]">{paidCopyHint}</p>
        {mobileHint ? (
          <p className="mt-12 text-xs tracking-[0.14em] text-[color:var(--muted)]">Tap Folders…</p>
        ) : null}
      </div>
    </Stage>
  )
}
