# L1, L2, L3: The Shared Foundations of LangChain Agents

## Problem Context

The first three lessons in this project — L1 (SQL Agent), L2 (Haiku Checker), and L3 (Streaming Playground) — are built on **the exact same LangChain primitives**. They share the same agent factory, the same LLM configuration, the same SSE streaming pipeline, the same frontend component, and the same tool definition pattern. The only thing that changes between them is *which tool the agent has* and *what the system prompt says*.

This is not accidental. These three lessons exist to teach you that **the LangChain agent is a fixed execution engine** — you customize it by swapping tools and prompts, not by rewriting the engine. Once you internalize the shared foundation, every subsequent lesson (L4–L9) is just "the same thing plus one new concept."

## What Is Identical Across L1, L2, and L3

Before examining what makes each lesson unique, let's catalog exactly what they share. If you diff the three route handlers, the three agent factories, and the three page components, you'd find that ~90% of the code is byte-for-byte identical.

### The Shared Dependency Chain

```
app/lX/page.tsx
  │  renders
  ▼
components/Chat.tsx  ──POST──▶  app/api/lX/chat/route.ts
                                     │  calls
                                     ▼
                                lib/agents/lX.ts
                                     │  composes
                                     ├──▶ lib/llm.ts        (makeLLM)
                                     └──▶ lib/tools/*.ts    (make*Tool)
```

Every lesson follows this exact call graph. The only files that change are the leaf nodes: which tool factory is imported and which agent factory is called.

### Shared File #1: `lib/llm.ts` — The LLM Factory

```typescript
import { ChatOpenAI } from "@langchain/openai";

export const makeLLM = (model = "deepseek/deepseek-v4-pro") =>
  new ChatOpenAI({
    model,
    apiKey: process.env.OPENROUTER_API_KEY,
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
    streaming: true,
  });
```

All three lessons call `makeLLM()` with no arguments, getting the same `ChatOpenAI` instance configured for DeepSeek via OpenRouter. The `streaming: true` flag is set globally — it's required for the `"messages"` stream mode used by the chat UI.

