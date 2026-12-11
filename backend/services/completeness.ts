import type { DatabaseSync } from 'node:sqlite';
import type { DocumentType } from '../ingestion/classify.ts';

export interface CompletenessSlot {
  document_type: DocumentType;
  label: string;
  requirement_level: 'core' | 'recommended' | 'optional';
  status: 'present' | 'missing' | 'partial' | 'duplicate';
  document_count: number;
  documents: Array<{
    id: string;
    filename: string;
    parse_status: string;
    version_tag: string | null;
    classification_confidence: number | null;
  }>;
  note: string;
}

export interface ProjectCompletenessReport {
  project_id: string;
  readiness_pct: number;
  core_present_count: number;
  core_total_count: number;
  total_documents: number;
  unclassified_documents: Array<{
    id: string;
    filename: string;
    document_type: string;
    classification_confidence: number | null;
  }>;
  slots: CompletenessSlot[];
  disclaimer: string;
}

export const DEFAULT_DPR_COMPLETENESS_CHECKLIST: Array<{
  document_type: DocumentType;
  label: string;
  requirement_level: 'core' | 'recommended' | 'optional';
  note: string;
}> = [
  {
    document_type: 'report',
    label: 'Main DPR Report',
    requirement_level: 'core',
    note: 'Executive corridor overview, design standards, and project cost summary.',
  },
  {
    document_type: 'tcs_schedule',
    label: 'TCS Schedule',
    requirement_level: 'core',
    note: 'Chainage-wise Typical Cross Section allocation table (required for R-A & R-B).',
  },
  {
    document_type: 'schedule_b',
    label: 'Schedule B (Scope of Work)',
    requirement_level: 'core',
    note: 'Contractual scope, service/slip roads, structures, and section lengths.',
  },
  {
    document_type: 'workbook',
    label: 'Cost Estimate / BOQ Workbook (.xlsx)',
    requirement_level: 'core',
    note: 'Abstract, Measurement, and Recap sheets (required for R-C & Cost-at-Risk).',
  },
  {
    document_type: 'tcs_drawing',
    label: 'TCS Cross-Section Drawings',
    requirement_level: 'recommended',
    note: 'Carriageway & service road cross-sectional width annotations.',
  },
  {
    document_type: 'schedule_a',
    label: 'Schedule A (Site of Project)',
    requirement_level: 'recommended',
    note: 'Existing chainage limits, ROW, and land details.',
  },
  {
    document_type: 'schedule_c',
    label: 'Schedule C (Project Facilities)',
    requirement_level: 'recommended',
    note: 'Toll plazas, rest areas, truck lay-byes, and highway lighting.',
  },
  {
    document_type: 'schedule_d',
    label: 'Schedule D (Specifications & Standards)',
    requirement_level: 'recommended',
    note: 'Applicable IRC/MoRTH standards and project-specific deviations.',
  },
  {
    document_type: 'traffic_survey',
    label: 'Traffic Survey Report',
    requirement_level: 'recommended',
    note: 'AADT, PCU, axle load, and traffic growth projections.',
  },
  {
    document_type: 'pavement_design',
    label: 'Pavement Design Report',
    requirement_level: 'recommended',
    note: 'Subgrade CBR, design traffic MSA, and IRC:37/IRC:58 crust design.',
  },
  {
    document_type: 'presentation',
    label: 'PATSC / Technical Presentation',
    requirement_level: 'optional',
    note: 'Inventoried for slide count and metadata only; not CAD/layout validated.',
  },
  {
    document_type: 'supporting_technical',
    label: 'Supporting Technical Reports / Annexures',
    requirement_level: 'optional',
    note: 'Geotech, hydrology, road safety audit, strip plans, or annexures.',
  },
];

export function evaluateProjectCompleteness(
  db: DatabaseSync,
  projectId: string
): ProjectCompletenessReport {
  const docs = db
    .prepare(`
      SELECT id, filename, document_type, parse_status, version_tag,
             classification_confidence, manual_classification_required
      FROM documents
      WHERE project_id = ?
      ORDER BY created_at DESC
    `)
    .all(projectId) as Array<{
    id: string;
    filename: string;
    document_type: string;
    parse_status: string;
    version_tag: string | null;
    classification_confidence: string | null;
    manual_classification_required: number;
  }>;

  const byType = new Map<string, typeof docs>();
  for (const d of docs) {
    const arr = byType.get(d.document_type) || [];
    arr.push(d);
    byType.set(d.document_type, arr);
  }

  const slots: CompletenessSlot[] = DEFAULT_DPR_COMPLETENESS_CHECKLIST.map((item) => {
    const matched = byType.get(item.document_type) || [];
    let status: CompletenessSlot['status'] = 'missing';
    if (matched.length > 1) {
      status = 'duplicate';
    } else if (matched.length === 1) {
      const only = matched[0];
      status =
        only.parse_status === 'partial' || only.parse_status === 'failed' || only.parse_status === 'requires_manual_review'
          ? 'partial'
          : 'present';
    }

    return {
      document_type: item.document_type,
      label: item.label,
      requirement_level: item.requirement_level,
      status,
      document_count: matched.length,
      documents: matched.map((m) => ({
        id: m.id,
        filename: m.filename,
        parse_status: m.parse_status,
        version_tag: m.version_tag,
        classification_confidence: m.classification_confidence ? Number(m.classification_confidence) : null,
      })),
      note: item.note,
    };
  });

  const coreSlots = slots.filter((s) => s.requirement_level === 'core');
  const corePresentCount = coreSlots.filter((s) => s.status !== 'missing').length;
  const recommendedSlots = slots.filter((s) => s.requirement_level === 'recommended');
  const recPresentCount = recommendedSlots.filter((s) => s.status !== 'missing').length;

  const totalWeight = coreSlots.length * 2 + recommendedSlots.length;
  const achievedWeight = corePresentCount * 2 + recPresentCount;
  const readinessPct = totalWeight > 0 ? Math.round((achievedWeight / totalWeight) * 100) : 0;

  const unclassifiedDocuments = docs
    .filter((d) => d.document_type === 'unknown' || d.manual_classification_required === 1)
    .map((d) => ({
      id: d.id,
      filename: d.filename,
      document_type: d.document_type,
      classification_confidence: d.classification_confidence ? Number(d.classification_confidence) : null,
    }));

  return {
    project_id: projectId,
    readiness_pct: readinessPct,
    core_present_count: corePresentCount,
    core_total_count: coreSlots.length,
    total_documents: docs.length,
    unclassified_documents: unclassifiedDocuments,
    slots,
    disclaimer:
      'Package readiness indicator reflects uploaded document presence only and does not certify statutory or IRC/MoRTH compliance.',
  };
}
