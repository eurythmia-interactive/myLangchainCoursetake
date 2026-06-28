# How LangChain Is Implemented in This Project

## Problem Context

LangChain's TypeScript ecosystem has undergone a major architectural shift with the V1 release. The old monolithic `langchain` package has been decomposed into a constellation of scoped packages (`@langchain/core`, `@langchain/langgraph`, `@langchain/openai`, etc.), and a new high-level `createAgent()` API now sits on top of LangGraph's state machine. This project is a Next.js adaptation of a Deno/Jupyter notebook course, and it exercises nearly the entire LangChain V1 surface area — from basic tool calling to human-in-the-loop interrupts — across nine progressive lessons. Understanding *how* these pieces fit together is more valuable than memorizing any single API call.

## The LangChain Package Graph

This project imports from **six distinct LangChain packages**. Each occupies a specific layer:

```
┌─────────────────────────────────────────────────────────────────┐
│  HIGH-LEVEL API                                                 │
│  langchain  (umbrella)                                          │
│  ├── createAgent()          → agent factory                     │
│  ├── tool()                 → tool definition                   │
│  ├── dynamicSystemPromptMiddleware  → prompt middleware         │
│  └── humanInTheLoopMiddleware       → approval gate middleware  │
├─────────────────────────────────────────────────────────────────┤
│  GRAPH ENGINE                                                   │
│  @langchain/langgraph                                             │
│  ├── MemorySaver             → in-memory checkpointer           │
│  └── Command                 → resume/interrupt control         │
├─────────────────────────────────────────────────────────────────┤
│  PROVIDER ADAPTERS                                              │
│  @langchain/openai           → ChatOpenAI (used for OpenRouter) │
│  @langchain/mcp-adapters     → MultiServerMCPClient (stdio)     │
│  @langchain/classic/sql_db   → SqlDatabase (TypeORM bridge)     │
├─────────────────────────────────────────────────────────────────┤
│  CORE PROTOCOLS                                                 │
│  @langchain/core                                                 │
│  └── messages/HumanMessage   → message type primitives          │
└─────────────────────────────────────────────────────────────────┘
```

**The critical insight**: `langchain` (the umbrella package) is not a re-export of the scoped packages. It provides `createAgent()` and `tool()` — high-level abstractions that internally compose LangGraph's state machine, message routing, and tool execution. You never touch LangGraph's `StateGraph` or `MessageGraph` directly in this project; `createAgent()` handles that compilation.

**Trade-off**: This abstraction means you lose fine-grained control over the graph topology. If you needed a custom multi-agent routing graph (e.g., a supervisor dispatching to specialist sub-agents), you'd drop down to `@langchain/langgraph` directly. For single-agent tool-calling workflows, `createAgent()` is the right level of abstraction.

## `createAgent()`: The Central API

Every lesson in this project creates its agent through the same function. Here is the minimal and maximal configuration surfaces side by side:

```typescript
// Minimal (L2 — haiku poet, no tools)
const agent = createAgent({
  model: llm,
  systemPrompt: "You are a sports poet who only writes Haiku.",
});

// Maximal (L9 — SQL agent with memory, HITL, and schema injection)
const agent = createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
  checkpointer: new MemorySaver(),
  middleware: [humanInTheLoopMiddleware({ interruptOn: { execute_sql: { ... } } })],
});
```

### The Full Configuration Surface

Across all nine lessons, these are every option passed to `createAgent()`:

| Option | Type | Used In | Purpose |
|---|---|---|---|
| `model` | `ChatOpenAI` | All | The LLM instance |
| `tools` | `Tool[]` | L1–L6, L8–L9 | Callable functions the LLM can invoke |
| `systemPrompt` | `string` | L1–L6, L9 | Static system instructions |
| `checkpointer` | `MemorySaver` | L6, L9 | Persists graph state across turns |
| `responseFormat` | `ZodSchema` | L7 | Constrains output to a typed object |
| `contextSchema` | `ZodSchema` | L8 | Defines the shape of runtime context |
| `middleware` | `Middleware[]` | L8, L9 | Interceptors that modify prompts or gate tool calls |

