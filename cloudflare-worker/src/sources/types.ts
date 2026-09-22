import type { FormFields } from "../form"
import {
  PDF_MIME,
  type ImageMime,
  type VisualDocument,
  type VisualMime,
} from "../media"

export type LabeledVisualDocument = {
  readonly label: string
  readonly document: VisualDocument
}

export type JsonSchemaProperty = {
  readonly type: "string"
  readonly description: string
}

export type ToolInputSchema = {
  readonly type: "object"
  readonly additionalProperties: false
  readonly required: ReadonlyArray<string>
  readonly properties: Record<string, JsonSchemaProperty>
}

export type FetchResult = {
  readonly document: VisualDocument | null
  readonly documents?: ReadonlyArray<VisualDocument>
  readonly pageCount?: number
  readonly renderedPages?: number
  readonly truncatedPages?: boolean
  readonly captchaAttempts: number
  readonly htmlPreview?: string
  readonly recordText?: string
  readonly mapUrl?: string
  readonly mapDocument?: VisualDocument
  readonly departmentPlans?: ReadonlyArray<LabeledVisualDocument>
  readonly extras?: FormFields
}

export type DocumentRef = {
  readonly kind: "pdf" | "image"
  readonly mimeType: VisualMime
  readonly filename: string
}

export type TextContentBlock = {
  readonly type: "text"
  readonly text: string
}

export type ImageContentBlock = {
  readonly type: "image"
  readonly data: string
  readonly mimeType: ImageMime
  readonly annotations: {
    readonly audience: Array<"user" | "assistant">
    readonly priority: number
  }
}

export type EmbeddedPdfContentBlock = {
  readonly type: "resource"
  readonly resource: {
    readonly uri: string
    readonly mimeType: typeof PDF_MIME
    readonly blob: string
    readonly annotations: {
      readonly audience: Array<"user" | "assistant">
      readonly priority: number
    }
  }
}

export type ResourceLinkContentBlock = {
  readonly type: "resource_link"
  readonly uri: string
  readonly name: string
  readonly description: string
  readonly mimeType: string
}

export type VisionContentBlock =
  | TextContentBlock
  | ImageContentBlock
  | EmbeddedPdfContentBlock
  | ResourceLinkContentBlock

export type RecordStructuredContent = {
  readonly success: true
  readonly source: string
  readonly tool: string
  readonly fetchedAt: string
  readonly captchaAttempts: number
  readonly metadata: FormFields
  readonly extras?: FormFields
  readonly mapUrl?: string
  readonly htmlPreview?: string
  /** Exact text layer of the source PDF — names, codes, areas, assessment. */
  readonly recordText?: string
  readonly document?: DocumentRef
  readonly pageCount?: number
  readonly renderedPages?: number
  readonly truncatedPages?: boolean
}

export type PropertySource = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly region: string
  readonly website: string
  readonly toolName: string
  readonly enabled: boolean
  readonly statusNote?: string
  readonly inputSchema: ToolInputSchema
}

export type ToolCallResult = {
  readonly success: boolean
  readonly source: string
  readonly tool: string
  readonly fetchedAt: string
  readonly captchaAttempts: number
  readonly content: ReadonlyArray<VisionContentBlock>
  readonly structuredContent: RecordStructuredContent
  readonly document?: DocumentRef & {
    readonly base64: string
  }
  readonly htmlPreview?: string
  readonly mapUrl?: string
  readonly extras?: FormFields
  readonly metadata: FormFields
  readonly llmContext: string
}
