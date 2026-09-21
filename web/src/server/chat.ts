import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
} from "ai"
import { pipeJsonRender } from "@json-render/core"
import { Effect, Schema } from "effect"

import { catalogPrompt } from "@/catalog/catalog"
import { Auth } from "./auth"
import { AppConfig } from "./config"
import { ValidationError } from "./errors"
import { openDeskTools } from "./mcp"
import { DeskStore, requireChatId } from "./store"
import { hydrateMessageFiles, persistUserMessageFiles } from "./uploads"

const ChatPost = Schema.Struct({
  id: Schema.String,
  message: Schema.Unknown,
})

const decodeChatPost = Schema.decodeUnknownEffect(Schema.fromJsonString(ChatPost))

const CLERK_INSTRUCTIONS = `You are the RoR Desk clerk for Goa land records.

Help a person fetch Form I & XIV (goa-f114) or the Goa Online Property Register.

How to look records up:
1. Resolve district, taluka and village with get_property_geography. Names or official codes are fine.
2. Use get_property_dropdown_values only for survey and subdiv lists.
3. Never invent official codes. If two places are equally close, ask for the code.
4. fetch_goa_land_record for Form I & XIV. fetch_goa_online_property_register for Property Register.
5. Those fetches take 20–40 seconds because they solve a government captcha. Say so if the person is waiting.
6. The desk already shows the record page images in the main chat. Summarise occupants, survey, khata, tenure and area from the attached images and from the PDF text layer. Prefer the text layer for Latin names and numbers. Read the image for Devanagari and layout.
7. MCP fetches are informational previews, not certified copies.
8. Users may attach paid or certified scans, Form I & XIV PDFs, and photos of pages. Read every attached image and PDF fully. Prefer attached official copies over unofficial MCP previews when both exist. Still use geography, dropdown, and fetch tools when they have not attached the record. Do not invent occupants from filenames.

${catalogPrompt}`

const titleFrom = (messages: ReadonlyArray<UIMessage>): string => {
  for (const message of messages) {
    if (message.role !== "user") {
      continue
    }

    for (const part of message.parts) {
      if (part.type === "text" && part.text.trim().length > 0) {
        const text = part.text.trim()

        return text.length > 72 ? `${text.slice(0, 72)}…` : text
      }
    }
  }

  return "Lookup"
}

export const handleChat = Effect.fn("handleChat")(function* (request: Request) {
  const auth = yield* Auth
  const store = yield* DeskStore
  const config = yield* AppConfig

  yield* auth.requireSession(request)

  const body = yield* decodeChatPost(yield* Effect.tryPromise({
    try: () => request.text(),
    catch: () => new ValidationError({ message: "The chat request body could not be read." }),
  })).pipe(
    Effect.mapError(() => new ValidationError({ message: "Send a chat id and message." }))
  )

  const chatId = yield* requireChatId(body.id)
  const chat = yield* store.getChat(chatId)

  const previous = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.Unknown)))(
    chat.messagesJson
  ).pipe(Effect.mapError(() => new ValidationError({ message: "Stored chat history is not valid JSON." })))

  // SAFETY: DeskStore persists AI SDK UIMessage arrays as JSON.
  const previousMessages = previous as Array<UIMessage>

  // SAFETY: DefaultChatTransport posts an AI SDK UIMessage; file parts are persisted next.
  const incomingMessage = body.message as UIMessage

  const persisted = yield* persistUserMessageFiles(chatId, incomingMessage)
  const compact = [...previousMessages, persisted]
  const mcp = yield* openDeskTools(chatId)

  const validated = yield* Effect.tryPromise({
    try: () =>
      validateUIMessages({
        messages: compact,
        tools: mcp.tools,
      }),
    catch: () => new ValidationError({ message: "That chat could not be validated against the MCP tools." }),
  })

  yield* store.saveMessages(chatId, JSON.stringify(validated), titleFrom(validated))

  const hydrated = yield* hydrateMessageFiles(validated)

  const modelMessages = yield* Effect.tryPromise({
    try: () => convertToModelMessages(hydrated, { tools: mcp.tools }),
    catch: () => new ValidationError({ message: "That chat could not be sent to the model." }),
  })

  const result = streamText({
    model: config.modelId,
    instructions: CLERK_INSTRUCTIONS,
    messages: modelMessages,
    tools: mcp.tools,
    stopWhen: isStepCount(16),
    onEnd: async () => {
      await mcp.close()
    },
  })

  return createUIMessageStreamResponse({
    stream: pipeJsonRender(
      toUIMessageStream({
        stream: result.stream,
        originalMessages: validated,
        onEnd: ({ messages: next }) => {
          void Effect.runPromise(
            store.saveMessages(chatId, JSON.stringify(next), titleFrom(next)).pipe(
              Effect.catch(() => Effect.void)
            )
          )
        },
      })
    ),
  })
})
