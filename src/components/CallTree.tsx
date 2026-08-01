"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTraceStore } from "@/store/useTraceStore";
import { useShallow } from "zustand/react/shallow";
import { motion } from "framer-motion";
import {
  TransformWrapper,
  TransformComponent,
  ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";
import { hierarchy, tree as d3tree } from "d3-hierarchy";
import { CallNode } from "@/lib/treeBuilder";

/** Layout constants (px, in tree-content coordinates). */
const NODE_W = 176;
const SPACING_X = NODE_W + 28;
const SPACING_Y = 168;
const PAD = 48;

interface PlacedNode {
  node: CallNode;
  x: number; // center x
  y: number; // top y
}

interface PlacedEdge {
  childUid: number;
  childCallStepIndex: number;
  path: string;
}

interface Layout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
}

/**
 * One tree node. Subscribes to the store itself so that during playback only
 * nodes whose visible/active/complete/stdout state actually changed re-render.
 * The tree structure and layout coordinates are immutable per run.
 */
const TreeNodeView = React.memo(function TreeNodeView({
  node,
  x,
  y,
}: {
  node: CallNode;
  x: number;
  y: number;
}) {
  const { visible, complete, active, stdoutCount } = useTraceStore(
    useShallow((s) => {
      const idx = s.currentStepIndex;
      const visible = node.callStepIndex <= idx;
      const complete = node.returnStepIndex !== null && node.returnStepIndex <= idx;
      const stack = s.steps[idx]?.stack;
      const active =
        visible &&
        !complete &&
        !!stack &&
        stack.length > 0 &&
        stack[stack.length - 1].uid === node.uid;
      let stdoutCount = 0;
      for (const c of node.stdoutChunks) {
        if (c.stepIndex <= idx) stdoutCount++;
      }
      return { visible, complete, active, stdoutCount };
    })
  );

  if (!visible) return null;

  const args = Object.entries(node.argsAtCall)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
  const prints =
    stdoutCount > 0
      ? node.stdoutChunks
          .slice(0, stdoutCount)
          .map((c) => c.text)
          .join("")
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.8, y: -12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`absolute z-10 px-4 py-2 rounded-lg border-2 shadow-lg transition-colors duration-300 ${
        active
          ? "bg-blue-600 border-blue-400 text-white shadow-blue-500/50"
          : complete
          ? "bg-[#0c2a1c] border-green-700/60 text-green-200"
          : "bg-gray-800 border-gray-600 text-gray-300"
      }`}
      style={{ left: x - NODE_W / 2, top: y, width: NODE_W }}
    >
      <div className="font-bold text-sm truncate" title={node.name}>
        {node.name}
      </div>
      <div className="text-xs opacity-80 font-mono mt-1 break-words" title={args}>
        {args}
      </div>
      {prints && (
        <div className="mt-2 w-full">
          <div className="text-[9px] uppercase text-gray-500 tracking-widest font-semibold mb-0.5 text-left">
            stdout
          </div>
          <div className="text-[11px] font-mono px-2 py-1 rounded bg-gray-950 text-gray-300 border border-gray-700/50 whitespace-pre-wrap text-left break-words shadow-inner max-h-16 overflow-auto">
            {prints}
          </div>
        </div>
      )}
      {complete && node.returnValue !== undefined && (
        <div className="text-xs mt-2 font-mono font-bold px-2 py-0.5 rounded bg-green-500/10 text-green-400 border border-green-500/20 truncate" title={`returns ${node.returnValue}`}>
          → {node.returnValue}
        </div>
      )}
      {active && (
        <span className="absolute -right-1 -top-1 flex h-3 w-3">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500"></span>
        </span>
      )}
    </motion.div>
  );
});

/**
 * All parent->child edges as SVG paths computed from the tidy-tree layout.
 * Exact for any branching factor. An edge appears exactly when its child
 * invocation appears.
 */
