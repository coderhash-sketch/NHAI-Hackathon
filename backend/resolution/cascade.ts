import type { DatabaseSync } from 'node:sqlite';
import { EntityGraph } from './graph.ts';

export interface CascadeItem {
  entity_id: string;
  kind: string;
  identifier: string | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  document_filename: string | null;
  document_type: string | null;
  relation: string;
  depth: number;
  match_confidence: number;
}

export function buildProjectGraph(db: DatabaseSync, projectId: string): EntityGraph {
  const graph = new EntityGraph();
  const links = db
    .prepare(`
      SELECT id, source_entity_id, target_entity_id, relation, match_confidence, rationale
      FROM entity_links
      WHERE project_id = ?
    `)
    .all(projectId) as Array<{
    id: string;
    source_entity_id: string;
    target_entity_id: string;
    relation: 'same_as' | 'depends_on' | 'measured_by' | 'represented_in';
    match_confidence: string;
    rationale: string;
  }>;

  for (const l of links) {
    const rationale = JSON.parse(l.rationale || '{}') as Record<string, unknown>;
    if (rationale.status === 'ambiguous_candidate') continue; // Do not propagate cascade over unconfirmed ambiguous ties
    graph.addEdge({
      id: l.id,
      source: l.source_entity_id,
      target: l.target_entity_id,
      relation: l.relation,
      confidence: Number(l.match_confidence),
      rationale,
    });
  }

  return graph;
}

export function getCascadeDetailsForEntities(
  db: DatabaseSync,
  graph: EntityGraph,
  seedEntityIds: string[]
): { cascadeEntityIds: string[]; cascadeItems: CascadeItem[] } {
  if (seedEntityIds.length === 0) {
    return { cascadeEntityIds: [], cascadeItems: [] };
  }

  const traversed = graph.traverseCascade(seedEntityIds, 2);
  if (traversed.length === 0) {
    return { cascadeEntityIds: [], cascadeItems: [] };
  }

  const stmt = db.prepare(`
    SELECT pe.id, pe.kind, pe.identifier, pe.display_start_chainage, pe.display_end_chainage,
           (SELECT d.filename FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS doc_filename,
           (SELECT d.document_type FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS doc_type
    FROM project_entities pe
    WHERE pe.id = ?
  `);

  const cascadeItems: CascadeItem[] = [];
  for (const t of traversed) {
    const row = stmt.get(t.entity_id) as
      | {
          id: string;
          kind: string;
          identifier: string | null;
          display_start_chainage: string | null;
          display_end_chainage: string | null;
          doc_filename: string | null;
          doc_type: string | null;
        }
      | undefined;
    if (!row) continue;
    cascadeItems.push({
      entity_id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      display_start_chainage: row.display_start_chainage,
      display_end_chainage: row.display_end_chainage,
      document_filename: row.doc_filename,
      document_type: row.doc_type,
      relation: t.via_relation,
      depth: t.depth,
      match_confidence: t.match_confidence,
    });
  }

  return {
    cascadeEntityIds: cascadeItems.map((c) => c.entity_id),
    cascadeItems,
  };
}
