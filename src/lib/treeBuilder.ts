/**
 * Exact call-tree construction from uid-tagged trace steps.
 *
 * The server (/api/trace) tags every function invocation with a globally
 * unique, monotonically-increasing uid and sends the full uid-tagged stack
 * with every step. Call/return events are derived here by diffing the uid
 * lists of consecutive steps (a prefix diff is exact because a stack only
 * changes at its top):
 *   - a uid present in the previous step but not the current one => returned
 *   - a uid present in the current step but not the previous one => called
 *
 * The FULL tree is built exactly once per run. Playback never rebuilds it:
 *   - node visible  iff callStepIndex   <= currentStep
 *   - node complete iff returnStepIndex != null && returnStepIndex <= currentStep
 *   - node active   iff it is the top frame of the current step's stack
 *
 * This module is pure (no React/Next imports) so verification scripts can
 * import it directly.
 */

export interface RawStackFrame {
  uid: number;
  functionName: string;
  variables: Record<string, string>;
}

export interface RawTraceStep {
  functionName: string;
  line: number;
  localVariables: Record<string, string>;
  stack: RawStackFrame[];
  stdout?: string;
}

export interface StdoutChunk {
  stepIndex: number;
  text: string;
}

export interface CallNode {
  uid: number;
  name: string;
  /** Variable snapshot at the first step this invocation appeared on the stack. */
  argsAtCall: Record<string, string>;
  /** Latest variable snapshot observed for this invocation. */
  latestVars: Record<string, string>;
  callStepIndex: number;
  /** First step index at which this invocation is no longer on the stack (null only mid-build). */
  returnStepIndex: number | null;
  returnValue?: string;
  stdoutChunks: StdoutChunk[];
  parentUid: number | null;
  /** Children in exact call order. */
  children: CallNode[];
}

export interface TraceTree {
  /** Top-level invocations in call order (normally just `main`). */
  roots: CallNode[];
  nodeByUid: Map<number, CallNode>;
  totalNodes: number;
}

export function buildTree(
  steps: RawTraceStep[],
  returnValues: Record<number, string>
): TraceTree {
  const roots: CallNode[] = [];
  const nodeByUid = new Map<number, CallNode>();
  let prevUids: number[] = [];
  // Open invocations, bottom -> top (mirrors the live stack).
  const openStack: CallNode[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const curUids = step.stack.map((f) => f.uid);

    // Length of the common prefix between the previous and current uid stacks.
    let prefix = 0;
    while (
      prefix < prevUids.length &&
      prefix < curUids.length &&
      prevUids[prefix] === curUids[prefix]
    ) {
      prefix++;
    }

    // Frames beyond the prefix in the previous stack have returned.
    // Pop deepest-first.
    for (let j = prevUids.length - 1; j >= prefix; j--) {
      const node = openStack.pop();
      if (node) {
        node.returnStepIndex = i;
        if (returnValues[node.uid] !== undefined) {
          node.returnValue = returnValues[node.uid];
        }
      }
    }

    // Frames beyond the prefix in the current stack are new calls, in order.
    for (let j = prefix; j < curUids.length; j++) {
      const frame = step.stack[j];
      const node: CallNode = {
        uid: frame.uid,
        name: frame.functionName,
        argsAtCall: { ...frame.variables },
        latestVars: frame.variables,
        callStepIndex: i,
        returnStepIndex: null,
        stdoutChunks: [],
        parentUid: openStack.length > 0 ? openStack[openStack.length - 1].uid : null,
        children: [],
      };
      nodeByUid.set(frame.uid, node);
      if (openStack.length > 0) {
        openStack[openStack.length - 1].children.push(node);
      } else {
        roots.push(node);
      }
      openStack.push(node);
    }

    // Refresh latest variable snapshots for every live frame.
    for (let j = 0; j < step.stack.length; j++) {
      const node = nodeByUid.get(step.stack[j].uid);
      if (node) node.latestVars = step.stack[j].variables;
    }

    // Attribute stdout emitted at this step to the currently-executing frame.
    if (step.stdout && openStack.length > 0) {
      openStack[openStack.length - 1].stdoutChunks.push({
        stepIndex: i,
        text: step.stdout,
      });
    }

    prevUids = curUids;
  }

  // Execution finished: everything still open returned by the final step.
  const lastIndex = Math.max(steps.length - 1, 0);
  while (openStack.length > 0) {
    const node = openStack.pop()!;
    node.returnStepIndex = lastIndex;
    if (returnValues[node.uid] !== undefined) {
      node.returnValue = returnValues[node.uid];
    }
  }

  return { roots, nodeByUid, totalNodes: nodeByUid.size };
}

/** uid of the invocation executing at a given step (top of that step's stack). */
export function activeUidAtStep(steps: RawTraceStep[], stepIndex: number): number | null {
  const step = steps[stepIndex];
  if (!step || step.stack.length === 0) return null;
  return step.stack[step.stack.length - 1].uid;
}
