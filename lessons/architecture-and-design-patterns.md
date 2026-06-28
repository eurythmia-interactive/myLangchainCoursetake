# Architecture & Design Patterns of the LangChain V1 Next.js App

## Problem Context

Building an LLM-powered full-stack application introduces a set of constraints that don't exist in traditional web apps: LLM initialization is expensive, database connections can't survive Next.js HMR, agent responses are asynchronous streams rather than request/response pairs, and tool failures must be communicated *back to the model* rather than thrown as exceptions. This project solves all of these problems through a small set of carefully chosen architectural patterns, layered across nine progressive lessons (L1–L9).

## High-Level Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│  PRESENTATION LAYER  (app/lX/page.tsx + components/)                 │
│  ┌────────────┐  ┌───────────────┐  ┌─────────────────────────────┐ │
│  │  AboutPanel │  │  Chat / HITL  │  │  StreamLog / ContactCard    │ │
│  └────────────┘  └───────┬───────┘  └─────────────────────────────┘ │
│                          │ SSE consumer (ReadableStream API)         │
├──────────────────────────┼───────────────────────────────────────────┤
│  API LAYER  (app/api/lX/*/route.ts)                                 │
│                          ▼                                           │
│  ┌──────────────────────────────────────────────────────────────┐    │
│  │  POST handler → agent.stream() → SSE encoder → Response      │    │
│  │  runtime = "nodejs"  |  dynamic = "force-dynamic"             │    │
│  └──────────────────────────────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────────────┤
│  DOMAIN LAYER  (lib/)                                                │
│  ┌──────────┐  ┌──────────┐  ┌────────────┐  ┌──────────────────┐   │
│  │  db.ts    │  │  llm.ts  │  │  tools/*   │  │  agents/lX.ts    │   │
│  │  (singleton│  │ (factory)│  │ (factories)│  │  (singletons)    │   │
│  │  on gThis)│  │          │  │            │  │                  │   │
│  └──────────┘  └──────────┘  └────────────┘  └──────────────────┘   │
│  ┌────────────────────┐                                              │
│  │  mcp/time_client.ts│  (MCP stdio bridge, also gThis-cached)       │
│  └────────────────────┘                                              │
├──────────────────────────────────────────────────────────────────────┤
│  DATA LAYER                                                          │
│  Chinook.db  (SQLite, mounted read-only in Docker)                   │
└──────────────────────────────────────────────────────────────────────┘
```

**The key constraint driving this layering**: Next.js App Router forces a split between Server Components (default), Client Components (`"use client"`), and Route Handlers (`route.ts`). The `lib/` layer must be importable from both server components and route handlers, so it cannot contain any browser-specific code. The `components/` layer is exclusively client-side.

## File Organization: The "Three Files Per Lesson" Convention

Each lesson L1–L9 is a self-contained vertical slice consisting of exactly three files:

| File | Role | Runtime |
|---|---|---|
| `app/lX/page.tsx` | Frontend page, composes `<Chat>` or `<ChatWithHITL>` | Client (`"use client"`) |
| `app/api/lX/chat/route.ts` | POST handler, SSE bridge | Node.js (server) |
| `lib/agents/lX.ts` | Agent factory with singleton caching | Node.js (server) |

This convention means you can study, modify, or delete any lesson in isolation. The only shared dependencies across lessons are `lib/db.ts`, `lib/llm.ts`, `lib/tools/*`, and the `components/` directory.

**Trade-off**: This creates some code duplication across route handlers (the SSE boilerplate is repeated in ~8 files). The upside is that each route handler is fully readable top-to-bottom without jumping between files. A shared `streamAgentToSSE()` utility would DRY this up but would obscure the streaming mechanics that the lessons intend to teach.

## Pattern 1: Promise-Based Singleton Caching on `globalThis`

This is the most critical pattern in the codebase. It appears in three places: `db.ts`, `mcp/time_client.ts`, and every `agents/lX.ts` file.

### The Problem

Next.js dev server uses Hot Module Replacement (HMR). When you save a file, Next.js re-evaluates the module graph. If your module creates a SQLite connection or an expensive agent at module scope, you get:

- **"Database is locked"** errors (multiple TypeORM connections to the same `.db` file)
- **Memory leaks** (orphaned agent instances accumulating on every save)
- **Race conditions** (two concurrent requests both trying to initialize the same resource)

### The Solution

Attach the initialization `Promise` to `globalThis`, which survives HMR cycles:

```typescript
// lib/db.ts
type GlobalCache = typeof globalThis & { __dbPromise?: Promise<SqlDatabase> };
const g = globalThis as GlobalCache;

export async function getDb(): Promise<SqlDatabase> {
  if (g.__dbPromise) return g.__dbPromise;
  g.__dbPromise = (async () => {
    const ds = new DataSource({
      type: "sqlite",
      database: path.join(process.cwd(), "Chinook.db"),
    });
    await ds.initialize();
    return SqlDatabase.fromDataSourceParams({ appDataSource: ds });
  })();
  return g.__dbPromise;
}
```

### Why Store the Promise, Not the Resolved Value?

Storing the `Promise` (not the `SqlDatabase`) solves the **thundering herd** problem. If three API requests hit `getDb()` simultaneously during cold start:

1. Request 1: `g.__dbPromise` is `undefined` → creates the IIFE, assigns the Promise
2. Request 2: `g.__dbPromise` is now set → returns the same Promise, `await`s it
3. Request 3: Same as Request 2

All three requests share a single initialization. If we stored the resolved value instead, Requests 2 and 3 would see `undefined` (initialization hasn't completed yet) and each trigger their own connection.

The same pattern is used in every agent file:

```typescript
// lib/agents/l1.ts
let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL1Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
    return createAgent({ model: llm, tools: [makeExecuteSqlTool()], systemPrompt: prompt });
  })();
  return _agentPromise;
}
```

**Note**: Agent singletons use a module-level `let` variable rather than `globalThis`. This works because `createAgent` doesn't open file handles or OS-level resources — it's just a JS object graph. The `globalThis` approach in `db.ts` is specifically needed because TypeORM opens a real SQLite file descriptor that the OS will lock.

**Trade-off**: Module-level `let` singletons are *not* safe across HMR in all edge cases. If Next.js decides to fully re-evaluate the module (not just hot-patch it), the `let` resets to `null` and a new agent is created. This is acceptable for agents (they're cheap to recreate) but would be catastrophic for database connections — hence the `globalThis` distinction.

## Pattern 2: The SSE Streaming Pipeline

Every chat route handler implements the same four-stage pipeline:

```
LangGraph agent.stream()
        │
        ▼  (async generator of [message, metadata] tuples)
   Message Type Discrimination
        │  filter: "ai" with text → send
        │  filter: "tool" → send
        │  filter: everything else → drop
        ▼
   SSE Encoder
        │  TextEncoder.encode(`data: ${JSON.stringify(obj)}\n\n`)
        ▼
   ReadableStream → Response with text/event-stream headers
```

### The Server Side

```typescript
// app/api/l1/chat/route.ts (canonical pattern)
export const runtime = "nodejs";       // SQLite cannot run in Edge runtime
export const dynamic = "force-dynamic"; // Never cache AI responses

const stream = new ReadableStream({
  async start(controller) {
    const send = (obj: object) =>
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

    const eventStream = await agent.stream(
      { messages: [new HumanMessage(message)] },
      { streamMode: "messages" }
    );

    for await (const [msg, metadata] of eventStream) {
      if (req.signal.aborted) break;   // Client disconnected
      // ... extract type and text ...
      if (type === "ai" && text) send({ type: "ai", content: text });
      else if (type === "tool") send({ type: "tool", name, content: text });
    }
    controller.enqueue(encoder.encode("data: [DONE]\n\n"));
  },
});
```

### The Client Side

The `Chat` component implements a manual SSE parser using `ReadableStream.getReader()`:

```typescript
// components/Chat.tsx
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = "";

for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split("\n\n");
  buffer = lines.pop() ?? "";          // Keep incomplete chunk in buffer
  for (const line of lines) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6);
    if (payload === "[DONE]") return;
    const evt = JSON.parse(payload);
    // Append to last message in state
  }
}
```

**The buffer pattern is essential**: TCP chunks don't align with SSE message boundaries. A single `reader.read()` call might return half of one SSE event and the entirety of another. The `buffer` accumulates partial data and only processes complete `\n\n`-delimited messages.

**Why not use the browser's native `EventSource` API?** Because `EventSource` only supports GET requests. Our API requires POST (to send the user message and thread ID in the body). The manual `fetch` + `getReader()` approach is the standard workaround.

**Trade-off**: This custom SSE parser doesn't handle reconnection (unlike `EventSource`). If the connection drops mid-stream, the user sees a truncated response. For a production app, you'd want to add retry logic or a "Continue generating" button.

### L3: The Streaming Playground

L3 is architecturally unique because it demonstrates all three LangGraph `streamMode` options through a single route:

| streamMode | What it yields | Use case |
|---|---|---|
| `"messages"` | `[message, metadata]` tuples per token | Typewriter UI, real-time chat |
| `"values"` | Full state snapshots per graph step | Debugging, step-by-step inspection |
| `["values", "custom"]` | Mixed tuple stream | Advanced: combine state + custom events |

The route handler branches on the `mode` request parameter and iterates the async generator differently for each mode.

## Pattern 3: Tool Factories and Error-as-Data

Tools are created via factory functions rather than module-level constants:

```typescript
// lib/tools/execute_sql.ts
export const makeExecuteSqlTool = () =>
  tool(
    async ({ query }) => {
      try {
        return await (await getDb()).run(query);
      } catch (e: any) {
        return `Error: ${e?.message ?? String(e)}`;  // ← Error as data
      }
    },
    {
      name: "execute_sql",
      description: "Execute a READ-ONLY SQLite SELECT query and return results.",
      schema: z.object({ query: z.string() }),
    }
  );
```

### Why Factories Instead of Constants?

1. **Lazy resource access**: `getDb()` is called inside the tool's execution function, not at import time. This means importing the module never triggers a database connection.
2. **Isolation between agents**: Each agent gets its own tool instance. If a future version of the tool needs per-agent configuration, the factory pattern supports it without refactoring.
3. **Testability**: Tests can call `makeExecuteSqlTool()` with a mock database.

### Error-as-Data: The Self-Correcting Loop

The `catch` block returns the error as a string rather than throwing. This is a deliberate design choice that enables the **agent self-correction loop**:

```
LLM generates SQL → tool executes → error returned as string
     ↑                                        │
     └──── LLM reads error, revises SQL ──────┘
```

The system prompt instructs: *"If the tool returns 'Error:', revise the SQL and try again."* If the tool threw an exception instead, the entire LangGraph execution would halt. By returning errors as data, the LLM gets up to 5 attempts to fix its query.

**Trade-off**: This pattern means the tool never signals a "hard" failure. If the database file is corrupted or missing, the LLM will keep retrying pointlessly until it hits the attempt limit. A production implementation should distinguish between *recoverable* errors (syntax errors, missing columns) and *unrecoverable* errors (connection lost, file missing).

## Pattern 4: Progressive Agent Complexity (L1 → L9)

The nine lessons form a **complexity gradient**, each introducing exactly one new LangChain/LangGraph concept:

| Lesson | New Concept | Key Code |
|---|---|---|
| **L1** | Basic agent + tool calling | `createAgent({ model, tools, systemPrompt })` |
| **L2** | Tool validation (haiku checker) | Tool that returns corrective feedback |
| **L3** | Stream modes | `streamMode: "values" \| "messages" \| ["values","custom"]` |
| **L4** | Multi-argument tool schema | `z.object({ a: z.number(), b: z.number(), operation: z.enum(...) })` |
| **L5** | MCP integration | `MultiServerMCPClient` with stdio transport |
| **L6** | Conversational memory | `MemorySaver` checkpointer + `thread_id` |
| **L7** | Structured output | `responseFormat: ZodSchema` (no streaming, uses `invoke`) |
| **L8** | Dynamic system prompt | `dynamicSystemPromptMiddleware` + `contextSchema` |
| **L9** | Human-in-the-loop | `humanInTheLoopMiddleware` + `Command({ resume })` |

### L6: Memory via Checkpointer

L6 adds a `MemorySaver` checkpointer to the agent, enabling multi-turn conversations:

```typescript
const checkpointer = new MemorySaver();
return createAgent({ model: llm, tools: [...], systemPrompt: prompt, checkpointer });
```

The route handler passes `thread_id` through the `configurable` object:

```typescript
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages", configurable: { thread_id } }
);
```

`MemorySaver` stores the full message history in memory, keyed by `thread_id`. Each subsequent request with the same `thread_id` appends to the existing conversation.

**Trade-off**: `MemorySaver` is an in-memory store. It resets on server restart and doesn't scale across multiple server instances. Production apps should use `SqliteSaver`, `PostgresSaver`, or a Redis-backed checkpointer.

### L7: Structured Output (No Streaming)

L7 is the only lesson that uses `agent.invoke()` instead of `agent.stream()`:

```typescript
// lib/agents/l7.ts
return createAgent({ model: llm, tools: [], responseFormat: ContactInfoSchema });

// app/api/l7/extract/route.ts
const result = await agent.invoke({ messages: [new HumanMessage(message)] });
return Response.json({ structuredResponse: result.structuredResponse ?? null });
```

When `responseFormat` is a Zod schema, LangGraph constrains the LLM's final output to match that schema. The result arrives as a typed object on `result.structuredResponse`. Streaming is incompatible with structured output because the schema validation only runs on the complete response.

### L8: Runtime-Conditional System Prompts

L8 introduces `dynamicSystemPromptMiddleware`, which modifies the system prompt based on runtime context:

```typescript
const dynamicSystemPrompt = dynamicSystemPromptMiddleware((state, runtime) => {
  const ctx = runtime.context as RuntimeContext;
  return !ctx.isEmployee
    ? SYSTEM_BASE.replace("%s", "- Limit access to these tables: Album, Artist, ...")
    : SYSTEM_BASE.replace("%s", "");
});

return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  contextSchema: RuntimeContextSchema,
  middleware: [dynamicSystemPrompt],
});
```

The route handler passes the context:

```typescript
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages", context: { isEmployee: !!isEmployee } }
);
```

This is a **role-based access control** pattern: non-employees get a restricted system prompt that limits which tables they can query. The middleware runs before each LLM call, so the prompt can change dynamically per request without recreating the agent.

### L9: Human-in-the-Loop with Interrupt/Resume

L9 is architecturally the most complex lesson. The agent pauses execution before each `execute_sql` call and waits for explicit user approval:

```
User sends question
        │
        ▼
Agent generates SQL, calls execute_sql
        │
        ▼
humanInTheLoopMiddleware INTERRUPTS the graph
        │  returns __interrupt__ payload
        ▼
Frontend shows approval modal
        │  user clicks Approve or Reject
        ▼
Frontend sends POST with { resume: { decisions: [...] } }
        │
        ▼
Route handler calls agent.invoke(new Command({ resume }), config)
        │
        ▼
Agent continues (or aborts) based on decision
```

The route handler must handle two distinct invocation modes:

```typescript
if (resume) {
  result = await agent.invoke(new Command({ resume }), config);
} else {
  result = await agent.invoke({ messages: [new HumanMessage(message)] }, config);
}

if ("__interrupt__" in result) {
  send({ type: "__interrupt__", data: result.__interrupt__ });
}
```

The frontend `ChatWithHITL` component manages this with a `pendingInterrupt` state and a modal overlay. When the user clicks Approve/Reject, it calls `streamChat({ resume: { decisions }, thread_id })` — a second POST to the same endpoint with a different payload shape.

**Trade-off**: The HITL pattern requires a `MemorySaver` checkpointer (the graph state must persist across the interrupt/resume cycle). It also requires `thread_id` to correlate the initial request with the resume request. If the user closes the browser tab between interrupt and resume, the graph state is orphaned in memory.

## Pattern 5: MCP Integration via stdio Transport

L5 demonstrates integration with an external **Model Context Protocol** server:

```typescript
// lib/mcp/time_client.ts
const client = new MultiServerMCPClient({
  mcpServers: {
    time: {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@theo.foobar/mcp-time"],
    },
  },
  useStandardContentBlocks: true,
});
return client.getTools();
```

The MCP client spawns a child process (`npx @theo.foobar/mcp-time`) and communicates via stdin/stdout. The tools exposed by the MCP server are automatically converted to LangChain tool objects and passed to the agent.

**Trade-off**: The `npx -y` invocation downloads the package on first run, adding latency to cold starts. The `globalThis` caching mitigates this, but the first request after a server restart will be noticeably slower. Additionally, the child process lifecycle is tied to the Node.js process — if the MCP server crashes, there's no automatic restart mechanism.

## Edge Cases & Silent Failures

### 1. Abort Signal Handling

Every route handler checks `req.signal.aborted` inside the streaming loop. If the client disconnects (closes the tab, navigates away), the loop breaks early to avoid wasting LLM tokens on a response nobody will see. However, the LangGraph agent continues executing internally — there's no mechanism to cancel the in-flight LLM call.

### 2. Content Block Normalization

LLM responses can arrive as either a plain string or an array of content blocks (multimodal responses). The route handlers handle both:

```typescript
const text =
  typeof msg.content === "string"
    ? msg.content
    : Array.isArray(msg.content)
      ? msg.content.map((b) => (typeof b === "string" ? b : b?.text ?? "")).join("")
      : "";
```

This defensive extraction prevents crashes when the LLM provider returns unexpected content formats.

### 3. The `runtime = "nodejs"` Constraint

Every route handler exports `const runtime = "nodejs"`. This is not optional — TypeORM and `better-sqlite3` use native Node.js APIs (`fs`, `path`, native addons) that don't exist in the Vercel Edge runtime. Forgetting this export would cause silent failures or cryptic "module not found" errors at deployment time.

### 4. Schema Injection Timing

In L1, L6, and L9, the database schema is fetched during agent initialization and injected into the system prompt via string replacement:

```typescript
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
```

Because the agent is a singleton, this schema snapshot is captured once at cold start. If the database schema changes (tables added/dropped), the agent won't see the new schema until the server restarts. For the Chinook database (which is static), this is fine. For a dynamic schema, you'd need to move schema injection into a middleware.

### 5. The `force-dynamic` Export

Every route handler exports `const dynamic = "force-dynamic"`. Without this, Next.js might statically render the route at build time, which would fail because the LLM API key and database aren't available during `next build`.

## Practical Takeaways

- **Promise-based singletons on `globalThis`** are the canonical pattern for expensive resources in Next.js dev mode. Store the Promise, not the resolved value, to prevent thundering herds.
- **Error-as-data in tools** enables LLM self-correction loops. Throwing exceptions kills the graph; returning error strings lets the model retry.
- **SSE via `ReadableStream` + manual buffer parsing** is the standard approach for streaming LLM responses over POST endpoints. `EventSource` won't work because it's GET-only.
- **The three-files-per-lesson convention** (page + route + agent) creates self-contained vertical slices that are easy to study, modify, or delete in isolation.
- **Middleware is the extension point** for cross-cutting concerns: dynamic prompts (L8), human approval gates (L9), and any future concerns like rate limiting or audit logging can be added without modifying the agent's core definition.

*Questions about the trade-offs? Ask me to compare this to an alternative implementation.*
