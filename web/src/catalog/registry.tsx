"use client"

import { defineRegistry } from "@json-render/react"

import { catalog } from "./catalog"

const folioSheet =
  "rounded-xl border border-[color:var(--line)] bg-[color:var(--paper)] px-5 py-5 shadow-[inset_0_1px_0_0_color-mix(in_srgb,white_48%,transparent),0_14px_32px_-20px_color-mix(in_srgb,var(--ink)_18%,transparent)]"

const kicker =
  "text-[10px] font-medium uppercase tracking-[0.2em] text-[color:var(--laterite)]"

const folioTitle =
  "font-serif text-[1.85rem] leading-[1.12] tracking-[-0.03em] text-[color:var(--ink)]"

const sectionTitle =
  "font-serif text-[1.35rem] leading-snug tracking-[-0.02em] text-[color:var(--ink)]"

const hairline = "h-px bg-[color:var(--line)]"

const gapClass = (gap: "sm" | "md" | "lg" | null): string => {
  if (gap === "lg") {
    return "gap-5"
  }

  if (gap === "sm") {
    return "gap-2.5"
  }

  return "gap-4"
}

const placeChipTone = (level: "district" | "taluka" | "village"): string => {
  if (level === "district") {
    return "border-[color:color-mix(in_srgb,var(--gold)_55%,var(--line))] bg-[color:color-mix(in_srgb,var(--gold)_22%,transparent)]"
  }

  if (level === "taluka") {
    return "border-[color:color-mix(in_srgb,var(--laterite)_28%,var(--line))] bg-[color:color-mix(in_srgb,var(--laterite)_8%,transparent)]"
  }

  return "border-[color:color-mix(in_srgb,var(--palm)_22%,var(--line))] bg-[color:color-mix(in_srgb,var(--palm)_8%,transparent)]"
}

const placeLevelLabel = (level: "district" | "taluka" | "village"): string => {
  if (level === "district") {
    return "District"
  }

  if (level === "taluka") {
    return "Taluka"
  }

  return "Village"
}

const calloutClass = (kind: "info" | "warning"): string => {
  const shared =
    "rounded-xl border px-4 py-3 text-sm leading-6 text-[color:var(--ink)] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.42)] backdrop-blur-md"

  if (kind === "warning") {
    return `${shared} [border-color:color-mix(in_srgb,var(--gold)_62%,var(--line))] [background:color-mix(in_srgb,var(--gold)_26%,transparent)]`
  }

  return `${shared} [border-color:color-mix(in_srgb,var(--palm)_32%,var(--line))] [background:color-mix(in_srgb,var(--palm)_9%,transparent)]`
}

export const { registry } = defineRegistry(catalog, {
  components: {
    Stack: ({ props, children }) => (
      <div className={`flex flex-col ${gapClass(props.gap)}`}>{children}</div>
    ),
    RecordSummary: ({ props }) => (
      <article className={folioSheet}>
        <div className="flex items-start justify-between gap-4">
          <p className={kicker}>{props.source}</p>
          <p className="font-mono text-[11px] tabular-nums tracking-[0.16em] text-[color:var(--muted)]">
            {props.survey}
            <span className="mx-1 text-[color:var(--gold)]">/</span>
            {props.subdiv}
          </p>
        </div>
        <h2 className={`mt-3 ${folioTitle}`}>{props.title}</h2>
        <div className="mt-4 h-px bg-[color:var(--gold)]/50" aria-hidden="true" />
        <p className="mt-3 text-sm text-[color:var(--muted)]">
          {props.village}
          <span className="text-[color:var(--line)]"> · </span>
          {props.taluka}
          {props.district ? (
            <>
              <span className="text-[color:var(--line)]"> · </span>
              {props.district}
            </>
          ) : null}
        </p>
      </article>
    ),
    FactGrid: ({ props }) => (
      <section className={folioSheet}>
        {props.title ? (
          <>
            <h3 className={sectionTitle}>{props.title}</h3>
            <div className={`mb-1 mt-3 ${hairline}`} aria-hidden="true" />
          </>
        ) : null}
        <dl className="grid grid-cols-1 sm:grid-cols-2">
          {props.facts.map((item) => (
            <div
              key={`${item.label}-${item.value}`}
              className="border-t border-[color:var(--line)] py-3 first:border-t-0 sm:[&:nth-child(-n+2)]:border-t-0"
            >
              <dt className="text-[10px] uppercase tracking-[0.16em] text-[color:var(--muted)]">
                {item.label}
              </dt>
              <dd className="mt-1 font-serif text-[15px] leading-6 text-[color:var(--ink)]">
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    ),
    OccupantList: ({ props }) => (
      <section className={folioSheet}>
        {props.title ? (
          <>
            <h3 className={sectionTitle}>{props.title}</h3>
            <div className={`mb-1 mt-3 ${hairline}`} aria-hidden="true" />
          </>
        ) : null}
        <ul>
          {props.occupants.map((person) => (
            <li
              key={person.name}
              className="border-b border-[color:var(--line)] py-3 last:border-b-0"
            >
              <span className="block font-serif text-[17px] leading-6 text-[color:var(--ink)]">
                {person.name}
              </span>
              {person.detail ? (
                <span className="mt-0.5 block text-sm text-[color:var(--muted)]">
                  {person.detail}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    ),
    PlaceList: ({ props }) => (
      <section className={folioSheet}>
        <h3 className={sectionTitle}>{props.title}</h3>
        <div className={`mb-4 mt-3 ${hairline}`} aria-hidden="true" />
        <ul className="flex flex-wrap gap-2">
          {props.places.map((item) => (
            <li
              key={`${item.level}-${item.name}-${item.code ?? ""}`}
              className={`inline-flex items-baseline gap-2 rounded-full border px-3 py-1.5 backdrop-blur-sm ${placeChipTone(item.level)}`}
            >
              <span className="text-[9px] font-medium uppercase tracking-[0.16em] text-[color:var(--muted)]">
                {placeLevelLabel(item.level)}
              </span>
              <span className="text-sm text-[color:var(--ink)]">{item.name}</span>
              {item.code ? (
                <span className="font-mono text-[10px] tracking-[0.08em] text-[color:var(--muted)]">
                  {item.code}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    ),
    Callout: ({ props }) => <p className={calloutClass(props.kind)}>{props.body}</p>,
  },
})
