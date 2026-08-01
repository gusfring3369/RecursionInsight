"use client";

import React, { useEffect, useMemo, useRef } from "react";
import CodeMirror, { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { cpp } from "@codemirror/lang-cpp";
import { useTraceStore } from "@/store/useTraceStore";
import { EditorView, Decoration, DecorationSet } from "@codemirror/view";
import { StateField, StateEffect } from "@codemirror/state";

/** Effect carrying the 1-based executing line (or 0 to clear). */
const setExecutingLine = StateEffect.define<number>();

const executingLineDeco = Decoration.line({ class: "cm-executing-line" });

/**
 * CodeMirror-native executing-line highlight: a StateField holding a line
 * Decoration. Tracks document changes and stays glued to the correct line
 * regardless of wrapping, zoom, or font metrics (unlike a pixel-positioned
 * overlay).
 */
const executingLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setExecutingLine)) {
        const line = e.value;
        if (line >= 1 && line <= tr.state.doc.lines) {
          const from = tr.state.doc.line(line).from;
          deco = Decoration.set([executingLineDeco.range(from)]);
        } else {
          deco = Decoration.none;
        }
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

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
  ".cm-executing-line": {
    backgroundColor: "rgba(59, 130, 246, 0.25)",
    outline: "1px solid rgba(59, 130, 246, 0.6)",
  },
});

export function Editor() {
  const code = useTraceStore((state) => state.code);
  const setCode = useTraceStore((state) => state.setCode);
  const steps = useTraceStore((state) => state.steps);
  const currentStepIndex = useTraceStore((state) => state.currentStepIndex);

  const activeLine = steps[currentStepIndex]?.line ?? 0;

  const cmRef = useRef<ReactCodeMirrorRef>(null);

  const extensions = useMemo(() => [cpp(), customTheme, executingLineField], []);

  // Push the executing line into the editor and keep it scrolled into view.
  useEffect(() => {
    const view = cmRef.current?.view;
    if (!view) return;
    const effects: StateEffect<unknown>[] = [setExecutingLine.of(activeLine)];
    if (activeLine >= 1 && activeLine <= view.state.doc.lines) {
      const pos = view.state.doc.line(activeLine).from;
      effects.push(EditorView.scrollIntoView(pos, { y: "center" }));
    }
    view.dispatch({ effects });
  }, [activeLine, code]);

  return (
    <div className="h-full w-full flex flex-col bg-gray-900/50 backdrop-blur border-r border-gray-800 rounded-tl-xl overflow-hidden min-h-0">
      <div className="flex items-center px-4 py-2 bg-gray-800/80 border-b border-gray-700 text-sm text-gray-300 font-medium">
        <svg className="w-4 h-4 mr-2 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
        </svg>
        Source Code
      </div>
      <div className="flex-1 min-h-0 overflow-auto relative">
        <CodeMirror
          ref={cmRef}
          value={code}
          height="100%"
          theme="dark"
          extensions={extensions}
          onChange={(value) => setCode(value)}
          className="h-full font-mono text-sm"
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightActiveLine: false,
          }}
        />
      </div>
    </div>
  );
}