### What `createAgent()` Compiles To

Under the hood, `createAgent()` builds a **ReAct (Reason + Act) loop** as a LangGraph state machine:

```
                    ┌──────────────┐
                    │    START     │
                    └──────┬───────┘
                           │
                           ▼
                    ┌──────────────┐
              ┌────▶│  LLM Node    │◀───────────────────┐
              │     │  (reason)    │                     │
              │     └──────┬───────┘                     │
              │            │                             │
              │     ┌──────▼───────┐                     │
              │     │ Should call  │── No ──▶ END        │
              │     │ a tool?      │                     │
              │     └──────┬───────┘                     │
              │            │ Yes                         │
              │     ┌──────▼───────┐                     │
              │     │  Tool Node   │── result ───────────┘
              │     │  (act)       │
              │     └──────────────┘
              │
              └── (if middleware allows)
```

The LLM decides whether to call a tool or produce a final answer. If it calls a tool, the result is appended to the message history and the LLM reasons again. This loop continues until the LLM produces a response without tool calls, or until a middleware interrupts the flow.

## The Tool System: `tool()` + Zod Schemas

### Anatomy of a Tool

Every tool in this project follows the same factory pattern:

```typescript
import { tool } from "langchain";
import { z } from "zod";

export const makeCalculatorTool = () =>
  tool(
    ({ a, b, operation }) => {
      if (operation === "add") return a + b;
      if (operation === "divide") {
        if (b === 0) throw new Error("Division by zero is not allowed.");
        return a / b;
      }
      // ...
    },
    {
      name: "real_number_calculator",
      description: "Perform basic arithmetic operations on two real numbers.",
      schema: z.object({
        a: z.number(),
        b: z.number(),
        operation: z.enum(["add", "subtract", "multiply", "divide"]),
      }),
    }
  );
```

The `tool()` function takes two arguments:

1. **Execution function**: Receives the Zod-validated arguments as its first parameter. The return value (string, number, or object) is serialized and sent back to the LLM as a `ToolMessage`.
2. **Metadata object**: `name` (what the LLM sees in its tool list), `description` (how the LLM decides *when* to call it), and `schema` (the Zod schema that defines the argument shape).

### How the LLM Sees Your Tools

When `createAgent()` compiles the graph, it calls `model.bindTools(tools)` under the hood. This converts each tool's Zod schema into the **JSON Schema** format that the LLM provider expects in its function-calling API. The LLM never sees your TypeScript code — it sees something like:

```json
{
  "name": "real_number_calculator",
  "description": "Perform basic arithmetic operations on two real numbers.",
  "parameters": {
    "type": "object",
    "properties": {
      "a": { "type": "number" },
      "b": { "type": "number" },
      "operation": { "type": "string", "enum": ["add", "subtract", "multiply", "divide"] }
    },
    "required": ["a", "b", "operation"]
  }
}
```

**This is why the `description` field matters more than you think.** The LLM uses it to decide *whether* to call the tool. A vague description like "does stuff" will result in the tool never being called, or being called at the wrong time. The `execute_sql` tool's description — *"Execute a READ-ONLY SQLite SELECT query and return results"* — explicitly tells the LLM the constraint.

### The Four Tools in This Project

| Tool | Lesson | Schema Complexity | Error Strategy |
|---|---|---|---|
| `execute_sql` | L1, L6, L8, L9 | `z.object({ query: z.string() })` | Returns `"Error: ..."` string |
| `check_haiku_lines` | L2 | `z.object({ text: z.string() })` | Returns corrective feedback |
| `get_weather` | L3 | `z.object({ city: z.string() })` | Always succeeds (stub) |
| `real_number_calculator` | L4 | `z.object({ a, b, operation: z.enum(...) })` | Throws on invalid input |

### Error Handling: Two Strategies

This project demonstrates two fundamentally different error-handling strategies for tools:

**Strategy 1 — Error-as-Data** (`execute_sql`):
```typescript
async ({ query }) => {
  try {
    return await (await getDb()).run(query);
  } catch (e: any) {
    return `Error: ${e?.message ?? String(e)}`;
  }
}
```
The error is returned as a string. The LLM sees it in the next turn of the ReAct loop and can revise its SQL. The system prompt explicitly instructs: *"If the tool returns 'Error:', revise the SQL and try again."* This creates a **self-correcting loop** — the most powerful pattern in agentic AI.

**Strategy 2 — Throw** (`real_number_calculator`):
```typescript
if (b === 0) throw new Error("Division by zero is not allowed.");
```
The error is thrown as an exception. LangGraph catches it internally and converts it to a `ToolMessage` with the error text. The LLM still sees the error, but the semantic intent is different: this is a *hard constraint* (math doesn't change), not a *recoverable mistake* (SQL syntax can be fixed).

**Trade-off**: In practice, both strategies end up showing the error to the LLM. The difference is architectural intent. Error-as-data says "this is expected, please retry." Throwing says "this shouldn't happen, but here's what went wrong."

## The MCP Tool Bridge (L5)

L5 is the only lesson that doesn't define tools with `tool()`. Instead, it loads tools from an external **Model Context Protocol** server:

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

### How MCP Tools Become LangChain Tools

`MultiServerMCPClient` performs a three-step translation:

1. **Spawn**: Launches the MCP server as a child process via `npx` (stdio transport)
2. **Discover**: Sends a `tools/list` JSON-RPC request to the server, receiving back a list of tool definitions (name, description, input schema)
3. **Wrap**: Converts each MCP tool definition into a LangChain `DynamicStructuredTool` that, when called, sends a `tools/call` JSON-RPC request to the child process

The result is an array of tool objects that are **indistinguishable from `tool()`-defined tools** when passed to `createAgent()`. The agent doesn't know or care whether a tool runs locally or in a subprocess.

```typescript
// lib/agents/l5.ts — identical pattern to all other agents
const mcpTools = await getMcpTools();
return createAgent({ model: llm, tools: mcpTools, systemPrompt: "..." });
```

**Trade-off**: The `useStandardContentBlocks: true` flag ensures tool results are returned in the standard LangChain content block format rather than raw MCP format. Without this, the LLM might receive tool results in an unexpected shape. The stdio transport also means the MCP server process lives and dies with the Node.js process — there's no connection pooling or health checking.

## Streaming: `invoke()` vs `stream()`

This project uses both execution modes, and the choice between them is deliberate:

### `agent.invoke()` — Synchronous Completion

Used in **L4** (calculator) and **L7** (structured output):

```typescript
// L4: Calculator — simple request/response
const result = await agent.invoke({ messages: [new HumanMessage(message)] });
const lastMsg = result.messages.at(-1);
return Response.json({ result: lastMsg?.content ?? "" });

// L7: Structured output — schema-constrained response
const result = await agent.invoke({ messages: [new HumanMessage(message)] });
return Response.json({ structuredResponse: result.structuredResponse ?? null });
```

`invoke()` runs the entire ReAct loop to completion and returns the final state. The result object contains:
- `result.messages` — the full message history (system + human + AI + tool + AI)
- `result.structuredResponse` — (L7 only) the Zod-validated structured output

**When to use `invoke()`**: When you need the complete result before responding (structured data, simple Q&A, batch processing).

### `agent.stream()` — Async Generator

Used in **L1, L2, L3, L5, L6, L8, L9** — every lesson with a chat UI:

```typescript
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages" }
);

for await (const [msg, metadata] of eventStream) {
  // Process each chunk as it arrives
}
```

`stream()` returns an async generator that yields chunks as the agent executes. The shape of each chunk depends on the `streamMode`:

### The Three Stream Modes (L3 Demonstrates All Three)

**`"messages"` — Token-level streaming**:
```typescript
// Yields: [message_chunk, metadata] per token
for await (const [msg, metadata] of eventStream) {
  const type = msg.getType?.() ?? msg.type;  // "ai" | "tool"
  const text = typeof msg.content === "string" ? msg.content : "...";
  // Send each token as SSE → typewriter effect in the UI
}
```
Each yield is a partial message. AI messages arrive token-by-token. Tool messages arrive when tool execution completes. This is the mode used by the `Chat` component for real-time UI updates.

**`"values"` — State snapshots per graph step**:
```typescript
// Yields: full state object per graph node execution
for await (const step of eventStream) {
  const lastMsg = step.messages?.at(-1);
  // Each step is a complete state snapshot after a node runs
}
```
Each yield is the **entire graph state** after a node completes. If the ReAct loop runs 3 iterations (LLM → tool → LLM → tool → LLM → END), you get 5 snapshots. Useful for debugging and step-by-step inspection.

**`["values", "custom"]` — Mixed state + custom events**:
```typescript
// Yields: [type, data] tuples
for await (const [type, data] of eventStream) {
  if (type === "values") { /* state snapshot */ }
  if (type === "custom") { /* custom event from runtime.writer() */ }
}
```
Custom events are emitted when a tool calls `runtime.writer()` — a side-channel for emitting progress updates, logs, or telemetry without polluting the message history. The original L3 notebook demonstrates this with the weather tool:

```typescript
// From the original notebook (MD-files/L3.md)
const getWeather = tool(({ city }, runtime: Runtime) => {
  runtime.writer(`Looking up data for city: ${city}`);
  runtime.writer(`Acquired data for city: ${city}`);
  return `It's always sunny in ${city}`;
}, { ... });
```

Note: The Next.js adaptation's `weather.ts` tool omits the `runtime.writer()` calls (it's a simplified version), but the route handler still supports the `"custom"` stream mode for demonstration purposes.

## State Management: `MemorySaver` and `thread_id` (L6)

### The Problem

By default, `createAgent()` is **stateless**. Each call to `invoke()` or `stream()` starts with a blank slate — the agent has no memory of previous conversations. This is fine for single-turn Q&A but breaks multi-turn dialogue:

```
User: "This is Frank Harris. What was the total on my last invoice?"
Agent: [queries database, returns answer]
User: "What were the titles?"
Agent: "What titles?" ← No memory of the previous turn
```

### The Solution: Checkpointer

L6 adds a `MemorySaver` checkpointer:

```typescript
// lib/agents/l6.ts
const checkpointer = new MemorySaver();
return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
  checkpointer,  // ← This is the only difference from L1
});
```

`MemorySaver` implements LangGraph's `BaseCheckpointSaver` interface. After each graph node executes, the entire state (message history, tool results, intermediate values) is serialized and stored in memory, keyed by `thread_id`.

### How `thread_id` Flows Through the System

```
Frontend (page.tsx)
  │  generates crypto.randomUUID() on mount
  │  stores in localStorage for persistence
  │
  ▼  sends { message, thread_id } in POST body
