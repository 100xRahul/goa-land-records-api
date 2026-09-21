import { Effect } from "effect"

import { Auth } from "./auth"
import { Media } from "./media"
import { requireChatId } from "./store"

export const handleMedia = Effect.fn("handleMedia")(function* (request: Request, mediaId: string) {
  const auth = yield* Auth
  const media = yield* Media

  yield* auth.requireSession(request)

  const id = yield* requireChatId(mediaId)
  const file = yield* media.read(id)

  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType,
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  })
})
