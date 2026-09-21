import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { generateId } from "ai"
import { Context, Effect, Layer, Schema } from "effect"

import { MediaError, ValidationError } from "./errors"
import { mediaDir, Sqlite } from "./sqlite"

const MediaRow = Schema.Struct({
  id: Schema.String,
  mime_type: Schema.String,
})

const decodeMediaRow = Schema.decodeUnknownEffect(MediaRow)

const PNG_PREFIX = "iVBORw0KGgo"

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024

const stripDataUrl = (data: string): string => {
  const marker = "base64,"
  const index = data.indexOf(marker)

  if (data.startsWith("data:") && index >= 0) {
    return data.slice(index + marker.length)
  }

  return data
}

export const fileExtension = (mimeType: string): string | undefined => {
  const mime = mimeType.trim().toLowerCase()

  if (mime === "image/png") {
    return "png"
  }

  if (mime === "image/jpeg" || mime === "image/jpg") {
    return "jpg"
  }

  if (mime === "image/webp") {
    return "webp"
  }

  if (mime === "image/gif") {
    return "gif"
  }

  if (mime === "application/pdf") {
    return "pdf"
  }

  return undefined
}

const storedMimeType = (mimeType: string): string => {
  const mime = mimeType.trim().toLowerCase()

  if (mime === "image/jpg") {
    return "image/jpeg"
  }

  return mime
}

export type SavedPage = {
  readonly mediaId: string
  readonly url: string
  readonly page: number
  readonly mimeType: string
}

export type SavedMedia = {
  readonly mediaId: string
  readonly url: string
  readonly mimeType: string
  readonly filename: string
}

export class Media extends Context.Service<
  Media,
  {
    readonly save: (
      chatId: string,
      bytes: Uint8Array,
      mimeType: string,
      filename: string
    ) => Effect.Effect<SavedMedia, MediaError | ValidationError>
    readonly savePng: (
      chatId: string,
      page: number,
      data: string,
      mimeType: string
    ) => Effect.Effect<SavedPage, MediaError | ValidationError>
    readonly read: (
      mediaId: string
    ) => Effect.Effect<{ readonly bytes: Buffer; readonly mimeType: string }, MediaError>
  }
>()("Media") {
  static readonly layer = Layer.effect(
    Media,
    Effect.gen(function* () {
      const sqlite = yield* Sqlite

      const save = (
        chatId: string,
        bytes: Uint8Array,
        mimeType: string,
        filename: string
      ): Effect.Effect<SavedMedia, MediaError | ValidationError> =>
        Effect.gen(function* () {
          const mime = storedMimeType(mimeType)
          const extension = fileExtension(mime)

          if (extension === undefined) {
            return yield* Effect.fail(
              new ValidationError({
                message: "Attach a PNG, JPEG, WebP, GIF, or PDF.",
              })
            )
          }

          if (bytes.byteLength === 0) {
            return yield* Effect.fail(
              new ValidationError({ message: "That attached file is empty." })
            )
          }

          if (bytes.byteLength > MAX_UPLOAD_BYTES) {
            return yield* Effect.fail(
              new ValidationError({
                message: "Each attachment must be 15 MiB or smaller.",
              })
            )
          }

          const trimmedName = filename.trim()
          const storedName = trimmedName.length > 0 ? trimmedName : `upload.${extension}`
          const mediaId = generateId()
          const filePath = path.join(mediaDir(), `${mediaId}.${extension}`)

          yield* Effect.tryPromise({
            try: async () => {
              await mkdir(mediaDir(), { recursive: true })
              await writeFile(filePath, bytes)
            },
            catch: (cause) =>
              new MediaError({ message: "Could not write the file to disk.", cause }),
          })

          sqlite.db
            .prepare(
              "INSERT INTO media (id, chat_id, mime_type, created_at) VALUES (?, ?, ?, ?)"
            )
            .run(mediaId, chatId, mime, Date.now())

          return {
            mediaId,
            url: `/api/media/${mediaId}`,
            mimeType: mime,
            filename: storedName,
          }
        })

      return Media.of({
        save,
        savePng: (chatId, page, data, mimeType) =>
          Effect.gen(function* () {
            const raw = stripDataUrl(data)

            if (!raw.startsWith(PNG_PREFIX) && mimeType !== "image/jpeg") {
              return yield* Effect.fail(
                new MediaError({ message: "MCP returned a page that is not a PNG or JPEG." })
              )
            }

            const storedMime = mimeType === "image/jpeg" ? "image/jpeg" : "image/png"
            const extension = fileExtension(storedMime) ?? "png"
            const bytes = Buffer.from(raw, "base64")

            const saved = yield* save(
              chatId,
              bytes,
              storedMime,
              `record-page-${page}.${extension}`
            )

            return {
              mediaId: saved.mediaId,
              url: saved.url,
              page,
              mimeType: saved.mimeType,
            }
          }),
        read: (mediaId) =>
          Effect.gen(function* () {
            const row = sqlite.db
              .prepare("SELECT id, mime_type FROM media WHERE id = ?")
              .get(mediaId)

            const decoded = yield* decodeMediaRow(row).pipe(
              Effect.mapError(
                () => new MediaError({ message: "That file is not on this desk." })
              )
            )

            const extension = fileExtension(decoded.mime_type)

            if (extension === undefined) {
              return yield* Effect.fail(
                new MediaError({ message: "That file type is not stored on this desk." })
              )
            }

            const filePath = path.join(mediaDir(), `${decoded.id}.${extension}`)

            const bytes = yield* Effect.tryPromise({
              try: () => readFile(filePath),
              catch: (cause) =>
                new MediaError({ message: "That file is missing from disk.", cause }),
            })

            return { bytes, mimeType: decoded.mime_type }
          }),
      })
    })
  )
}
