"use client";

import React, { useState } from "react";
import { useTraceStore } from "@/store/useTraceStore";

export function OutputConsole() {
  const output = useTraceStore((state) => state.output);
  const error = useTraceStore((state) => state.error);
  const notice = useTraceStore((state) => state.notice);
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="h-full w-full flex flex-col bg-gray-900/50 backdrop-blur overflow-hidden min-h-0">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand output panel" : "Collapse output panel"}
        className="flex items-center w-full px-4 py-2 bg-gray-800/80 border-b border-gray-700 text-sm text-gray-300 font-medium hover:bg-gray-800 transition-colors text-left"
      >
        <svg
          className={`w-4 h-4 mr-2 text-green-400 transition-transform ${collapsed ? "" : "rotate-90"}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        Output
      </button>
      {!collapsed && (
        <div className="flex-1 min-h-0 overflow-auto p-4 font-mono text-sm">
          {notice && !error && (
            <div className="mb-2 px-3 py-1.5 rounded border border-yellow-600/40 bg-yellow-500/10 text-yellow-300 text-xs">
              {notice}
            </div>
          )}
          {error ? (
            <div className="text-red-400 whitespace-pre-wrap">{error}</div>
          ) : output ? (
            <div className="text-green-300 whitespace-pre-wrap">{output}</div>
          ) : (
            <div className="text-gray-600 italic">Run code to see output...</div>
          )}
        </div>
      )}
    </div>
  );
}
