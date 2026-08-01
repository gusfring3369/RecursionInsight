# GDB Python tracer for RecursionInsight.
#
# Runs inside `gdb --batch -nx -x gdb-tracer.py <binary>` and produces a JSON
# trace with the exact protocol the client tree-builder expects:
#
#   steps:        [{ line, stack: [{uid, functionName, variables}], stdout }]
#   returnValues: { uid: formattedValue }   (omitted for void/unavailable)
#   truncated:    bool
#   notice:       string | null             (non-fatal, shown in the UI)
#
# Invocation identity (uid): a fresh uid is assigned when a new frame appears
# on the user-frame stack; frames are identified positionally by prefix-diffing
# (frame-base address, function name) lists between consecutive stops. A frame
# base can be reused after a pop, but a pop/push between two observed stops is
# impossible: line-granular stepping always observes the caller between an
# inner return and the next call.
#
# Return values are captured exactly with gdb.FinishBreakpoint (internal,
# non-stopping) created the first time each invocation is observed.
#
# Only the user's source file is traced. Functions from system headers are
# skipped via `skip` rules plus a `finish` fallback if we still land in one.
#
# Config via environment:
#   TRACE_SRC        absolute path of the user source file (main.cpp)
#   TRACE_OUT        path to write the JSON result
#   TRACE_STDOUT     path the inferior's stdout is redirected to
#   TRACE_MAX_STEPS  max recorded steps (default 3000)
#   TRACE_WALL_SECS  soft wall-clock budget in seconds (default 12)

import gdb  # type: ignore
import json
import os
import re
import time

SRC = os.environ["TRACE_SRC"]
OUT = os.environ["TRACE_OUT"]
STDOUT_FILE = os.environ["TRACE_STDOUT"]
MAX_STEPS = int(os.environ.get("TRACE_MAX_STEPS", "3000"))
WALL_SECS = float(os.environ.get("TRACE_WALL_SECS", "12"))
MAX_OPS = MAX_STEPS * 25
MAX_VARS_PER_FRAME = 16
MAX_VALUE_CHARS = 100

SRC_BASE = os.path.basename(SRC)

steps = []
return_values = {}
uid_counter = 0
# Shadow stack mirroring live user frames, bottom -> top: [((base, name), uid)]
shadow = []
# uids whose RetBP fired: authoritatively returned, even if a new invocation
# reuses the identical frame base + function name before the next stop
# (return-then-call on one source line never stops in the caller between).
dead_uids = set()
truncated = False
notice = None

signal_seen = {"name": None}


def on_stop(event):
    sig = getattr(event, "stop_signal", None)
    if sig and sig not in ("SIGTRAP", "0", 0):
        signal_seen["name"] = str(sig)


gdb.events.stop.connect(on_stop)


def fmt_val(v):
    """Stringify a gdb.Value compactly; truncate long containers sensibly."""
    try:
        s = v.format_string(
            raw=False,
            pretty_arrays=False,
            pretty_structs=False,
            max_elements=8,
            max_depth=2,
            repeat_threshold=8,
        )
    except Exception:
        try:
            s = str(v)
        except Exception:
            return "<unavailable>"
    s = re.sub(r"\s+", " ", s).strip()
    # Compact libstdc++ pretty-printer prefixes:
    #   "std::vector of length 4, capacity 4 = {...}"  ->  "{...} (size 4)"
    #   "std::map with 2 elements = {...}"             ->  "{...} (size 2)"
    m = re.match(r"^std::[\w:]+ (?:of length|with) (\d+)[^=]*= (.*)$", s)
    if m:
        s = f"{m.group(2)} (size {m.group(1)})"
    if len(s) > MAX_VALUE_CHARS:
        s = s[: MAX_VALUE_CHARS - 3] + "..."
    return s


