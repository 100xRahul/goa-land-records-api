"use client"

import type { FileUIPart } from "ai"

import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  Attachments,
} from "@/components/ai-elements/attachments"
import { attachmentIdOf } from "@/lib/desk-files"

export function MessageAttachments({
  files,
  messageId,
}: {
  files: ReadonlyArray<FileUIPart>
  messageId: string
}) {
  if (files.length === 0) {
    return null
  }

  return (
    <Attachments variant="grid" className="ml-0 w-full max-w-[18rem] justify-end">
      {files.map((file, index) => {
        const id = attachmentIdOf(file, `${messageId}:${String(index)}`)

        return (
          <Attachment key={id} data={{ ...file, id }}>
            <AttachmentPreview />
            <AttachmentInfo />
          </Attachment>
        )
      })}
    </Attachments>
  )
}