API Route (route.ts)
  │  extracts thread_id from request
  │  passes to agent.stream() via configurable
  │
  ▼  { configurable: { thread_id } }
LangGraph State Machine
  │  looks up checkpoint for thread_id
  │  restores full message history
  │  appends new HumanMessage
  │  runs ReAct loop
  │  saves new checkpoint
  │
  ▼  returns response with full conversation context
```

```typescript
// app/api/l6/chat/route.ts
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages", configurable: { thread_id } }
);
```

**Trade-off**: `MemorySaver` stores checkpoints in a JavaScript `Map`. This means:
- State is lost on server restart
- State is not shared across multiple server instances (no horizontal scaling)
- Memory grows unbounded (no TTL or eviction policy)

For production, replace with `SqliteSaver`, `PostgresSaver`, or a Redis-backed implementation.

### The Frontend Thread Management

L6's page component manages threads with `localStorage`:

```typescript
// app/l6/page.tsx
useEffect(() => {
  const id = crypto.randomUUID();
  setThreadId(id);
  const stored = localStorage.getItem("l6_threads");
  if (stored) setThreads(JSON.parse(stored));
}, []);
```

The "New Thread" button generates a fresh UUID, effectively starting a new conversation. Previous thread IDs are preserved in `localStorage` for potential future use (thread switching, history).

## The Middleware System (L8, L9)

Middleware is LangChain V1's extension mechanism for intercepting and modifying agent behavior at specific points in the execution lifecycle. This project uses two built-in middlewares.

### `dynamicSystemPromptMiddleware` (L8)

This middleware intercepts the LLM call and replaces the system prompt based on runtime context:

```typescript
// lib/agents/l8.ts
const dynamicSystemPrompt = dynamicSystemPromptMiddleware((state, runtime) => {
  const ctx = runtime.context as RuntimeContext;
  return !ctx.isEmployee
    ? SYSTEM_BASE.replace("%s", "- Limit access to these tables: Album, Artist, ...")
    : SYSTEM_BASE.replace("%s", "");
});

