"use client"

import { isToolUIPart, type UIMessage } from "ai"
import { Renderer, useJsonRenderMessage } from "@json-render/react"

import { registry } from "@/catalog/registry"
import { filePartsOf } from "@/lib/desk-files"
import { DeskToolOutputSchema, type RecordPage } from "@/lib/record-pages"
import { MessageAttachments } from "./message-attachments"
import { RecordPages } from "./record-pages"

const toolLabel = (name: string): string => {
  if (name.includes("land_record")) {
    return "Form I & XIV"
  }

  if (name.includes("online")) {
    return "Property Register"
  }

  if (name.includes("geography")) {
    return "Places"
  }

  if (name.includes("dropdown")) {
    return "Survey list"
  }

  return "Land records"
}

const toolNameOf = (part: { type: string; toolName?: string }): string => {
  if (part.toolName) {
    return part.toolName
  }

  if (part.type.startsWith("tool-")) {
    return part.type.slice("tool-".length)
  }

  return "tool"
}

function UserBubble({ message }: { message: UIMessage }) {
  const files = filePartsOf(message)

  return (
    <div className="ml-auto flex max-w-[min(42rem,92%)] flex-col items-end gap-2">
      <MessageAttachments files={files} messageId={message.id} />
      {message.parts.map((part, index) =>
        part.type === "text" && part.text.trim().length > 0 ? (
          <div
            key={`${message.id}:text:${String(index)}`}
            className="rounded-2xl bg-[color:var(--laterite)] px-4 py-3 text-sm text-[color:var(--paper)]"
          >
            <p>{part.text}</p>
          </div>
        ) : null
      )}
    </div>
  )
}

export function MessageBubble({ message }: { message: UIMessage }) {
  const { spec, text, hasSpec } = useJsonRenderMessage(message.parts)
  const pages: Array<RecordPage> = []
  let mapUrl: string | null = null
  const statuses: Array<string> = []

  for (const part of message.parts) {
    if (!isToolUIPart(part)) {
      continue
    }

    const name = toolNameOf(part)
    const label = toolLabel(name)

    if (part.state === "input-streaming" || part.state === "input-available") {
      statuses.push(`Looking up ${label}…`)
    }

    if (part.state === "output-available") {
      const parsed = DeskToolOutputSchema.safeParse(part.output)

      if (parsed.success) {
        for (const page of parsed.data.pages) {
          pages.push(page)
        }

        if (parsed.data.mapUrl) {
          mapUrl = parsed.data.mapUrl
        }
      }
    }

    if (part.state === "output-error") {
      statuses.push(`${label} failed`)
    }
  }

  if (message.role === "user") {
    return <UserBubble message={message} />
  }

  return (
    <div className="max-w-[min(52rem,100%)] space-y-3">
      {statuses.length > 0 ? (
        <p className="text-xs uppercase tracking-[0.14em] text-[color:var(--muted)]">
          {statuses.join(" · ")}
        </p>
      ) : null}
      {text ? (
        <div className="whitespace-pre-wrap font-serif text-[17px] leading-7 text-[color:var(--ink)]">
          {text}
        </div>
      ) : null}
      <RecordPages pages={pages} mapUrl={mapUrl} />
      {hasSpec && spec ? <Renderer spec={spec} registry={registry} /> : null}
    </div>
  )
}
