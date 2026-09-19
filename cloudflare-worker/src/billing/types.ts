export type PlanId = "free" | "starter" | "pro"

export type Plan = {
  readonly id: PlanId
  readonly name: string
  readonly monthlyFetchCredits: number
}

export type Customer = {
  readonly id: string
  readonly email: string
  readonly planId: PlanId
  readonly fetchCreditsRemaining: number
}

export type TokenProps = {
  readonly customerId: string
  readonly email: string
  readonly planId: PlanId
}

export type AccessDecision =
  | { readonly allow: true; readonly remaining: number }
  | { readonly allow: false; readonly reason: "unauthenticated" | "no_credits" | "unknown_tool" }

export type AuthorizeQuery = {
  readonly clientId: string
  readonly redirectUri: string
  readonly state: string
  readonly codeChallenge: string
  readonly scope: string
  readonly resource: string
}

export type GrantResult = {
  readonly status: "granted"
  readonly note: string
  readonly email: string
  readonly planId: string
  readonly customerId: string
  readonly fetchCreditsRemaining: number
}

export type BillingEnv = {
  readonly publicOrigin: string
}
