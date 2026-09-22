import { type FormFields } from "../form"
import {
  filenameForStem,
  fromBase64,
  isImageMime,
  PDF_MIME,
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

const imageBlock = (
  mimeType: ImageMime,
  data: string
): VisionContentBlock => ({
  type: "image",
  data,
  mimeType,
  annotations: {
    audience: MODEL_AUDIENCE,
    priority: 1,
  },
})

const asImage = (document: VisualDocument | null | undefined): VisualDocument | undefined => {
  if (!document || !isImageMime(document.mimeType)) {
    return undefined
  }

  return document
}

const mapLink = (mapUrl: string): VisionContentBlock => ({
  type: "resource_link",
  uri: mapUrl,
  name: "plot-map.pdf",
  description: "Full plot map PDF on OneMap Goa GIS (open in a browser).",
  mimeType: PDF_MIME,
})

const instructionText = (
  source: PropertySource,
  recordPages: number,
  totalPages: number,
  truncated: boolean,
  hasMapImage: boolean,
  hasMapLink: boolean,
  departmentPlanLabels: ReadonlyArray<string>,
  hasHtml: boolean,
  includeHtml: boolean,
  htmlPreview: string | undefined,
  recordText: string | undefined
): string => {
  const lines = [
    `Source: ${source.name}`,
    `Region: ${source.region}`,
    `Official page: ${source.website}`,
    source.id === "goa-online-property-register"
      ? "Document type: informational Property Register preview (not a certified extract)."
      : "Document type: informational Record of Rights preview (not a legally signed copy).",
  ]

  if (recordPages === 1) {
    lines.push(
      "A visual copy of the official record is attached as image content.",
      "Read the attached image for ownership, survey, subdivision, occupants, tenure, and area.",
      "Do not decode base64 from this text."
    )
  } else if (recordPages > 1) {
    lines.push(
      `A visual copy of the official record is attached as ${recordPages} page images, in order (page 1 of ${totalPages} through page ${recordPages} of ${totalPages}).`,
      "Read every page for ownership, survey, subdivision, occupants, tenure, mutations, and area.",
      "Do not decode base64 from this text."
    )
  } else if (hasHtml) {
    lines.push("No register image was returned. Use the HTML preview text below.")
  } else {
    lines.push("No visual record or HTML preview was returned.")
  }

  if (departmentPlanLabels.length > 0) {
    lines.push(
      `Department plan images are attached (${departmentPlanLabels.join(", ")}).`,
      "Read the Town and Country Planning image for zoning/planning overlays on the parcel."
    )
  }

  if (hasMapImage) {
    lines.push("A plot map image is attached.")
  }

  if (hasMapLink) {
    lines.push(
      "A resource_link to the full GIS PDF is included so a person can open it in a browser."
    )
  }

  if (truncated) {
    lines.push(
      `The source PDF has ${totalPages} pages; only the first ${recordPages} are attached. Treat the record as incomplete.`
    )
  }

  lines.push(
    "Flag if data looks incomplete or if the user should obtain a certified copy via Goa Online."
  )

  if (includeHtml && htmlPreview) {
    lines.push("", htmlPreview)
  }

  if (recordText) {
    lines.push(
      "",
      "--- Exact text layer of the source PDF (not OCR) ---",
      "Latin-script names, khata/survey/subdivision codes, areas and assessment figures here are exact characters from the document — quote these rather than reading them off the image.",
      "Devanagari in this block may be garbled by the portal's font encoding; read the attached image for those, and for anything the column layout makes ambiguous.",
      "",
      recordText
    )
  }

  return lines.join("\n")
}

export const toToolResult = (
  source: PropertySource,
  metadata: FormFields,
  result: {
    readonly captchaAttempts: number
    readonly document: VisualDocument | null
    readonly documents?: ReadonlyArray<VisualDocument>
    readonly pageCount?: number
    readonly renderedPages?: number
    readonly truncatedPages?: boolean
    readonly htmlPreview?: string
    readonly recordText?: string
    readonly mapUrl?: string
    readonly mapDocument?: VisualDocument
    readonly departmentPlans?: ReadonlyArray<{
      readonly label: string
      readonly document: VisualDocument
    }>
    readonly extras?: FormFields
  }
): ToolCallResult => {
  const recordImages: VisualDocument[] = []
  const sourceDocs = result.documents ?? (result.document ? [result.document] : [])

  for (const doc of sourceDocs) {
    const image = asImage(doc)

    if (image) {
      recordImages.push(image)
    }
  }

  const recordImage = recordImages[0]
  const mapImage = asImage(result.mapDocument)

  const departmentPlanImages = (result.departmentPlans ?? [])
    .map((plan) => asImage(plan.document))
    .filter((image): image is VisualDocument => image !== undefined)

  const departmentPlanLabels = (result.departmentPlans ?? []).map(
    (plan) => plan.label
  )

  const hasHtml = Boolean(result.htmlPreview)
  const hasMapLink = Boolean(result.mapUrl)
  const recordPages = recordImages.length
  const totalPages = result.pageCount ?? recordPages
  const truncated = Boolean(result.truncatedPages)

  const includeHtml =
    hasHtml &&
    recordPages === 0 &&
    departmentPlanImages.length === 0 &&
    !mapImage

  const llmContext = instructionText(
    source,
    recordPages,
    totalPages,
    truncated,
    Boolean(mapImage),
    hasMapLink,
    departmentPlanLabels,
    hasHtml,
    includeHtml,
    result.htmlPreview,
    result.recordText
  )

  const content: Array<VisionContentBlock> = [
    {
      type: "text",
      text: llmContext,
    },
  ]

  for (const image of recordImages) {
    if (isImageMime(image.mimeType)) {
      content.push(imageBlock(image.mimeType, image.data))
    }
  }

  for (const image of departmentPlanImages) {
    if (isImageMime(image.mimeType)) {
      content.push(imageBlock(image.mimeType, image.data))
    }
  }

  if (mapImage && isImageMime(mapImage.mimeType)) {
    content.push(imageBlock(mapImage.mimeType, mapImage.data))
  }

  if (result.mapUrl) {
    content.push(mapLink(result.mapUrl))
  }

  const documentRef: DocumentRef | undefined = recordImage
    ? {
        kind: "image",
        mimeType: recordImage.mimeType,
        filename: recordImage.filename,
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
    recordText: result.recordText,
    document: documentRef,
    pageCount: result.pageCount,
    renderedPages: result.renderedPages ?? recordPages,
    truncatedPages: result.truncatedPages,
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
