"use client"

import { useCallback, useState } from "react"
import type { ChatStatus, FileUIPart } from "ai"

import {
  Attachment,
  AttachmentPreview,
  AttachmentRemove,
  Attachments,
} from "@/components/ai-elements/attachments"
import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionAddScreenshot,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputAttachments,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input"
import {
  RECORD_FILE_ACCEPT,
  RECORD_MAX_FILE_SIZE,
  RECORD_MAX_FILES,
} from "@/lib/desk-files"

import "./composer-theme.css"

function PendingAttachment({
  file,
  onRemove,
}: {
  file: FileUIPart & { id: string }
  onRemove: (id: string) => void
}) {
  const handleRemove = useCallback(() => {
    onRemove(file.id)
  }, [file.id, onRemove])

  return (
    <Attachment data={file} onRemove={handleRemove}>
      <AttachmentPreview />
      <AttachmentRemove />
    </Attachment>
  )
}

function ComposerAttachments() {
  const attachments = usePromptInputAttachments()

  if (attachments.files.length === 0) {
    return null
  }

  return (
    <Attachments variant="inline">
      {attachments.files.map((file) => (
        <PendingAttachment key={file.id} file={file} onRemove={attachments.remove} />
      ))}
    </Attachments>
  )
}

export function Composer({
  status,
  onSend,
  onStop,
}: {
  status: ChatStatus
  onSend: (message: PromptInputMessage) => void | Promise<void>
  onStop: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const busy = status === "submitted" || status === "streaming"

  const handleError = useCallback(
    (err: { code: "max_files" | "max_file_size" | "accept"; message: string }) => {
      setError(err.message)
    },
    []
  )

  const handleSubmit = useCallback(
    (message: PromptInputMessage) => {
      const text = message.text.trim()

      if (text.length === 0 && message.files.length === 0) {
        return
      }

      setError(null)

      return onSend(message)
    },
    [onSend]
  )

  const composerClass = busy
    ? "ror-composer ror-composer-wait mx-auto max-w-3xl overflow-hidden"
    : "ror-composer mx-auto max-w-3xl overflow-hidden"

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="relative">
        <PromptInput
          className={composerClass}
          accept={RECORD_FILE_ACCEPT}
          multiple
          globalDrop
          maxFiles={RECORD_MAX_FILES}
          maxFileSize={RECORD_MAX_FILE_SIZE}
          onError={handleError}
          onSubmit={handleSubmit}
        >
          <PromptInputHeader>
            <ComposerAttachments />
          </PromptInputHeader>
          <PromptInputBody>
            <PromptInputTextarea placeholder="Village, taluka, survey / subdiv… or attach a paid copy" />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <PromptInputActionMenu>
                <PromptInputActionMenuTrigger />
                <PromptInputActionMenuContent>
                  <PromptInputActionAddAttachments label="Attach record pages or PDF" />
                  <PromptInputActionAddScreenshot label="Capture a page photo" />
                </PromptInputActionMenuContent>
              </PromptInputActionMenu>
            </PromptInputTools>
            <PromptInputSubmit status={status} onStop={onStop} />
          </PromptInputFooter>
        </PromptInput>
      </div>
      <p className="mt-2 px-1 text-center text-xs text-[color:var(--muted)]">
        Drop a paid copy or ask for a village
      </p>
      {error ? (
        <p className="mt-1 px-1 text-center text-sm text-red-800" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
