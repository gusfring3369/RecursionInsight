#!/usr/bin/env node
/**
 * End-to-end trace/tree correctness verification for RecursionInsight.
 *
 * For each program in the matrix, POSTs the code to the running dev server's
 * /api/trace endpoint and builds the call tree with the REAL client tree
 * builder (imported directly from src/lib/treeBuilder.ts via Node's native
 * type stripping), then asserts:
 *   (a) total invocation count is exactly the mathematically expected number
 *   (b) every node's return value is correct
 *   (c) parent-child relationships are correct (specific path spot checks)
 *   (d) children appear in exact call order
 *
 * Usage: node scripts/verify-trace.mjs [base_url]   (default http://localhost:3000)
 */

import { buildTree } from "../src/lib/treeBuilder.ts";

const BASE_URL = process.argv[2] || "http://localhost:3000";

let failures = 0;
let checks = 0;

function assert(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.error(`  FAIL: ${msg}`);
  } else {
    console.log(`  ok:   ${msg}`);
  }
}

function boolEq(actual, expected) {
  // JSCPP may format C++ bools as 0/1 or false/true.
  const truthy = ["1", "true"];
  const falsy = ["0", "false"];
  return (expected ? truthy : falsy).includes(String(actual));
}

async function trace(code) {
  const res = await fetch(`${BASE_URL}/api/trace`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function buildFor(code) {
  const data = await trace(code);
  const tree = buildTree(data.traces, data.returnValues);
  return { tree, data };
}

/** All nodes named `name`, in call (uid) order. */
function nodesNamed(tree, name) {
  return [...tree.nodeByUid.values()]
    .filter((n) => n.name === name)
    .sort((a, b) => a.uid - b.uid);
}

function argN(node) {
  return node.argsAtCall.n;
}

// ---------------------------------------------------------------------------
// 1. factorial(5): main + factorial n=5..1 (chain), returns 120,24,6,2,1
// ---------------------------------------------------------------------------
async function verifyFactorial() {
  console.log("\n=== factorial(5) ===");
  const { tree } = await buildFor(`#include <iostream>
using namespace std;
int factorial(int n) {
    if (n <= 1) return 1;
    return n * factorial(n - 1);
}
int main() {
    cout << factorial(5);
    return 0;
}`);

  assert(tree.totalNodes === 6, `total invocations = 6 (main + 5 factorial), got ${tree.totalNodes}`);
  assert(tree.roots.length === 1 && tree.roots[0].name === "main", "single root is main");

  const facts = nodesNamed(tree, "factorial");
  assert(facts.length === 5, `5 factorial invocations, got ${facts.length}`);

  // Chain: main -> f(5) -> f(4) -> f(3) -> f(2) -> f(1)
  const expectedReturns = { 5: "120", 4: "24", 3: "6", 2: "2", 1: "1" };
  let parent = tree.roots[0];
  for (const n of [5, 4, 3, 2, 1]) {
    assert(parent.children.length === 1, `parent of factorial(${n}) has exactly 1 child`);
    const node = parent.children[0];
    assert(node.name === "factorial" && argN(node) === String(n), `chain node is factorial(n=${n}), got ${node.name}(n=${argN(node)})`);
    assert(node.returnValue === expectedReturns[n], `factorial(${n}) returns ${expectedReturns[n]}, got ${node.returnValue}`);
    parent = node;
  }
  assert(parent.children.length === 0, "factorial(1) is a leaf");
}

// ---------------------------------------------------------------------------
// 2. fib(5): 15 fib invocations + main. Counts per arg: 5:1, 4:1, 3:2, 2:3, 1:5, 0:3.
//    Distinct-uid check: all three fib(2) nodes exist separately, each returns 1.
// ---------------------------------------------------------------------------
async function verifyFib() {
  console.log("\n=== fib(5) ===");
  const { tree } = await buildFor(`#include <iostream>
using namespace std;
int fib(int n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);
}
int main() {
    cout << fib(5);
    return 0;
}`);

  assert(tree.totalNodes === 16, `total invocations = 16 (main + 15 fib), got ${tree.totalNodes}`);
  const fibs = nodesNamed(tree, "fib");
  assert(fibs.length === 15, `15 fib invocations, got ${fibs.length}`);

  const countByArg = {};
  for (const f of fibs) countByArg[argN(f)] = (countByArg[argN(f)] || 0) + 1;
  const expectedCounts = { 5: 1, 4: 1, 3: 2, 2: 3, 1: 5, 0: 3 };
  for (const [arg, cnt] of Object.entries(expectedCounts)) {
    assert(countByArg[arg] === cnt, `fib(${arg}) called ${cnt} times, got ${countByArg[arg] ?? 0}`);
  }

  // Return values: fib(0)=0, fib(1)=1, fib(2)=1, fib(3)=2, fib(4)=3, fib(5)=5
  const expectedReturns = { 0: "0", 1: "1", 2: "1", 3: "2", 4: "3", 5: "5" };
  for (const f of fibs) {
    assert(
      f.returnValue === expectedReturns[argN(f)],
      `fib(${argN(f)}) [uid ${f.uid}] returns ${expectedReturns[argN(f)]}, got ${f.returnValue}`
    );
  }

  // Distinct uids for identical args: the 3 fib(2) nodes are separate nodes.
  const fib2s = fibs.filter((f) => argN(f) === "2");
  assert(new Set(fib2s.map((f) => f.uid)).size === 3, "the three fib(2) invocations have 3 distinct uids");
  assert(fib2s.every((f) => f.returnValue === "1"), "every distinct fib(2) node returns 1");
  // ...and they hang off different parents: fib(3), fib(3), fib(4)
  const fib2Parents = fib2s.map((f) => {
    const p = tree.nodeByUid.get(f.parentUid);
    return `${p.name}(${argN(p)})`;
  }).sort();
  assert(
    JSON.stringify(fib2Parents) === JSON.stringify(["fib(3)", "fib(3)", "fib(4)"]),
    `fib(2) parents are [fib(3), fib(3), fib(4)], got [${fib2Parents}]`
  );

  // Structure + call order: fib(5) children are [fib(4), fib(3)] in that order.
  const root = tree.roots[0];
  assert(root.name === "main" && root.children.length === 1, "main has exactly 1 child");
  const f5 = root.children[0];
  assert(argN(f5) === "5", "main's child is fib(5)");
  assert(
    f5.children.length === 2 && argN(f5.children[0]) === "4" && argN(f5.children[1]) === "3",
    `fib(5) children in call order [fib(4), fib(3)], got [${f5.children.map((c) => `fib(${argN(c)})`)}]`
  );
  const f4 = f5.children[0];
  assert(
    f4.children.length === 2 && argN(f4.children[0]) === "3" && argN(f4.children[1]) === "2",
    "fib(4) children in call order [fib(3), fib(2)]"
  );
  // Deep path spot check: fib(5) -> fib(4) -> fib(3) -> fib(2) -> fib(1)
  const f3 = f4.children[0];
  assert(
    f3.children.length === 2 && argN(f3.children[0]) === "2" && argN(f3.children[1]) === "1",
    "fib(3) (under fib(4)) children in call order [fib(2), fib(1)]"
  );
  const f2 = f3.children[0];
  assert(
    f2.children.length === 2 && argN(f2.children[0]) === "1" && argN(f2.children[1]) === "0",
    "fib(2) children in call order [fib(1), fib(0)]"
  );
  // Every fib(1)/fib(0) is a leaf.
  assert(
    fibs.filter((f) => argN(f) === "1" || argN(f) === "0").every((f) => f.children.length === 0),
    "all fib(1)/fib(0) nodes are leaves"
  );
}

// ---------------------------------------------------------------------------
// 3. Mutual recursion isEven(5): isEven(5)->isOdd(4)->isEven(3)->isOdd(2)->isEven(1)->isOdd(0)
// ---------------------------------------------------------------------------
async function verifyMutual() {
  console.log("\n=== mutual recursion isEven(5)/isOdd ===");
  const { tree } = await buildFor(`#include <iostream>
using namespace std;
bool isOdd(int n);
bool isEven(int n) {
    if (n == 0) return true;
    return isOdd(n - 1);
}
bool isOdd(int n) {
    if (n == 0) return false;
    return isEven(n - 1);
}
int main() {
    cout << (isEven(5) ? "even" : "odd");
    return 0;
}`);

  assert(tree.totalNodes === 7, `total invocations = 7 (main + 6 alternating), got ${tree.totalNodes}`);
  // Alternating chain, all returning false (5 is odd).
  const chain = [
    ["isEven", "5"], ["isOdd", "4"], ["isEven", "3"],
    ["isOdd", "2"], ["isEven", "1"], ["isOdd", "0"],
  ];
  let parent = tree.roots[0];
  assert(parent.name === "main", "root is main");
  for (const [name, arg] of chain) {
    assert(parent.children.length === 1, `parent of ${name}(${arg}) has exactly 1 child`);
    const node = parent.children[0];
    assert(node.name === name && argN(node) === arg, `chain node is ${name}(n=${arg}), got ${node.name}(n=${argN(node)})`);
    assert(boolEq(node.returnValue, false), `${name}(${arg}) returns false, got ${node.returnValue}`);
    parent = node;
  }
  assert(parent.children.length === 0, "isOdd(0) is a leaf");
}

// ---------------------------------------------------------------------------
// 4. 3-way branching f(n) = n<=0 ? 1 : f(n-1)+f(n-1)+f(n-1), n=2
//    13 f invocations (1 + 3 + 9) + main. f(0)=1, f(1)=3, f(2)=9.
// ---------------------------------------------------------------------------
async function verifyThreeWay() {
  console.log("\n=== 3-way branching f(2) ===");
  const { tree } = await buildFor(`#include <iostream>
using namespace std;
int f(int n) {
    if (n <= 0) return 1;
    return f(n - 1) + f(n - 1) + f(n - 1);
}
int main() {
    cout << f(2);
    return 0;
}`);

  assert(tree.totalNodes === 14, `total invocations = 14 (main + 13 f), got ${tree.totalNodes}`);
  const fs = nodesNamed(tree, "f");
  assert(fs.length === 13, `13 f invocations (1+3+9), got ${fs.length}`);

  const root = tree.roots[0];
  const f2 = root.children[0];
  assert(root.children.length === 1 && argN(f2) === "2", "main -> f(2)");
  assert(f2.returnValue === "9", `f(2) returns 9, got ${f2.returnValue}`);
  assert(f2.children.length === 3, `f(2) has exactly 3 children, got ${f2.children.length}`);
  for (const [i, c] of f2.children.entries()) {
    assert(argN(c) === "1", `f(2) child #${i + 1} is f(1)`);
    assert(c.returnValue === "3", `f(1) [child #${i + 1}] returns 3, got ${c.returnValue}`);
    assert(c.children.length === 3, `f(1) [child #${i + 1}] has exactly 3 children`);
    for (const g of c.children) {
      assert(argN(g) === "0" && g.returnValue === "1" && g.children.length === 0,
        `grandchild f(0) is a leaf returning 1 (got f(${argN(g)}) -> ${g.returnValue})`);
    }
  }
  // Call order: the 3 children were called left-to-right => ascending uid.
  const uids = f2.children.map((c) => c.uid);
  assert(uids[0] < uids[1] && uids[1] < uids[2], "f(2) children are in call order (ascending uid)");
}

// ---------------------------------------------------------------------------
// 5. sumArray (array + accumulator pattern from seed.sh):
//    sumArray(arr,5)->...->sumArray(arr,0), returns 15,10,6,3,1,0
// ---------------------------------------------------------------------------
async function verifySumArray() {
  console.log("\n=== sumArray (seed.sh accumulator/array pattern) ===");
  const { tree } = await buildFor(`#include <iostream>
using namespace std;
int sumArray(int arr[], int n) {
    if (n <= 0) return 0;
    return arr[n - 1] + sumArray(arr, n - 1);
}
int main() {
    int nums[5] = {1, 2, 3, 4, 5};
    cout << sumArray(nums, 5);
    return 0;
}`);

  assert(tree.totalNodes === 7, `total invocations = 7 (main + 6 sumArray), got ${tree.totalNodes}`);
  const expectedReturns = { 5: "15", 4: "10", 3: "6", 2: "3", 1: "1", 0: "0" };
  let parent = tree.roots[0];
  assert(parent.name === "main", "root is main");
  for (const n of [5, 4, 3, 2, 1, 0]) {
    assert(parent.children.length === 1, `parent of sumArray(n=${n}) has exactly 1 child`);
    const node = parent.children[0];
    assert(node.name === "sumArray" && argN(node) === String(n), `chain node is sumArray(n=${n}), got ${node.name}(n=${argN(node)})`);
    assert(node.returnValue === expectedReturns[n], `sumArray(n=${n}) returns ${expectedReturns[n]}, got ${node.returnValue}`);
    parent = node;
  }
  assert(parent.children.length === 0, "sumArray(n=0) is a leaf");
}

// ---------------------------------------------------------------------------
try {
  await verifyFactorial();
  await verifyFib();
  await verifyMutual();
  await verifyThreeWay();
  await verifySumArray();
} catch (e) {
  failures++;
  console.error(`\nUNEXPECTED ERROR: ${e.message}`);
}

console.log(`\n${"=".repeat(50)}`);
console.log(`${checks} assertions, ${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
