import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeGraphResult,
  KnowledgeLibrary,
} from "@trail/shared";
import { api } from "../../../lib/api";
import { useAppStore } from "../../../stores/app-store";

const REPULSION = 1400;
const SPRING_LENGTH: Record<KnowledgeGraphEdge["kind"], number> = {
  folder: 58,
  link: 96,
  topic: 74,
};
const SPRING_STRENGTH: Record<KnowledgeGraphEdge["kind"], number> = {
  folder: 0.045,
  link: 0.02,
  topic: 0.016,
};

type SimNode = {
  node: KnowledgeGraphNode;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
};

type HoverInfo = { x: number; y: number; node: KnowledgeGraphNode } | null;

function radiusOf(node: KnowledgeGraphNode): number {
  if (node.kind === "folder") return 11;
  return 5.5 + Math.min(7, Math.sqrt(Math.max(0, node.chunkCount)) * 1.4);
}

/** Deterministic starting layout: folders on an outer ring, documents inside. */
function seed(data: KnowledgeGraphResult, width: number, height: number): SimNode[] {
  const folders = data.nodes.filter((node) => node.kind === "folder");
  const documents = data.nodes.filter((node) => node.kind === "document");
  const centerX = width / 2;
  const centerY = height / 2;
  const folderIndex = new Map(folders.map((node, index) => [node.id, index]));
  return data.nodes.map((node) => {
    const radius = radiusOf(node);
    if (node.kind === "folder") {
      const index = folderIndex.get(node.id) ?? 0;
      const angle = (Math.PI * 2 * index) / Math.max(1, folders.length);
      return {
        node,
        x: centerX + Math.cos(angle) * Math.min(width, height) * 0.34,
        y: centerY + Math.sin(angle) * Math.min(width, height) * 0.34,
        vx: 0,
        vy: 0,
        radius,
      };
    }
    // Documents orbit the folder they belong to; a tiny offset by index keeps
    // overlapped documents from starting on the same pixel.
    const index = documents.indexOf(node);
    const angle = index * 2.399963;
    const distance = 26 + (index % 7) * 12;
    const folderNode = folders.find((entry) => entry.folder === node.folder);
    const anchorIndex = folderNode ? folderIndex.get(folderNode.id) ?? 0 : 0;
    const anchorAngle = (Math.PI * 2 * anchorIndex) / Math.max(1, folders.length);
    const anchorX = centerX + Math.cos(anchorAngle) * Math.min(width, height) * 0.34;
    const anchorY = centerY + Math.sin(anchorAngle) * Math.min(width, height) * 0.34;
    return {
      node,
      x: anchorX + Math.cos(angle) * distance,
      y: anchorY + Math.sin(angle) * distance,
      vx: 0,
      vy: 0,
      radius,
    };
  });
}

type Props = {
  library: KnowledgeLibrary;
  onOpenDocument: (documentId: string) => void;
};

/**
 * Document graph. Every edge is a real signal computed in host-core — folder
 * membership, a Markdown link between bodies, or a shared distinctive title
 * term — so the drawing never asserts a relationship the library does not
 * contain. The canvas is a small local force layout with no chart dependency.
 */
