"use client";

import React from "react";
import { useTraceStore } from "@/store/useTraceStore";

export function OutputConsole() {
  const output = useTraceStore((state) => state.output);
  const error = useTraceStore((state) => state.error);

  return (
    <div className="h-full w-full flex flex-col bg-gray-900/50 backdrop-blur overflow-hidden">
      <div className="flex items-center px-4 py-2 bg-gray-800/80 border-b border-gray-700 text-sm text-gray-300 font-medium">
        <svg className="w-4 h-4 mr-2 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        Output
      </div>
      <div className="flex-1 overflow-auto p-4 font-mono text-sm">
        {error ? (
          <div className="text-red-400 whitespace-pre-wrap">{error}</div>
        ) : output ? (
          <div className="text-green-300 whitespace-pre-wrap">{output}</div>
        ) : (
          <div className="text-gray-600 italic">Run code to see output...</div>
        )}
      </div>
    </div>
  );
}
