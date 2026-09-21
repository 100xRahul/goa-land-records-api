import { z } from "zod"

export const RecordPageSchema = z.object({
  mediaId: z.string(),
  url: z.string(),
  page: z.number(),
  mimeType: z.string(),
})

export const DeskToolOutputSchema = z.object({
  text: z.string(),
  pages: z.array(RecordPageSchema),
  mapUrl: z.string().nullable(),
  isError: z.boolean(),
})

export type RecordPage = z.infer<typeof RecordPageSchema>

export type DeskToolOutput = z.infer<typeof DeskToolOutputSchema>
