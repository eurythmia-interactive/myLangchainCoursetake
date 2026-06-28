# L7, L8, L9: Structured Output, Dynamic Prompts, and Human-in-the-Loop

## Problem Context

Lessons L1–L6 demonstrated how to build agents that reason, call tools, stream responses, and remember conversations. But three critical questions remain for production deployments:

1. **What if you need typed data, not free text?** L1–L6 agents return natural language. Production APIs often need structured objects — `{ name, email, phone }` — not prose.
2. **What if the system prompt must change per request?** L1–L6 agents use a static system prompt baked at initialization. Real-world apps need role-based access control, A/B testing, or user-specific instructions that vary per request.
3. **What if a human must approve dangerous actions?** L1–L6 agents execute tools autonomously. In regulated industries or high-stakes operations, a human must review and approve tool calls before they run.

L7, L8, and L9 answer these questions. They introduce the final tier of `createAgent()` options: `responseFormat`, `contextSchema`, and `middleware`. L8 and L9 share the **middleware system** — LangChain's extension mechanism for intercepting and modifying agent behavior at specific points in the execution lifecycle.

## The Shared Foundation

### What L7, L8, and L9 Reuse Without Modification

| Component | File | Role |
|---|---|---|
| `makeLLM()` | `lib/llm.ts` | Creates `ChatOpenAI` pointed at OpenRouter |
| Agent factory skeleton | `lib/agents/lX.ts` | Module-level `_agentPromise` + IIFE + `createAgent()` |
| `runtime = "nodejs"` | `app/api/lX/*/route.ts` | Forces Node.js runtime |
| `dynamic = "force-dynamic"` | `app/api/lX/*/route.ts` | Prevents static rendering |
| `HumanMessage` wrapping | Route handlers | `new HumanMessage(message)` before passing to agent |
| `makeExecuteSqlTool()` | `lib/tools/execute_sql.ts` | Used by L8 and L9 (not L7) |

### The Agent Factory Diff

The three agent files differ in which `createAgent()` options they use. Here is the complete set of options across all three:

```typescript
// L7: structured output, no tools, no system prompt
createAgent({
  model: llm,
  tools: [],
  responseFormat: ContactInfoSchema,   // ← NEW
});

// L8: dynamic prompt via middleware + context
createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  contextSchema: RuntimeContextSchema,  // ← NEW
  middleware: [dynamicSystemPrompt],     // ← NEW
});

// L9: human approval gate via middleware + memory
createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
  checkpointer,                          // ← from L6
  middleware: [humanInTheLoopMiddleware({ ... })],  // ← NEW
});
```

L7 introduces `responseFormat`. L8 introduces `contextSchema` and `middleware`. L9 introduces a different `middleware` and reuses `checkpointer` from L6. The `middleware` option is the shared primitive between L8 and L9 — it's the extension point that makes both dynamic prompts and human approval gates possible.

## L7: Structured Output via `responseFormat`

L7 is architecturally unique among all nine lessons. It's the only one that:
- Has **no tools** (`tools: []`)
- Has **no system prompt**
- Uses **`invoke()` instead of `stream()`**
- Returns a **typed object** instead of free text

### The Schema

```typescript
// lib/agents/l7.ts
import { z } from "zod";

export const ContactInfoSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
});
```

This Zod schema defines the exact shape of the structured output. It has three required string fields. The LLM will be constrained to produce an object matching this schema.

### The Agent Configuration

```typescript
return createAgent({
  model: llm,
  tools: [],
  responseFormat: ContactInfoSchema,
});
```

Three things are notable:

1. **`tools: []`** — The agent has no tools. It cannot call functions, query databases, or fetch external data. Its only job is to extract structured information from the input text.

2. **No `systemPrompt`** — There is no system prompt. The `responseFormat` option implicitly instructs the LLM to produce structured output matching the schema. The schema itself serves as the instruction.

3. **`responseFormat: ContactInfoSchema`** — This is the new option. It tells `createAgent()` to constrain the LLM's output to match the Zod schema.

