export type GraphRelation =
  | 'same_as'
  | 'depends_on'
  | 'measured_by'
  | 'represented_in'
  | 'references'
  | 'quantifies'
  | 'describes'
  | 'derived_from'
  | 'potentially_affected_by';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: GraphRelation;
  confidence: number;
  rationale: Record<string, unknown>;
}

export interface GraphTraversalStep {
  entity_id: string;
  from_entity_id: string;
  edge_id: string;
  depth: number;
  via_relation: GraphRelation;
  match_confidence: number;
  rationale: Record<string, unknown>;
}

export class EntityGraph {
  private readonly adjacency = new Map<string, GraphEdge[]>();

  addEdge(edge: GraphEdge): void {
    const fwd = this.adjacency.get(edge.source) || [];
    fwd.push(edge);
    this.adjacency.set(edge.source, fwd);

    const rev = this.adjacency.get(edge.target) || [];
    rev.push({
      ...edge,
      source: edge.target,
      target: edge.source,
    });
    this.adjacency.set(edge.target, rev);
  }

  getIncidentEdges(entityIds: string[]): GraphEdge[] {
    const idSet = new Set(entityIds);
    const seenEdgeIds = new Set<string>();
    const out: GraphEdge[] = [];
    for (const id of entityIds) {
      for (const edge of this.adjacency.get(id) || []) {
        if (idSet.has(edge.source) && idSet.has(edge.target) && !seenEdgeIds.has(edge.id)) {
          seenEdgeIds.add(edge.id);
          out.push(edge);
        }
      }
    }
    return out;
  }

  traverseCascade(startEntityIds: string[], maxDepth = 2): GraphTraversalStep[] {
    const visited = new Set<string>(startEntityIds);
    const queue: Array<{ id: string; depth: number }> = startEntityIds.map((id) => ({ id, depth: 0 }));
    const result: GraphTraversalStep[] = [];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;

      const edges = this.adjacency.get(current.id) || [];
      for (const edge of edges) {
        if (visited.has(edge.target)) continue;
        visited.add(edge.target);
        result.push({
          entity_id: edge.target,
          from_entity_id: current.id,
          edge_id: edge.id,
          depth: current.depth + 1,
          via_relation: edge.relation,
          match_confidence: edge.confidence,
          rationale: edge.rationale,
        });
        queue.push({ id: edge.target, depth: current.depth + 1 });
      }
    }

    return result;
  }
}
