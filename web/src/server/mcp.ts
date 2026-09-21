import { readFileSync } from "node:fs"
import path from "node:path"
import { createMCPClient, type CallToolResult } from "@ai-sdk/mcp"
import type { ToolSet } from "ai"
import { Effect } from "effect"

import type { DeskToolOutput } from "@/lib/record-pages"
import { AppConfig } from "./config"
import { ConfigError } from "./errors"
import { fileExtension, Media } from "./media"
import { mediaDir } from "./sqlite"

type SavePage = Media["Service"]["savePng"]

const imageFile = (mediaId: string, mimeType: string): string => {
  const extension = fileExtension(mimeType) ?? "png"

  return readFileSync(path.join(mediaDir(), `${mediaId}.${extension}`)).toString("base64")
}

export const deskToModelOutput = ({ output }: { output: DeskToolOutput }) => {
  const files = output.pages.map((page) => ({
    type: "file" as const,
    filename: `record-page-${page.page}.png`,
    mediaType: page.mimeType,
    data: { type: "data" as const, data: imageFile(page.mediaId, page.mimeType) },
  }))

  return {
    type: "content" as const,
    value: [{ type: "text" as const, text: output.text }, ...files],
  }
}

const persistCall = (savePng: SavePage, chatId: string, result: CallToolResult) =>
  Effect.gen(function* () {
    const pages: Array<DeskToolOutput["pages"][number]> = []
    const texts: Array<string> = []
    let mapUrl: string | null = null
    let pageNumber = 1

    if (!("content" in result) || !Array.isArray(result.content)) {
      return {
        text: JSON.stringify(result),
        pages,
        mapUrl,
        isError: false,
      }
    }

    for (const part of result.content) {
      if (part.type === "image" && "data" in part) {
        const mimeType = "mimeType" in part ? part.mimeType : "image/png"
        const saved = yield* savePng(chatId, pageNumber, part.data, mimeType)

        pages.push(saved)
        pageNumber += 1
        continue
      }

      if (part.type === "text" && "text" in part) {
        texts.push(part.text)
        continue
      }

      if (part.type === "resource_link" && "uri" in part) {
        mapUrl = part.uri
      }
    }

    return {
      text: texts.join("\n\n"),
      pages,
      mapUrl,
      isError: result.isError === true,
    }
  })

const mcpFail = (message: string) => () => new ConfigError({ message })

export const openDeskTools = Effect.fn("openDeskTools")(function* (chatId: string) {
  const config = yield* AppConfig
  const media = yield* Media
  const headers: Record<string, string> = {}

  if (config.mcpApiKey !== undefined) {
    headers["X-API-Key"] = config.mcpApiKey
  }

  const client = yield* Effect.tryPromise({
    try: () =>
      createMCPClient({
        transport: {
          type: "http",
          url: config.mcpUrl,
          headers,
        },
      }),
    catch: mcpFail("Could not reach the land-records MCP."),
  })

  const tools = yield* Effect.tryPromise({
    try: () => client.tools(),
    catch: mcpFail("Could not list MCP tools."),
  })

  const wrapped: ToolSet = { ...tools }

  for (const name of Object.keys(tools)) {
    const original = tools[name]

    if (original === undefined || original.execute === undefined) {
      continue
    }

    const execute = original.execute

    wrapped[name] = {
      ...original,
      execute: async (input, options) => {
        const raw = await execute(input, options)

        // SAFETY: @ai-sdk/mcp tool execute resolves to CallToolResult.
        return Effect.runPromise(persistCall(media.savePng, chatId, raw as CallToolResult))
      },
      toModelOutput: deskToModelOutput,
    }
  }

  return {
    tools: wrapped,
    close: () => client.close(),
  }
})