### How `responseFormat` Works Internally

When `responseFormat` is provided, `createAgent()` performs two operations:

**Step 1: Bind the schema to the model.** Under the hood, it calls `model.withStructuredOutput(ContactInfoSchema)`. This uses the LLM provider's native structured output API:
- OpenAI: `response_format: { type: "json_schema", json_schema: { ... } }`
- Anthropic: Tool-use-as-structured-output (the schema becomes a "tool" the model must call)
- Other providers: Provider-specific mechanisms

The key point is that the constraint is enforced at the **provider level**, not just by prompt engineering. The LLM cannot return free text — it must return a valid JSON object matching the schema.

**Step 2: Post-validate the response.** After the LLM returns, the output is parsed through the Zod schema. If it matches, the result is attached to `result.structuredResponse`. If it doesn't match (rare, since the provider enforces the schema), a Zod validation error is thrown.

### The Route Handler: `invoke()` and `structuredResponse`

```typescript
// app/api/l7/extract/route.ts
const result = await agent.invoke({ messages: [new HumanMessage(message)] });
return Response.json({
  structuredResponse: (result as any).structuredResponse ?? null,
  messages: result.messages.map((m: any) => ({
    type: m.type,
    content: m.content,
  })),
});
```

Two things are different from L1–L6 route handlers:

1. **`invoke()` instead of `stream()`** — Structured output requires the complete response before Zod validation can run. You can't validate a partial JSON object. Streaming individual tokens of `{ "name": "Joh...` is meaningless — you need the full object.

2. **`result.structuredResponse`** — The structured output is attached to the result object, not embedded in the message history. The route handler extracts it and returns it as a top-level field in the JSON response.

### The Frontend: Form + Contact Card

L7's page is architecturally different from the chat-based lessons. It uses a textarea for input and a `ContactCard` component for output:

```typescript
// app/l7/page.tsx
<textarea value={transcript} onChange={(e) => setTranscript(e.target.value)} />
<button onClick={handleExtract}>Extract Contact Info</button>
{result && <ContactCard name={result.name} email={result.email} phone={result.phone} />}
```

The user pastes a conversation transcript, clicks "Extract Contact Info", and the page displays the extracted data in a structured card. There is no chat UI, no streaming, no message history — just a form and a result.

### Tracing L7 End-to-End

```
User pastes transcript:
  "We talked with John Doe. His number is 555-123-4567.
   His email was john@example.com."
        │
        ▼
Frontend: POST /api/l7/extract { message: transcript }
        │
        ▼
Route handler: agent.invoke({ messages: [HumanMessage(transcript)] })
        │
        ▼
createAgent internals:
  1. model.withStructuredOutput(ContactInfoSchema)
  2. LLM receives: "Extract contact info from this text" + schema
  3. LLM returns: { name: "John Doe", email: "john@example.com", phone: "555-123-4567" }
  4. Zod validates: ✓ matches ContactInfoSchema
  5. Attached to result.structuredResponse
        │
        ▼
Route handler returns JSON:
  { structuredResponse: { name: "John Doe", email: "john@example.com", phone: "555-123-4567" } }
        │
        ▼
Frontend renders: <ContactCard name="John Doe" email="john@example.com" phone="555-123-4567" />
```

### Why L7 Has No Tools

Structured output and tool calling are **mutually exclusive** in the current LangChain implementation. When `responseFormat` is set, the LLM is constrained to produce a JSON object matching the schema. It cannot simultaneously produce tool calls (which are a different output format). If you need both structured output and tool calling, you'd need a two-stage pipeline: agent with tools → extract structured data from the final message.

## L8: Dynamic System Prompts via Middleware

L8 introduces the **middleware system** — LangChain's extension mechanism for intercepting and modifying agent behavior. Specifically, L8 uses `dynamicSystemPromptMiddleware` to change the system prompt based on runtime context.

### The Problem: Static Prompts

In L1 and L6, the system prompt is baked into the agent at initialization time:

```typescript
const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
return createAgent({ model: llm, tools: [...], systemPrompt: prompt });
```

This works for static instructions, but what if the prompt needs to change per request? For example:
- **Role-based access control**: Employees see all tables; customers see a restricted subset.
- **A/B testing**: Different users get different prompt variations.
- **User-specific instructions**: Premium users get more detailed responses.

Recreating the agent per request is expensive (re-initializes tools, re-fetches schema). The solution is middleware.

### The `contextSchema`: Defining Runtime Context

```typescript
// lib/agents/l8.ts
export const RuntimeContextSchema = z.object({
  isEmployee: z.boolean(),
});
export type RuntimeContext = z.infer<typeof RuntimeContextSchema>;
```

The `contextSchema` defines the shape of the runtime context — data that varies per request but is not part of the user's message. It's a Zod schema, just like tool arguments, which means:
- It's validated at the boundary (invalid context throws an error)
- It provides TypeScript type inference via `z.infer<>`
- It's serialized and passed through the LangGraph state machine

### The Middleware: Intercepting the LLM Call

```typescript
const SYSTEM_BASE = `You are a careful SQLite analyst.

Rules:
- Think step-by-step.
- When you need data, call the tool \`execute_sql\` with ONE SELECT query.
- Read-only only; no INSERT/UPDATE/DELETE/ALTER/DROP/CREATE/REPLACE/TRUNCATE.
- Limit to 5 rows unless the user explicitly asks otherwise.
%s
- If the tool returns 'Error:', revise the SQL and try again.
- Prefer explicit column lists; avoid SELECT *.`;

const dynamicSystemPrompt = dynamicSystemPromptMiddleware((state, runtime) => {
  const ctx = runtime.context as RuntimeContext;
  return !ctx.isEmployee
    ? SYSTEM_BASE.replace("%s", "- Limit access to these tables: Album, Artist, Genre, Playlist, PlaylistTrack, Track.")
    : SYSTEM_BASE.replace("%s", "");
});
```

The `dynamicSystemPromptMiddleware` is a factory that takes a callback function. The callback receives two arguments:

1. **`state`** — The current graph state (message history, tool results, etc.)
2. **`runtime`** — The runtime context (the data passed via `context: { ... }` in the route handler)

The callback returns a string — the system prompt to use for this LLM call. The middleware intercepts the LLM call and replaces the system prompt with the returned string.

**The `%s` placeholder** is a simple string replacement mechanism. If `isEmployee` is false, it's replaced with a table restriction rule. If true, it's replaced with an empty string (no restriction).

### The Agent Configuration

```typescript
return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  contextSchema: RuntimeContextSchema,
  middleware: [dynamicSystemPrompt],
});
```

Two new options:
- **`contextSchema`** — Validates the runtime context shape
- **`middleware`** — An array of middleware functions (here, just one)

Note: There is no `systemPrompt` option. The middleware replaces it entirely. If you provide both `systemPrompt` and a `dynamicSystemPromptMiddleware`, the middleware's output takes precedence.

### The Route Handler: Passing Context

```typescript
// app/api/l8/chat/route.ts
const { message, isEmployee } = await req.json();
// ...
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages", context: { isEmployee: !!isEmployee } }
);
```

The `context` object is passed alongside `streamMode`. It's validated against the `contextSchema` and made available to the middleware via `runtime.context`.

**The `!!isEmployee` coercion** ensures the value is a boolean, even if the frontend sends `undefined`, `null`, or a string.

### The Frontend: Toggle Switch

L8's page includes a checkbox that toggles between employee and customer mode:

```typescript
// app/l8/page.tsx
<label>
  <input
    type="checkbox"
    checked={isEmployee}
    onChange={(e) => setIsEmployee(e.target.checked)}
  />
  Employee Mode
