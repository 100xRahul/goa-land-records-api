export const size = {
  width: 32,
  height: 32,
}

export const contentType = "image/svg+xml"

const lateriteMark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
  <rect width="32" height="32" rx="8" fill="#9a3412"/>
  <rect x="8" y="7" width="16" height="18" rx="1.5" fill="#f3ead9"/>
  <rect x="8" y="17" width="16" height="2" fill="#9a3412"/>
  <rect x="15" y="17" width="2" height="8" fill="#9a3412"/>
</svg>`

export default function Icon(): Response {
  return new Response(lateriteMark, {
    headers: {
      "Content-Type": contentType,
    },
  })
}
