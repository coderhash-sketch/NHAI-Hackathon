import type { DatabaseSync } from 'node:sqlite';
import { EntityGraph, type GraphRelation } from './graph.ts';

export interface CascadeItem {
  entity_id: string;
  kind: string;
  identifier: string | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  document_id: string | null;
  document_filename: string | null;
  document_type: string | null;
  source_location_id: string | null;
  relation: string;
  depth: number;
  dependency_tier: 'direct' | 'indirect';
  match_confidence: number;
}

export interface CascadeGraphNode {
  id: string;
  kind: string;
  identifier: string | null;
  label: string;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  document_id: string | null;
  document_filename: string | null;
  document_type: string | null;
  source_location_id: string | null;
  tier: 'source' | 'direct' | 'indirect';
  depth: number;
}

export interface CascadeGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  confidence: number;
}

export interface CascadeGraphPayload {
  nodes: CascadeGraphNode[];
  edges: CascadeGraphEdge[];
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
    relation: GraphRelation;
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

function queryEntityNode(
  stmt: ReturnType<DatabaseSync['prepare']>,
  entityId: string
): {
  id: string;
  kind: string;
  identifier: string | null;
  display_start_chainage: string | null;
  display_end_chainage: string | null;
  doc_id: string | null;
  doc_filename: string | null;
  doc_type: string | null;
  loc_id: string | null;
} | null {
  const row = stmt.get(entityId) as
    | {
        id: string;
        kind: string;
        identifier: string | null;
        display_start_chainage: string | null;
        display_end_chainage: string | null;
        doc_id: string | null;
        doc_filename: string | null;
        doc_type: string | null;
        loc_id: string | null;
      }
    | undefined;
  return row ?? null;
}

export function getCascadeDetailsForEntities(
  db: DatabaseSync,
  graph: EntityGraph,
  seedEntityIds: string[]
): {
  cascadeEntityIds: string[];
  cascadeItems: CascadeItem[];
  cascadeGraph: CascadeGraphPayload;
} {
  if (seedEntityIds.length === 0) {
    return { cascadeEntityIds: [], cascadeItems: [], cascadeGraph: { nodes: [], edges: [] } };
  }

  const stmt = db.prepare(`
    SELECT pe.id, pe.kind, pe.identifier, pe.display_start_chainage, pe.display_end_chainage,
           (SELECT f.document_id FROM facts f WHERE f.entity_id = pe.id LIMIT 1) AS doc_id,
           (SELECT d.filename FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS doc_filename,
           (SELECT d.document_type FROM facts f JOIN documents d ON d.id = f.document_id WHERE f.entity_id = pe.id LIMIT 1) AS doc_type,
           (SELECT f.source_location_id FROM facts f WHERE f.entity_id = pe.id LIMIT 1) AS loc_id
    FROM project_entities pe
    WHERE pe.id = ?
  `);

  const nodesMap = new Map<string, CascadeGraphNode>();
  const edgesMap = new Map<string, CascadeGraphEdge>();

  for (const seedId of seedEntityIds) {
    const row = queryEntityNode(stmt, seedId);
    if (!row) continue;
    nodesMap.set(row.id, {
      id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      label: row.identifier || `${row.kind.replace(/_/g, ' ')}`,
      display_start_chainage: row.display_start_chainage,
      display_end_chainage: row.display_end_chainage,
      document_id: row.doc_id,
      document_filename: row.doc_filename,
      document_type: row.doc_type,
      source_location_id: row.loc_id,
      tier: 'source',
      depth: 0,
    });
  }

  for (const edge of graph.getIncidentEdges(seedEntityIds)) {
    edgesMap.set(edge.id, {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      relation: edge.relation,
      confidence: edge.confidence,
    });
  }

  const traversed = graph.traverseCascade(seedEntityIds, 2);
  const cascadeItems: CascadeItem[] = [];

  for (const t of traversed) {
    const row = queryEntityNode(stmt, t.entity_id);
    if (!row) continue;
    const tier: 'direct' | 'indirect' = t.depth <= 1 ? 'direct' : 'indirect';
    cascadeItems.push({
      entity_id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      display_start_chainage: row.display_start_chainage,
      display_end_chainage: row.display_end_chainage,
      document_id: row.doc_id,
      document_filename: row.doc_filename,
      document_type: row.doc_type,
      source_location_id: row.loc_id,
      relation: t.via_relation,
      depth: t.depth,
      dependency_tier: tier,
      match_confidence: t.match_confidence,
    });

    if (!nodesMap.has(row.id)) {
      nodesMap.set(row.id, {
        id: row.id,
        kind: row.kind,
        identifier: row.identifier,
        label: row.identifier || `${row.kind.replace(/_/g, ' ')}`,
        display_start_chainage: row.display_start_chainage,
        display_end_chainage: row.display_end_chainage,
        document_id: row.doc_id,
        document_filename: row.doc_filename,
        document_type: row.doc_type,
        source_location_id: row.loc_id,
        tier,
        depth: t.depth,
      });
    }

    edgesMap.set(t.edge_id, {
      id: t.edge_id,
      source: t.from_entity_id,
      target: row.id,
      relation: t.via_relation,
      confidence: t.match_confidence,
    });
  }

  return {
    cascadeEntityIds: cascadeItems.map((c) => c.entity_id),
    cascadeItems,
    cascadeGraph: {
      nodes: Array.from(nodesMap.values()),
      edges: Array.from(edgesMap.values()),
    },
  };
}
