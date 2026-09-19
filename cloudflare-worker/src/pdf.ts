export const isPdf = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 &&
  bytes[0] === 0x25 &&
  bytes[1] === 0x50 &&
  bytes[2] === 0x44 &&
  bytes[3] === 0x46

const copyExact = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)

  return copy.buffer
}

/**
 * Government responses are usually HTML, so this scan runs on every page body.
 * Compare indices directly — allocating a subarray per byte turned a 56 KB
 * response into ~56k throwaway views.
 */
const findPdfStart = (bytes: Uint8Array): number => {
  const last = bytes.length - 4

  for (let index = 0; index <= last; index += 1) {
    if (
      bytes[index] === 0x25 &&
      bytes[index + 1] === 0x50 &&
      bytes[index + 2] === 0x44 &&
      bytes[index + 3] === 0x46
    ) {
      return index
    }
  }

  return -1
}

export const extractPdfFromBytes = (bytes: Uint8Array): ArrayBuffer | undefined => {
  const start = findPdfStart(bytes)

  if (start < 0) {
    return undefined
  }

  let end = bytes.length

  for (let index = bytes.length - 5; index >= start; index -= 1) {
    if (
      bytes[index] === 0x25 &&
      bytes[index + 1] === 0x25 &&
      bytes[index + 2] === 0x45 &&
      bytes[index + 3] === 0x4f &&
      bytes[index + 4] === 0x46
    ) {
      end = index + 5

      if (end < bytes.length && (bytes[end] === 0x0a || bytes[end] === 0x0d)) {
        end += 1
      }

      break
    }
  }

  return copyExact(bytes.subarray(start, end))
}
