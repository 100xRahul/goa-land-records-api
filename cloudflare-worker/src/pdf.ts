export const isPdf = (bytes: Uint8Array): boolean =>
  bytes.length > 4 &&
  bytes[0] === 0x25 &&
  bytes[1] === 0x50 &&
  bytes[2] === 0x44 &&
  bytes[3] === 0x46

export const extractPdfFromBytes = (bytes: Uint8Array): ArrayBuffer | undefined => {
  if (isPdf(bytes)) {
    return bytes.slice().buffer
  }

  let start = -1

  for (let i = 0; i <= bytes.length - 4; i += 1) {
    if (isPdf(bytes.subarray(i, i + 4))) {
      start = i
      break
    }
  }

  if (start < 0) {
    return undefined
  }

  for (let i = bytes.length - 5; i >= start; i -= 1) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x25 &&
      bytes[i + 2] === 0x45 &&
      bytes[i + 3] === 0x4f &&
      bytes[i + 4] === 0x46
    ) {
      return bytes.slice(start, i + 5).buffer
    }
  }

  return undefined
}