**Why a factory instead of a singleton?** Each call to `makeLLM()` creates a fresh `ChatOpenAI` instance. This is cheap (it's just a configuration object, not a network connection) and avoids subtle bugs where one agent's `bindTools()` call could leak into another agent's model instance.

### Shared File #2: The Agent Factory Pattern

All three agent files follow the same skeleton:

```typescript
// lib/agents/l1.ts (L2 and L3 are structurally identical)
import { createAgent } from "langchain";
import { makeLLM } from "../llm";

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL1Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    // ... lesson-specific setup ...
    return createAgent({ model: llm, tools: [...], systemPrompt: "..." });
  })();
  return _agentPromise;
}
```

Three things are constant across all three:

1. **Module-level `let _agentPromise`** — caches the agent so it's only created once
2. **The IIFE pattern** — `(async () => { ... })()` wraps async initialization
3. **`createAgent()` as the final step** — the high-level API that compiles a ReAct loop

### Shared File #3: The SSE Route Handler

The route handlers for L1 and L2 are **byte-for-byte identical** except for the import path:

```typescript
// app/api/l1/chat/route.ts  (L2 is identical except for getL2Agent)
import { getL1Agent } from "@/lib/agents/l1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  // ... validation ...
  const agent = await getL1Agent();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      const eventStream = await agent.stream(
        { messages: [new HumanMessage(message)] },
        { streamMode: "messages" }
      );
      for await (const [msg, metadata] of eventStream) {
        if (req.signal.aborted) break;
        // ... extract type and text ...
        if (type === "ai" && text) send({ type: "ai", content: text });
        else if (type === "tool") send({ type: "tool", name, content: text });
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
```

L3's route handler is the same skeleton but adds a `mode` parameter that switches between `"values"`, `"messages"`, and `["values", "custom"]` stream modes. The SSE encoding and response headers are identical.

### Shared File #4: The `Chat` Component

All three lessons render the same `<Chat>` component:

```typescript
// app/l1/page.tsx
<Chat endpoint="/api/l1/chat" placeholder="Ask about the Chinook database..." />

// app/l2/page.tsx
<Chat endpoint="/api/l2/chat" placeholder="Ask the agent to write a haiku..." />

// app/l3/page.tsx  (uses StreamLog instead, but the SSE parsing is the same)
```

The `Chat` component handles the entire client-side SSE lifecycle: `fetch()` → `getReader()` → buffer parsing → state updates. The only prop that changes is `endpoint`.

### Shared File #5: `createAgent()` Configuration

All three lessons pass the same three options to `createAgent()`:

```typescript
createAgent({
  model: llm,           // ChatOpenAI instance
  tools: [...],         // Array of tool objects
  systemPrompt: "...",  // String instructions
});
```

No checkpointer, no middleware, no `responseFormat`, no `contextSchema`. These are the three minimal options needed to create a functioning agent. Lessons L6–L9 add more options; L1–L3 don't need them.

## The `tool()` Function: How LangChain Tools Work

This is the single most important concept shared across L1, L2, and L3. Every tool in this project — and in LangChain generally — is defined with the same `tool()` function.

### The Signature

```typescript
import { tool } from "langchain";
import { z } from "zod";

tool(executionFunction, metadata);
```

Two arguments:

1. **`executionFunction`**: `(args: ZodInferredType) => string | number | object`
   - Receives the Zod-validated arguments as its first parameter
   - The return value is serialized and sent back to the LLM as a `ToolMessage`

2. **`metadata`**: `{ name: string, description: string, schema: ZodSchema }`
   - `name` — the function name the LLM sees in its tool list
   - `description` — how the LLM decides *when* to call the tool
   - `schema` — the Zod schema that defines the argument shape (converted to JSON Schema for the LLM)

### What Happens Under the Hood

When you pass a tool to `createAgent()`, LangChain performs a three-step conversion:

```
tool(fn, { name, description, schema })
        │
        ▼  Step 1: Zod → JSON Schema
   { name, description, parameters: { type: "object", properties: {...}, required: [...] } }
        │
        ▼  Step 2: model.bindTools([convertedTool])
   The LLM provider receives the tool definition in its function-calling API
        │
        ▼  Step 3: ReAct loop dispatches tool calls
   When the LLM returns a tool_call, LangGraph routes it to fn()
```

The LLM never sees your TypeScript code. It sees a JSON Schema and a description. The quality of your `description` directly determines whether the LLM calls the tool correctly.

### The Three Tools Compared

| | L1: `execute_sql` | L2: `check_haiku_lines` | L3: `get_weather` |
|---|---|---|---|
| **Schema** | `{ query: string }` | `{ text: string }` | `{ city: string }` |
| **Return type** | Query results (string) | Corrective feedback (string) | Stub response (string) |
| **Error strategy** | Returns `"Error: ..."` | Returns "Incorrect! ..." | Never fails |
| **Self-correction** | Yes (LLM revises SQL) | Yes (LLM revises haiku) | No (no errors possible) |
| **Async** | Yes (database I/O) | No (string processing) | No (string template) |

All three are single-argument tools with a `z.string()` schema. This is the simplest possible tool shape. L4 introduces multi-argument tools with `z.enum()`; L1–L3 don't need that complexity.

## The ReAct Loop: What Happens When a Tool Is Called

All three lessons use the same execution engine: a **ReAct (Reason + Act) loop** compiled by `createAgent()`. Here is the exact sequence of events when a user sends a message:

```
1. User sends "Which genre has the longest tracks on average?"
        │
        ▼
2. LangGraph creates initial state:
   { messages: [SystemMessage, HumanMessage] }
        │
        ▼
3. LLM Node fires — model receives messages + tool definitions
   LLM decides: "I need data. I'll call execute_sql."
   Returns: AIMessage with tool_calls: [{ name: "execute_sql", args: { query: "SELECT ..." } }]
        │
        ▼
4. Tool Node fires — LangGraph routes to the execute_sql function
   Function runs: (await getDb()).run(query)
   Returns: ToolMessage with query results
        │
        ▼
5. LLM Node fires again — model receives messages + tool results
   LLM decides: "I have the data. I'll write my answer."
   Returns: AIMessage with text content (no tool_calls)
        │
        ▼
6. No tool_calls → loop ends. Final state returned.
```

This loop is **identical** for L1, L2, and L3. The only thing that changes is *which tool the LLM decides to call* and *what the tool returns*.

### Watching the Loop in Real-Time

The `"messages"` stream mode exposes each step of the ReAct loop as it happens. The SSE events arrive in this order:

```
data: {"type":"ai","content":"Let me query the database..."}     ← LLM reasoning (token by token)
data: {"type":"tool","name":"execute_sql","content":"Genre|Avg..."} ← Tool result
data: {"type":"ai","content":"Based on the results..."}           ← LLM final answer (token by token)
data: [DONE]
```

The `Chat` component renders these as they arrive: AI text accumulates in the message bubble, and tool calls appear in collapsible `<details>` elements via `MessageBubble`.

## How Each Lesson Diverges

Now that the shared foundation is clear, let's examine the **one thing** each lesson changes.

### L1: Schema Injection + Error-as-Data

L1 is the only lesson that injects the database schema into the system prompt:

```typescript
// lib/agents/l1.ts
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
```

`getSchema()` calls `db.getTableInfo()`, which returns the full DDL of every table in `Chinook.db`. The resulting system prompt is ~2,000 characters long and contains every table name, column name, and foreign key relationship. This is what enables the LLM to write correct SQL without guessing.

The `execute_sql` tool uses **error-as-data**:

```typescript
async ({ query }) => {
  try {
    return await (await getDb()).run(query);
  } catch (e: any) {
    return `Error: ${e?.message ?? String(e)}`;  // ← Not thrown, returned
  }
}
```

Combined with the system prompt instruction *"If the tool returns 'Error:', revise the SQL and try again"*, this creates a **self-correction loop**. The LLM sees the error, understands what went wrong (e.g., "no such column: foo"), and generates a corrected query. The system prompt caps this at 5 attempts.

**The key insight**: The error-as-data pattern works because the LLM is a *reasoning engine*, not just a text generator. It can read an error message, diagnose the problem, and produce a fix — but only if the error is visible to it. Throwing an exception would halt the graph; returning the error keeps the loop alive.

### L2: Tool-Driven Self-Correction

L2 replaces the SQL tool with a **haiku validator**:

```typescript
// lib/tools/check_haiku.ts
export const makeCheckHaikuTool = () =>
  tool(
    ({ text }) => {
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length !== 3) {
        return `Incorrect! This haiku has ${lines.length} lines. A haiku must have exactly 3 lines.`;
      }
      return "Correct, This haiku has 3 lines.";
    },
    {
      name: "check_haiku_lines",
      description: "Checks if the given haiku text has exactly 3 lines.",
      schema: z.object({ text: z.string().describe("The haiku text to check") }),
    }
  );
```

This tool demonstrates the same self-correction pattern as L1, but in a completely different domain. The system prompt says: *"You are a sports poet who only writes Haiku. You always check your work."*

Here's what happens when the LLM writes a bad haiku:

```
1. LLM writes a 4-line poem → AIMessage with tool_call: check_haiku_lines
2. Tool returns: "Incorrect! This haiku has 4 lines."
3. LLM reads the correction, rewrites to 3 lines → tool_call: check_haiku_lines
4. Tool returns: "Correct, This haiku has 3 lines."
5. LLM produces final answer with the validated haiku
```

**The architectural point**: L1 and L2 use the *exact same ReAct loop*. The self-correction behavior emerges entirely from the combination of (a) a tool that returns corrective feedback and (b) a system prompt that tells the LLM to act on that feedback. LangChain doesn't have a special "self-correction" feature — it's an emergent property of the tool + prompt design.

### L3: The Streaming Playground

L3 replaces the tool with a trivial weather stub and shifts the focus to **stream modes**:

```typescript
// lib/tools/weather.ts
export const makeWeatherTool = () =>
  tool(
    ({ city }) => `It's always sunny in ${city}`,
    { name: "get_weather", description: "Get the weather for a given city.", schema: z.object({ city: z.string() }) }
  );
