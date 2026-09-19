import { Match } from "effect"

import type { Plan, PlanId } from "./types"

export const MCP_FETCH_TOOLS = [
  "fetch_goa_land_record",
  "fetch_goa_online_property_register",
] as const

export type McpFetchTool = (typeof MCP_FETCH_TOOLS)[number]

export const MCP_FREE_TOOLS = [
  "list_property_sources",
  "get_property_dropdown_values",
] as const

export const FREE_PLAN: Plan = {
  id: "free",
  name: "Free",
  monthlyFetchCredits: 0,
}

export const STARTER_PLAN: Plan = {
  id: "starter",
  name: "Starter",
  monthlyFetchCredits: 50,
}

export const PRO_PLAN: Plan = {
  id: "pro",
  name: "Pro",
  monthlyFetchCredits: 500,
}

export const PLANS: ReadonlyArray<Plan> = [FREE_PLAN, STARTER_PLAN, PRO_PLAN]

export const planById = (id: PlanId): Plan =>
  Match.value(id).pipe(
    Match.when("free", () => FREE_PLAN),
    Match.when("starter", () => STARTER_PLAN),
    Match.when("pro", () => PRO_PLAN),
    Match.orElse(() => FREE_PLAN)
  )

export const isFetchTool = (toolName: string): boolean =>
  MCP_FETCH_TOOLS.some((name) => name === toolName)

export const isFreeTool = (toolName: string): boolean =>
  MCP_FREE_TOOLS.some((name) => name === toolName)
