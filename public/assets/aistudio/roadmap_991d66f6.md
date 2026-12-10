# MargDrishti — Build Roadmap & AI Coding Guardrails
**Goal:** build a credible, working DPR assurance prototype from the finalized proposal without scope drift.  
**Build approach:** vertical slices, test each phase before moving on.

## 1. Definition of done
The prototype must demonstrate a real end-to-end workflow on NH-753B: ingest supported files, extract source-grounded facts, normalize chainage, reconcile TCS/Schedule B, run deterministic checks, show evidence-backed findings, support human review with an audit trail, and export a report. Evaluation must use actual injected errors and measured results.

## 2. Build phases

### Phase 0 — Repository and execution baseline
Deliver:
- Monorepo with `frontend/`, `backend/`, `docs/`, `fixtures/synthetic/`.
- Python 3.11 environment, Node LTS, pinned dependencies.
- `.env.example`, `.gitignore`, README and Docker setup.
- Health endpoint and frontend shell.
Exit tests:
- Fresh clone setup works.
- `GET /api/v1/health` succeeds.
- Frontend reaches backend.
- No secrets or official sample files are committed.

### Phase 1 — Database and project access
Deliver:
- SQLAlchemy models and migrations for Project, User, ProjectMember, Document, SourceLocation, Fact, ProjectEntity, EntityLink, Rule, ProcessingRun, RuleResult, Finding, Review and AuditEvent.
- Role-based access checks and project isolation.
- Seed demo project metadata without source-document contents.
Exit tests:
- Unauthorized project access is denied at API level.
- Review and audit events persist.
- Schema relationships and foreign keys pass tests.

### Phase 2 — Inventory and upload
Deliver:
- Multi-file upload.
- Hash, type classification, page/sheet count, text-layer detection.
- Inventory table and parse status.
Exit tests:
- Supported files classify correctly.
- Duplicate hash warning works.
- Unsupported/corrupt/oversized files fail safely.
- File storage is outside public static paths.

### Phase 3 — PDF and workbook extraction with provenance
Deliver:
- PDF text/table parser for TCS Schedule and Schedule B.
- Coordinates/page provenance.
- XLSX parser with sheet/cell provenance.
- Drawing embedded-text extraction only.
- Fact schema validation and extraction confidence.
Exit tests:
- Hand-labelled sample fields match extracted value, unit and location.
- Every fact has a valid source locator.
- Parser uncertainty is represented, not silently corrected.

### Phase 4 — Normalisation and chainage spine
Deliver:
- Chainage parser and formatter.
- Unit and Indian-number normalisers.
- TCS identifier canonicalisation.
- ProjectEntity and EntityLink resolution.
- Ambiguity queue.
Exit tests:
- `116+670` converts to `116670` and round-trips to display form.
- Boundary, malformed and missing chainages are tested.
- Ambiguous entities are not auto-merged.

### Phase 5 — Deterministic rule engine
Deliver:
- YAML rule loader, version/hash tracking and validator registry.
- R-A01, R-A02, R-A03, R-B01, R-B02, R-B03, R-B04.
- R-C01, R-C02 and R-C03 where workbook mapping is reliable.
- Five outcome states.
Exit tests:
- Positive, negative, boundary and insufficient-evidence tests per rule.
- Same inputs and rule version produce same outputs.
- LLM is not in the validator execution path.

### Phase 6 — Findings, severity, cost and cascade
Deliver:
- Evidence ledger and findings API.
- Severity defaults and confidence cap.
- Indicative cost-at-risk only when linked quantities/rates are defensible.
- NetworkX impact cascade.
Exit tests:
- Finding cites source A and B.
- Low-confidence results do not become Critical/Major findings.
- No cost number appears when mapping is unsupported.
- Cascade lists only linked records.

### Phase 7 — Workbench UI
Deliver:
- Project overview.
- Worklist and filters.
- Side-by-side PDF evidence viewer with highlights.
- Needs-human queue.
- Review controls and audit log.
- Report/export screen.
Exit tests:
- User can complete upload-to-review journey.
- PDF highlights align with source coordinates.
- Missing highlights are disclosed.
- Reviewer actions persist and are auditable.

