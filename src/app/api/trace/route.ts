/**
 * /api/trace -- real-toolchain C++ trace endpoint.
 *
 * Pipeline: g++ (-g -O0 -std=c++17) compile in a per-request temp dir, then a
 * GDB Python tracer (scripts/gdb-tracer.py) steps line-by-line through the
 * user's source only and emits uid-tagged stack snapshots plus exact return
 * values (FinishBreakpoints). Compile errors are returned verbatim -- the
 * same file:line:col diagnostics gcc prints in any editor/terminal.
 *
 * The response shape is the exact protocol src/lib/treeBuilder.ts consumes:
 *   traces:       [{ functionName, line, localVariables, stack, stdout }]
 *   stdout:       full program output
 *   returnValues: { uid: value }      (absent for void/unavailable returns)
 *   notice:       string | null      (non-fatal, e.g. truncation -- UI banner)
 *   truncated:    boolean
 */
import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const COMPILE_TIMEOUT_MS = 15_000;
const TRACE_WALL_SECS = 12; // tracer's internal soft budget
const GDB_TIMEOUT_MS = 20_000; // hard kill (SIGKILL) above the soft budget
const MAX_STEPS = 3_000;
const MAX_STDOUT_BYTES = 64 * 1024;
const MAX_CODE_BYTES = 128 * 1024;

const TRACER_SCRIPT = path.join(process.cwd(), "scripts", "gdb-tracer.py");

interface TracerStep {
  line: number;
  stack: { uid: number; functionName: string; variables: Record<string, string> }[];
  stdout: string;
}

interface TracerResult {
  steps: TracerStep[];
  returnValues: Record<string, string>;
  truncated: boolean;
  notice: string | null;
}

function run(
  cmd: string,
  args: string[],
  opts: { cwd: string; timeoutMs: number; env?: NodeJS.ProcessEnv }
): Promise<{ code: number; stdout: string; stderr: string; killed: boolean }> {
  return new Promise((resolve) => {
    const child = execFile(
      cmd,
      args,
      {
        cwd: opts.cwd,
        timeout: opts.timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: 16 * 1024 * 1024,
        env: opts.env ?? process.env,
      },
      (err, stdout, stderr) => {
        const errCode = err ? (err as unknown as { code?: unknown }).code : 0;
        resolve({
          code: typeof errCode === "number" ? errCode : err ? 1 : 0,
          stdout: String(stdout),
          stderr: String(stderr),
          killed: Boolean(err && (err as { killed?: boolean }).killed),
        });
      }
    );
    void child;
  });
}

export async function POST(req: Request) {
  let workDir: string | null = null;
  try {
    const { code } = await req.json();
    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Code is required" }, { status: 400 });
    }
    if (Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) {
      return NextResponse.json({ error: "Source file too large" }, { status: 400 });
    }

    workDir = await mkdtemp(path.join(tmpdir(), "rtrace-"));
    const srcPath = path.join(workDir, "main.cpp");
    const binPath = path.join(workDir, "prog");
    await writeFile(srcPath, code, "utf8");

    // --- Compile with the real toolchain; forward real diagnostics. -------
    const compile = await run(
      "g++",
      ["-g", "-O0", "-std=c++17", "-fno-omit-frame-pointer", "-o", binPath, srcPath],
      { cwd: workDir, timeoutMs: COMPILE_TIMEOUT_MS }
    );
    if (compile.code !== 0) {
      // Show diagnostics exactly as gcc emits them, with the temp-dir prefix
      // stripped so locations read `main.cpp:12:5: error: ...`.
      const diagnostics =
        (compile.stderr || compile.stdout || "Compilation failed")
          .split(workDir + path.sep)
          .join("")
          .trim() || "Compilation failed";
      return NextResponse.json({ error: diagnostics }, { status: 400 });
    }

    // --- Trace under GDB. -------------------------------------------------
    const tracePath = path.join(workDir, "trace.json");
    const stdoutPath = path.join(workDir, "stdout.txt");
    const gdb = await run(
      "gdb",
      ["--batch", "-nx", "-x", TRACER_SCRIPT, binPath],
      {
        cwd: workDir,
        timeoutMs: GDB_TIMEOUT_MS,
        env: {
          ...process.env,
          TRACE_SRC: srcPath,
          TRACE_OUT: tracePath,
          TRACE_STDOUT: stdoutPath,
          TRACE_MAX_STEPS: String(MAX_STEPS),
          TRACE_WALL_SECS: String(TRACE_WALL_SECS),
        },
      }
    );

    let result: TracerResult;
    try {
      result = JSON.parse(await readFile(tracePath, "utf8")) as TracerResult;
    } catch {
      if (gdb.killed) {
        return NextResponse.json(
          { error: `Execution timed out after ${GDB_TIMEOUT_MS / 1000}s (infinite loop?)` },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: "Tracing failed: " + (gdb.stderr || gdb.stdout || "no trace produced").slice(0, 2000) },
        { status: 500 }
      );
    }

    // Full program stdout (the tracer streams per-step chunks from this file).
    let fullStdout = "";
    try {
      const buf = await readFile(stdoutPath);
      fullStdout = buf.subarray(0, MAX_STDOUT_BYTES).toString("utf8");
      if (buf.length > MAX_STDOUT_BYTES) {
        fullStdout += `\n... [output truncated at ${MAX_STDOUT_BYTES / 1024} KiB]`;
      }
    } catch {
      /* program produced no output */
    }

    // uid keys arrive as strings from JSON; the client indexes Record<number, string>.
    const returnValues: Record<number, string> = {};
    for (const [k, v] of Object.entries(result.returnValues)) {
      returnValues[Number(k)] = v;
    }

    const traces = result.steps.map((s) => {
      const top = s.stack.length > 0 ? s.stack[s.stack.length - 1] : null;
      return {
        functionName: top ? top.functionName : "global",
        line: s.line,
        localVariables: top ? top.variables : {},
        stack: s.stack,
        stdout: s.stdout,
      };
    });

    return NextResponse.json({
      traces,
      stdout: fullStdout,
      returnValues,
      truncated: result.truncated,
      notice: result.notice,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: "Server error: " + message }, { status: 500 });
  } finally {
    if (workDir) {
      rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
