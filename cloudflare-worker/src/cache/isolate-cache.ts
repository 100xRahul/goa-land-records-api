/**
 * Per-isolate memo in front of KV.
 *
 * Workers isolates serve many requests before they are recycled, and geography
 * is immutable for days at a time. Without this, every tool call paid a KV
 * round trip plus a JSON.parse plus a schema decode of the whole tree just to
 * turn "Ponda" into a code.
 *
 * Typed per call site so nothing has to be stored as `unknown` and asserted
 * back out. Deliberately only holds dropdown names and codes — never record
 * bytes.
 */
export type IsolateCache<A> = {
  readonly get: (key: string) => A | undefined
  readonly set: (key: string, value: A) => void
}

type Entry<A> = {
  readonly value: A
  readonly expiresAt: number
}

export const createIsolateCache = <A>(
  ttlMs: number,
  maxEntries: number
): IsolateCache<A> => {
  const store = new Map<string, Entry<A>>()

  const evictOldest = (): void => {
    const oldest = store.keys().next()

    if (!oldest.done) {
      store.delete(oldest.value)
    }
  }

  return {
    get: (key) => {
      const entry = store.get(key)

      if (!entry) {
        return undefined
      }

      if (entry.expiresAt <= Date.now()) {
        store.delete(key)

        return undefined
      }

      return entry.value
    },
    set: (key, value) => {
      if (store.size >= maxEntries && !store.has(key)) {
        evictOldest()
      }

      store.set(key, { value, expiresAt: Date.now() + ttlMs })
    },
  }
}
