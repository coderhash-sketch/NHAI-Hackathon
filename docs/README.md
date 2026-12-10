# MargDrishti — Chainage-Indexed DPR Assurance Workbench

MargDrishti is a modular-monolith DPR evidence and deterministic assurance engine under the PRAGATI platform vision, built around the NH-753B prototype specification (`116+670` to `172+900`, span `56,230 m`).

## Architecture & Principles
- **Deterministic Validation:** YAML rule packs (`backend/rules/packs/nh753b/`) and pure TypeScript validators execute all checks (`R-A01..R-A03`, `R-B01..R-B04`, `R-C01..R-C03`). LLMs never determine outcomes, severities, costs, or entity links.
- **Five-State Outcome Model:** `consistent`, `potential_discrepancy`, `not_applicable`, `insufficient_evidence`, `manual_verification_required`.
- **Source-Level Provenance:** Every extracted fact retains raw text, normalized value, extraction confidence, and exact page/bounding-box or sheet/cell locator.
- **Append-Only Governance:** Review decisions and processing events append immutable `Review` and `AuditEvent` records.
- **Data Protection:** Uploaded packages live outside the public web root under generated opaque UUID storage keys. No official NHAI sample files are committed.

## Commands
- Development server (Express API + Vite SPA on port 3000): `npm run dev`
- Type check: `npm run lint`
- Test suite (unit, rule-pack, RBAC, blind error-injection): `npm test`
- Production build: `npm run build`