const EdgeLayer = React.memo(function EdgeLayer({ layout }: { layout: Layout }) {
  const currentStepIndex = useTraceStore((s) => s.currentStepIndex);
  return (
    <svg
      width={layout.width}
      height={layout.height}
      className="absolute top-0 left-0 pointer-events-none z-0"
      aria-hidden="true"
    >
      {layout.edges.map(
        (e) =>
          e.childCallStepIndex <= currentStepIndex && (
            <path
              key={e.childUid}
              d={e.path}
              stroke="#4b5563"
              strokeWidth={1.5}
              fill="none"
            />
          )
      )}
    </svg>
  );
});

export function CallTree() {
  const tree = useTraceStore((s) => s.tree);
  const hasSteps = useTraceStore((s) => s.steps.length > 0);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Tidy-tree layout, computed ONCE per run from the immutable full tree.
  const layout: Layout | null = useMemo(() => {
    if (!tree || tree.roots.length === 0) return null;

    // Synthetic root if there are multiple top-level invocations.
    const rootData: CallNode =
      tree.roots.length === 1
        ? tree.roots[0]
        : ({
            uid: -1,
            name: "",
            argsAtCall: {},
            latestVars: {},
            callStepIndex: 0,
            returnStepIndex: null,
            stdoutChunks: [],
            parentUid: null,
            children: tree.roots,
          } as CallNode);

    const h = hierarchy<CallNode>(rootData, (d) => d.children);
    const laid = d3tree<CallNode>().nodeSize([SPACING_X, SPACING_Y])(h);

    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = 0;
    laid.each((n) => {
      if (n.data.uid === -1) return;
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      maxY = Math.max(maxY, n.y);
    });
    if (!isFinite(minX)) return null;

    const synthetic = tree.roots.length !== 1;
    const yShift = synthetic ? -SPACING_Y : 0;
    const offsetX = -minX + NODE_W / 2 + PAD;

    const nodes: PlacedNode[] = [];
    const edges: PlacedEdge[] = [];
    laid.each((n) => {
      if (n.data.uid === -1) return;
      const x = n.x + offsetX;
      const y = n.y + yShift + PAD;
      nodes.push({ node: n.data, x, y });
      if (n.parent && n.parent.data.uid !== -1) {
        const px = n.parent.x + offsetX;
        const py = n.parent.y + yShift + PAD;
        // Cubic bezier from just inside the parent box (covered by the
        // opaque node) down to the top of the child box.
        const startY = py + 24;
        const endY = y + 2;
        const midY = (startY + endY) / 2;
        edges.push({
          childUid: n.data.uid,
          childCallStepIndex: n.data.callStepIndex,
          path: `M ${px} ${startY} C ${px} ${midY}, ${x} ${midY}, ${x} ${endY}`,
        });
      }
    });

    return {
      nodes,
      edges,
      width: maxX - minX + NODE_W + PAD * 2,
      height: maxY + yShift + SPACING_Y + PAD * 2,
    };
  }, [tree]);

  // Fit/center the tree inside the current container viewport.
  const fitToView = useCallback(() => {
    if (!transformRef.current || !containerRef.current) return;
    if (!layout) {
      transformRef.current.resetTransform();
      return;
    }
    const cw = containerRef.current.clientWidth;
    const ch = containerRef.current.clientHeight;
    if (cw === 0 || ch === 0) return;
    const scale = Math.min(1, cw / layout.width, ch / layout.height);
    const x = (cw - layout.width * scale) / 2;
    const y = Math.max((ch - layout.height * scale) / 2, 8);
    transformRef.current.setTransform(x, y, scale, 250);
  }, [layout]);

  // Auto-fit/center the tree whenever a new run produces a new layout.
  useEffect(() => {
    fitToView();
  }, [fitToView]);

  // Re-fit after entering/exiting fullscreen (container size changes), and
  // let Escape exit fullscreen.
  useEffect(() => {
    // Wait a frame so the container has its new size before measuring.
    const raf = requestAnimationFrame(() => fitToView());
    if (!isFullscreen) return () => cancelAnimationFrame(raf);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen, fitToView]);

  const panel = (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-gray-950 overflow-hidden"
          : "h-full w-full flex flex-col bg-gray-950 overflow-hidden relative min-h-0"
      }
    >
      <div className="flex items-center px-4 py-2 bg-gray-900/80 border-b border-gray-800 text-sm text-gray-300 font-medium z-10">
        <svg className="w-4 h-4 mr-2 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
        </svg>
        Call Tree
      </div>

      <div
        ref={containerRef}
        className="flex-1 min-h-0 relative z-0 overflow-hidden bg-[#0a0a0a] cursor-grab active:cursor-grabbing"
      >
        <TransformWrapper
          ref={transformRef}
          initialScale={1}
          minScale={0.05}
          maxScale={5}
          limitToBounds={false}
          centerOnInit={false}
          wheel={{ step: 0.1 }}
        >
          {({ zoomIn, zoomOut }) => (
            <>
              <div className="absolute bottom-6 right-6 z-50 flex flex-col gap-2 bg-gray-900/80 p-2 rounded-lg border border-gray-700 backdrop-blur-md shadow-xl">
                <button
                  onClick={() => zoomIn(0.2)}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Zoom In"
                  aria-label="Zoom in"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                  </svg>
                </button>
                <button
                  onClick={() => zoomOut(0.2)}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Zoom Out"
                  aria-label="Zoom out"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM13 10H7" />
                  </svg>
                </button>
                <div className="w-full h-px bg-gray-700 my-1"></div>
                <button
                  onClick={fitToView}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Fit Tree to View"
                  aria-label="Fit tree to view"
                >
                  {/* Viewfinder-corners icon: "fit to frame". */}
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 9V5a1 1 0 011-1h4M15 4h4a1 1 0 011 1v4M20 15v4a1 1 0 01-1 1h-4M9 20H5a1 1 0 01-1-1v-4" />
                    <rect x="9.25" y="9.25" width="5.5" height="5.5" rx="1" strokeWidth={2} />
                  </svg>
                </button>
                <button
                  onClick={() => setIsFullscreen((f) => !f)}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title={isFullscreen ? "Exit Fullscreen (Esc)" : "Enter Fullscreen"}
                  aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                >
                  {isFullscreen ? (
                    // Arrows pointing inward: exit fullscreen.
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9L4 4m5 5V5m0 4H5m10 0l5-5m-5 5V5m0 4h4M9 15l-5 5m5-5v4m0-4H5m10 0l5 5m-5-5v4m0-4h4" />
                    </svg>
                  ) : (
                    // Arrows pointing outward: enter fullscreen.
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                    </svg>
                  )}
                </button>
              </div>
              <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }}>
                {!hasSteps ? (
                  <div className="w-[400px] h-[300px] flex items-center justify-center text-gray-600 font-medium">
                    Run code to generate trace
                  </div>
                ) : layout ? (
                  <div
                    className="relative"
                    style={{ width: layout.width, height: layout.height }}
                  >
                    <EdgeLayer layout={layout} />
                    {layout.nodes.map((p) => (
                      <TreeNodeView key={p.node.uid} node={p.node} x={p.x} y={p.y} />
                    ))}
                  </div>
                ) : (
                  <div className="w-[400px] h-[300px] flex items-center justify-center text-gray-600 font-medium">
                    No function calls traced
                  </div>
                )}
              </TransformComponent>
            </>
          )}
        </TransformWrapper>

        {/* Aesthetic background glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-500/5 blur-[100px] pointer-events-none rounded-full" />
      </div>
    </div>
  );

  // Portal the fullscreen panel to <body> so ancestor stacking contexts /
  // overflow clipping (panel wrappers use overflow-hidden + z-index) cannot
  // clip it or paint siblings above it.
  if (isFullscreen && typeof document !== "undefined") {
    return createPortal(panel, document.body);
  }
  return panel;
}