```

The tool is intentionally simple — it always succeeds, always returns a string. This removes tool complexity so the lesson can focus entirely on streaming.

L3's route handler is the only one that accepts a `mode` parameter:

```typescript
// app/api/l3/stream/route.ts
const { message, mode } = await req.json();
const streamMode = mode === "values" ? "values"
  : mode === "custom" ? ["values", "custom"]
  : "messages";
```

And the frontend is different — instead of `Chat`, L3 uses `StreamLog`, which displays raw JSON events rather than chat bubbles:

```typescript
// app/l3/page.tsx
<StreamLog logs={logs} />
```

This is deliberate: L3 wants you to see the *raw event shapes*, not a polished chat UI.

#### The Three Stream Modes in Detail

**`"messages"` — Token-level streaming** (used by L1, L2, and L3's default):

```typescript
for await (const [msg, metadata] of eventStream) {
  // msg is a partial AIMessageChunk or a complete ToolMessage
  // metadata contains { langgraph_node: "agent" | "tools" }
}
```

Yields one event per token for AI messages, one event per complete tool result. This is what powers the typewriter effect in the `Chat` component. The `metadata.langgraph_node` field tells you whether the message came from the LLM node (`"agent"`) or the tool node (`"tools"`).

**`"values"` — State snapshots per graph step**:

```typescript
for await (const step of eventStream) {
  // step is the full graph state: { messages: [...] }
  const lastMsg = step.messages?.at(-1);
}
```

Yields the **entire graph state** after each node completes. If the ReAct loop runs LLM → tool → LLM, you get 3 snapshots. Each snapshot contains the full message history up to that point. This is useful for debugging — you can see exactly what the LLM saw at each decision point.

**`["values", "custom"]` — Mixed state + custom events**:

```typescript
for await (const [type, data] of eventStream) {
  if (type === "values") { /* state snapshot, same as above */ }
  if (type === "custom") { /* custom event from runtime.writer() */ }
}
```

Custom events are emitted when a tool calls `runtime.writer()` — a side-channel for progress updates that don't pollute the message history. The original notebook's weather tool demonstrates this:

```typescript
// From the original notebook (not in the Next.js adaptation)
const getWeather = tool(({ city }, runtime) => {
  runtime.writer(`Looking up data for city: ${city}`);
  runtime.writer(`Acquired data for city: ${city}`);
  return `It's always sunny in ${city}`;
}, { ... });
```

The Next.js adaptation's `weather.ts` omits the `runtime.writer()` calls, but the route handler still supports the mode for demonstration purposes.

## Tracing a Full Request: L1 End-to-End

Let's trace exactly what happens when a user asks L1 "What are all the tables?" — from the browser to the database and back.

```
Browser
  │  Chat.tsx: onSubmit()
  │  fetch("/api/l1/chat", { body: { message: "What are all the tables?" } })
  │
  ▼
