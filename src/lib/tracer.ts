export interface TraceData {
  id: number;
  type: "step" | "call" | "return";
  functionName: string;
  arguments: Record<string, any>;
  localVariables: Record<string, any>;
  returnValue?: any;
  depth: number;
  line: number;
  stack: StackFrame[];
  stdout?: string;
}

export interface StackFrame {
  functionName: string;
  variables: Record<string, any>;
}

export interface TraceResult {
  traces: TraceData[];
  output: string;
  returnValues: Record<string, string>;
}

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

  // Format the raw LLDB traces into our TraceData format
  const formattedTraces: TraceData[] = [];
  let stepId = 0;
  
  let lastDepth = 0;

  for (const raw of data.traces) {
    const depth = raw.depth || raw.stack.length;
    
    // Determine call type based on stack changes
    let type: "step" | "call" | "return" = "step";
    
    if (depth > lastDepth) {
      type = "call";
    } else if (depth < lastDepth) {
      type = "return";
    }
    
    // We might have multiple returns if depth jumped
    if (type === "return" && lastDepth - depth > 1) {
       for (let i = 0; i < lastDepth - depth; i++) {
         formattedTraces.push({
           id: stepId++,
           type: "return",
           functionName: raw.functionName,
           arguments: {},
           localVariables: {},
           depth: lastDepth - i,
           line: raw.line,
           stack: raw.stack
         });
       }
    }

    formattedTraces.push({
      id: stepId++,
      type: type, 
      functionName: raw.functionName,
      arguments: {},
      localVariables: raw.localVariables || {},
      depth,
      line: raw.line,
      stack: raw.stack,
      stdout: raw.stdout
    });
    
    lastDepth = depth;
  }

  // Simulate a final return to clean up the stack
  while (lastDepth > 1) {
    formattedTraces.push({
      id: stepId++,
      type: "return",
      functionName: "main",
      arguments: {},
      localVariables: {},
      depth: lastDepth - 1,
      line: -1,
      stack: []
    });
    lastDepth--;
  }

  return {
    traces: formattedTraces,
    output: data.stdout || "",
    returnValues: data.returnValues || {}
  };
}
