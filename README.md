# RecursionInsight

RecursionInsight is a powerful interactive web application designed to help developers and students visualize C++ recursion. It traces recursive function calls, maps out the call stack, tracks variable updates, and captures return values to generate an intuitive graphical representation of recursive execution.

## Architecture

The project is built using:
- **Frontend**: Next.js 15 (App Router), React, Zustand (for state management), Tailwind CSS (for styling), Framer Motion (for animations), and `react-zoom-pan-pinch` (for the interactive canvas).
- **Backend Trace Engine**: A custom `/api/trace` Next.js API route that utilizes `JSCPP` (a JavaScript-native C++ interpreter) to safely execute C++ code on the server/serverless function.
- **Trace Parsing**: We inject a custom AST (Abstract Syntax Tree) visitor into the JSCPP engine to intercept memory environments, scope creation, variable assignments, and `return` statements to map out the exact recursive call tree dynamically.

## Key Features

1. **Call Tree Canvas**: A node-based pan/zoom interface to visualize function branches.
2. **Real-time Variables**: Variables and arguments dynamically update for each distinct scope frame.
3. **Return Value Tracking**: Deep hooks into JSCPP allow intercepting and mapping returned values directly back to the visualizer tree.
4. **Call Stack & Timeline**: Linear tracing for execution steps side-by-side with the Tree view.

## Development Guide for IDEs / AI Models

If you are continuing development with another AI agent or IDE, here are some helpful notes:

- **State Management**: Most of the global UI state (including parsing trace results) is managed in `src/store/useTraceStore.ts`.
- **Tracer Logic**: The backend execution engine lives in `src/app/api/trace/route.ts`. It parses code via `JSCPP.run()` with `debug: true`. 
- **AST Hooking**: To intercept JSCPP behaviors, look at how `JumpStatement_return` is wrapped in `route.ts`.
- **Frontend Parsing**: Raw traces from the backend are normalized into `TraceData` objects inside `src/lib/tracer.ts`. If you modify the backend output, ensure `tracer.ts` maps it correctly!
- **Components**: The interactive canvas is `CallTree.tsx`. The linear stack is `CallStack.tsx`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.
