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

export interface OptionsResult {
  source: string;
  field: FieldName;
  nextField: FieldName | null;
  parent: Record<string, string>;
  options: FieldOption[];
  hint: string;
}

export interface SourceFieldMeta {
  fields: FieldName[];
  labels: Record<FieldName, string>;
}
