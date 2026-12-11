import type { DatabaseSync } from 'node:sqlite';

export interface VersionComparisonResult {
  project_id: string;
  baseline_version: string;
  target_version: string;
  available_versions: string[];
  document_changes: {
    added: Array<{ filename: string; document_type: string; sha256_suffix: string }>;
    removed: Array<{ filename: string; document_type: string; sha256_suffix: string }>;
    modified: Array<{ filename: string; document_type: string; baseline_sha: string; target_sha: string }>;
    unchanged_count: number;
  };
  chainage_and_tcs_changes: Array<{
    key: string;
    kind: string;
    baseline_value: string | null;
    target_value: string | null;
    change_type: 'added' | 'removed' | 'modified';
  }>;
  boq_changes: Array<{
    item_code: string;
    parameter: string;
    baseline_value: string | null;
    target_value: string | null;
    delta: string | null;
    change_type: 'added' | 'removed' | 'modified';
  }>;
  notice: string;
}

interface DocSnapshot {
  id: string;
  filename: string;
  document_type: string;
  version_tag: string | null;
  sha256: string;
}

function getFactsForDocIds(db: DatabaseSync, docIds: string[]) {
  if (docIds.length === 0) return [];
  const placeholders = docIds.map(() => '?').join(', ');
  return db
    .prepare(`
      SELECT f.document_id, f.parameter, f.value_text, f.value_decimal, f.unit, f.normalisation_metadata
      FROM facts f
      WHERE f.document_id IN (${placeholders})
    `)
    .all(...docIds) as Array<{
    document_id: string;
    parameter: string;
    value_text: string | null;
    value_decimal: string | null;
    unit: string | null;
    normalisation_metadata: string;
  }>;
}

