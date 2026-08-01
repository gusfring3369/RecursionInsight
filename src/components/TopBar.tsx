"use client";

import React from "react";
import { useTraceStore } from "@/store/useTraceStore";
import { Play } from "lucide-react";

export function TopBar() {
  const runCode = useTraceStore((state) => state.runCode);
  const error = useTraceStore((state) => state.error);

  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-gray-800 bg-gray-900/80">
      <div className="flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
          <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
        </div>
        <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-400">
          RecursionInsight
        </h1>
      </div>

      <div className="flex items-center gap-4 min-w-0">
        {error && (
          <div
            className="text-sm text-red-400 bg-red-900/20 px-3 py-1.5 rounded-md border border-red-800/50 truncate max-w-[24rem] min-w-0"
            title={error}
          >
            {error}
          </div>
        )}
        <button
          onClick={runCode}
          className="flex items-center gap-2 px-5 py-2 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white rounded-lg font-medium transition-all shadow-lg shadow-blue-500/25 active:scale-95 shrink-0"
        >
          <Play size={18} fill="currentColor" />
          Run Code
        </button>
      </div>
    </div>
  );
}
