"use client"

import { isToolUIPart, type UIMessage } from "ai"
import { Renderer, useJsonRenderMessage } from "@json-render/react"

import { registry } from "@/catalog/registry"
import { filePartsOf } from "@/lib/desk-files"
import { DeskToolOutputSchema, type RecordPage } from "@/lib/record-pages"
import { MessageAttachments } from "./message-attachments"
import { RecordPages } from "./record-pages"
import { ThreadStatus } from "./thread-status"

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

const toolWaitOf = (name: string): string => {
  if (name.includes("geography") || name.includes("dropdown")) {
    return "a few seconds"
  }

  return "20–40s"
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
  const texts: Array<{ key: string; text: string }> = []
  let textN = 0

  for (const part of message.parts) {
    if (part.type !== "text") {
      continue
    }

    if (part.text.trim().length === 0) {
      continue
    }

    texts.push({
      key: `${message.id}:text:${String(textN)}`,
      text: part.text,
    })
    textN += 1
  }

  return (
    <div className="ml-auto flex w-fit max-w-[min(22rem,88%)] flex-col items-end gap-2">
      <MessageAttachments files={files} messageId={message.id} />
      {texts.map((item) => (
        <div
          key={item.key}
          className="rounded-[1.15rem] bg-[color:var(--laterite)] px-3 py-1.5 text-[13px] leading-5 text-[color:var(--paper)]"
        >
          <p>{item.text}</p>
        </div>
      ))}
    </div>
  )
}

export function MessageBubble({ message }: { message: UIMessage }) {
  const { spec, text, hasSpec } = useJsonRenderMessage(message.parts)
  const pages: Array<RecordPage> = []
  let mapUrl: string | null = null
  let lookup: { label: string; wait: string } | null = null
  let failure: string | null = null

  for (const part of message.parts) {
    if (!isToolUIPart(part)) {
      continue
    }

    const name = toolNameOf(part)
    const label = toolLabel(name)

    if (part.state === "input-streaming" || part.state === "input-available") {
      if (lookup === null) {
        lookup = { label, wait: toolWaitOf(name) }
      }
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
      failure = `${label} failed`
    }
  }

  if (message.role === "user") {
    return <UserBubble message={message} />
  }

  return (
    <article className="w-full max-w-[38rem] space-y-5">
      {lookup ? <ThreadStatus label={lookup.label} wait={lookup.wait} /> : null}
      {failure ? (
        <p className="text-sm text-red-800" role="alert">
          {failure}
        </p>
      ) : null}
      {text ? (
        <div className="whitespace-pre-wrap font-serif text-[1.125rem] leading-8 text-[color:var(--ink)]">
          {text}
        </div>
      ) : null}
      <RecordPages pages={pages} mapUrl={mapUrl} />
      {hasSpec && spec ? <Renderer spec={spec} registry={registry} /> : null}
    </article>
  )
}
