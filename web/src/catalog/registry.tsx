"use client"

import { defineRegistry } from "@json-render/react"

import { catalog } from "./catalog"

const gapClass = (gap: "sm" | "md" | "lg" | null): string => {
  if (gap === "lg") {
    return "gap-4"
  }

  if (gap === "sm") {
    return "gap-2"
  }

  return "gap-3"
}

export const { registry } = defineRegistry(catalog, {
  components: {
    Stack: ({ props, children }) => (
      <div className={`flex flex-col ${gapClass(props.gap)}`}>{children}</div>
    ),
    RecordSummary: ({ props }) => (
      <article className="rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] p-4 shadow-sm">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--laterite)]">
          {props.source}
        </p>
        <h2 className="mt-1 font-serif text-xl text-[color:var(--ink)]">{props.title}</h2>
        <p className="mt-2 text-sm text-[color:var(--muted)]">
          {props.village}, {props.taluka}
          {props.district ? ` · ${props.district}` : ""}
        </p>
        <p className="mt-1 font-mono text-xs text-[color:var(--ink)]">
          Survey {props.survey} / {props.subdiv}
        </p>
      </article>
    ),
    FactGrid: ({ props }) => (
      <section className="rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] p-4">
        {props.title ? (
          <h3 className="mb-3 font-serif text-base text-[color:var(--ink)]">{props.title}</h3>
        ) : null}
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {props.facts.map((item) => (
            <div key={`${item.label}-${item.value}`}>
              <dt className="text-[11px] uppercase tracking-wide text-[color:var(--muted)]">
                {item.label}
              </dt>
              <dd className="mt-0.5 text-sm text-[color:var(--ink)]">{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    ),
    OccupantList: ({ props }) => (
      <section className="rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] p-4">
        {props.title ? (
          <h3 className="mb-3 font-serif text-base text-[color:var(--ink)]">{props.title}</h3>
        ) : null}
        <ul className="space-y-2">
          {props.occupants.map((person) => (
            <li key={person.name} className="text-sm text-[color:var(--ink)]">
              <span className="font-medium">{person.name}</span>
              {person.detail ? (
                <span className="block text-[color:var(--muted)]">{person.detail}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    ),
    PlaceList: ({ props }) => (
      <section className="rounded-2xl border border-[color:var(--line)] bg-[color:var(--paper)] p-4">
        <h3 className="mb-3 font-serif text-base text-[color:var(--ink)]">{props.title}</h3>
        <ul className="flex flex-wrap gap-2">
          {props.places.map((item) => (
            <li
              key={`${item.level}-${item.name}-${item.code ?? ""}`}
              className="rounded-full border border-[color:var(--line)] bg-[color:var(--wash)] px-3 py-1 text-sm"
            >
              <span className="text-[color:var(--ink)]">{item.name}</span>
              {item.code ? (
                <span className="ml-2 font-mono text-[11px] text-[color:var(--muted)]">{item.code}</span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    ),
    Callout: ({ props }) => (
      <p
        className={
          props.kind === "warning"
            ? "rounded-2xl border border-amber-800/30 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            : "rounded-2xl border border-[color:var(--palm)]/20 bg-[color:var(--wash)] px-4 py-3 text-sm text-[color:var(--ink)]"
        }
      >
        {props.body}
      </p>
    ),
  },
})