Next.js Route Handler (app/api/l1/chat/route.ts)
  │  Parses JSON, validates message
  │  Calls getL1Agent()
  │
  ▼
Agent Factory (lib/agents/l1.ts)
  │  First call: _agentPromise is null
  │  Creates ChatOpenAI via makeLLM()
  │  Calls getSchema() → fetches DDL from Chinook.db
  │  Injects schema into system prompt
  │  Calls createAgent({ model, tools: [execute_sql], systemPrompt })
  │  Caches _agentPromise
  │
  ▼
LangGraph ReAct Loop (inside createAgent)
  │
  │  ┌─ Step 1: LLM Node
  │  │  Input: [SystemMessage (with schema), HumanMessage ("What are all the tables?")]
  │  │  Model: deepseek/deepseek-v4-pro via OpenRouter
  │  │  Output: AIMessage with tool_calls: [{ name: "execute_sql", args: { query: "SELECT name FROM sqlite_master WHERE type='table'" } }]
  │  │
  │  ├─ Step 2: Tool Node
  │  │  Routes to execute_sql tool
  │  │  Tool calls getDb() → returns cached SqlDatabase singleton
  │  │  Runs: db.run("SELECT name FROM sqlite_master WHERE type='table'")
  │  │  Output: ToolMessage with results: "Album\nArtist\nCustomer\n..."
  │  │
  │  └─ Step 3: LLM Node (again)
  │     Input: [SystemMessage, HumanMessage, AIMessage (tool_call), ToolMessage (results)]
  │     Output: AIMessage with text: "The database contains 11 tables: Album, Artist, ..."
  │     No tool_calls → loop ends
  │
  ▼
SSE Encoding (route handler)
  │  Each AIMessage chunk → data: {"type":"ai","content":"The database..."}
  │  ToolMessage → data: {"type":"tool","name":"execute_sql","content":"Album\nArtist..."}
  │  Final → data: [DONE]
  │
  ▼
Browser (Chat.tsx)
  │  reader.read() loop parses SSE events
  │  AI chunks → appended to last message's content (typewriter effect)
  │  Tool events → added to last message's toolCalls array
  │  [DONE] → reader.cancel(), setIsLoading(false)
  │
  ▼
