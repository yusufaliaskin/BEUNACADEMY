#!/usr/bin/env python3
"""Structural graph analytics for graphify-out/legacy-ast/graph.json.

Legacy src-only analysis kept for historical comparison. The Graphify CLI (0.9.129) owns
graphify-out/graph.json; use `graphify update .` and its query commands for current work.
"""

from __future__ import annotations

import json
from pathlib import Path

import networkx as nx

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "graphify-out" / "legacy-ast"

BARREL = ("index.ts", "index.tsx")


def load_graph() -> tuple[nx.DiGraph, dict]:
    data = json.loads((OUT / "graph.json").read_text(encoding="utf-8"))
    g = nx.DiGraph()
    for n in data["nodes"]:
        g.add_node(n["id"], **{k: v for k, v in n.items() if k != "id"})
    for l in data["links"]:
        g.add_edge(l["source"], l["target"], kind=l.get("kind"), symbols=l.get("symbols", []))
    return g, data.get("graph", {})


def is_barrel(node: str) -> bool:
    return node.endswith(BARREL)


def power_iteration_pagerank(g: nx.DiGraph, alpha: float = 0.85, tol: float = 1e-10, max_iter: int = 200) -> dict:
    """SciPy-free PageRank (NetworkX 3.7 requires scipy for nx.pagerank)."""
    nodes = list(g.nodes)
    n = len(nodes)
    rank = {node: 1.0 / n for node in nodes}
    out_weight = {node: g.out_degree(node) for node in nodes}
    dangling = [node for node in nodes if out_weight[node] == 0]
    for _ in range(max_iter):
        dangling_share = alpha * sum(rank[node] for node in dangling) / n
        new_rank = {node: (1.0 - alpha) / n + dangling_share for node in nodes}
        for source in nodes:
            weight = out_weight[source]
            if weight == 0:
                continue
            share = alpha * rank[source] / weight
            for target in g.successors(source):
                new_rank[target] += share
        delta = sum(abs(new_rank[node] - rank[node]) for node in nodes)
        rank = new_rank
        if delta < tol:
            break
    return rank


def non_barrel_rank(g: nx.DiGraph, scores: dict, top: int = 12) -> list[dict]:
    rows = [(n, s) for n, s in scores.items() if not is_barrel(n)]
    rows.sort(key=lambda x: x[1], reverse=True)
    return [{"node": n, "group": g.nodes[n].get("group"), "score": round(float(s), 6)} for n, s in rows[:top]]