def display_name(full_name):
    """UI display name: strip class/namespace qualifiers (identity is uid)."""
    # Avoid mangling operator<< etc.; user functions are plain or Class::method.
    full_name = re.sub(r"\[abi:[^\]]*\]", "", full_name)
    if "(" in full_name:
        full_name = full_name.split("(")[0]
    return full_name.rsplit("::", 1)[-1] or full_name


def frame_function(frame):
    try:
        return frame.function()
    except gdb.error:
        return None


def is_user_function(fn):
    if fn is None or fn.symtab is None:
        return False
    try:
        fname = fn.symtab.fullname() or fn.symtab.filename
    except Exception:
        fname = fn.symtab.filename
    return bool(fname) and os.path.basename(fname) == SRC_BASE


def user_frames_bottom_up():
    """All live frames defined in the user source, bottom (oldest) -> top."""
    out = []
    f = gdb.newest_frame()
    while f is not None:
        fn = frame_function(f)
        if is_user_function(fn):
            out.append((f, fn))
        try:
            f = f.older()
        except gdb.error:
            break
    out.reverse()
    return out


def frame_base(frame):
    """Stable per-invocation identifier: frame pointer (rbp, -O0 build)."""
    try:
        return int(frame.read_register("rbp"))
    except Exception:
        try:
            return int(frame.pc())
        except Exception:
            return -1


def frame_variables(frame):
    """Args + locals of the blocks at the current PC, inner scopes shadowing outer."""
    out = {}
    try:
        block = frame.block()
    except Exception:
        return out
    seen = set()
    while block is not None:
        for sym in block:
            if len(out) >= MAX_VARS_PER_FRAME:
                return out
            try:
                if not (sym.is_argument or sym.is_variable):
                    continue
                name = sym.name
            except Exception:
                continue
            if not name or name in seen or name == "this":
                continue
            seen.add(name)
            try:
                out[name] = fmt_val(sym.value(frame))
            except Exception:
                out[name] = "<unavailable>"
        if block.function is not None:
            break
        block = block.superblock
    return out


class RetBP(gdb.FinishBreakpoint):
    """Non-stopping finish breakpoint that records an invocation's return value."""

    def __init__(self, frame, uid):
        super().__init__(frame, internal=True)
        self.silent = True
        self.uid = uid

    def stop(self):
        try:
            rv = self.return_value
        except Exception:
            rv = None
        if rv is not None:
            return_values[str(self.uid)] = fmt_val(rv)
        dead_uids.add(self.uid)
        return False

    def out_of_scope(self):
        # Frame left without a normal return (longjmp/exception): still dead.
        dead_uids.add(self.uid)


def sync_uids(frames):
    """Prefix-diff the live user stack against the shadow stack; assign uids."""
    global uid_counter, shadow
    # Drop frames whose FinishBreakpoint already fired: they returned, even if
    # a new invocation reoccupies the same frame base with the same function.
    while shadow and shadow[-1][1] in dead_uids:
        shadow.pop()
    keys = []
    for f, fn in frames:
        keys.append((frame_base(f), fn.name))
    prefix = 0
    while prefix < len(shadow) and prefix < len(keys) and shadow[prefix][0] == keys[prefix]:
        prefix += 1
    shadow = shadow[:prefix]
    new = []
    for i in range(prefix, len(keys)):
        uid = uid_counter
        uid_counter += 1
        shadow.append((keys[i], uid))
        new.append((frames[i][0], uid))
    return new


stdout_fh = None
def read_new_stdout():
    global stdout_fh
    if stdout_fh is None:
        try:
            stdout_fh = open(STDOUT_FILE, "rb")
        except OSError:
            return ""
    try:
        data = stdout_fh.read()
        return data.decode("utf-8", errors="replace") if data else ""
    except OSError:
        return ""


def inferior_alive():
    try:
        inf = gdb.selected_inferior()
        return inf is not None and inf.is_valid() and bool(inf.threads())
    except gdb.error:
        return False


