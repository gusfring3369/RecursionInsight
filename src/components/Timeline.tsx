"use client";

import React, { useEffect } from "react";
import { useTraceStore } from "@/store/useTraceStore";
import { Play, Pause, SkipBack, SkipForward, FastForward, Rewind } from "lucide-react";

export function Timeline() {
  const { 
    traces, 
    currentStepIndex, 
    isPlaying, 
    speedMs, 
    nextStep, 
    prevStep, 
    setStep, 
    togglePlay, 
    setSpeed 
  } = useTraceStore();

  const totalSteps = traces.length;

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPlaying) {
      interval = setInterval(() => {
        nextStep();
      }, speedMs);
    }
    return () => clearInterval(interval);
  }, [isPlaying, speedMs, nextStep]);

  if (totalSteps === 0) {
    return (
      <div className="h-full w-full bg-gray-900 border-t border-gray-800 flex items-center justify-center text-sm text-gray-500 rounded-b-xl">
        Awaiting Execution...
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-gray-900 border-t border-gray-800 flex flex-col px-6 py-3 rounded-b-xl">
      {/* Progress Bar */}
      <div className="flex items-center gap-4 mb-3">
        <span className="text-xs text-gray-400 font-mono w-12 text-right">
          {currentStepIndex}
        </span>
        <input
          type="range"
          min={0}
          max={totalSteps - 1}
          value={currentStepIndex}
          onChange={(e) => {
             // pause when scrubbing manually
             if (isPlaying) togglePlay();
             setStep(Number(e.target.value));
          }}
          className="flex-1 h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
        />
        <span className="text-xs text-gray-400 font-mono w-12">
          {totalSteps - 1}
        </span>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={() => { if (isPlaying) togglePlay(); setStep(0); }}
            className="p-2 text-gray-400 hover:text-white transition-colors"
            title="Jump to Start"
          >
            <Rewind size={20} />
          </button>
          
          <button
            onClick={() => { if (isPlaying) togglePlay(); prevStep(); }}
            disabled={currentStepIndex === 0}
            className="p-2 text-gray-400 hover:text-white disabled:opacity-50 transition-colors"
          >
            <SkipBack size={20} />
          </button>

          <button
            onClick={togglePlay}
            className="p-3 bg-blue-600 hover:bg-blue-500 text-white rounded-full transition-colors shadow-lg shadow-blue-500/20"
          >
            {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-1" />}
          </button>

          <button
            onClick={() => { if (isPlaying) togglePlay(); nextStep(); }}
            disabled={currentStepIndex === totalSteps - 1}
            className="p-2 text-gray-400 hover:text-white disabled:opacity-50 transition-colors"
          >
            <SkipForward size={20} />
          </button>

          <button
            onClick={() => { if (isPlaying) togglePlay(); setStep(totalSteps - 1); }}
            className="p-2 text-gray-400 hover:text-white transition-colors"
            title="Jump to End"
          >
            <FastForward size={20} />
          </button>
        </div>

        {/* Speed Control */}
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">Speed</span>
          <div className="flex bg-gray-800 rounded-lg p-1 border border-gray-700">
            {[1000, 500, 200, 50].map((speed) => (
              <button
                key={speed}
                onClick={() => setSpeed(speed)}
                className={`px-3 py-1 text-xs rounded-md font-mono transition-colors ${
                  speedMs === speed
                    ? "bg-gray-700 text-white shadow-sm"
                    : "text-gray-400 hover:text-gray-200"
                }`}
              >
                {speed === 1000 ? "1x" : speed === 500 ? "2x" : speed === 200 ? "5x" : "Max"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
