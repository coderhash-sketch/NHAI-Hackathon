export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: 'same_as' | 'depends_on' | 'measured_by' | 'represented_in';
  confidence: number;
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

  traverseCascade(startEntityIds: string[], maxDepth = 2): Array<{
    entity_id: string;
    depth: number;
    via_relation: string;
    match_confidence: number;
  }> {
    const visited = new Set<string>(startEntityIds);
    const queue: Array<{ id: string; depth: number }> = startEntityIds.map((id) => ({ id, depth: 0 }));
    const result: Array<{
      entity_id: string;
      depth: number;
      via_relation: string;
      match_confidence: number;
    }> = [];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;

      const edges = this.adjacency.get(current.id) || [];
      for (const edge of edges) {
        if (visited.has(edge.target)) continue;
        visited.add(edge.target);
        result.push({
          entity_id: edge.target,
          depth: current.depth + 1,
          via_relation: edge.relation,
          match_confidence: edge.confidence,
        });
        queue.push({ id: edge.target, depth: current.depth + 1 });
      }
    }

    return result;
  }
}