return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  contextSchema: RuntimeContextSchema,  // z.object({ isEmployee: z.boolean() })
  middleware: [dynamicSystemPrompt],
});
```

**Execution flow**:
1. Route handler passes `context: { isEmployee: true/false }` to `agent.stream()`
2. Before each LLM call, the middleware fires
3. It reads `runtime.context.isEmployee` and returns the appropriate system prompt
4. The LLM receives the modified prompt

**Key detail**: The middleware runs *before every LLM call*, not just the first one. If the ReAct loop iterates 3 times, the middleware fires 3 times. This is important because the context could theoretically change between iterations (though in this project it doesn't).

The `contextSchema` serves the same purpose as a Zod schema for tool arguments — it validates the runtime context at the boundary and provides TypeScript type inference via `z.infer<>`.

### `humanInTheLoopMiddleware` (L9)

This is the most architecturally complex middleware in the project. It pauses the ReAct loop before a tool executes and waits for human approval:

```typescript
// lib/agents/l9.ts
return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
  checkpointer,  // ← REQUIRED for HITL (state must persist across interrupt)
  middleware: [
    humanInTheLoopMiddleware({
      interruptOn: {
        execute_sql: {
          allowedDecisions: ["approve", "reject"],
        },
      },
    }),
  ],
});
```

### The Interrupt/Resume Protocol

This is a **two-phase execution** that breaks the normal request/response model:

**Phase 1 — Initial invocation**:
```typescript
// app/api/l9/chat/route.ts
result = await agent.invoke({ messages: [new HumanMessage(message)] }, config);

if ("__interrupt__" in result) {
  send({ type: "__interrupt__", data: result.__interrupt__ });
}
```

The agent runs the ReAct loop until it reaches the `execute_sql` tool call. The middleware intercepts, serializes the pending tool call into an `__interrupt__` payload, and **halts execution**. The graph state (including the pending tool call) is saved to the checkpointer.

The `__interrupt__` payload contains:
```json
[{
  "value": {
    "actionRequests": [{
      "description": "Execute SQL query: SELECT ...",
      "args": { "query": "SELECT Name FROM Employee LIMIT 5" }
    }]
  }
}]
```

**Phase 2 — Resume with decision**:
```typescript
// Frontend sends: { resume: { decisions: [{ type: "approve" }] }, thread_id }
result = await agent.invoke(new Command({ resume }), config);
```

The `Command({ resume })` object tells LangGraph to:
1. Load the checkpointed state for this `thread_id`
2. Apply the human's decision (approve or reject)
3. Continue the ReAct loop from where it left off

If approved, the `execute_sql` tool runs normally. If rejected, the tool call is skipped and the LLM receives a rejection message, which it can reason about.

**Why `MemorySaver` is mandatory for HITL**: Without a checkpointer, the graph state would be lost between Phase 1 and Phase 2. The `Command({ resume })` needs the checkpointed state to know *which* tool call was interrupted and *what* the message history looked like at that point.

## Structured Output: `responseFormat` (L7)

L7 is architecturally unique — it's the only lesson that constrains the LLM's output to a typed object rather than free text:

```typescript
// lib/agents/l7.ts
const ContactInfoSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
});

