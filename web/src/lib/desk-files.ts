import { isFileUIPart, type FileUIPart, type UIMessage } from "ai"

export const RECORD_FILE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,application/pdf"

export const RECORD_MAX_FILES = 8

export const RECORD_MAX_FILE_SIZE = 15 * 1024 * 1024

export const filePartsOf = (message: UIMessage): FileUIPart[] => {
  const files: FileUIPart[] = []

  for (const part of message.parts) {
    if (isFileUIPart(part)) {
      files.push(part)
    }
  }

  return files
}

export const attachmentIdOf = (file: FileUIPart, fallback: string): string => {
  if (file.filename && file.filename.length > 0) {
    return `${fallback}:${file.filename}:${file.mediaType}`
  }

  return `${fallback}:${file.mediaType}:${file.url.length}`
}
