import { Context, Effect, Layer } from "effect"

import { ConfigError } from "./errors"

const DEFAULT_MCP_URL = "https://goa-land-records-api.rahulmadwalkar5.workers.dev/mcp"

const DEFAULT_MODEL = "anthropic/claude-sonnet-5"

const readOptional = (name: string): string | undefined => {
  const value = process.env[name]

  if (value === undefined || value.length === 0) {
    return undefined
  }

  return value
}

const requireEnv = (name: string): Effect.Effect<string, ConfigError> => {
  const value = readOptional(name)

  if (value === undefined) {
    return Effect.fail(
      new ConfigError({ message: `${name} is missing. Add it to web/.env.local.` })
    )
  }

  return Effect.succeed(value)
}

export class AppConfig extends Context.Service<
  AppConfig,
  {
    readonly workspacePassphrase: string
    readonly mcpUrl: string
    readonly mcpApiKey: string | undefined
    readonly modelId: string
  }
>()("AppConfig") {
  static readonly layer = Layer.effect(
    AppConfig,
    Effect.gen(function* () {
      const workspacePassphrase = yield* requireEnv("WORKSPACE_PASSPHRASE")
      const mcpUrl = readOptional("MCP_URL") ?? DEFAULT_MCP_URL
      const mcpApiKey = readOptional("MCP_API_KEY")
      const modelId = readOptional("ROR_MODEL") ?? DEFAULT_MODEL

      return AppConfig.of({
        workspacePassphrase,
        mcpUrl,
        mcpApiKey,
        modelId,
      })
    })
  )
}
