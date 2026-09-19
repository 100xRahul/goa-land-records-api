export type FieldName =
  | "district"
  | "taluka"
  | "village"
  | "survey"
  | "subdiv";

export interface FieldOption {
  value: string;
  label: string;
}

import type { DropdownStatus } from "./dropdown-status";

export interface OptionsResult {
  source: string;
  field: FieldName;
  nextField: FieldName | null;
  parent: Record<string, string>;
  options: ReadonlyArray<FieldOption>;
  status: DropdownStatus;
  upstreamError?: string;
  hint: string;
  cached?: boolean;
}

export interface SourceFieldMeta {
  fields: FieldName[];
  labels: Record<FieldName, string>;
}
