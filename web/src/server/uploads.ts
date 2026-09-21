import { isFileUIPart, type UIMessage } from "ai"
import { Effect } from "effect"

import { ValidationError } from "./errors"
import { fileExtension, Media } from "./media"
import { requireChatId } from "./store"

const MEDIA_PATH = "/api/media/"

const parseDataUrl = (
  url: string
): Effect.Effect<{ readonly bytes: Buffer; readonly mimeType: string }, ValidationError> => {
  if (!url.startsWith("data:")) {
    return Effect.fail(
      new ValidationError({ message: "Attached files must be data URLs before they are stored." })
    )
  }

  const comma = url.indexOf(",")

  if (comma < 0) {
    return Effect.fail(
      new ValidationError({ message: "That attached file is not a valid data URL." })
    )
  }

  const meta = url.slice("data:".length, comma)
  const payload = url.slice(comma + 1)

  if (!meta.endsWith("base64")) {
    return Effect.fail(
      new ValidationError({ message: "Attached files must be base64 data URLs." })
    )
  }

  const mimeEnd = meta.indexOf(";")
  const mimeType = (mimeEnd < 0 ? meta : meta.slice(0, mimeEnd)).trim().toLowerCase()

  if (mimeType.length === 0) {
    return Effect.fail(
      new ValidationError({ message: "That attached file is missing a media type." })
    )
  }

  return Effect.succeed({
    bytes: Buffer.from(payload, "base64"),
    mimeType,
  })
}

const resolveUploadMime = (partMime: string, dataMime: string): string => {
  const declared = partMime.trim().toLowerCase()

  if (fileExtension(declared) !== undefined) {
    return declared === "image/jpg" ? "image/jpeg" : declared
  }

  return dataMime === "image/jpg" ? "image/jpeg" : dataMime
}

const mediaIdFromUrl = (url: string): string | undefined => {
  if (url.startsWith("data:")) {
    return undefined
  }

  const start = url.indexOf(MEDIA_PATH)

  if (start < 0) {
    return undefined
  }

  const rest = url.slice(start + MEDIA_PATH.length)
  const query = rest.indexOf("?")
  const beforeQuery = query < 0 ? rest : rest.slice(0, query)
  const hash = beforeQuery.indexOf("#")
  const mediaId = hash < 0 ? beforeQuery : beforeQuery.slice(0, hash)

  if (mediaId.length === 0 || mediaId.includes("/")) {
    return undefined
  }

  return mediaId
}

const dataUrlFromBytes = (mimeType: string, bytes: Buffer): string =>
  `data:${mimeType};base64,${bytes.toString("base64")}`

export const persistUserMessageFiles = Effect.fn("persistUserMessageFiles")(function* (
  chatId: string,
  message: UIMessage
) {
  const media = yield* Media
  const parts: UIMessage["parts"] = []

  for (const part of message.parts) {
    if (!isFileUIPart(part)) {
      parts.push(part)
      continue
    }

    if (mediaIdFromUrl(part.url) !== undefined) {
      parts.push(part)
      continue
    }

    if (!part.url.startsWith("data:")) {
      return yield* Effect.fail(
        new ValidationError({
          message: "Attach the file again. The desk could not read that upload.",
        })
      )
    }

    const parsed = yield* parseDataUrl(part.url)
    const mimeType = resolveUploadMime(part.mediaType, parsed.mimeType)
    const saved = yield* media.save(chatId, parsed.bytes, mimeType, part.filename ?? "")

    parts.push({
      ...part,
      mediaType: saved.mimeType,
      filename: saved.filename,
      url: saved.url,
    })
  }

  return { ...message, parts }
})

export const hydrateMessageFiles = Effect.fn("hydrateMessageFiles")(function* (
  messages: ReadonlyArray<UIMessage>
) {
  const media = yield* Media
  const hydrated: Array<UIMessage> = []

  for (const message of messages) {
    const parts: UIMessage["parts"] = []

    for (const part of message.parts) {
      if (!isFileUIPart(part)) {
        parts.push(part)
        continue
      }

      const extracted = mediaIdFromUrl(part.url)

      if (extracted === undefined) {
        parts.push(part)
        continue
      }

      const mediaId = yield* requireChatId(extracted)
      const file = yield* media.read(mediaId)

      parts.push({
        ...part,
        mediaType: file.mimeType,
        url: dataUrlFromBytes(file.mimeType, file.bytes),
      })
    }

    hydrated.push({ ...message, parts })
  }

  return hydrated
})
