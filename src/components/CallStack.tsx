"use client";

import React from "react";
import { useTraceStore } from "@/store/useTraceStore";
import { motion, AnimatePresence } from "framer-motion";

export function CallStack() {
  const steps = useTraceStore((state) => state.steps);
  const currentStepIndex = useTraceStore((state) => state.currentStepIndex);

  const currentStep = steps[currentStepIndex];
  const stack = currentStep?.stack || [];

  return (
    <div className="h-full w-full flex flex-col bg-gray-900/50 backdrop-blur border-l border-gray-800 rounded-tr-xl overflow-hidden min-h-0">
      <div className="flex items-center px-4 py-2 bg-gray-800/80 border-b border-gray-700 text-sm text-gray-300 font-medium z-10">
        <svg className="w-4 h-4 mr-2 text-orange-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
        </svg>
        Call Stack
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 flex flex-col-reverse gap-2">
        <AnimatePresence>
          {stack.length === 0 ? (
            <div className="h-full flex items-center justify-center text-gray-600 font-medium">
              Stack is empty
            </div>
          ) : (
            stack.map((frame, index) => {
              const isTop = index === stack.length - 1;
              return (
                <motion.div
                  // uid is globally unique per invocation, so animations track
                  // the actual frame identity (not its position).
                  key={frame.uid}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className={`rounded-lg border p-3 ${
                    isTop
                      ? "bg-blue-900/20 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.15)]"
                      : "bg-gray-800/40 border-gray-700"
                  }`}
                >
                  <div className="flex justify-between items-center mb-2">
                    <div className="font-bold text-sm text-gray-200">
                      {frame.functionName}
                    </div>
                    {isTop && (
                      <span className="text-[10px] uppercase tracking-wider font-bold text-blue-400 bg-blue-900/30 px-2 py-0.5 rounded-full">
                        Active
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {Object.entries(frame.variables).map(([key, val]) => (
                      <div key={key} className="flex items-center text-xs font-mono">
                        <span className="text-purple-400 w-16 truncate">{key}</span>
                        <span className="text-gray-500 mx-1">=</span>
                        <span className="text-green-400 font-medium break-all">{String(val)}</span>
                      </div>
                    ))}
                    {Object.keys(frame.variables).length === 0 && (
                      <div className="text-xs text-gray-500 italic">No locals</div>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
