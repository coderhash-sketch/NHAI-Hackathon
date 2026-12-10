# MargDrishti — Architecture & Technology Stack
**Architecture baseline:** Final Project Proposal and Technical Design, 10 Dec 2026  
**Prototype style:** modular monolith; one FastAPI service and one Next.js application.

## 1. Architecture goals
- Reproducible, deterministic validation.
- Source provenance preserved from extraction to review.
- Chainage is the shared linear reference key.
- Keep the LLM optional and outside the decision path.
- Build quickly for one official sample project while keeping rule packs and data structures extensible.
- Avoid unnecessary infrastructure.

## 2. Selected stack
| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | Next.js, React, TypeScript | Worklist, evidence viewer, review and report screens |
| PDF display | PDF.js | Render source pages and evidence highlight overlays |
| API | Python 3.11, FastAPI, Pydantic | Upload, processing, findings, reviews and exports |
| PDF parsing | pdfplumber or PyMuPDF | Text, tables, coordinates and page provenance |
| Workbook parsing | openpyxl, pandas | Sheet/cell extraction, abstract/measurement/RECAP analysis |
| Normalisation | Python modules | Chainage, units, Indian number formats and identifiers |
| Entity graph | NetworkX | Entity links and impact-cascade traversal |
| Rules | YAML + Python validators | Versioned, testable rule packs |
| Tests | pytest | Unit, integration and rule-pack tests |
| Prototype DB | SQLite + SQLAlchemy | Facts, entities, links, findings, reviews and audit log |
| Deployment DB target | PostgreSQL | Future institutional deployment |
| PDF reports | WeasyPrint or ReportLab | Appraisal Committee report |
| Packaging | Docker | Reproducible local run |
| Optional LLM | Provider-neutral adapter; local open-weights capable | Draft explanation text or constrained parsing fallback only |

Do not introduce Redis, Celery, MinIO, pgvector or a graph database in the MVP.

## 3. System context and data flow
```text
Browser (Next.js)
   |
   | HTTPS/JSON + multipart upload
   v
FastAPI application
   |
   +--> Inventory & file classifier
   +--> PDF/XLSX parsers
   +--> Normalisation (chainage, units, identifiers)
   +--> Entity resolver (NetworkX graph)
   +--> Deterministic rule engine (YAML + Python)
   +--> Severity / cost-at-risk / impact cascade
   +--> Review & append-only audit service
   +--> Report/export service
   |
   v
SQLite evidence store (prototype)
   |
   +--> documents, locations, facts, entities, links
   +--> rules, runs, findings, reviews, audit events

Optional LLM adapter: receives verified evidence only; may draft wording.
It cannot write rule outcomes, severity, cost figures or review decisions.
```

Pipeline:
`Upload → Inventory → Parse → Normalise → Resolve entities → Validate → Rank/link → Human review → Export`

## 4. Backend module boundaries
```text
backend/
  app/
    main.py
    api/
      routes/
        projects.py
        documents.py
        runs.py
        findings.py
        reviews.py
        exports.py
        health.py
    core/
      config.py
      security.py
      permissions.py
      logging.py
    db/
      session.py
      models.py
      migrations/
    schemas/
      project.py
      document.py
      fact.py
      entity.py
      rule.py
      finding.py
      review.py
      run.py
    ingestion/
      inventory.py
      classify.py
      pdf_parser.py
      workbook_parser.py
      drawing_text.py
    normalisation/
      chainage.py
      units.py
      indian_numbers.py
      identifiers.py
    resolution/
      entity_resolver.py
      graph.py
      cascade.py
    rules/
      loader.py
      engine.py
      validators/
      packs/
        nh753b/
          manifest.yaml
          schedule_tcs.yaml
          schedule_b.yaml
          workbook.yaml
    prioritisation/
      severity.py
      cost_at_risk.py
    evaluation/
      injection.py
      metrics.py
      labelled_fixtures/
    services/
      pipeline.py
      evidence.py
      review.py
      report.py
      llm_adapter.py
  tests/
  Dockerfile
  pyproject.toml
```

```text
frontend/
  app/
    (auth)/
    projects/
    projects/[projectId]/
      overview/
      worklist/
      findings/[findingId]/
      report/
    layout.tsx
  components/
    upload/
    worklist/
    chainage/
    evidence/
    findings/
    review/
    reports/
    shared/
  lib/
    api.ts
    types.ts
    permissions.ts
  styles/
  public/
```

## 5. Pipeline contracts
1. **Inventory:** input file → `Document` metadata, hash, detected type, page count, text-layer status.
2. **Parse:** source regions → `Fact` records with raw text, typed value, confidence and `Location`.
3. **Normalise:** preserve raw value and write canonical value/unit plus conversion metadata.
4. **Resolve:** connect facts to project entities; record relation and match confidence.
5. **Validate:** each rule returns one of the five defined outcomes plus evidence references and structured details.
6. **Prioritise:** assign severity; compute cost range only when workbook mapping is supported; traverse graph for cascade.
7. **Review:** append reviewer decision; do not overwrite prior audit events.
8. **Export:** report machine-generated and officer-verified states distinctly.

## 6. Rule engine design
- Rule packs are YAML data, not hard-coded conditionals scattered through API routes.
- Each rule has stable ID, semantic version, title, applicable entity types, input selectors, check description, tolerance, clause/source reference, default severity and approval status.
- Python validator functions implement the checks.
- Every rule must have positive, negative, boundary and insufficient-evidence tests.
- Every pipeline run records the exact rule-pack version/hash.
- A rule without an approved threshold/source must not invent one. Return `insufficient_evidence` or `manual_verification_required`.

## 7. Security and governance
Prototype requirements:
- Project-level document isolation.
- Role-based access for administrator, analyst and reviewer.
- Validate file type and size; store uploads outside the public web root.
- Use generated storage keys, not user-provided filenames, as filesystem paths.
- Enforce upload limits and safe parsing timeouts.
- Keep append-only audit events for review actions and processing runs.
- Do not send sample documents to third-party LLMs or external APIs.
- No training on NHAI documents.
- Secrets only through environment variables; commit `.env.example`, never `.env`.
- Do not expose raw file paths or stack traces to browser users.

Deployment commitments such as encryption at rest, private-cloud/on-premises operation, configurable retention/deletion and enterprise identity integration are documented as production requirements; do not claim they are fully implemented by the hackathon prototype unless they are.

## 8. Configuration
Use environment variables for:
- `APP_ENV`
- `DATABASE_URL` (SQLite default)
- `UPLOAD_DIR`
- `MAX_UPLOAD_MB`
- `CORS_ORIGINS`
- `SESSION_SECRET`
- `LOG_LEVEL`
- `LLM_ENABLED=false` (default)
- `LLM_PROVIDER` (only if explicitly enabled)

## 9. Build/deployment
- Local development: frontend and backend run separately; SQLite persists in a mounted local volume.
- Demo: Docker Compose may start the frontend and backend with persistent storage.
- Production direction: PostgreSQL, private cloud/on-premises, approved identity provider, encryption and configurable retention.
- Never publish the official sample package or derived extracts in a public image/repository.

## 10. Architecture decisions
- **No microservices:** a modular monolith is easier to build and debug under hackathon time constraints.
- **No graph database:** NetworkX is sufficient for the sample-scale impact graph.
- **SQLite first:** simple prototype persistence; PostgreSQL is the deployment target.
- **LLM optional:** deterministic checks remain reproducible and auditable.
- **Text-layer PDFs first:** OCR is fallback, not the default path.
