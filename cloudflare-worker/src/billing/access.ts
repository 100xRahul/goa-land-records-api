import { Match } from "effect"

import { isFetchTool, isFreeTool } from "./plans"
import type { AccessDecision, Customer } from "./types"

const mcpMethodOf = (request: Request): string =>
  request.headers.get("Mcp-Method") ?? ""

const mcpNameOf = (request: Request): string =>
  request.headers.get("Mcp-Name") ?? ""

export const decideAccess = (
  customer: Customer | undefined,
  mcpMethod: string,
  toolName: string
): AccessDecision => {
  if (!customer) {
    return { allow: false, reason: "unauthenticated" }
  }

  if (mcpMethod !== "tools/call") {
    return { allow: true, remaining: customer.fetchCreditsRemaining }
  }

  if (isFreeTool(toolName) || toolName === "") {
    return { allow: true, remaining: customer.fetchCreditsRemaining }
  }

  if (!isFetchTool(toolName)) {
    return { allow: false, reason: "unknown_tool" }
  }

  if (customer.fetchCreditsRemaining <= 0) {
    return { allow: false, reason: "no_credits" }
  }

  return { allow: true, remaining: customer.fetchCreditsRemaining }
}

export const decideAccessForRequest = (
  customer: Customer | undefined,
  request: Request
): AccessDecision =>
  decideAccess(customer, mcpMethodOf(request), mcpNameOf(request))

export const consumeFetchCredit = (customer: Customer): Customer => {
  if (customer.fetchCreditsRemaining <= 0) {
    return customer
  }

  return {
    id: customer.id,
    email: customer.email,
    planId: customer.planId,
    fetchCreditsRemaining: customer.fetchCreditsRemaining - 1,
  }
}

export const accessStatus = (decision: AccessDecision): number =>
  Match.value(decision).pipe(
    Match.when({ allow: true }, () => 200),
    Match.when({ allow: false, reason: "unauthenticated" }, () => 401),
    Match.when({ allow: false, reason: "no_credits" }, () => 402),
    Match.when({ allow: false, reason: "unknown_tool" }, () => 403),
    Match.orElse(() => 403)
  )