export function compareProjectVersions(
  db: DatabaseSync,
  params: {
    projectId: string;
    baselineVersion?: string | null;
    targetVersion?: string | null;
  }
): VersionComparisonResult {
  const docs = db
    .prepare(`
      SELECT id, filename, document_type, COALESCE(version_tag, 'untagged') AS version_tag, sha256
      FROM documents
      WHERE project_id = ?
      ORDER BY created_at ASC
    `)
    .all(params.projectId) as unknown as DocSnapshot[];

  const versionList = Array.from(new Set(docs.map((d) => d.version_tag || 'untagged')));

  const baselineVersion =
    params.baselineVersion && versionList.includes(params.baselineVersion)
      ? params.baselineVersion
      : versionList[0] || 'untagged';

  const targetVersion =
    params.targetVersion && versionList.includes(params.targetVersion)
      ? params.targetVersion
      : versionList[versionList.length - 1] || baselineVersion;

  const baseDocs = docs.filter((d) => (d.version_tag || 'untagged') === baselineVersion);
  const targetDocs = docs.filter((d) => (d.version_tag || 'untagged') === targetVersion);

  const baseByName = new Map(baseDocs.map((d) => [d.filename, d]));
  const targetByName = new Map(targetDocs.map((d) => [d.filename, d]));

  const added: VersionComparisonResult['document_changes']['added'] = [];
  const removed: VersionComparisonResult['document_changes']['removed'] = [];
  const modified: VersionComparisonResult['document_changes']['modified'] = [];
  let unchangedCount = 0;

  for (const td of targetDocs) {
    const bd = baseByName.get(td.filename);
    if (!bd) {
      added.push({
        filename: td.filename,
        document_type: td.document_type,
        sha256_suffix: td.sha256.slice(-12),
      });
    } else if (bd.sha256 !== td.sha256) {
      modified.push({
        filename: td.filename,
        document_type: td.document_type,
        baseline_sha: bd.sha256.slice(-12),
        target_sha: td.sha256.slice(-12),
      });
    } else {
      unchangedCount += 1;
    }
  }

  for (const bd of baseDocs) {
    if (!targetByName.has(bd.filename)) {
      removed.push({
        filename: bd.filename,
        document_type: bd.document_type,
        sha256_suffix: bd.sha256.slice(-12),
      });
    }
  }

  // Compare extracted facts grouped by row/item keys between the two version snapshots
  const baseFacts = getFactsForDocIds(
    db,
    baseDocs.map((d) => d.id)
  );
  const targetFacts = getFactsForDocIds(
    db,
    targetDocs.map((d) => d.id)
  );

  const extractSectionMap = (facts: typeof baseFacts) => {
    const byLoc = new Map<string, Record<string, string>>();
    for (const f of facts) {
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(f.normalisation_metadata || '{}');
      } catch {
        meta = {};
      }
      if (meta.row_seq === undefined || !meta.document_type) continue;
      const key = `${String(meta.document_type)}:${String(meta.section_kind || 'section')}:${String(meta.row_seq)}`;
      const entry = byLoc.get(key) || { kind: String(meta.section_kind || 'section') };
      if (f.parameter === 'from_chainage') entry.from = f.value_text || f.value_decimal || '';
      if (f.parameter === 'to_chainage') entry.to = f.value_text || f.value_decimal || '';
      if (f.parameter === 'stated_length') entry.length = f.value_decimal || f.value_text || '';
      if (f.parameter === 'tcs_number') entry.tcs = f.value_text || '';
      byLoc.set(key, entry);
    }
    return byLoc;
  };

  const baseSec = extractSectionMap(baseFacts);
  const targetSec = extractSectionMap(targetFacts);
  const chainageAndTcsChanges: VersionComparisonResult['chainage_and_tcs_changes'] = [];

  const allSecKeys = new Set([...baseSec.keys(), ...targetSec.keys()]);
  for (const key of allSecKeys) {
    const b = baseSec.get(key);
    const t = targetSec.get(key);
    const fmt = (s?: Record<string, string>) =>
      s ? `${s.from || '?'}–${s.to || '?'} (${s.length || '?'} m, ${s.tcs || 'no TCS'})` : null;
    if (!b && t) {
      chainageAndTcsChanges.push({
        key,
        kind: t.kind || 'section',
        baseline_value: null,
        target_value: fmt(t),
        change_type: 'added',
      });
    } else if (b && !t) {
      chainageAndTcsChanges.push({
        key,
        kind: b.kind || 'section',
        baseline_value: fmt(b),
        target_value: null,
        change_type: 'removed',
      });
    } else if (b && t && fmt(b) !== fmt(t)) {
      chainageAndTcsChanges.push({
        key,
        kind: t.kind || 'section',
        baseline_value: fmt(b),
        target_value: fmt(t),
        change_type: 'modified',
      });
    }
  }

  const extractBoqMap = (facts: typeof baseFacts) => {
    const map = new Map<string, string>();
    for (const f of facts) {
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(f.normalisation_metadata || '{}');
      } catch {
        meta = {};
      }
      const code = meta.item_code ? String(meta.item_code) : null;
      if (!code) continue;
      if (
        f.parameter === 'boq_quantity' ||
        f.parameter === 'abstract_qty' ||
        f.parameter === 'boq_rate' ||
        f.parameter === 'boq_amount' ||
        f.parameter === 'abstract_amount'
      ) {
        map.set(`${code}::${f.parameter}`, f.value_decimal || f.value_text || '');
      }
    }
    return map;
  };

  const baseBoq = extractBoqMap(baseFacts);
  const targetBoq = extractBoqMap(targetFacts);
  const boqChanges: VersionComparisonResult['boq_changes'] = [];

  for (const key of new Set([...baseBoq.keys(), ...targetBoq.keys()])) {
    const [itemCode, parameter] = key.split('::');
    const bVal = baseBoq.get(key) ?? null;
    const tVal = targetBoq.get(key) ?? null;
    if (bVal === null && tVal !== null) {
      boqChanges.push({
        item_code: itemCode,
        parameter,
        baseline_value: null,
        target_value: tVal,
        delta: null,
        change_type: 'added',
      });
    } else if (bVal !== null && tVal === null) {
      boqChanges.push({
        item_code: itemCode,
        parameter,
        baseline_value: bVal,
        target_value: null,
        delta: null,
        change_type: 'removed',
      });
    } else if (bVal !== null && tVal !== null && bVal !== tVal) {
      const bNum = Number(bVal);
      const tNum = Number(tVal);
      const delta = Number.isFinite(bNum) && Number.isFinite(tNum) ? String(Number((tNum - bNum).toFixed(3))) : null;
      boqChanges.push({
        item_code: itemCode,
        parameter,
        baseline_value: bVal,
        target_value: tVal,
        delta,
        change_type: 'modified',
      });
    }
  }

  return {
    project_id: params.projectId,
    baseline_version: baselineVersion,
    target_version: targetVersion,
    available_versions: versionList,
    document_changes: {
      added,
      removed,
      modified,
      unchanged_count: unchangedCount,
    },
    chainage_and_tcs_changes: chainageAndTcsChanges.slice(0, 100),
    boq_changes: boqChanges.slice(0, 100),
    notice:
      baselineVersion === targetVersion
        ? 'Upload a second version tag (e.g. v2) to compare revisions across DPR submissions. Cross-version deltas are kept separate from deterministic rule findings.'
        : 'Cross-version delta comparison across selected document revisions (kept separate from single-run validation findings).',
  };
}