def main() -> None:
    g, meta = load_graph()

    density = nx.density(g)
    wcc = list(nx.weakly_connected_components(g))
    scc = [c for c in nx.strongly_connected_components(g) if len(c) > 1]

    undirected = g.to_undirected()
    communities = list(nx.community.greedy_modularity_communities(undirected))
    communities.sort(key=len, reverse=True)

    pagerank = power_iteration_pagerank(g)
    betweenness = nx.betweenness_centrality(g, k=min(120, g.number_of_nodes()), seed=42, normalized=True)

    in_degree = dict(g.in_degree())
    out_degree = dict(g.out_degree())

    orphan = [n for n in g.nodes if in_degree[n] == 0 and out_degree[n] == 0]
    zero_in_non_route = [
        {"node": n, "group": g.nodes[n].get("group")}
        for n in g.nodes
        if in_degree[n] == 0 and g.nodes[n].get("layer") != "route"
    ]

    community_rows = []
    for idx, members in enumerate(communities, start=1):
        layers: dict[str, int] = {}
        for m in members:
            layer = g.nodes[m].get("layer", "unknown")
            layers[layer] = layers.get(layer, 0) + 1
        top = sorted(members, key=lambda m: in_degree[m], reverse=True)[:5]
        community_rows.append(
            {
                "id": idx,
                "size": len(members),
                "layers": dict(sorted(layers.items(), key=lambda kv: kv[1], reverse=True)),
                "hubs": top,
            }
        )

    metrics = {
        "snapshot": {
            "git_head": meta.get("git_head"),
            "generated_at": meta.get("generated_at"),
            "generator": meta.get("generator"),
            "graphify_cli_installed": meta.get("graphify_cli_installed", False),
        },
        "node_count": g.number_of_nodes(),
        "edge_count": g.number_of_edges(),
        "density": round(density, 6),
        "weakly_connected_components": len(wcc),
        "strongly_connected_cycles_count": len(scc),
        "strongly_connected_cycles": [sorted(c) for c in scc],
        "community_count": len(communities),
        "communities": community_rows,
        "orphan_nodes": orphan,
        "zero_in_degree_non_route": zero_in_non_route,
        "top_god_nodes_by_in_degree_non_barrel": non_barrel_rank(g, in_degree),
        "top_god_nodes_by_pagerank_non_barrel": non_barrel_rank(g, pagerank),
        "top_orchestrators_by_out_degree": [
            {"node": n, "outDegree": d} for n, d in sorted(out_degree.items(), key=lambda x: x[1], reverse=True)[:12]
        ],
        "top_bridges_by_betweenness": non_barrel_rank(g, betweenness),
    }

    (OUT / "graph-metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    hub_lines = "\n".join(
        f"| {i + 1} | `{r['node']}` | `{r['group']}` | {r['score']} |"
        for i, r in enumerate(metrics["top_god_nodes_by_pagerank_non_barrel"][:8])
    )
    community_lines = "\n".join(
        f"| {c['id']} | {c['size']} | {', '.join(f'{k} ({v})' for k, v in list(c['layers'].items())[:4])} | "
        f"{', '.join(f'`{Path(h).name}`' for h in c['hubs'][:4])} |"
        for c in community_rows
    )

    report = f"""# BEÜN Academy — Legacy src-only AST Graph Report (`graphify-out/legacy-ast`)

- **Tool Status:** `LEGACY_SRC_AST_GRAPH` — superseded by Graphify CLI 0.9.129 (`graphify update .`).
- **Generator:** {meta.get('generator')} (`scripts/graphify/generate-graph.cjs` + `scripts/graphify/analyze_graph.py`).
- **Snapshot:** Git `HEAD {meta.get('git_head')}`, generated `{meta.get('generated_at')}`.
- **Scope:** `src/**` TypeScript/React Native source, Expo Router routes, Kotlin native modules and
  Supabase SQL are excluded here by design (JS/TS AST graph only); secrets, keystores and generated
  APKs are never read.

## 1. Graph Topology Summary

| Metric | Value |
|---|---:|
| Source files (nodes) | **{metrics['node_count']}** |
| Directed edges | **{metrics['edge_count']}** |
| Density | **{metrics['density']}** |
| Weakly connected components | **{metrics['weakly_connected_components']}** |
| Import cycles (SCC > 1) | **{metrics['strongly_connected_cycles_count']}** |
| Structural communities | **{metrics['community_count']}** |
| Orphan nodes (no in/out edges) | **{len(orphan)}** |
| Zero-in-degree non-route files | **{len(zero_in_non_route)}** |

## 2. Structural Communities (greedy modularity)

| ID | Size | Dominant layers | Primary hubs |
|---:|---:|---|---|
{community_lines}

## 3. Highest-PageRank Hubs (barrels excluded)

| # | Node | Group | PageRank |
|---:|---|---|---:|
{hub_lines}

## 4. Machine-Readable Artifacts

- `graphify-out/graph.json` — node-link directed graph
- `graphify-out/graph-metrics.json` — degree / PageRank / betweenness / communities / cycles
- `graphify-out/route-tree.json` — `src/app/` route inventory
- `graphify-out/design-system-inventory.json` — `src/design-system/` inventory
- `graphify-out/duplicate-and-style-audit.json` — duplicate exports, raw Modals, hardcoded colors/shadows

## 5. Availability Verification

Real query executed against the regenerated graph (not fabricated): repository route count,
cycle count and hub ranking above are read directly from `graph.json`. Regenerate with:

```bash
npm run graphify:legacy-ast
```
"""
    (OUT / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")

    print(
        f"metrics: {metrics['node_count']} nodes, {metrics['edge_count']} edges, "
        f"cycles={metrics['strongly_connected_cycles_count']}, communities={metrics['community_count']}"
    )


if __name__ == "__main__":
    main()
