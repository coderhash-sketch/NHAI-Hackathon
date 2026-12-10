# MargDrishti — Data Model & API Schema
**Purpose:** stable contracts for frontend, backend, parsers, validators and review actions.  
**Database:** SQLite prototype via SQLAlchemy; PostgreSQL-compatible design target.

## 1. Conventions
- JSON uses `snake_case`.
- IDs are UUID strings.
- Timestamps are ISO-8601 UTC.
- Chainages are stored as integer metres and original display strings.
- Numeric quantities use decimal-safe storage (`NUMERIC`/Python `Decimal`), not binary floating point for financial arithmetic.
- Every extracted fact retains raw text and source location.
- All source document access is project-scoped.
- Do not expose local filesystem paths in API responses.

## 2. Relational entities

### Project
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| name | string | e.g. NH-753B DPR Review |
| project_code | string | highway/project identifier |
| highway_name | string nullable | |
| start_chainage_m | integer nullable | |
| end_chainage_m | integer nullable | |
| status | enum | created, ingesting, processing, ready, failed |
| created_at, updated_at | datetime | |

### User
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| email | string unique | local prototype identity |
| display_name | string | |
| password_hash | string | never return to client |
| role | enum | admin, analyst, reviewer |
| is_active | boolean | |

### ProjectMember
`project_id`, `user_id`, `membership_role`, `created_at`; unique(project_id,user_id). Enforces project-level access.

### Document
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| project_id | UUID | FK |
| filename | string | original display name |
| storage_key | string | generated opaque key |
| document_type | enum/string | report, schedule_a/b/c/d, tcs_schedule, tcs_drawing, workbook, presentation, unknown |
| version_tag | string nullable | |
| sha256 | string | duplicate detection |
| mime_type | string | |
| page_count | integer nullable | PDFs |
| sheet_count | integer nullable | workbooks |
| has_text_layer | boolean nullable | PDFs |
| parse_status | enum | queued, parsing, parsed, partial, failed |
| created_at | datetime | |

### SourceLocation
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| document_id | UUID | FK |
| page_number | integer nullable | 1-based |
| sheet_name | string nullable | workbook |
| cell_address | string nullable | e.g. `G42` |
| bbox_x0/y0/x1/y1 | decimal nullable | PDF page coordinate system |
| locator_text | string nullable | table/paragraph/row reference |
| created_at | datetime | |

At least one locator family must be populated: page (optionally bbox), or sheet + cell. Keep coordinate system and page dimensions consistent for PDF.js overlay conversion.

### Fact
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| project_id | UUID | FK |
| document_id | UUID | FK |
| source_location_id | UUID | FK |
| entity_id | UUID nullable | FK after resolution |
| parameter | string | e.g. from_chainage, stated_length, tcs_number, width |
| raw_text | text | exact extracted text |
| value_text | string nullable | typed display value |
| value_decimal | decimal nullable | numeric value |
| value_integer | integer nullable | chainage or count |
| unit | string nullable | canonical unit |
| extraction_method | string | pdf_text, workbook_cell, drawing_text, llm_fallback |
| confidence | decimal | 0..1 |
| normalisation_metadata | JSON | raw/canonical conversion details |
| created_at | datetime | |

### ProjectEntity
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| project_id | UUID | FK |
| kind | enum/string | section, structure, service_road, slip_road, bridge, culvert, underpass, retaining_wall, junction, toll_plaza, boq_item |
| identifier | string nullable | canonical code |
| start_chainage_m | integer nullable | |
| end_chainage_m | integer nullable | |
| display_start_chainage | string nullable | |
| display_end_chainage | string nullable | |
| match_confidence | decimal nullable | |
| resolution_status | enum | resolved, ambiguous, unresolved |
| created_at | datetime | |

### EntityLink
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| project_id | UUID | FK |
| source_entity_id | UUID | FK |
| target_entity_id | UUID | FK |
| relation | enum | same_as, depends_on, measured_by, represented_in |
| match_confidence | decimal | 0..1 |
| rationale | JSON | matched fields/evidence |
| created_at | datetime | |

### Rule
| Field | Type | Notes |
|---|---|---|
| id | string | stable rule ID, e.g. R-B01 |
| version | integer | |
| title | string | |
| description | text | |
| applies_to | JSON | entity kinds |
| inputs | JSON | selectors |
| tolerance | JSON nullable | |
| clause_reference | string nullable | only grounded references |
| default_severity | enum | critical, major, minor, advisory |
| approval_status | enum | draft, approved, deprecated |
| pack_version | string | |
| content_hash | string | |

### ProcessingRun
`id`, `project_id`, `status` (queued/running/completed/partial/failed), `rule_pack_version`, `rule_pack_hash`, `started_at`, `completed_at`, `summary_json`, `error_summary`.

### Finding
| Field | Type | Notes |
|---|---|---|
| id | UUID | PK |
| project_id | UUID | FK |
| run_id | UUID | FK |
| rule_id | string | FK/logical ref |
| rule_version | integer | |
| title | string | |
| description | text | neutral wording |
| outcome | enum | potential_discrepancy only for this table |
| severity | enum | critical, major, minor, advisory |
| chainage_start_m/end_m | integer nullable | |
| compared_values | JSON | source A/B values and units |
| evidence_location_ids | JSON | ordered source locators |
| cost_low | decimal nullable | indicative only |
| cost_high | decimal nullable | indicative only |
| cost_method | text nullable | assumptions/calculation |
| cascade_entity_ids | JSON | linked affected entities |
| suggested_action | text | verify/reconcile |
| status | enum | pending_review, accepted, rejected, needs_correction, commented |
| created_at, updated_at | datetime | |

