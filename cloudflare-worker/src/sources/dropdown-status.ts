import { extractErrorMessage, type SelectOption } from "../aspnet"
import type { FieldName } from "./options-types"

export type DropdownStatus = "ok" | "no_data" | "upstream_error"

export const isAspNetFailurePage = (html: string): boolean => {
  if (/failed to complete your request/i.test(html)) {
    return true
  }

  const message = extractErrorMessage(html)

  return Boolean(message)
}

export const selectElementPresent = (html: string, selectName: string): boolean =>
  new RegExp(
    `<select\\b[^>]*name="${selectName.replace(/\$/g, "\\$")}"`,
    "i"
  ).test(html)

type DropdownStatusResult = {
  status: DropdownStatus
  upstreamError?: string
}

export const resolveDropdownStatus = (
  html: string,
  selectName: string,
  options: SelectOption[],
  field: FieldName
): DropdownStatusResult => {
  if (isAspNetFailurePage(html)) {
    return {
      status: "upstream_error",
      upstreamError:
        extractErrorMessage(html) ||
        "Government portal returned an error page.",
    } satisfies DropdownStatusResult
  }

  if (!selectElementPresent(html, selectName)) {
    return {
      status: "upstream_error",
      upstreamError:
        "Expected dropdown was missing from the government portal response.",
    } satisfies DropdownStatusResult
  }

  if (options.length === 0) {
    const result: DropdownStatusResult = {
      status: field === "district" ? "upstream_error" : "no_data",
    }

    if (field === "district") {
      result.upstreamError = "District list was empty — the portal may be down."
    }

    return result
  }

  return { status: "ok" } satisfies DropdownStatusResult
}

export const buildDropdownHint = (
  field: FieldName,
  nextField: FieldName | null,
  status: DropdownStatus,
  fetchToolName: string
): string => {
  if (status === "upstream_error") {
    return "Portal error. Verify parent codes and retry later. Do not request the next dropdown."
  }

  if (status === "no_data") {
    return "No values for this parent selection. Try a different parent code. Do not request the next dropdown."
  }

  if (!nextField) {
    return `All values collected. Call ${fetchToolName} with the selected codes.`
  }

  return `Pick one value, then request dropdown values for "${nextField}" with parent updated.`
}
