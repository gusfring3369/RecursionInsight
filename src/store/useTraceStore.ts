import { create } from "zustand";
import { TraceData, generateTrace } from "@/lib/tracer";

interface TraceStore {
  code: string;
  traces: TraceData[];
  output: string;
  returnValues: Record<string, string>;
  currentStepIndex: number;
  isPlaying: boolean;
  speedMs: number;
  error: string | null;

  setCode: (code: string) => void;
  runCode: () => void;
  setStep: (index: number) => void;
  nextStep: () => void;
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
  traces: [],
  output: "",
  returnValues: {},
  currentStepIndex: 0,
  isPlaying: false,
  speedMs: 500,
  error: null,

  setCode: (code) => set({ code }),
  
  runCode: async () => {
    const { code } = get();
    try {
      set({ error: null, output: "", isPlaying: false });
      const result = await generateTrace(code);
      set({ traces: result.traces, output: result.output, returnValues: result.returnValues, currentStepIndex: 0, isPlaying: false, error: null });
    } catch (err: any) {
      set({ error: err.message, output: "", returnValues: {}, isPlaying: false });
    }
  },

  setStep: (index) => set({ currentStepIndex: index }),

  nextStep: () => {
    const { currentStepIndex, traces } = get();
    if (currentStepIndex < traces.length - 1) {
      set({ currentStepIndex: currentStepIndex + 1 });
    } else {
      set({ isPlaying: false });
    }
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
