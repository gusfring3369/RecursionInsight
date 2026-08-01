import { RawTraceStep } from "./treeBuilder";

export type { RawStackFrame as StackFrame, RawTraceStep as TraceStep } from "./treeBuilder";

export interface TraceResult {
  steps: RawTraceStep[];
  output: string;
  returnValues: Record<number, string>;
  /** Non-fatal server notice (e.g. "trace truncated at N steps"). */
  notice: string | null;
}

/**
 * Fetch a uid-tagged trace from the server. No client-side event inference
 * happens here: the server sends the exact stack (with unique invocation
 * uids) for every step, and treeBuilder.ts derives calls/returns exactly by
 * diffing consecutive uid stacks.
 */
export async function generateTrace(code: string): Promise<TraceResult> {
  const response = await fetch('/api/trace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Compilation or execution failed.");
  }

  if (data.error) {
    throw new Error(data.error);
  }

  return {
    steps: data.traces as RawTraceStep[],
    output: data.stdout || "",
    returnValues: data.returnValues || {},
    notice: data.notice || null
  };
}