return createAgent({
  model: llm,
  tools: [],
  responseFormat: ContactInfoSchema,
});
```

### How `responseFormat` Works Internally

When `responseFormat` is provided, `createAgent()` does two things:

1. **Binds the schema to the model**: Calls `model.withStructuredOutput(ContactInfoSchema)`, which uses the LLM provider's native structured output API (OpenAI's `response_format`, Anthropic's tool-use-as-structured-output, etc.)
2. **Post-validates the response**: Parses the LLM's output through the Zod schema and attaches the result to `result.structuredResponse`

```typescript
// app/api/l7/extract/route.ts
const result = await agent.invoke({ messages: [new HumanMessage(message)] });
return Response.json({
  structuredResponse: result.structuredResponse ?? null,
  messages: result.messages.map(m => ({ type: m.type, content: m.content })),
});
```

**Why L7 uses `invoke()` instead of `stream()`**: Structured output requires the complete response before Zod validation can run. Streaming individual tokens of a JSON object is meaningless — you need the full object to validate it against the schema. This is a fundamental constraint, not a design choice.

**Trade-off**: The `responseFormat` approach is more reliable than prompt-based extraction (asking the LLM to "return JSON") because it uses the provider's native structured output mechanism, which guarantees schema conformance. However, it's also more rigid — you can't mix free-text reasoning with structured output in the same response.

## The LLM Provider: OpenRouter via `ChatOpenAI`

```typescript
// lib/llm.ts
export const makeLLM = (model = "deepseek/deepseek-v4-pro") =>
  new ChatOpenAI({
    model,
    apiKey: process.env.OPENROUTER_API_KEY,
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
    streaming: true,
  });
```

This project uses `ChatOpenAI` from `@langchain/openai` but points it at **OpenRouter** instead of OpenAI. This works because OpenRouter implements the OpenAI-compatible API specification. The `baseURL` override is the only change needed.

**Why this works**: `ChatOpenAI` doesn't hardcode OpenAI's endpoint. It sends requests to whatever `baseURL` you provide, using the standard `/chat/completions` endpoint with the standard request/response format. Any provider that implements this protocol (OpenRouter, Together AI, Groq, local Ollama) can be used as a drop-in replacement.

**Trade-off**: OpenRouter adds a routing layer between your app and the actual model provider. This introduces additional latency (~50-100ms per request) and a potential point of failure. However, it also provides model fallback, rate limit aggregation, and a unified billing interface.

## Database Integration: `SqlDatabase` from `@langchain/classic`

```typescript
// lib/db.ts
const ds = new DataSource({ type: "sqlite", database: path.join(process.cwd(), "Chinook.db") });
await ds.initialize();
return SqlDatabase.fromDataSourceParams({ appDataSource: ds });
```

`SqlDatabase` is a LangChain wrapper that provides two methods used in this project:

- **`db.run(query)`** — Executes a SQL query and returns the results as a formatted string. Used by the `execute_sql` tool.
- **`db.getTableInfo()`** — Returns the schema of all tables as a string. Used to inject the database schema into the system prompt via `getSchema()`.

The schema injection happens at agent initialization time:

```typescript
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
```

This means the LLM sees the full database schema in its system prompt, enabling it to write correct SQL without guessing table or column names.

## Adaptation Notes: From Deno Notebooks to Next.js

This project is adapted from a set of Deno/Jupyter notebooks (preserved in `MD-files/`). The adaptation involved several significant changes:

| Aspect | Original (Deno Notebook) | Adaptation (Next.js) |
|---|---|---|
| **Runtime** | Deno with top-level `await` | Node.js with async factory functions |
| **LLM provider** | Direct model strings (`"anthropic:claude-sonnet-4-5"`) | `ChatOpenAI` via OpenRouter |
| **DB access** | `contextSchema` + `runtime.context.db` | Closure over `getDb()` singleton |
| **Streaming** | `streamMode: "values"` with `displayMessage()` | `streamMode: "messages"` with SSE |
| **State** | Inline `await` chains | Singleton-cached agent factories |
| **Tool definition** | Module-level constants | Factory functions (`make*Tool()`) |

### The `contextSchema` Shift

The most significant architectural change is in how the database handle reaches the tool. In the original notebooks:

```typescript
// Original (L1.md) — contextSchema carries the db instance
const executeSQL = tool(({ query }, runtime) => {
  return runtime.context.db.run(query);
}, { ... });