### Phase 8 — Evaluation and demo hardening
Deliver:
- Blind error injection using a separate teammate/operator.
- Precision/recall per check type and sample counts.
- Extraction accuracy sample (target 100).
- Manual review of original-sample candidate findings.
- Evidence accuracy and runtime.
- PDF/CSV/JSON exports.
- Demo script and known-limitations slide.
Exit tests:
- Metrics are reproducible and traceable to test fixtures.
- No fabricated metric or confirmed-error claim.
- Demo runs from a clean environment.

## 3. Priority if time is constrained
Preserve, in this order:
1. Evidence ledger.
2. Evidence viewer with accurate source locators.
3. Blind evaluation harness.
4. Core TCS/Schedule B checks.
5. Workbook arithmetic checks where mapping is reliable.
6. Cost-at-risk (fallback to length-based only if defensible).
7. Impact cascade (a clear table is acceptable if graph traversal is not ready).
8. Optional LLM explanations and baseline comparison.

Do not cut the evidence trail or replace deterministic validation with a prompt.

## 4. Team workstream split
- Ingestion: inventory, PDF/XLSX parsers, provenance.
- Data/rules: schema, chainage normalisation, entity resolution, validators.
- Frontend: worklist, PDF.js evidence viewer, review and export.
- Evaluation/integration: blind injection, metrics, QA, demo and documentation.

Use shared API/schema contracts before parallel implementation.

## 5. AI coding guardrails — MUST FOLLOW
1. Read `prd.md`, `architecture.md`, `flow.md`, `schema.md` before changing code.
2. Implement only the MVP scope. Do not invent features.
3. Preserve the selected stack and modular-monolith architecture.
4. Do not rename API fields, database columns, enums, rule IDs or folder boundaries without updating all contracts and tests.
5. Do not place business logic in React components or FastAPI route handlers; use service/modules.
6. Do not use an LLM to decide findings, outcomes, severity, costs, entity matches or reviewer decisions.
7. Do not guess missing values, engineering thresholds, clauses, units or source references.
8. Do not claim a discrepancy is a confirmed error. Use neutral language and require officer review.
9. Never display a cost-at-risk figure without a traceable quantity/rate calculation and assumptions.
10. Preserve raw extracted text, normalized value, confidence and source locator.
11. Every rule must have tests for positive, negative, boundary and insufficient-evidence cases.
12. Every consequential review action must append an audit event. Never delete or rewrite review history.
13. Enforce project-level access and role permissions in backend endpoints.
14. Do not commit raw NHAI sample files, extracted tables, screenshots, derived sample data or secrets. Use synthetic fixtures in the public repository.
15. Do not add OCR as the default path; use it only as a clearly marked fallback.
16. Do not attempt geometric interpretation of drawings in the MVP.
17. Do not add Redis, Celery, MinIO, pgvector, microservices or a graph database.
18. Keep evaluation honest. Unrun metrics must be labelled “Not measured”.
19. Add or update tests whenever code or contracts change.
20. Before completing a task, run relevant tests, report failures and list files changed.

## 6. Definition of prohibited shortcuts
- Hard-coded demo findings presented as if generated by the pipeline.
- Fake progress bars or fake extraction confidence.
- Static evidence highlights that do not correspond to source coordinates.
- Placeholder “100% accuracy” or unverified precision/recall.
- Accept/reject buttons that only change frontend state.
- Cost estimates derived from invented rates.
- A chatbot-only demo that bypasses the structured evidence model.

## 7. Required developer workflow
For every implementation task:
1. State which requirement and phase it implements.
2. Inspect existing code before editing.
3. Make the smallest coherent change.
4. Add tests.
5. Run tests and type checks.
6. Update API/schema docs if contracts changed.
7. Summarize what works, what is incomplete and how to run it.
