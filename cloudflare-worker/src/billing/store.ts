import { planById } from "./plans"
import type { Customer, PlanId } from "./types"

const customers = new Map<string, Customer>()

const emailKey = (email: string): string => email.trim().toLowerCase()

export const getCustomerByEmail = (email: string): Customer | undefined =>
  customers.get(emailKey(email))

export const getCustomerById = (id: string): Customer | undefined => {
  for (const customer of customers.values()) {
    if (customer.id === id) {
      return customer
    }
  }

  return undefined
}

export const upsertCustomer = (email: string, planId: PlanId): Customer => {
  const key = emailKey(email)
  const existing = customers.get(key)
  const plan = planById(planId)

  if (existing) {
    const updated: Customer = {
      id: existing.id,
      email: existing.email,
      planId,
      fetchCreditsRemaining: plan.monthlyFetchCredits,
    }

    customers.set(key, updated)

    return updated
  }

  const created: Customer = {
    id: crypto.randomUUID(),
    email: key,
    planId,
    fetchCreditsRemaining: plan.monthlyFetchCredits,
  }

  customers.set(key, created)

  return created
}

export const saveCustomer = (customer: Customer): Customer => {
  customers.set(emailKey(customer.email), customer)

  return customer
}

export const listCustomers = (): ReadonlyArray<Customer> =>
  Array.from(customers.values())
