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
      <main className="flex min-h-dvh items-center justify-center bg-[color:var(--sidebar)] text-sm text-[color:var(--gold)]">
        Opening the desk…
      </main>
    )
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[color:var(--sidebar)] px-4 py-10 text-[color:var(--paper)]">
      <form
        className="w-full max-w-md rounded-3xl border border-white/10 bg-[color:var(--sidebar)] p-8 shadow-2xl"
        onSubmit={handleSubmit}
      >
        <p className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--gold)]">Goa land records</p>
        <h1 className="mt-2 font-serif text-4xl">RoR Desk</h1>
        <p className="mt-3 text-sm leading-6 text-[color:var(--gold)]">
          Form I & XIV and Property Register, with the page images in the chat. Attach a paid copy
          when the portal will not give it for free.
        </p>
        <label className="mt-8 block text-xs uppercase tracking-wide text-[color:var(--gold)]">
          Clerk name
          <input
            value={name}
            autoComplete="username"
            className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 text-sm text-[color:var(--paper)] outline-none"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="mt-4 block text-xs uppercase tracking-wide text-[color:var(--gold)]">
          Workspace passphrase
          <input
            type="password"
            value={passphrase}
            autoComplete="current-password"
            className="mt-2 w-full rounded-2xl border border-white/15 bg-black/20 px-4 py-3 text-sm text-[color:var(--paper)] outline-none"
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
          className="mt-6 w-full rounded-2xl bg-[color:var(--laterite)] py-3 text-sm font-medium disabled:opacity-50"
        >
          {pending ? "Opening…" : "Open desk"}
        </button>
      </form>
    </main>
  )
}
