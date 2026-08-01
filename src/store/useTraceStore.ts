import { create } from "zustand";
import { generateTrace, TraceStep } from "@/lib/tracer";
import { buildTree, CallNode, TraceTree } from "@/lib/treeBuilder";

interface TraceStore {
  code: string;
  /** Raw uid-tagged steps from the server. Immutable after a run. */
  steps: TraceStep[];
  /** Full call tree, built exactly ONCE per run. Immutable after a run. */
  tree: TraceTree | null;
  output: string;
  currentStepIndex: number;
  isPlaying: boolean;
  speedMs: number;
  error: string | null;
  /** Non-fatal server notice (e.g. trace truncation). */
  notice: string | null;

  setCode: (code: string) => void;
  runCode: () => void;
  setStep: (index: number) => void;
  nextStep: () => void;
  /** Advance up to n steps in a single state update (used by Max speed). */
  advanceSteps: (n: number) => void;
  prevStep: () => void;
  togglePlay: () => void;
  setSpeed: (ms: number) => void;
}

const DEFAULT_CODE = `#include <iostream>
using namespace std;

int factorial(int n) {
    if (n <= 1) return 1;

    return n * factorial(n - 1);
}

int main() {
    cout << factorial(5);
    return 0;
}`;

export const useTraceStore = create<TraceStore>((set, get) => ({
  code: DEFAULT_CODE,
  steps: [],
  tree: null,
  output: "",
  currentStepIndex: 0,
  isPlaying: false,
  speedMs: 500,
  error: null,
  notice: null,

  setCode: (code) => set({ code }),

  runCode: async () => {
    const { code } = get();
    try {
      set({ error: null, notice: null, output: "", isPlaying: false });
      const result = await generateTrace(code);
      // Build the full tree a single time. Playback (currentStepIndex
      // changes) never touches it again.
      const tree = buildTree(result.steps, result.returnValues);
      set({
        steps: result.steps,
        tree,
        output: result.output,
        currentStepIndex: 0,
        isPlaying: false,
        error: null,
        notice: result.notice,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({ error: message, notice: null, output: "", steps: [], tree: null, isPlaying: false });
    }
  },

  setStep: (index) => {
    const { steps } = get();
    const clamped = Math.max(0, Math.min(index, Math.max(steps.length - 1, 0)));
    set({ currentStepIndex: clamped });
  },

  nextStep: () => {
    const { currentStepIndex, steps } = get();
    if (currentStepIndex < steps.length - 1) {
      set({ currentStepIndex: currentStepIndex + 1 });
    } else {
      set({ isPlaying: false });
    }
  },

  advanceSteps: (n) => {
    const { currentStepIndex, steps } = get();
    const last = steps.length - 1;
    if (currentStepIndex >= last) {
      set({ isPlaying: false });
      return;
    }
    const next = Math.min(currentStepIndex + n, last);
    set({ currentStepIndex: next, ...(next >= last ? { isPlaying: false } : {}) });
  },

  prevStep: () => {
    const { currentStepIndex } = get();
    if (currentStepIndex > 0) {
      set({ currentStepIndex: currentStepIndex - 1 });
    }
  },

  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),

  setSpeed: (speedMs) => set({ speedMs }),
}));

export type { CallNode, TraceTree };