def main():
    global truncated, notice

    gdb.execute("set pagination off")
    gdb.execute("set confirm off")
    gdb.execute("set width unlimited")
    gdb.execute("set print elements 8")
    gdb.execute("set print repeats 8")
    gdb.execute("set print frame-arguments none")
    # Never step into library internals: skip std:: & friends by name and by
    # header location. A `finish` fallback below catches anything left over.
    for cmd in (
        "skip -rfu ^std::",
        "skip -rfu ^__gnu_cxx::",
        "skip -rfu ^__gnu_debug::",
        "skip -gfi /usr/include/*",
        "skip -gfi /usr/include/c++/*",
        "skip -gfi /usr/include/c++/*/*",
        "skip -gfi /usr/include/c++/*/bits/*",
        "skip -gfi /usr/include/x86_64-linux-gnu/*",
    ):
        try:
            gdb.execute(cmd, to_string=True)
        except gdb.error:
            pass
    # Unbuffered stdout so per-step chunks are attributable.
    try:
        gdb.execute("set exec-wrapper /usr/bin/stdbuf -o0 -e0", to_string=True)
    except gdb.error:
        pass

    try:
        gdb.execute("tbreak main", to_string=True)
        gdb.execute(f"run > {STDOUT_FILE} 2>&1", to_string=True)
    except gdb.error as e:
        notice = f"Failed to start program: {e}"
        finish_output()
        return

    deadline = time.time() + WALL_SECS
    ops = 0

    while True:
        if not inferior_alive():
            break
        if signal_seen["name"]:
            notice = f"Program received signal {signal_seen['name']} (execution stopped)."
            break
        if len(steps) >= MAX_STEPS:
            truncated = True
            notice = f"Trace truncated at {MAX_STEPS} steps."
            break
        if ops >= MAX_OPS or time.time() > deadline:
            truncated = True
            notice = f"Trace truncated after {len(steps)} steps (time/step budget exceeded)."
            break
        ops += 1

        try:
            newest = gdb.newest_frame()
        except gdb.error:
            break  # no stack: program exited

        newest_fn = frame_function(newest)
        if not is_user_function(newest_fn):
            # Library code slipped through the skip rules: unwind out of it.
            try:
                gdb.execute("finish", to_string=True)
            except gdb.error:
                # Outermost frame (e.g. below main after it returned): run on.
                try:
                    gdb.execute("continue", to_string=True)
                except gdb.error:
                    break
            continue

        frames = user_frames_bottom_up()
        if not frames:
            break
        for f, uid in sync_uids(frames):
            try:
                RetBP(f, uid)
            except Exception:
                pass  # value-less return event still derived from stack diff

        try:
            line = newest.find_sal().line
        except gdb.error:
            line = 0

        stack = []
        for i, (f, fn) in enumerate(frames):
            stack.append(
                {
                    "uid": shadow[i][1],
                    "functionName": display_name(fn.name),
                    "variables": frame_variables(f),
                }
            )

        chunk = read_new_stdout()

        # Skip identical adjacent steps (same line + full uid-tagged stack, no
        # stdout on either) -- exactly the old JSCPP-route dedup semantics.
        key = json.dumps({"line": line, "stack": stack}, sort_keys=True)
        if steps and not chunk:
            prev = steps[-1]
            if prev["_key"] == key and not prev["stdout"]:
                try:
                    gdb.execute("step", to_string=True)
                except gdb.error:
                    break
                continue

        steps.append({"line": line, "stack": stack, "stdout": chunk, "_key": key})

        try:
            gdb.execute("step", to_string=True)
        except gdb.error:
            break

    try:
        gdb.execute("kill", to_string=True)
    except gdb.error:
        pass
    finish_output()


def finish_output():
    for s in steps:
        s.pop("_key", None)
    with open(OUT, "w") as fh:
        json.dump(
            {
                "steps": steps,
                "returnValues": return_values,
                "truncated": truncated,
                "notice": notice,
            },
            fh,
        )


main()