MessageBubble.tsx renders:
  │  🔧 execute_sql (collapsible, shows raw SQL results)
  │  "The database contains 11 tables: Album, Artist, ..." (rendered as Markdown)
```

This exact flow — with different tools and prompts — is what L2 and L3 execute as well. The only difference is what happens inside Step 2 (the Tool Node).

## Edge Cases & Silent Failures

### 1. The Schema Injection Is a One-Time Snapshot

In L1, the database schema is fetched during agent initialization:

```typescript
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
```

Because `_agentPromise` caches the agent, this schema is captured once at cold start and never refreshed. If you modify `Chinook.db` while the server is running (add a table, rename a column), the LLM will operate on stale schema information. For the static Chinook database this is irrelevant, but it's a footgun if you adapt this pattern for a dynamic schema.

### 2. The Haiku Checker's Line-Counting Is Naive

The `check_haiku_lines` tool splits on `\n` and filters empty lines:

```typescript
const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
```

This means a haiku with trailing whitespace or blank lines between stanzas will pass validation even if it's not really a haiku. The tool also doesn't check syllable counts — only line counts. The LLM sometimes "games" this by writing three very long lines. This is a deliberate simplification for teaching purposes.

### 3. L3's `"custom"` Mode Has No Custom Events in the Adaptation

The original notebook's weather tool emits custom events via `runtime.writer()`. The Next.js adaptation's `weather.ts` does not:

```typescript
// lib/tools/weather.ts — no runtime.writer() calls
({ city }) => `It's always sunny in ${city}`
```

So when you select the `"custom"` stream mode in L3's UI, you'll see `"values"` events but no `"custom"` events. The route handler supports both, but the tool doesn't emit any custom events. To see custom events, you'd need to add `runtime.writer()` calls to the tool.

### 4. Abort Signal Doesn't Cancel the LLM Call

All three route handlers check `req.signal.aborted` inside the streaming loop:

```typescript
for await (const [msg, metadata] of eventStream) {
  if (req.signal.aborted) break;
  // ...
}
```

This stops *sending* SSE events to the client, but it does **not** cancel the in-flight LLM API call to OpenRouter. The LLM continues generating tokens (and consuming your API credits) even after the client disconnects. LangGraph doesn't currently support cooperative cancellation of in-flight model calls.

### 5. The `as any` Casts in Content Extraction

The route handlers use defensive `as any` casts to extract message content:

```typescript
const type = (msg as any).getType?.() ?? (msg as any).type;
const text =
  typeof (msg as any).content === "string"
    ? (msg as any).content
    : Array.isArray((msg as any).content)
      ? ((msg as any).content as any[]).map((b: any) => ...).join("")
      : "";
```

This is necessary because the `stream()` return type is loosely typed — the message chunks can be `AIMessageChunk`, `ToolMessage`, or other subtypes, and their `content` field can be a string or an array of content blocks. The `as any` casts are a pragmatic choice to avoid a complex type narrowing chain. In a production codebase, you'd want to use proper type guards or the `isAIMessage()` / `isToolMessage()` predicates from `@langchain/core/messages`.

## Practical Takeaways

- **The agent is a fixed engine; you customize it with tools and prompts.** L1, L2, and L3 prove this by swapping only the tool and prompt while keeping the entire execution pipeline identical.
- **Self-correction is an emergent property**, not a LangChain feature. It arises from (a) a tool that returns corrective feedback as data and (b) a system prompt that instructs the LLM to act on that feedback. L1 (SQL errors) and L2 (haiku line count) demonstrate this in two completely different domains using the same mechanism.
- **Tool descriptions are the LLM's only interface to your code.** The LLM never reads your TypeScript — it reads the `name`, `description`, and JSON Schema. Invest in precise, constraint-aware descriptions.
- **`streamMode` determines your UI architecture.** `"messages"` for chat UIs (typewriter effect), `"values"` for debuggers (state snapshots), `["values", "custom"]` for progress indicators (side-channel events). L3 lets you toggle between all three to see the difference.
- **The singleton agent factory is safe for L1–L3** because these agents are stateless (no checkpointer). Once you add `MemorySaver` in L6, the singleton becomes a shared state container — which is correct behavior, but changes the mental model.

*Questions about the trade-offs? Ask me to compare this to an alternative implementation.*