### RuleResult
Stores every rule outcome, including consistent, not_applicable, insufficient_evidence and manual_verification_required. Fields: `id`, `run_id`, `rule_id`, `outcome`, `details_json`, `evidence_location_ids`, `created_at`. This prevents non-findings from disappearing.

### Review
`id`, `finding_id`, `reviewer_user_id`, `decision` (accept/reject/edit/comment), `comment`, `edited_fields_json`, `created_at`. Append-only; never update or delete past review rows.

### AuditEvent
`id`, `project_id`, `actor_user_id`, `event_type`, `object_type`, `object_id`, `payload_json`, `created_at`. Append-only.

## 3. Relationships
- Project 1—N Documents, Users via ProjectMember, ProjectEntities, ProcessingRuns, Facts, Findings and AuditEvents.
- Document 1—N SourceLocations and Facts.
- SourceLocation 1—N Facts.
- ProjectEntity 1—N Facts; entities connect through EntityLinks.
- ProcessingRun 1—N RuleResults and Findings.
- Finding 1—N Reviews.
- User 1—N Reviews and AuditEvents.

## 4. API contract
Base path: `/api/v1`

### Health
`GET /health` → `{ "status": "ok", "version": "1.0.0" }`

### Projects
`GET /projects` → list projects accessible to current user.  
`POST /projects`
```json
{
  "name": "NH-753B DPR Review",
  "project_code": "NH-753B",
  "start_chainage_m": 116670,
  "end_chainage_m": 172900
}
```
`GET /projects/{project_id}` → project metadata and latest run summary.

### Documents
`POST /projects/{project_id}/documents` multipart upload → document metadata.  
`GET /projects/{project_id}/documents` → inventory.  
`GET /documents/{document_id}/source?page=1` → authorized source page/PDF stream.  
`GET /documents/{document_id}/locations/{location_id}` → locator metadata.

### Processing
`POST /projects/{project_id}/runs`
```json
{ "rule_pack": "nh753b", "rule_pack_version": "1.0.0" }
```
Response:
```json
{
  "run_id": "uuid",
  "status": "queued",
  "stages": ["inventory", "parse", "normalise", "resolve", "validate", "rank"]
}
```
`GET /runs/{run_id}` → status, stage progress, counts, errors and rule-pack hash.

### Findings
`GET /projects/{project_id}/findings?severity=major&status=pending_review&rule_id=R-B02&chainage_from=140000&chainage_to=150000&sort=severity`
`GET /findings/{finding_id}` → finding, compared values, evidence locations, cascade and review history.

Example finding response:
```json
{
  "id": "uuid",
  "rule_id": "R-B02",
  "title": "Slip-road chainage and TCS reference differ",
  "description": "The extracted records differ between Schedule B and the TCS Schedule; officer verification is required.",
  "outcome": "potential_discrepancy",
  "severity": "major",
  "compared_values": {
    "source_a": {"from_chainage_m": 148250, "to_chainage_m": 149560, "stated_length_m": 1060, "tcs_number": "TCS-13"},
    "source_b": {"from_chainage_m": 148500, "to_chainage_m": 149560, "length_m": 1060, "tcs_number": "TCS-13A"}
  },
  "evidence_locations": [],
  "cost_at_risk": null,
  "cascade": [],
  "status": "pending_review"
}
```
The example is a schema illustration based on a candidate observation in the proposal, not a confirmed engineering error.

### Reviews
`POST /findings/{finding_id}/reviews`
```json
{
  "decision": "comment",
  "comment": "Please verify the applicable chainage definition against the approved drawing."
}
```
Response returns the new review event and current derived status. Every decision also creates an AuditEvent.

### Exports
`POST /projects/{project_id}/exports`
```json
{
  "run_id": "uuid",
  "format": "pdf",
  "include_needs_human": true
}
```
`GET /exports/{export_id}` → authorized download metadata/stream.

## 5. Permission matrix
| Action | Admin | Analyst | Reviewer |
|---|---:|---:|---:|
| View assigned project | Yes | Yes | Yes |
| Upload documents | Yes | Yes | Optional/read-only by default |
| Start processing | Yes | Yes | No |
| View evidence/findings | Yes | Yes | Yes |
| Accept/reject/comment | Yes | No | Yes |
| Manage users/project membership | Yes | No | No |
| Export report | Yes | Yes | Yes |
| View audit log | Yes | Own project | Own project |

All API handlers must enforce permissions server-side. Hiding a button in the UI is not authorization.

## 6. Validation and error responses
Use consistent error shape:
```json
{
  "error": {
    "code": "DOCUMENT_PARSE_FAILED",
    "message": "The document could not be parsed.",
    "request_id": "uuid",
    "details": []
  }
}
```
Use HTTP 400 for invalid input, 401 unauthenticated, 403 unauthorized, 404 inaccessible/not found, 409 conflicting state, 413 upload too large, 422 schema/semantic validation error, 500 unexpected server error.

## 7. Data integrity rules
- Foreign keys enabled.
- Unique document hash per project where appropriate.
- Rule ID + version immutable after approval; publish a new version instead.
- Review and audit records are append-only.
- Cost fields are nullable; never substitute zero when cost mapping is unavailable.
- Store exact raw text alongside normalized value.
- Never merge entities without recorded match rationale/confidence.
- Never expose sample documents through public static paths.