</label>
```

When the checkbox changes, the next message sent to the API will include the updated `isEmployee` value. The middleware will generate a different system prompt, and the LLM will see different table restrictions.

### How Middleware Executes

The middleware runs **before every LLM call**, not just the first one. If the ReAct loop iterates 3 times (LLM → tool → LLM → tool → LLM → END), the middleware fires 3 times. Each time, it receives the current state and runtime context, and returns the system prompt for that iteration.

This is important because the context could theoretically change between iterations (though in this project it doesn't). The middleware is stateless — it's a pure function of `(state, runtime) → string`.

### Tracing L8 End-to-End

```
User toggles: isEmployee = false
User sends: "What is the most costly purchase by Frank Harris?"
        │
        ▼
Frontend: POST /api/l8/chat { message, isEmployee: false }
        │
        ▼
Route handler: agent.stream(..., { context: { isEmployee: false } })
        │
        ▼
ReAct Loop:
  Step 1: Middleware fires
          runtime.context.isEmployee = false
          Returns: SYSTEM_BASE with "- Limit access to these tables: Album, Artist, ..."
          LLM receives restricted system prompt
          LLM decides to call execute_sql
  Step 2: Tool executes query
  Step 3: Middleware fires again
          Same context, same restricted prompt
          LLM generates final answer
        │
        ▼
SSE stream → Chat UI
```

If `isEmployee` were `true`, the middleware would return the unrestricted prompt, and the LLM could query any table.

## L9: Human-in-the-Loop via Middleware

L9 is architecturally the most complex lesson. It uses the same middleware system as L8, but for a fundamentally different purpose: **pausing the agent and waiting for human approval** before executing a tool.

### The Problem: Autonomous Tool Execution

In L1–L8, tools execute autonomously. When the LLM decides to call `execute_sql`, the tool runs immediately. For read-only queries on a demo database, this is fine. But in production, some tool calls are dangerous:
- **Write operations**: `INSERT`, `UPDATE`, `DELETE` could corrupt data.
- **External API calls**: Sending emails, making payments, posting to social media.
- **Expensive operations**: Running large queries that consume significant compute.

A human approval gate ensures these actions are reviewed before execution.

### The Middleware: `humanInTheLoopMiddleware`

```typescript
// lib/agents/l9.ts
import { createAgent, humanInTheLoopMiddleware } from "langchain";

