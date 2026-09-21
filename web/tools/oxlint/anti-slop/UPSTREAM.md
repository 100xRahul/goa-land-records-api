# anti-slop provenance

- Source: https://github.com/dmmulroy/anti-slop
- Revision: `c44ef22ca116d0ba62a3ff663a0bd13a3f3fa40b` (2026-09-10, merge of PR #36)
- Installed with: `.agents/skills/install-anti-slop/scripts/install.mjs`
- Paths:
  - generic plugin: `web/tools/oxlint/anti-slop/index.ts`
  - Effect plugin: `web/tools/oxlint/anti-slop/effect/index.ts` (enabled; `web` depends on Effect)

Production rule and helper files match that revision's `src/`. The skill bundle omits RuleTester `*.test.ts` files; that omission is intentional.

## Configuration deviations

- Effect rules are enabled because `web/package.json` depends on `effect`.
- No local rule-source edits.
