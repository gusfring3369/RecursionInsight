/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports --
 * JSCPP is an untyped CommonJS library; its runtime objects (scopes, memory
 * cells, interpreter visitors) have no type declarations, so interop here is
 * necessarily `any`-based. */
import { NextResponse } from 'next/server';
const JSCPP = require('JSCPP');

function formatVariable(val: any): string {
    if (val === undefined || val === null) {
        return "undefined";
    }
    if (typeof val === 'object') {
        if (Array.isArray(val)) {
            return `[${val.join(', ')}]`;
        }
        // Handle C-style string arrays (char*)
        if (val.target !== undefined && Array.isArray(val.target)) {
            if (val.target.length > 0 && val.target[0] && val.target[0].t && val.target[0].t.name === 'char') {
                let str = "";
                for (let i = 0; i < val.target.length; i++) {
                    if (val.target[i].v === 0) break;
                    str += String.fromCharCode(val.target[i].v);
                }
                return `"${str}"`;
            }
        }

        // In JSCPP, complex types might have a primitive representation or just be an object.
        if (val.target !== undefined && typeof val.target === 'object' && val.target.v !== undefined) {
            return formatVariable(val.target.v);
        }
        // Attempt to extract values from JSCPP's memory representation if possible
        if (val.v !== undefined) {
             return formatVariable(val.v);
        }
        try {
            return JSON.stringify(val);
        } catch {
            return "[Object]";
        }
    }
    return String(val);
}

export async function POST(req: Request) {
  try {
    const { code } = await req.json();
    if (!code) {
      return NextResponse.json({ error: "Code is required" }, { status: 400 });
    }

    let output = "";
    let stepStdout = "";

    // Return values keyed by the invocation's globally-unique id (uid).
    // Two invocations with identical arguments (e.g. fib(2) called twice
    // inside fib(5)) are distinct uids, so they can never collide.
    const returnValues: Record<number, string> = {};
    let uidCounter = 0;

    // Assign a monotonically-increasing unique invocation id to a function
    // scope the first time it is seen (either in a step snapshot or in the
    // return-statement hook). The scope object lives for the duration of the
    // invocation, so tagging it gives exact invocation identity.
    const getUid = (scope: any): number => {
        if (scope.__uid === undefined) {
            scope.__uid = uidCounter++;
        }
        return scope.__uid;
    };

    let mydebugger: any;
    try {
      mydebugger = JSCPP.run(code, "", {
        debug: true,
        stdio: {
            write: (s: string) => {
                output += s;
                stepStdout += s;
            }
        }
      });

      if (mydebugger.rt && mydebugger.rt.interp) {
          const originalReturn = mydebugger.rt.interp.visitors.JumpStatement_return;
          mydebugger.rt.interp.visitors.JumpStatement_return = function*(interp: any, s: any, param: any) {
              const result = yield* originalReturn.call(this, interp, s, param);
              if (result && result[0] === "return" && result.length > 1) {
                  const retValue = result[1];
                  const scopes = mydebugger.rt.scope;
                  for (let i = scopes.length - 1; i >= 0; i--) {
                      const sScope = scopes[i];
                      if (sScope.$name && sScope.$name.startsWith('function ')) {
                          returnValues[getUid(sScope)] = formatVariable(retValue);
                          break;
                      }
                  }
              }
              return result;
          }
      }
    } catch (e: any) {
      return NextResponse.json({ error: e.message || "Compilation failed" }, { status: 400 });
    }

    const traces = [];
    let done = false;
    let stepCount = 0;

    while (!done && stepCount < 20000) { // Safety limit to avoid infinite loops
      done = mydebugger.next();
      if (done !== false) break;

      const node = mydebugger.nextNode();
      if (!node) continue;

      const line_num = node.sLine;
      if (!line_num) continue;

      let func_name = "global";
      let vars: Record<string, any> = {};
      const stack = [];

      const scopes = mydebugger.rt.scope;
      if (scopes && scopes.length > 0) {
        // Collect stack frames (functions)
        for (let i = 0; i < scopes.length; i++) {
            const s = scopes[i];
            if (s.$name && s.$name.startsWith('function ')) {
                const name = s.$name.replace('function ', '');

                const frameVars: Record<string, any> = {};
                let endIdx = scopes.length;
                for (let j = i + 1; j < scopes.length; j++) {
                    if (scopes[j].$name && scopes[j].$name.startsWith('function ')) {
                        endIdx = j;
                        break;
                    }
                }

                // Collect variables backwards from endIdx - 1 down to i
                for (let j = endIdx - 1; j >= i; j--) {
                    const innerS = scopes[j];
                    if (innerS.variables) {
                        for (const v in innerS.variables) {
                            if (!(v in frameVars)) {
                                frameVars[v] = formatVariable(innerS.variables[v].v);
                            }
                        }
                    }
                }

                stack.push({ uid: getUid(s), functionName: name, variables: frameVars });
            }
        }

        if (stack.length > 0) {
            func_name = stack[stack.length - 1].functionName;
            vars = stack[stack.length - 1].variables || {};
        }
      }

      // Filter out identical adjacent traces to reduce payload size.
      // CRITICAL: the comparison includes the FULL stack (every frame's uid
      // and variables), so a stack-composition change (a call or a return,
      // even one that keeps the same depth/function name) can NEVER be
      // swallowed by the dedup.
      const currentTraceStr = JSON.stringify({ line: line_num, stack });
      if (traces.length > 0 && !stepStdout) {
          const prev = traces[traces.length - 1];
          const prevTraceStr = JSON.stringify({ line: prev.line, stack: prev.stack });
          if (currentTraceStr === prevTraceStr && !prev.stdout) {
              continue; // Skip identical consecutive traces
          }
      }

      traces.push({
         functionName: func_name,
         line: line_num,
         localVariables: vars,
         stack: stack,
         stdout: stepStdout
      });

      stepStdout = "";
      stepCount++;
    }

    return NextResponse.json({
      traces: traces,
      stdout: output,
      returnValues: returnValues
    });

  } catch (err: any) {
    return NextResponse.json({ error: "Server error: " + err.message }, { status: 500 });
  }
}