return createAgent({
  model: llm,
  tools: [makeExecuteSqlTool()],
  systemPrompt: prompt,
  checkpointer,  // ← REQUIRED for HITL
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

The `humanInTheLoopMiddleware` is configured with an `interruptOn` object. The keys are tool names (`execute_sql`), and the values specify which decisions are allowed (`"approve"` or `"reject"`).

**Why `checkpointer` is mandatory**: The HITL pattern requires the graph state to persist across the interrupt/resume cycle. When the middleware interrupts the graph, the state (including the pending tool call) is saved to the checkpointer. When the human approves or rejects, the state is restored and the graph continues. Without a checkpointer, the state would be lost between interrupt and resume.

### The Interrupt/Resume Protocol

L9 uses a **two-phase execution** that breaks the normal request/response model:

**Phase 1: Initial Invocation**

```typescript
// app/api/l9/chat/route.ts
const config = { configurable: { thread_id } };

let result: any;
if (resume) {
  // Phase 2: resume from interrupt
  result = await agent.invoke(new Command({ resume }), config);
} else {
  // Phase 1: initial invocation
  result = await agent.invoke({ messages: [new HumanMessage(message)] }, config);
}

if ("__interrupt__" in result) {
  send({ type: "__interrupt__", data: result.__interrupt__ });
} else {
  const lastMsg = result.messages?.at(-1);
  if (lastMsg) {
    send({ type: "ai", content: typeof lastMsg.content === "string" ? lastMsg.content : JSON.stringify(lastMsg.content) });
  }
}
```

In Phase 1, the agent runs the ReAct loop until it reaches the `execute_sql` tool call. The middleware intercepts, serializes the pending tool call into an `__interrupt__` payload, and **halts execution**. The graph state is saved to the checkpointer.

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

This payload describes what the agent wants to do (execute a SQL query) and provides the arguments. The frontend displays this to the user for approval.

**Phase 2: Resume with Decision**

The frontend sends a second POST request with a `resume` field:

```typescript
// Frontend sends: { resume: { decisions: [{ type: "approve" }] }, thread_id }
result = await agent.invoke(new Command({ resume }), config);
```

The `Command({ resume })` object tells LangGraph to:
1. Load the checkpointed state for this `thread_id`
2. Apply the human's decision (approve or reject)
3. Continue the ReAct loop from where it left off

If approved, the `execute_sql` tool runs normally. If rejected, the tool call is skipped and the LLM receives a rejection message, which it can reason about.

### The Frontend: `ChatWithHITL` Component

L9 uses a specialized `ChatWithHITL` component instead of the standard `Chat` component:

```typescript
// app/l9/page.tsx
<ChatWithHITL
  endpoint="/api/l9/chat"
  threadId={threadId}
  onInterrupt={async (data) => {
    return { decisions: data.actionRequests.map(() => ({ type: "approve" })) };
  }}
/>
```

The `onInterrupt` callback is invoked when the API returns an `__interrupt__` event. The callback receives the interrupt data and returns a decision object. In this demo, it auto-approves all action requests. A production implementation would display a modal dialog and wait for the user to click "Approve" or "Reject".

The `ChatWithHITL` component manages the two-phase flow:
1. Send the user's message
2. If `__interrupt__` is received, call `onInterrupt` to get the decision
3. Send a second POST with `{ resume: { decisions } }`
4. Display the final result

### The Route Handler: Branching on `resume`

L9's route handler is the only one that branches based on the request payload:

```typescript
const { message, thread_id, resume } = await req.json();

if (resume) {
  result = await agent.invoke(new Command({ resume }), config);
} else {
  result = await agent.invoke({ messages: [new HumanMessage(message)] }, config);
}
```

If `resume` is present, it's Phase 2 (resume from interrupt). Otherwise, it's Phase 1 (initial invocation). The same endpoint handles both phases.

### Tracing L9 End-to-End

```
User sends: "What are the names of all the employees?"
        │
        ▼
Phase 1: POST /api/l9/chat { message, thread_id: "abc-123" }
        │
        ▼
ReAct Loop:
  Step 1: LLM decides to call execute_sql
          tool_calls: [{ name: "execute_sql", args: { query: "SELECT FirstName, LastName FROM Employee" } }]
  Step 2: Middleware intercepts
          Serializes tool call into __interrupt__ payload
          Halts execution
          Saves state to MemorySaver (keyed by thread_id)
        │
        ▼
Route handler detects "__interrupt__" in result
Sends: data: {"type":"__interrupt__","data":[{...}]}
        │
        ▼
Frontend receives __interrupt__ event
Calls onInterrupt callback
Returns: { decisions: [{ type: "approve" }] }
        │
        ▼
Phase 2: POST /api/l9/chat { resume: { decisions: [...] }, thread_id: "abc-123" }
        │
        ▼
Route handler: agent.invoke(new Command({ resume }), config)
        │
        ▼
LangGraph:
  Loads checkpoint for "abc-123"
  Applies approval decision
  Continues ReAct loop
  Step 2 (resumed): Tool executes query
  Step 3: LLM generates final answer
        │
        ▼
Route handler sends final answer via SSE
        │
        ▼
Frontend displays result
```

## The Middleware System: What L8 and L9 Share

L8 and L9 both use the `middleware` option, but for fundamentally different purposes. Let's examine the shared middleware architecture.

### Middleware Signature

All middleware functions follow the same signature:

```typescript
type Middleware = (state: AgentState, runtime: Runtime<Context>) => void | Promise<void>;
```

The middleware receives the current graph state and runtime context, and can modify the state, interrupt the graph, or perform side effects. The specific behavior depends on the middleware implementation.

### Middleware Execution Points

Middleware can intercept the agent at different points in the execution lifecycle:

- **Before LLM call**: `dynamicSystemPromptMiddleware` intercepts here, modifying the system prompt before the LLM sees it.
- **Before tool execution**: `humanInTheLoopMiddleware` intercepts here, pausing the graph before a tool runs.

The middleware system is extensible — you can write custom middleware to intercept at other points (e.g., after tool execution, before state updates).

### Middleware Composition

The `middleware` option accepts an **array** of middleware functions. They execute in order, like a pipeline:

```typescript
middleware: [middleware1, middleware2, middleware3]
```

If multiple middleware intercept at the same point, they execute sequentially. If one middleware interrupts the graph (like `humanInTheLoopMiddleware`), subsequent middleware in the array don't execute until the graph resumes.

### Middleware vs. System Prompt

L8 demonstrates that middleware can **replace** the system prompt entirely. L9 demonstrates that middleware can **coexist** with a system prompt. The choice depends on whether the prompt needs to vary per request (use middleware) or is static (use `systemPrompt`).

## The Progression: Three Dimensions of Control

L7, L8, and L9 form a deliberate progression. Each lesson adds one new dimension of control over the agent's behavior:

```
L1-L6: Basic agent
  │  Free-text output, static prompts, autonomous execution
  │
  ▼  L7 adds: OUTPUT CONSTRAINT
  │  Structured output via responseFormat
  │  Typed objects instead of prose
  │  invoke() instead of stream()
  │
  ▼  L8 adds: INSTRUCTION DYNAMISM
  │  Dynamic prompts via middleware + contextSchema
  │  Per-request customization without recreating the agent
  │  Role-based access control pattern
  │
  ▼  L9 adds: EXECUTION GATING
  │  Human approval via middleware + checkpointer
  │  Two-phase interrupt/resume protocol
  │  Safe tool execution in regulated environments
```

Each dimension is **orthogonal** to the others. You could combine them: structured output with dynamic prompts (L7 + L8), or human approval with structured output (L9 + L7, though this would require a two-stage pipeline). The lessons keep them separate for pedagogical clarity, but in production you'd mix and match based on your requirements.

## What's Identical Across All Three

Despite their differences, L7, L8, and L9 share a remarkable amount of infrastructure:

### The Agent Factory Pattern

All three use the same module-level singleton pattern:

```typescript
let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getLXAgent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    // ... lesson-specific setup ...
    return createAgent({ model: llm, ... });
  })();
  return _agentPromise;
}
```

The only variation is what happens inside the IIFE. L7 defines the schema. L8 defines the context schema and middleware. L9 creates the checkpointer and middleware.

### The LLM Configuration

All three call `makeLLM()` with no arguments, getting the same `ChatOpenAI` instance configured for DeepSeek via OpenRouter.

### The `runtime` and `dynamic` Exports

All three route handlers export:

```typescript
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
```

### The `HumanMessage` Wrapping

All three route handlers wrap the user's message the same way:

```typescript
const { message } = await req.json();
// ...
{ messages: [new HumanMessage(message)] }
```

L9 additionally handles the `resume` case, but the `HumanMessage` construction for Phase 1 is identical.

## Edge Cases & Silent Failures

### 1. L7's Structured Output Is Not Streamable

L7 uses `invoke()` instead of `stream()` because structured output requires the complete response before Zod validation can run. This means the user sees no feedback until the entire extraction is complete. For long transcripts, this could take several seconds. A production implementation might show a loading spinner or progress indicator.

### 2. L7's Schema Validation Can Fail Silently

If the LLM returns a response that doesn't match the schema (rare, since the provider enforces it), Zod validation will throw an error. The route handler catches this and returns a generic error message:

```typescript
catch (e: any) {
  return Response.json({ error: e?.message ?? String(e) }, { status: 500 });
}
```

The user sees "Internal Server Error" without knowing that the LLM produced malformed output. A production implementation might retry the extraction or fall back to a more permissive schema.

### 3. L8's Middleware Runs on Every LLM Call

The `dynamicSystemPromptMiddleware` runs before **every** LLM call, not just the first one. If the ReAct loop iterates 3 times, the middleware fires 3 times. This is correct behavior (the context could change between iterations), but it means the middleware must be fast. If the middleware performs expensive operations (database lookups, API calls), it could significantly slow down the agent.

### 4. L8's Context Is Not Persisted

The runtime context (`isEmployee`) is passed per request and is not stored in the checkpointer. If L8 were to add a checkpointer (like L6), the context would need to be passed on every request — it wouldn't be "remembered" from the previous turn. This is intentional (context can change per request), but it means the frontend must manage the context state.

### 5. L9's Interrupt Payload Is Opaque

The `__interrupt__` payload is a LangGraph-internal structure that could change between versions. The route handler checks for `"__interrupt__" in result`, which is a property check. If LangGraph changes the interrupt key name in a future version, this check will silently fail and the HITL flow will break without any error message. Pin your `@langchain/langgraph` version.

### 6. L9's `Command({ resume })` Requires Exact Shape

The `resume` object must match the expected shape:

```typescript
{ decisions: [{ type: "approve" }] }
// or
{ decisions: [{ type: "reject", message: "..." }] }
```

If the frontend sends a malformed `resume` object (e.g., `{ decision: "approve" }` instead of `{ decisions: [...] }`), LangGraph will throw an error. The route handler catches this and returns a generic error message, but the user sees no indication that the approval flow is broken.

### 7. L9's Checkpointer Is Mandatory but Not Obvious

The `checkpointer` option is required for HITL to work, but the error message if you forget it is not helpful. Without a checkpointer, the interrupt will succeed, but the resume will fail with a cryptic "no checkpoint found" error. The lesson includes the checkpointer, but if you're adapting this pattern, don't forget it.

### 8. L9's Thread ID Is Client-Generated

Like L6, L9's `thread_id` is generated by the frontend and sent to the server. This means a malicious client could send any `thread_id` and resume another user's interrupted tool call. For production, the server should generate and manage thread IDs, associating them with authenticated user sessions.

### 9. L8 and L9's Middleware Is Not Composable (Yet)

L8 uses `dynamicSystemPromptMiddleware`. L9 uses `humanInTheLoopMiddleware`. If you wanted both (dynamic prompts + human approval), you'd pass both in the `middleware` array:

```typescript
middleware: [dynamicSystemPrompt, humanInTheLoopMiddleware({ ... })]
```

However, the interaction between middleware is not always predictable. If the dynamic prompt middleware changes the system prompt in a way that affects the LLM's tool-calling behavior, it could change which tools the HITL middleware needs to approve. Test middleware combinations thoroughly.

## Practical Takeaways

- **`responseFormat` constrains output at the provider level.** It's not just prompt engineering — the LLM provider enforces the schema, making structured output reliable. Use it when you need typed data for APIs, databases, or downstream processing.
- **Structured output and streaming are mutually exclusive.** You can't validate a partial JSON object. Use `invoke()` for structured output, `stream()` for free-text chat.
- **Middleware is the extension point for production concerns.** Dynamic prompts (RBAC, A/B testing), human approval gates, rate limiting, audit logging — all belong in middleware, not in the agent's core definition.
- **`contextSchema` validates runtime context at the boundary.** Like tool argument schemas, it provides type safety and prevents invalid context from reaching the middleware.
- **HITL requires a checkpointer.** The graph state must persist across the interrupt/resume cycle. Without a checkpointer, the resume will fail.
- **The interrupt/resume protocol is a two-phase flow.** Phase 1 interrupts and returns the pending action. Phase 2 resumes with the human's decision. The same endpoint handles both phases, branching on the `resume` field.
- **Middleware runs on every LLM call.** If your middleware performs expensive operations, it will slow down the agent. Keep middleware fast and stateless.
- **L7, L8, and L9 are orthogonal.** You can combine them (structured output + dynamic prompts, or HITL + memory), but test the interactions thoroughly.

*Questions about the trade-offs? Ask me to compare this to an alternative implementation.*
