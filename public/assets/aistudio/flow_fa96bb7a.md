# MargDrishti — User Flow & UI/UX Brief
**Experience:** professional engineering review workbench for NHAI DPR assurance  
**Primary user:** reviewing officer  
**Visual tone:** precise, calm, evidence-first, operational—not a generic AI chatbot.

## 1. UX principles
- Evidence before explanation: source pages and exact values must be easy to inspect.
- Neutral language: say “disagreement detected” or “potential discrepancy”, never assert which source is wrong.
- Severity is visible but does not replace evidence.
- Distinguish machine-generated observations from officer-verified decisions.
- Keep uncertainty visible. Missing or low-confidence evidence must not look like a successful pass.
- Dense technical information should remain scannable with clear hierarchy and compact tables.

## 2. Visual direction
- **Primary:** deep navy / slate for navigation and structure.
- **Accent:** restrained teal or blue for selected states and actions.
- **Severity:** Critical—red; Major—orange; Minor—amber; Advisory—neutral blue/grey. Do not rely on color alone; always show text labels/icons.
- **Canvas:** warm off-white or very light grey; cards white; borders subtle.
- **Typography:** Inter or system sans-serif for UI; tabular numerals for chainages, quantities and currency; monospace only for IDs/raw values.
- **Layout:** desktop-first, 1440px review workstation; responsive down to tablet. Evidence viewer should prioritize side-by-side source inspection.
- Avoid flashy gradients, decorative AI animations, oversized hero sections and chat-first layouts.

## 3. Information architecture
Primary navigation:
- Projects
- Worklist
- Needs human attention
- Reports
- Rules & coverage (read-only in MVP except rule-pack version display)
- Audit log (reviewer/admin access)

Project header should show project name, highway/project identifier, chainage span, package version and latest run status.

## 4. Core user journeys

### Journey A — Start a DPR review
1. User signs in / enters demo workspace.
2. Opens project list or creates a project.
3. Uploads DPR package (PDF/XLSX/PPTX as supported).
4. Sees inventory: filename, detected type, hash suffix, page/sheet count, text-layer status and parse readiness.
5. Starts processing.
6. Sees pipeline progress: Inventory → Parse → Normalise → Resolve → Validate → Rank.
7. Arrives at project overview with run summary and links to worklist.

### Journey B — Triage findings
1. Open Worklist.
2. Sort by severity, then indicative cost-at-risk (where available).
3. Filter by rule, document, chainage range and review status.
4. Select a finding.
5. Inspect the evidence viewer and impact cascade.
6. Accept, reject, edit/flag for correction or comment.
7. Confirm action; show audit event and updated status.

### Journey C — Inspect uncertain extraction
1. Open “Needs human attention”.
2. Select an item marked insufficient evidence or manual verification required.
3. Inspect source region and extraction confidence.
4. Add a reviewer note or mark as manually verified.
5. Keep it out of the confirmed discrepancy worklist unless a deterministic rule establishes a potential discrepancy.

### Journey D — Export appraisal report
1. Open Reports.
2. Choose processing run and report scope.
3. Preview counts by severity/status, findings and evaluation metrics.
4. Export PDF, CSV or JSON.
5. Clearly label machine-generated findings and officer-verified decisions.

## 5. Screen specifications

### Screen 1: Project overview
Components:
- Project metadata and chainage span.
- Latest processing run and timestamp.
- KPI tiles: documents inventoried, facts extracted, potential discrepancies, needs-human count.
- Pipeline stage status.
- Severity distribution.
- Chainage strip/overview of finding clusters.
- Primary actions: Upload package, Run validation, Open worklist.

States:
- Empty: explain that no DPR package has been uploaded; show upload action.
- Loading: skeleton cards and pipeline status.
- Error: show failed stage and safe error summary; allow retry without duplicating existing run.
- Success: show run ID and counts, not a generic “AI complete” message.

### Screen 2: Upload & inventory
Components:
- Drag/drop and file picker.
- Allowed formats and size limit.
- Inventory table with detected type and parse status.
- Duplicate/hash warning.
- Start processing action.

States:
- Empty upload.
- Uploading with per-file progress.
- Unsupported/corrupt file error.
- Duplicate file warning.
- Partial package warning when expected document classes are missing.

### Screen 3: Worklist
Components:
- Finding count and filter bar.
- Sort controls: severity, cost-at-risk, chainage.
- Finding table columns: ID, title, severity, chainage/entity, rule, source pair, indicative exposure, status.
- Chainage distribution strip.
- “Needs human attention” link.

States:
- No findings: say no potential discrepancies were produced for this run; do not claim the DPR is fully compliant.
- Filter empty: clear filters.
- Loading/error with retry.
- Partial run: show run limitations.

### Screen 4: Finding evidence viewer
Desktop layout:
- Left: finding summary, severity, rule and outcome.
- Center: source document A page with highlight.
- Right: source document B page with highlight.
- Lower/side panel: compared values, calculation, clause/source, cost-at-risk methodology, impact cascade and review history.

Actions:
- Accept
- Reject
- Edit/flag for correction
- Add comment

The UI must preserve page numbers, sheet names/cell addresses and bounding-box highlights. If the highlight is unavailable, show the exact textual locator and label the evidence as not visually anchored.

States:
- Source page loading.
- Source missing/unavailable.
- Highlight not found.
- Low extraction confidence.
- Ambiguous match.
- Decision saved / save failed.

### Screen 5: Needs human attention
List items with outcome reason, confidence, source location and why automation abstained. Provide manual verification note/action. Do not present these as confirmed discrepancies.

### Screen 6: Reports & evaluation
- Summary counts by severity and status.
- Findings table with source locators.
- Precision/recall per rule on injected test set.
- Extraction value/unit/location accuracy.
- Evidence accuracy and runtime.
- Known limitations and failure cases.
- Export PDF/CSV/JSON.

Never display placeholder or fabricated evaluation metrics as real results. Label unrun metrics “Not yet measured”.

### Screen 7: Audit log
Chronological, append-only list of reviewer actions and processing events with actor, timestamp, finding/run ID, action and comment.

## 6. Content and interaction rules
- Use “Potential discrepancy”, “Candidate observation”, “Needs human verification”.
- Avoid “AI detected fraud”, “wrong design”, “non-compliant” unless a verified rule and authorized reviewer establish that exact status.
- Cost label must say “Indicative cost-at-risk”, with method/assumptions accessible.
- Keep source A and source B labels consistent throughout.
- Use exact chainage notation and tabular numerals.
- Confirm consequential review actions; provide undo only as a new audit event, never by deleting history.
- All controls need loading, disabled and error states.

## 7. Demo narrative
1. Upload/open NH-753B.
2. Show 126-row TCS schedule continuity and 56,230 m coverage check.
3. Show service-road matches.
4. Open a candidate slip-road discrepancy and compare Schedule B with TCS Schedule.
5. Show a workbook arithmetic/duplicate check if the parser supports it.
6. Show severity, cost-at-risk (only if mapped) and impact cascade.
7. Accept/reject/comment and show audit log.
8. Show blind error-injection evaluation and honest metrics.
9. End with on-premises/private-cloud adoption path and explicit MVP limitations.