export function WorkbenchGraph({ library, onOpenDocument }: Props) {
  const { t } = useTranslation();
  const showToast = useAppStore((state) => state.showToast);
  const [data, setData] = useState<KnowledgeGraphResult | null>(null);
  const [loading, setLoading] = useState(true);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverRef = useRef<HoverInfo>(null);
  const [hover, setHover] = useState<HoverInfo>(null);
  const dragRef = useRef<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .knowledgeGraph(library.id)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          showToast(error instanceof Error ? error.message : String(error), {
            variant: "error",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [library.id, showToast]);

  const counts = useMemo(() => {
    if (!data) return { documents: 0, folders: 0, edges: 0 };
    return {
      documents: data.nodes.filter((node) => node.kind === "document").length,
      folders: data.nodes.filter((node) => node.kind === "folder").length,
      edges: data.edges.length,
    };
  }, [data]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !data) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const style = getComputedStyle(document.documentElement);
    const palette = {
      accent: style.getPropertyValue("--ds-accent").trim() || "#5b7cfa",
      text: style.getPropertyValue("--ds-text-primary").trim() || "#e5e7eb",
      muted: style.getPropertyValue("--ds-text-muted").trim() || "#9ca3af",
      border: style.getPropertyValue("--ds-border-subtle").trim() || "#374151",
      danger: style.getPropertyValue("--ds-danger").trim() || "#ef4444",
    };
    const folderFill = "#d8a22f";

    let width = 0;
    let height = 0;
    let nodes: SimNode[] = [];
    const index = new Map<string, SimNode>();
    let edges: Array<{ a: SimNode; b: SimNode; kind: KnowledgeGraphEdge["kind"] }> = [];
    let alpha = 1;
    let frame = 0;
    let disposed = false;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(320, rect.width);
      height = Math.max(240, rect.height);
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      nodes = seed(data, width, height);
      index.clear();
      nodes.forEach((entry) => index.set(entry.node.id, entry));
      edges = data.edges
        .map((edge) => {
          const a = index.get(edge.source);
          const b = index.get(edge.target);
          return a && b ? { a, b, kind: edge.kind } : null;
        })
        .filter((edge): edge is { a: SimNode; b: SimNode; kind: KnowledgeGraphEdge["kind"] } => Boolean(edge));
      alpha = 1;
    };

    const step = () => {
      alpha *= 0.988;
      const centerX = width / 2;
      const centerY = height / 2;
      // Repulsion: close nodes push apart, which is what keeps folders from
      // collapsing onto each other.
      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j];
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let distance = Math.hypot(dx, dy);
          if (distance < 1) {
            dx = (Math.random() - 0.5) * 0.6;
            dy = (Math.random() - 0.5) * 0.6;
            distance = 0.8;
          }
          const force = (REPULSION * alpha) / (distance * distance);
          const fx = (dx / distance) * force;
          const fy = (dy / distance) * force;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }
      }
      for (const edge of edges) {
        const dx = edge.b.x - edge.a.x;
        const dy = edge.b.y - edge.a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const rest = SPRING_LENGTH[edge.kind];
        const force = (distance - rest) * SPRING_STRENGTH[edge.kind] * alpha;
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        edge.a.vx += fx;
        edge.a.vy += fy;
        edge.b.vx -= fx;
        edge.b.vy -= fy;
      }
      for (const node of nodes) {
        node.vx += (centerX - node.x) * 0.006 * alpha;
        node.vy += (centerY - node.y) * 0.006 * alpha;
        node.vx *= 0.86;
        node.vy *= 0.86;
        node.x += node.vx;
        node.y += node.vy;
        const padding = node.radius + 10;
        node.x = Math.min(width - padding, Math.max(padding, node.x));
        node.y = Math.min(height - padding, Math.max(padding, node.y));
      }
      if (alpha < 0.02) alpha = 0;
    };

    const draw = () => {
      context.clearRect(0, 0, width, height);
      for (const edge of edges) {
        const color =
          edge.kind === "link"
            ? palette.accent
            : edge.kind === "topic"
              ? palette.muted
              : palette.border;
        context.strokeStyle = color;
        context.globalAlpha = edge.kind === "folder" ? 0.45 : edge.kind === "topic" ? 0.4 : 0.7;
        context.lineWidth = edge.kind === "folder" ? 0.9 : 1.1;
        context.beginPath();
        context.moveTo(edge.a.x, edge.a.y);
        context.lineTo(edge.b.x, edge.b.y);
        context.stroke();
      }
      context.globalAlpha = 1;
      for (const entry of nodes) {
        const node = entry.node;
        const isFolder = node.kind === "folder";
        const isHover = hoverRef.current?.node.id === node.id;
        if (isFolder) {
          context.fillStyle = folderFill;
          context.beginPath();
          context.roundRect(entry.x - entry.radius, entry.y - entry.radius * 0.8, entry.radius * 2, entry.radius * 1.6, 4);
          context.fill();
        } else {
          context.fillStyle = node.status === "failed" ? palette.danger : palette.text;
          context.globalAlpha = node.status === "failed" ? 0.8 : 0.55;
          context.beginPath();
          context.arc(entry.x, entry.y, entry.radius, 0, Math.PI * 2);
          context.fill();
          context.globalAlpha = 1;
        }
        if (isHover) {
          context.strokeStyle = palette.accent;
          context.lineWidth = 1.6;
          context.beginPath();
          context.arc(entry.x, entry.y, entry.radius + 3, 0, Math.PI * 2);
          context.stroke();
        }
        if (isFolder) {
          context.fillStyle = palette.muted;
          context.font = "11px system-ui, sans-serif";
          context.globalAlpha = 0.9;
          context.fillText(node.title, entry.x - entry.radius, entry.y - entry.radius - 5);
          context.globalAlpha = 1;
        }
      }
    };

    const tick = () => {
      if (disposed) return;
      if (alpha > 0) step();
      draw();
      frame = window.requestAnimationFrame(tick);
    };

    const observer = new ResizeObserver(() => {
      resize();
      alpha = Math.max(alpha, 0.6);
    });
    observer.observe(container);
    resize();
    tick();

    const pointAt = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };
    const hit = (clientX: number, clientY: number): SimNode | null => {
      const point = pointAt(clientX, clientY);
      let best: SimNode | null = null;
      let bestDistance = Infinity;
      for (const entry of nodes) {
        const distance = Math.hypot(entry.x - point.x, entry.y - point.y);
        if (distance <= entry.radius + 4 && distance < bestDistance) {
          best = entry;
          bestDistance = distance;
        }
      }
      return best;
    };

    const onMove = (event: PointerEvent) => {
      const entry = hit(event.clientX, event.clientY);
      const point = pointAt(event.clientX, event.clientY);
      const info = entry ? { x: point.x, y: point.y, node: entry.node } : null;
      hoverRef.current = info;
      setHover(info);
      canvas.style.cursor = entry?.node.kind === "document" ? "pointer" : "default";
      if (dragRef.current) {
        const dragged = nodes.find((node) => node.node.id === dragRef.current?.id);
        if (dragged) {
          dragged.x = point.x;
          dragged.y = point.y;
          dragged.vx = 0;
          dragged.vy = 0;
          alpha = Math.max(alpha, 0.3);
        }
      }
    };
    const onLeave = () => {
      hoverRef.current = null;
      setHover(null);
    };
    const onDown = (event: PointerEvent) => {
      const entry = hit(event.clientX, event.clientY);
      const point = pointAt(event.clientX, event.clientY);
      dragRef.current = entry ? { id: entry.node.id, x: point.x, y: point.y } : null;
    };
    const onUp = (event: PointerEvent) => {
      const entry = hit(event.clientX, event.clientY);
      const point = pointAt(event.clientX, event.clientY);
      const start = dragRef.current;
      dragRef.current = null;
      // A click opens the document; a drag just repositions the node.
      const moved = start ? Math.hypot(point.x - start.x, point.y - start.y) > 4 : false;
      if (!moved && entry?.node.kind === "document") onOpenDocument(entry.node.id);
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
    };
  }, [data, onOpenDocument]);

  return (
    <section className="kw-graph">
      <header className="kw-graph__head">
        <div>
          <h2>{t("knowledge.workbench.tabs.graph")}</h2>
          <p>{t("knowledge.workbench.graph.hint")}</p>
        </div>
        <div className="kw-graph__stats">
          <span>{t("knowledge.workbench.graph.nodes", { count: counts.documents + counts.folders })}</span>
          <span>{t("knowledge.workbench.graph.edges", { count: counts.edges })}</span>
        </div>
      </header>

      <div className="kw-graph__canvas-wrap" ref={containerRef}>
        {loading ? <div className="kw-state">{t("knowledge.loading")}</div> : null}
        {!loading && data && data.nodes.length === 0 ? (
          <div className="kw-state">{t("knowledge.workbench.graph.empty")}</div>
        ) : null}
        <canvas ref={canvasRef} className="kw-graph__canvas" />
        {hover ? (
          <div
            className="kw-graph__tip"
            style={{ left: hover.x + 12, top: hover.y + 12 }}
          >
            <strong>{hover.node.title}</strong>
            <span>
              {hover.node.kind === "folder"
                ? t("knowledge.workbench.graph.folder")
                : t("knowledge.workbench.graph.document", {
                    chunks: hover.node.chunkCount,
                  })}
            </span>
          </div>
        ) : null}
      </div>

      <footer className="kw-graph__legend">
        <span><i className="is-folder" />{t("knowledge.workbench.graph.legendFolder")}</span>
        <span><i className="is-link" />{t("knowledge.workbench.graph.legendLink")}</span>
        <span><i className="is-topic" />{t("knowledge.workbench.graph.legendTopic")}</span>
        {data?.truncated ? <em>{t("knowledge.workbench.graph.truncated")}</em> : null}
      </footer>
    </section>
  );
}
