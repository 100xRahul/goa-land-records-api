import { getGoaF114Options } from "../sources/goa-f114-options";
import { getGoaOnlineOptions } from "../sources/goa-online-options";
import type { FieldName, OptionsResult } from "../sources/options-types";
import { getSource } from "../sources/registry";

const VALID_FIELDS: Record<string, FieldName[]> = {
  "goa-f114": ["district", "taluka", "village", "survey", "subdiv"],
  "goa-online-property-register": ["taluka", "village", "survey", "subdiv"],
};

export function getDropdownFields(sourceId: string): FieldName[] {
  return VALID_FIELDS[sourceId] ?? [];
}

export async function getPropertyDropdownValues(
  sourceId: string,
  field: string,
  parent: Record<string, string> = {}
): Promise<OptionsResult> {
  const source = getSource(sourceId);
  if (!source) {
    throw new Error(`Unknown source: ${sourceId}`);
  }

  const allowed = VALID_FIELDS[sourceId];
  if (!allowed?.includes(field as FieldName)) {
    throw new Error(
      `Invalid field "${field}" for ${sourceId}. Allowed: ${allowed?.join(", ") ?? "none"}`
    );
  }

  if (sourceId === "goa-f114") {
    return getGoaF114Options(field as FieldName, parent);
  }

  if (sourceId === "goa-online-property-register") {
    return getGoaOnlineOptions(field as FieldName, parent);
  }

  throw new Error(`No dropdown handler for source: ${sourceId}`);
}

/** Compact shape for LLM — only dropdown values, minimal tokens. */
export function compactDropdownResponse(result: OptionsResult) {
  return {
    source: result.source,
    field: result.field,
    next: result.nextField,
    parent: result.parent,
    values: result.options.map((o) => ({ v: o.value, l: o.label })),
    hint: result.hint,
  };
}