const agent = createAgent({
  model: "anthropic:claude-sonnet-4-5-20250929",
  tools: [executeSQL],
  contextSchema: z.object({ db: z.instanceof(SqlDatabase) }),
});

// db is passed at invocation time
await agent.stream({ messages: "..." }, { context: { db } });
```

In the Next.js adaptation:

```typescript
// Adaptation (lib/tools/execute_sql.ts) — closure over getDb()
export const makeExecuteSqlTool = () =>
  tool(async ({ query }) => {
    return await (await getDb()).run(query);
  }, { ... });

// No contextSchema needed — db is accessed via singleton
const agent = createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
});
```

**Why the change?** In the notebook, the `db` instance is created once at the top of the notebook and passed through `context` on every invocation. In Next.js, the database is a server-side singleton managed by `globalThis`. Passing it through `context` on every API request would require serializing a `SqlDatabase` instance through the HTTP boundary, which isn't possible. The closure pattern sidesteps this entirely.

**Trade-off**: The closure pattern means the tool has an implicit dependency on `getDb()` that isn't visible in its type signature. The `contextSchema` approach was more explicit and testable (you could pass a mock `db` via context). The adaptation trades explicitness for practicality.

## Edge Cases & Silent Failures

### 1. Tool Call Without Matching Tool

If the LLM hallucinates a tool call for a tool that wasn't registered (e.g., calls `search_web` when only `execute_sql` is available), LangGraph will return an error message to the LLM. The LLM typically self-corrects, but this wastes a ReAct iteration.

### 2. `streamMode: "messages"` Content Extraction

The route handlers contain defensive content extraction logic that handles three possible shapes of `msg.content`:

```typescript
const text =
  typeof msg.content === "string"
    ? msg.content                                    // Plain text
    : Array.isArray(msg.content)
      ? msg.content.map(b => typeof b === "string" ? b : b?.text ?? "").join("")
      : "";                                          // Unknown format → empty
```

This is necessary because different LLM providers return content in different shapes. OpenAI returns strings; Anthropic returns arrays of content blocks (`[{ type: "text", text: "..." }]`). The adapter layer in `@langchain/openai` normalizes this somewhat, but edge cases still leak through, especially with multimodal responses.

### 3. The `__interrupt__` Check Must Be Exact

In L9's route handler, the interrupt detection uses the `in` operator:

```typescript
if ("__interrupt__" in result) { ... }
```

This is a property check on the result object. If LangGraph changes the interrupt key name in a future version, this check will silently fail and the HITL flow will break without any error message. Pin your `@langchain/langgraph` version.

### 4. Schema Snapshot Staleness

The database schema is captured at agent initialization time:

```typescript
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
```

Since agents are singletons, this schema is frozen at cold start. If you add or drop tables while the server is running, the LLM will operate on stale schema information. For the static Chinook database this is irrelevant, but for dynamic schemas you'd need to move schema injection into a middleware (similar to L8's `dynamicSystemPromptMiddleware`).

## Practical Takeaways

- **`createAgent()` is a ReAct loop compiler.** It takes a model, tools, and optional middleware, and produces a LangGraph state machine. You never touch the graph topology directly.
- **Tool descriptions are a prompt engineering surface.** The LLM decides *when* to call a tool based entirely on its `name` and `description`. Invest time in writing precise, constraint-aware descriptions.
- **Error-as-data enables self-correction.** Returning errors as strings (instead of throwing) lets the LLM see the failure and retry — the core mechanism behind agentic resilience.
- **`streamMode` determines your UI architecture.** `"messages"` for typewriter chat UIs, `"values"` for step-by-step debuggers, `"custom"` for progress indicators. Choose based on what the frontend needs to render.
- **Middleware is the extension point for production concerns.** Dynamic prompts (RBAC), human approval gates, rate limiting, audit logging — all belong in middleware, not in the agent's core definition.
- **Checkpointer choice dictates your scaling story.** `MemorySaver` is dev-only. Production requires a persistent, shared store (`PostgresSaver`, Redis) to support horizontal scaling and crash recovery.

*Questions about the trade-offs? Ask me to compare this to an alternative implementation.*
