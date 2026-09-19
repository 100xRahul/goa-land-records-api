import { Match } from "effect"

import { type FormFields } from "../form"
import {
  filenameForStem,
  fromBase64,
  PDF_MIME,
  toBase64,
  type ImageMime,
  type VisualDocument,
} from "../media"
import type { PropertySource } from "../sources/types"
import type {
  DocumentRef,
  RecordStructuredContent,
  ToolCallResult,
  VisionContentBlock,
} from "../sources/types"

const MODEL_AUDIENCE: Array<"user" | "assistant"> = ["user", "assistant"]

const documentKind = (mimeType: VisualDocument["mimeType"]): DocumentRef["kind"] =>
  mimeType === PDF_MIME ? "pdf" : "image"

const recordUri = (sourceId: string, filename: string): string =>
  `goa-records://${sourceId}/${encodeURIComponent(filename)}`

const pdfBlock = (sourceId: string, document: VisualDocument): VisionContentBlock => ({
  type: "resource",
  resource: {
    uri: recordUri(sourceId, document.filename),
    mimeType: PDF_MIME,
    blob: toBase64(document.bytes),
    annotations: {
      audience: MODEL_AUDIENCE,
      priority: 1,
    },
  },
})

const imageBlock = (
  mimeType: ImageMime,
  bytes: ArrayBuffer
): VisionContentBlock => ({
  type: "image",
  data: toBase64(bytes),
  mimeType,
  annotations: {
    audience: MODEL_AUDIENCE,
    priority: 1,
  },
})

const visualBlock = (
  sourceId: string,
  document: VisualDocument
): VisionContentBlock =>
  Match.value(document.mimeType).pipe(
    Match.when(PDF_MIME, () => pdfBlock(sourceId, document)),
    Match.orElse((mimeType) => imageBlock(mimeType, document.bytes))
  )

const mapLink = (mapUrl: string): VisionContentBlock => ({
  type: "resource_link",
  uri: mapUrl,
  name: "plot-map.pdf",
  description:
    "Plot map PDF from OneMap Goa GIS. Fetch this URL if a map is needed; it is a public HTTPS resource.",
  mimeType: PDF_MIME,
})

const instructionText = (
  source: PropertySource,
  hasVisual: boolean,
  hasHtml: boolean,
  includeHtml: boolean,
  htmlPreview: string | undefined
): string => {
  const lines = [
    `Source: ${source.name}`,
    `Region: ${source.region}`,
    `Official page: ${source.website}`,
    source.id === "goa-online-property-register"
      ? "Document type: informational Property Register preview (not a certified extract)."
      : "Document type: informational Record of Rights preview (not a legally signed copy).",
  ]

  if (hasVisual) {
    lines.push(
      "A visual copy of the official record is attached as image and/or PDF content.",
      "Read that attached document directly for ownership, survey, subdivision, occupants, tenure, and area.",
      "Do not decode base64 from this text."
    )
  } else if (hasHtml) {
    lines.push(
      "No PDF or image was returned by the portal. Use the HTML preview text below."
    )
  } else {
    lines.push("No visual record or HTML preview was returned.")
  }

  lines.push(
    "Flag if data looks incomplete or if the user should obtain a certified copy via Goa Online."
  )

  if (includeHtml && htmlPreview) {
    lines.push("", htmlPreview)
  }

  return lines.join("\n")
}

export const toToolResult = (
  source: PropertySource,
  metadata: FormFields,
  result: {
    readonly captchaAttempts: number
    readonly document: VisualDocument | null
    readonly htmlPreview?: string
    readonly mapUrl?: string
    readonly extras?: FormFields
  }
): ToolCallResult => {
  const hasVisual = result.document !== null
  const hasHtml = Boolean(result.htmlPreview)

  const includeHtml =
    Boolean(result.htmlPreview) &&
    (!hasVisual || source.id === "goa-online-property-register")

  const llmContext = instructionText(
    source,
    hasVisual,
    hasHtml,
    includeHtml,
    result.htmlPreview
  )

  const content: Array<VisionContentBlock> = [
    {
      type: "text",
      text: llmContext,
    },
  ]

  if (result.document) {
    content.push(visualBlock(source.id, result.document))
  }

  if (result.mapUrl) {
    content.push(mapLink(result.mapUrl))
  }

  const documentRef = result.document
    ? {
        kind: documentKind(result.document.mimeType),
        mimeType: result.document.mimeType,
        filename: result.document.filename,
      }
    : undefined

  const structuredContent: RecordStructuredContent = {
    success: true,
    source: source.id,
    tool: source.toolName,
    fetchedAt: new Date().toISOString(),
    captchaAttempts: result.captchaAttempts,
    metadata,
    extras: result.extras,
    mapUrl: result.mapUrl,
    htmlPreview: includeHtml ? result.htmlPreview : undefined,
    document: documentRef,
  }

  return {
    success: true,
    source: source.id,
    tool: source.toolName,
    fetchedAt: structuredContent.fetchedAt,
    captchaAttempts: result.captchaAttempts,
    content,
    structuredContent,
    htmlPreview: includeHtml ? result.htmlPreview : undefined,
    mapUrl: result.mapUrl,
    extras: result.extras,
    metadata,
    llmContext,
  }
}

export const visualBytesFromContent = (
  blocks: ReadonlyArray<VisionContentBlock>
): { mimeType: string; filename: string; bytes: Uint8Array } | undefined => {
  for (const block of blocks) {
    if (block.type === "image") {
      return {
        mimeType: block.mimeType,
        filename: filenameForStem("record", block.mimeType),
        bytes: fromBase64(block.data),
      }
    }

    if (block.type === "resource") {
      const name = block.resource.uri.split("/").pop() ?? "record.pdf"

      return {
        mimeType: block.resource.mimeType,
        filename: decodeURIComponent(name),
        bytes: fromBase64(block.resource.blob),
      }
    }
  }

  return undefined
}
