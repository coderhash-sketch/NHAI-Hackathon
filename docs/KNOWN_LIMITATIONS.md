# MargDrishti MVP — Known Limitations & Scope Boundaries

1. **Decision Support Only:** Findings represent potential discrepancies requiring reviewing officer verification, not automated engineering certification or approval.
2. **Text-Layer PDFs First:** Native text-layer PDFs with structured tables are supported; scanned image-only PDFs are flagged (`has_text_layer: false`) for manual verification rather than silently OCR-guessed.
3. **Drawing Interpretation:** Embedded text (titles, TCS tags, notes) is extracted from drawing PDFs; geometric/CAD interpretation of cross-section geometry is explicitly out of scope.
4. **Presentation Files (PPTX):** Inventoried with SHA-256 hash and classified, then flagged `partial` / `manual_verification_required`.
5. **Width Plausibility (`R-B04`):** Evaluated only when explicit section-type width specifications are extracted from the supplied package; otherwise returns `manual_verification_required`.
6. **Indicative Cost-at-Risk:** Computed strictly when a defensible workbook quantity/rate mapping exists; otherwise omitted (`null`) and ranked by severity alone.
7. **Evaluation Scope:** Precision, recall, and extraction metrics apply strictly to synthetic NH-753B-structured fixtures and blind error-injection runs until labelled field audits are executed.
