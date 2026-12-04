# Public Copy Conventions — Hiraia

Durable factual naming and attribution rules for authored copy across `hiraia.org` and public project communications.

## Grant Attribution (Updated 2026-12-04)

- **Origin:** Direct user correction from Luis (2026-12-04, Beaniebot thread `c4ff7d95-7bbe-4747-8463-0358c6b0a370`): *"i was just informed that it's more correct to say that the grant was from 'Tether', not 'Tether Foundation'. let's make sure we don't get that mixed up in our copy."*
- **Rule:** Attribute Hiraia's `$18k` research grant to **Tether** (e.g., `Tether Research Grant`, `research grant from Tether and QVAC Foundation`, `Built with Tether’s research grant and QVAC SDK`), **not** `Tether Foundation`.
- **Preserve unchanged:**
  - The `$18k` grant amount.
  - **QVAC Foundation**, **QVAC SDK**, and Hiraia's technical narrative on preparing for future decentralized inference — do **not** globally strip `Foundation` from unrelated organizations or `QVAC Foundation`.
  - Historical screenshots, archived pitch slides, school-provided PDFs, and third-party quotations — never alter original historical/third-party documents to rewrite what they originally said.
- **Automated guard:** `packages/web/src/data/year-one.test.ts` fails if any authored source file under `packages/web/src/{app,components,data}/` introduces `Tether Foundation`.
