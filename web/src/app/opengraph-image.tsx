import { ImageResponse } from "next/og"

export const alt = "RoR Desk"

export const size = {
  width: 1200,
  height: 630,
}

export const contentType = "image/png"

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          background: "#f3ead9",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px 96px",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 152,
            fontWeight: 700,
            color: "#2c2419",
            letterSpacing: "-0.04em",
            lineHeight: 1,
          }}
        >
          RoR Desk
        </div>
        <div
          style={{
            display: "flex",
            width: 160,
            height: 10,
            background: "#9a3412",
            marginTop: 36,
            marginBottom: 28,
          }}
        />
        <div
          style={{
            display: "flex",
            fontSize: 36,
            color: "#6b5c4a",
            letterSpacing: "0.02em",
          }}
        >
          Goa Form I & XIV
        </div>
      </div>
    ),
    {
      ...size,
    },
  )
}
