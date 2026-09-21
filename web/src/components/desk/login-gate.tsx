"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"

export function LoginGate() {
  const router = useRouter()
  const [name, setName] = useState("")
  const [passphrase, setPassphrase] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    let cancelled = false

    const check = async () => {
      const response = await fetch("/api/desk")

      if (cancelled) {
        return
      }

      if (response.ok) {
        router.replace("/desk")

        return
      }

      setChecking(false)
    }

    void check()

    return () => {
      cancelled = true
    }
  }, [router])

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      setPending(true)
      setError(null)

      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, passphrase }),
      })

      // SAFETY: POST /api/auth returns { error } on failure and { ok, clerkName } on success.
      const body = (await response.json()) as { error?: string }

      setPending(false)

      if (!response.ok) {
        setError(body.error ?? "Could not open the desk.")

        return
      }

      router.push("/desk")
    },
    [name, passphrase, router]
  )

  if (checking) {
    return (
      <main className="login-stage flex min-h-dvh items-end p-safe">
        <p className="login-pulse font-serif text-lg text-[color:var(--gold)]">
          Opening the desk…
        </p>
      </main>
    )
  }

  return (
    <main className="login-stage flex min-h-dvh flex-col justify-between gap-16 p-safe md:flex-row md:items-end md:gap-12">
      <header className="max-w-4xl">
        <p className="text-[11px] uppercase tracking-[0.28em] text-[color:var(--gold)]">
          Goa land records
        </p>
        <h1 className="login-title mt-5">
          RoR
          <span className="block">Desk</span>
        </h1>
        <p className="mt-7 max-w-md text-sm leading-6 text-[color:var(--gold)]">
          Form I & XIV and Property Register, with the page images in the chat. Attach a paid copy
          when the portal will not give it for free.
        </p>
      </header>
      <form className="login-glass w-full max-w-[20.5rem] p-5" onSubmit={handleSubmit}>
        <label className="block text-[11px] uppercase tracking-[0.16em] text-[color:var(--gold)]">
          Clerk name
          <input
            value={name}
            autoComplete="username"
            className="mt-2 w-full rounded-2xl border border-[color-mix(in_oklch,var(--paper)_16%,transparent)] bg-[color-mix(in_oklch,var(--ink)_22%,transparent)] px-3.5 py-2.5 text-sm text-[color:var(--paper)] outline-none focus-visible:border-[color:var(--gold)]"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="mt-4 block text-[11px] uppercase tracking-[0.16em] text-[color:var(--gold)]">
          Workspace passphrase
          <input
            type="password"
            value={passphrase}
            autoComplete="current-password"
            className="mt-2 w-full rounded-2xl border border-[color-mix(in_oklch,var(--paper)_16%,transparent)] bg-[color-mix(in_oklch,var(--ink)_22%,transparent)] px-3.5 py-2.5 text-sm text-[color:var(--paper)] outline-none focus-visible:border-[color:var(--gold)]"
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </label>
        {error ? (
          <p className="mt-4 text-sm text-amber-200" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className="mt-5 w-full rounded-full bg-[color:var(--laterite)] py-2.5 text-sm font-medium text-[color:var(--paper)] disabled:opacity-50"
        >
          {pending ? "Opening…" : "Open desk"}
        </button>
      </form>
    </main>
  )
}
