import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { Context, Effect, Layer, Schema } from "effect"

import { AppConfig } from "./config"
import { UnauthorizedError, ValidationError } from "./errors"
import { Sqlite } from "./sqlite"

const SESSION_COOKIE = "ror_session"

const SESSION_MAX_AGE = 60 * 60 * 24 * 30

const sha256Hex = (value: string): string =>
  createHash("sha256").update(value).digest("hex")

const hashesMatch = (left: string, right: string): boolean => {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)

  if (leftBytes.length !== rightBytes.length) {
    return false
  }

  return timingSafeEqual(leftBytes, rightBytes)
}

const cookieValue = (header: string | null, name: string): string | undefined => {
  if (header === null) {
    return undefined
  }

  const prefix = `${name}=`

  for (const part of header.split(";")) {
    const piece = part.trim()

    if (piece.startsWith(prefix)) {
      return piece.slice(prefix.length)
    }
  }

  return undefined
}

export type Session = {
  readonly token: string
  readonly clerkName: string
}

export class Auth extends Context.Service<
  Auth,
  {
    readonly signIn: (
      passphrase: string,
      clerkName: string
    ) => Effect.Effect<Session, ValidationError, AppConfig | Sqlite>
    readonly requireSession: (
      request: Request
    ) => Effect.Effect<Session, UnauthorizedError, Sqlite>
    readonly sessionCookie: (token: string) => string
    readonly clearSessionCookie: () => string
  }
>()("Auth") {
  static readonly layer = Layer.effect(
    Auth,
    Effect.gen(function* () {
      const sqlite = yield* Sqlite

      return Auth.of({
        signIn: (passphrase, clerkName) =>
          Effect.gen(function* () {
            const config = yield* AppConfig
            const name = clerkName.trim()

            if (name.length === 0) {
              return yield* Effect.fail(
                new ValidationError({ message: "Give the desk a clerk name." })
              )
            }

            if (!hashesMatch(sha256Hex(passphrase), sha256Hex(config.workspacePassphrase))) {
              return yield* Effect.fail(
                new ValidationError({ message: "That workspace passphrase does not match." })
              )
            }

            const token = randomBytes(32).toString("hex")
            const now = Date.now()

            sqlite.db
              .prepare(
                "INSERT INTO sessions (token_hash, clerk_name, created_at) VALUES (?, ?, ?)"
              )
              .run(sha256Hex(token), name, now)

            return { token, clerkName: name }
          }),
        requireSession: (request) =>
          Effect.gen(function* () {
            const token = cookieValue(request.headers.get("cookie"), SESSION_COOKIE)

            if (token === undefined) {
              return yield* Effect.fail(
                new UnauthorizedError({ message: "Sign in to the RoR desk first." })
              )
            }

            const row = sqlite.db
              .prepare("SELECT clerk_name FROM sessions WHERE token_hash = ?")
              .get(sha256Hex(token))

            const decoded = yield* Schema.decodeUnknownEffect(
              Schema.Struct({ clerk_name: Schema.String })
            )(row).pipe(
              Effect.mapError(
                () => new UnauthorizedError({ message: "Sign in to the RoR desk first." })
              )
            )

            return { token, clerkName: decoded.clerk_name }
          }),
        sessionCookie: (token) => {
          const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""

          return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}`
        },
        clearSessionCookie: () =>
          `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      })
    })
  )
}
