import { useTeamListFlows } from "@airepetitor/contract/react-query";
import { FLOWS, type FlowGraph, type Owner, flowGraph } from "@airepetitor/flows";
import { type Edge, MarkerType, type Node, ReactFlow } from "@xyflow/react";
import ELK from "elkjs/lib/elk.bundled.js";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { FlowSummary } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Text } from "@/components/ui/text.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { ListPage } from "@/components/kit/list-page.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Section } from "@/components/kit/section.tsx";
import { cn } from "@/lib/utils.ts";

const OWNER_LABEL: Record<Owner, string> = {
  tutor: "Репетитор",
  methodologist: "Методист",
  worker: "worker",
  code: "код",
  system: "система",
  learner: "Ученик",
};

/** The fill of each step owner. The colours are the `--owner-*` tokens, light and dark. */
const OWNER_CLASS: Record<Owner, string> = {
  tutor: "bg-owner-tutor text-foreground",
  methodologist: "bg-owner-methodologist text-foreground",
  worker: "bg-owner-worker text-foreground",
  code: "bg-owner-code text-foreground",
  system: "bg-owner-system text-foreground",
  learner: "bg-owner-learner text-foreground",
};

const NODE_CLASS = "w-50 rounded-lg border border-muted-foreground";
const FINAL_NODE_CLASS = "w-50 rounded-lg border-3 border-double border-foreground";

const OWNER_ORDER = Object.keys(OWNER_LABEL) as Owner[];

const NODE_W = 200;
const NODE_H = 56;
const elk = new ELK();

/** Lays the graph out top to bottom with ELK and converts it to React Flow nodes and edges. */
async function layout(graph: FlowGraph): Promise<{ nodes: Node[]; edges: Edge[] }> {
  const laid = await elk.layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.spacing.nodeNode": "40",
      "elk.layered.spacing.nodeNodeBetweenLayers": "60",
    },
    children: graph.nodes.map((n) => ({ id: n.id, width: NODE_W, height: NODE_H })),
    edges: graph.edges.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  });
  const position = new Map((laid.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]));
  return {
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      position: position.get(n.id) ?? { x: 0, y: 0 },
      data: { label: `${n.initial ? "▶ " : ""}${n.title}` },
      className: cn(n.final ? FINAL_NODE_CLASS : NODE_CLASS, OWNER_CLASS[n.owner]),
    })),
    edges: graph.edges.map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      label: [e.event ?? "автоматически", e.condition].filter(Boolean).join(": "),
      markerEnd: { type: MarkerType.ArrowClosed },
    })),
  };
}

function Diagram({ flow }: { flow: FlowSummary }) {
  const [laid, setLaid] = useState<{ nodes: Node[]; edges: Edge[] } | null>(null);
  const entry = FLOWS.find((f) => f.machine.id === flow.id);

  useEffect(() => {
    if (entry) void layout(flowGraph(entry.machine)).then(setLaid);
  }, [entry]);

  if (!entry) return <Text>Схемы «{flow.title}» нет в этой сборке сайта.</Text>;
  return (
    <Section
      title={
        <>
          {flow.title}{" "}
          <Text as="span" variant="muted">
            v{flow.version}
          </Text>
        </>
      }
    >
      <div className="h-105 border border-border">
        {laid && <ReactFlow nodes={laid.nodes} edges={laid.edges} fitView nodesDraggable={false} />}
      </div>
    </Section>
  );
}

/** Team page: a diagram per Processing scenario, coloured by who carries out each step. */
export function TeamFlows() {
  const { data: res, isError } = useTeamListFlows();

  if (isError || (res && res.status !== 200))
    return (
      <main>
        <EmptyState title="Страница только для команды." action={<Link to="/">На главную</Link>} />
      </main>
    );
  if (!res)
    return (
      <main>
        <Loading />
      </main>
    );

  return (
    <ListPage title="Схемы процессов">
      <Text>
        <Link to="/team/costs">Цена обработки</Link>
      </Text>
      <div className="flex flex-wrap gap-2">
        {OWNER_ORDER.map((owner) => (
          <Badge key={owner} className={OWNER_CLASS[owner]}>
            {OWNER_LABEL[owner]}
          </Badge>
        ))}
      </div>
      {res.data.items.map((f) => (
        <Diagram key={f.id} flow={f} />
      ))}
    </ListPage>
  );
}
