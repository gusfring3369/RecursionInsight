"use client";

import React, { useMemo } from "react";
import { useTraceStore } from "@/store/useTraceStore";
import { motion } from "framer-motion";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { TraceData } from "@/lib/tracer";

interface TreeNode {
  id: string;
  name: string;
  depth: number;
  args: string;
  callKey: string;
  returnValue?: string;
  children: TreeNode[];
  isActive: boolean;
  isComplete: boolean;
  prints?: string;
}

export function CallTree() {
  const traces = useTraceStore((state) => state.traces);
  const currentStepIndex = useTraceStore((state) => state.currentStepIndex);
  const returnValues = useTraceStore((state) => state.returnValues);

  // Build the tree from traces up to current step
  const tree = useMemo(() => {
    if (traces.length === 0) return null;

    const root: TreeNode = {
      id: "root-0",
      name: "Execution",
      depth: 0,
      args: "",
      callKey: "",
      children: [],
      isActive: false,
      isComplete: false,
    };

    const stack: TreeNode[] = [root];

    for (let i = 0; i <= currentStepIndex; i++) {
      const trace = traces[i];
      if (trace.type === "call") {
        const callKey = `${trace.functionName}(${Object.values(trace.localVariables).join(",")})`;
        const node: TreeNode = {
          id: `call-${trace.id}`,
          name: trace.functionName,
          depth: trace.depth,
          args: Object.entries(trace.localVariables)
            .map(([k, v]) => `${k}=${v}`)
            .join(", "),
          callKey,
          children: [],
          isActive: true,
          isComplete: false,
          prints: trace.stdout || undefined,
        };
        stack[stack.length - 1].children.push(node);
        stack.push(node);
      } else if (trace.type === "return" && stack.length > 1) {
        const node = stack.pop()!;
        node.isActive = false;
        node.isComplete = true;
        // Look up the real return value from the returnValues map
        node.returnValue = returnValues[node.callKey] || undefined;
        if (trace.stdout) {
            node.prints = (node.prints || "") + trace.stdout;
        }
      } else if (trace.type === "step") {
        // Update args if they changed
        if (stack.length > 1) {
            const node = stack[stack.length - 1];
            node.args = Object.entries(trace.localVariables)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ");
            
            if (trace.stdout) {
                node.prints = (node.prints || "") + trace.stdout;
            }
        }
      }
    }

    // Mark current active node
    if (stack.length > 1) {
       // all nodes in stack are technically active (in call stack), but top is currently executing
       stack.forEach(n => n.isActive = false);
       stack[stack.length - 1].isActive = true;
    }

    return root;
  }, [traces, currentStepIndex, returnValues]);

  const renderNode = (node: TreeNode, isRoot: boolean = false) => {
    if (isRoot) {
      return (
        <div key={node.id} className="flex flex-col items-center">
          <div className="flex justify-center gap-8 mt-4">
            {node.children.map((child) => renderNode(child))}
          </div>
        </div>
      );
    }

    return (
      <div key={node.id} className="flex flex-col items-center relative">
        {/* Connection line from parent to child (simplified via CSS later or SVG) */}
        
        <motion.div
          initial={{ opacity: 0, scale: 0.8, y: -20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className={`relative z-10 px-4 py-2 rounded-lg border-2 shadow-lg transition-colors duration-300 ${
            node.isActive
              ? "bg-blue-600 border-blue-400 text-white shadow-blue-500/50"
              : node.isComplete
              ? "bg-green-900/50 border-green-700/50 text-green-200"
              : "bg-gray-800 border-gray-600 text-gray-300"
          }`}
        >
          <div className="font-bold text-sm">{node.name}</div>
          <div className="text-xs opacity-80 font-mono mt-1">{node.args}</div>
          {node.prints && (
            <div className="mt-2 w-full max-w-[12rem]">
              <div className="text-[9px] uppercase text-gray-500 tracking-widest font-semibold mb-0.5 text-left">stdout</div>
              <div className="text-[11px] font-mono px-2 py-1 rounded bg-gray-950 text-gray-300 border border-gray-700/50 whitespace-pre-wrap text-left break-words shadow-inner">
                {node.prints}
              </div>
            </div>
          )}
          {node.isComplete && node.returnValue && (
            <div className="text-xs mt-2 font-mono font-bold px-2 py-0.5 rounded bg-green-500/10 text-green-400 border border-green-500/20">
              → {node.returnValue}
            </div>
          )}
          {node.isActive && (
            <span className="absolute -right-1 -top-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500"></span>
            </span>
          )}
        </motion.div>

        {node.children.length > 0 && (
          <div className="flex gap-4 mt-8 relative">
            {/* Simple CSS lines for tree branches */}
            <div className="absolute -top-8 left-1/2 w-0.5 h-8 bg-gray-700 -translate-x-1/2 z-0" />
            <div className="absolute -top-4 left-0 right-0 h-0.5 bg-gray-700 z-0" 
                 style={{ left: "25%", right: "25%" }} />
                 
            {node.children.map((child) => (
              <div key={child.id} className="relative pt-4">
                <div className="absolute top-0 left-1/2 w-0.5 h-4 bg-gray-700 -translate-x-1/2 z-0" />
                {renderNode(child)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full w-full flex flex-col bg-gray-950 overflow-hidden relative">
      <div className="flex items-center px-4 py-2 bg-gray-900/80 border-b border-gray-800 text-sm text-gray-300 font-medium z-10">
        <svg className="w-4 h-4 mr-2 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
        </svg>
        Call Tree
      </div>
      
      <div className="flex-1 relative z-0 overflow-hidden bg-[#0a0a0a] cursor-grab active:cursor-grabbing">
        <TransformWrapper
          initialScale={1}
          minScale={0.1}
          maxScale={5}
          centerOnInit={true}
          wheel={{ step: 0.1 }}
        >
          {({ zoomIn, zoomOut, resetTransform }) => (
            <>
              <div className="absolute bottom-6 right-6 z-50 flex flex-col gap-2 bg-gray-900/80 p-2 rounded-lg border border-gray-700 backdrop-blur-md shadow-xl">
                <button 
                  onClick={() => zoomIn(0.2)} 
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Zoom In"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                  </svg>
                </button>
                <button 
                  onClick={() => zoomOut(0.2)} 
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Zoom Out"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM13 10H7" />
                  </svg>
                </button>
                <div className="w-full h-px bg-gray-700 my-1"></div>
                <button 
                  onClick={() => resetTransform()} 
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-800 rounded transition-colors"
                  title="Reset View"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                  </svg>
                </button>
              </div>
              <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }}>
                <div className="p-16 min-w-full min-h-full flex justify-center items-start">
                  {traces.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-gray-600 font-medium">
                      Run code to generate trace
                    </div>
                  ) : tree && tree.children.length > 0 ? (
                    renderNode(tree, true)
                  ) : (
                    <div className="h-full flex items-center justify-center text-gray-600 font-medium">
                      No recursive calls yet
                    </div>
                  )}
                </div>
              </TransformComponent>
            </>
          )}
        </TransformWrapper>
        
        {/* Aesthetic background glow */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-500/5 blur-[100px] pointer-events-none rounded-full" />
      </div>
    </div>
  );
}
