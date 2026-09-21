import { defineCatalog } from "@json-render/core"
import { schema } from "@json-render/react/schema"
import { z } from "zod"

const fact = z.object({
  label: z.string(),
  value: z.string(),
})

const occupant = z.object({
  name: z.string(),
  detail: z.string().nullable(),
})

const place = z.object({
  name: z.string(),
  code: z.string().nullable(),
  level: z.enum(["district", "taluka", "village"]),
})

export const catalog = defineCatalog(schema, {
  components: {
    Stack: {
      props: z.object({
        gap: z.enum(["sm", "md", "lg"]).nullable(),
      }),
      slots: ["default"],
      description: "Vertical stack for grouping land-record cards",
    },
    RecordSummary: {
      props: z.object({
        title: z.string(),
        source: z.string(),
        village: z.string(),
        taluka: z.string(),
        district: z.string().nullable(),
        survey: z.string(),
        subdiv: z.string(),
      }),
      description: "Header card for a Form I & XIV or Property Register lookup",
    },
    FactGrid: {
      props: z.object({
        title: z.string().nullable(),
        facts: z.array(fact),
      }),
      description: "Key facts such as khata, area, occupancy, assessment",
    },
    OccupantList: {
      props: z.object({
        title: z.string().nullable(),
        occupants: z.array(occupant),
      }),
      description: "People named on the record",
    },
    PlaceList: {
      props: z.object({
        title: z.string(),
        places: z.array(place),
      }),
      description: "Official geography names and codes from get_property_geography",
    },
    Callout: {
      props: z.object({
        kind: z.enum(["info", "warning"]),
        body: z.string(),
      }),
      description: "A notice: truncated PDF, unofficial preview, missing village, etc.",
    },
  },
  actions: {},
})

export const catalogPrompt = catalog.prompt({
  mode: "inline",
  customRules: [
    "This desk is for Goa Form I & XIV and Goa Online Property Register.",
    "After a successful fetch, emit RecordSummary plus FactGrid and OccupantList from the record text and images. Do not invent names or areas.",
    "After geography results, emit PlaceList with official names and codes.",
    "Use Callout for truncated records, unofficial previews, or when the user should get a certified copy.",
    "The desk already shows record page images in the chat. Do not tell the user to expand tool output.",
    "Never guess survey or subdiv codes. Look them up or ask.",
  ],
})
