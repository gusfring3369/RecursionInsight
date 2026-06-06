"use client";

import React, { useEffect, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { cpp } from "@codemirror/lang-cpp";
import { useTraceStore } from "@/store/useTraceStore";
import { EditorView } from "@codemirror/view";

export function Editor() {
  const code = useTraceStore((state) => state.code);
  const setCode = useTraceStore((state) => state.setCode);
  const traces = useTraceStore((state) => state.traces);
  const currentStepIndex = useTraceStore((state) => state.currentStepIndex);

  const activeLine = traces[currentStepIndex]?.line || -1;

  // CodeMirror theme customization
  const customTheme = EditorView.theme({
    "&": {
      fontSize: "14px",
      backgroundColor: "transparent",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(255, 255, 255, 0.05)",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "rgba(255, 255, 255, 0.05)",
    },
    // The currently executing line
    ".executing-line": {
      backgroundColor: "rgba(59, 130, 246, 0.3) !important",
      outline: "1px solid rgba(59, 130, 246, 0.8)",
    }
  });

  const activeLineExtension = EditorView.updateListener.of((update) => {
    // A placeholder for logic if we want to manually push styles.
    // However, an easier way is to use line decoration in CodeMirror 6.
  });

  // Simple implementation for highlighting the active line using line class
  const highlightLine = EditorView.theme({
      // We will inject a dynamic class via a separate extension if needed, 
      // but for simplicity we can just rely on the React component re-rendering
      // and passing a class to the active line.
  });

  return (
    <div className="h-full w-full flex flex-col bg-gray-900/50 backdrop-blur border-r border-gray-800 rounded-tl-xl overflow-hidden">
      <div className="flex items-center px-4 py-2 bg-gray-800/80 border-b border-gray-700 text-sm text-gray-300 font-medium">
        <svg className="w-4 h-4 mr-2 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
        </svg>
        Source Code
      </div>
      <div className="flex-1 overflow-auto relative">
        <CodeMirror
          value={code}
          height="100%"
          theme="dark"
          extensions={[cpp(), customTheme]}
          onChange={(value) => setCode(value)}
          className="h-full font-mono text-sm"
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightActiveLine: false,
          }}
        />
        {/* Simple overlay for line highlighting, assuming typical line height of 21px */}
        {activeLine > 0 && (
          <div 
            className="absolute left-0 right-0 h-[21px] bg-blue-500/20 border-y border-blue-500/40 pointer-events-none transition-all duration-200 z-10"
            style={{ top: `${(activeLine - 1) * 21 + 4}px` }}
          />
        )}
      </div>
    </div>
  );
}
