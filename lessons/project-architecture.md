# Project Architecture: A Complete Guide to the LangChain V1 Next.js App

## Overview

In this lesson, we'll explore how this project is structured from the ground up. You'll learn:

- **Why Next.js App Router** was chosen for this project
- **How the folder structure** organizes code into logical layers
- **The agent factory pattern** that makes each lesson self-contained
- **How SSE streaming** delivers real-time AI responses
- **The database singleton** that survives hot reloads
- **How components** are shared across all 9 lessons

By the end, you'll understand not just *what* each file does, but *why* it's organized this way — and how to add your own lessons.

## Prerequisites

Before diving in, you should know:

- **Basic TypeScript**: You can read `async/await`, types, and imports
- **What Next.js is**: A React framework for building web apps
- **What an API is**: A way for frontend and backend to talk
- **What SQLite is**: A lightweight database stored in a single file

If any of these are unfamiliar, don't worry — we'll explain as we go!

## Main Concepts

### 1. The Big Picture: Three Layers

Think of this project like a restaurant:

```
┌─────────────────────────────────────────┐
│  Frontend (app/)                        │  ← The dining room
│  - Pages users see                      │
│  - Chat UI, navigation, forms           │
└─────────────────────────────────────────┘
                  ↓
┌─────────────────────────────────────────┐
│  API Routes (app/api/)                  │  ← The kitchen
│  - Receives requests from frontend      │
│  - Calls agents, streams responses      │
└─────────────────────────────────────────┘
                  ↓
┌─────────────────────────────────────────┐
│  Shared Infrastructure (lib/)           │  ← The pantry
│  - Database, LLM, tools, agents         │
│  - Reusable across all lessons          │
└─────────────────────────────────────────┘
```

**Why this separation?**
- Frontend can change without breaking backend
- Backend can change without breaking frontend
- Shared code (like the database) is written once, used everywhere

### 2. Project Structure

```
myTypescriptAdaptation/
├── app/                          # Next.js App Router (frontend + API)
│   ├── layout.tsx                # Root layout (wraps all pages)
│   ├── page.tsx                  # Home page (lesson menu)
│   ├── globals.css               # Global styles
│   ├── l1/page.tsx               # Lesson 1 page
│   ├── l2/page.tsx               # Lesson 2 page
│   ├── ...                       # Lessons 3-9
│   └── api/                      # API routes
│       ├── health/route.ts       # Health check
│       ├── l1/chat/route.ts      # Lesson 1 API
│       ├── l2/chat/route.ts      # Lesson 2 API
│       └── ...                   # Lessons 3-9 APIs
├── components/                   # Reusable React components
│   ├── NavMenu.tsx               # Top navigation
│   ├── Chat.tsx                  # Generic chat UI
│   ├── MessageBubble.tsx         # Single message display
│   └── ...                       # Other UI components
├── lib/                          # Shared infrastructure
│   ├── db.ts                     # Database singleton
│   ├── llm.ts                    # LLM factory
│   ├── tools/                    # Tool definitions
│   │   ├── execute_sql.ts
│   │   ├── check_haiku.ts
│   │   └── calculator.ts
│   └── agents/                   # Agent factories
│       ├── l1.ts
│       ├── l2.ts
│       └── ...
├── Chinook.db                    # SQLite database file
├── package.json                  # Dependencies
├── next.config.ts                # Next.js configuration
└── docker-compose.yml            # Deployment config
```

**Key insight**: Each lesson (L1-L9) has **three files**:
1. `app/lX/page.tsx` — The frontend page
2. `app/api/lX/chat/route.ts` — The backend API
3. `lib/agents/lX.ts` — The agent configuration

This makes each lesson **self-contained** and easy to understand in isolation.

### 3. Next.js App Router

Next.js 15 uses the **App Router**, which organizes code by file system:

```typescript
// app/l1/page.tsx
export default function L1Page() {
  return <Chat endpoint="/api/l1/chat" />;
}
```

**How it works**:
- The folder path becomes the URL: `app/l1/page.tsx` → `/l1`
- Files named `page.tsx` are automatically routes
- Files named `layout.tsx` wrap child routes
- Files named `route.ts` in `api/` folders are API endpoints

**Why App Router?**
- **File-based routing**: No need to configure routes manually
- **Server Components**: Pages render on the server by default (faster)
- **Client Components**: Mark with `"use client"` for interactivity
- **API Routes**: Built-in backend without a separate server

### 4. Shared Infrastructure (`lib/`)

The `lib/` folder contains code that **multiple lessons share**. Let's look at the two most important files:

#### `lib/db.ts` — Database Singleton

```typescript
import path from "node:path";
import { DataSource } from "typeorm";
import { SqlDatabase } from "@langchain/classic/sql_db";

type GlobalCache = typeof globalThis & {
  __dbPromise?: Promise<SqlDatabase>;
};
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

**What it does**:
- Creates a database connection **once** and reuses it
- Stores the connection in `globalThis` (survives hot reloads)
- Returns a `Promise` so multiple callers can wait for the same connection

**Why `globalThis`?**
In development, Next.js reloads files when you save. If we created a new database connection on every reload, we'd get "database locked" errors. `globalThis` persists across reloads.

**Analogy**: Think of it like a library card. You get one card and reuse it, rather than applying for a new card every time you visit.

#### `lib/llm.ts` — LLM Factory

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

**What it does**:
- Creates a configured LLM instance
- Uses OpenRouter as the API provider
- Enables streaming by default
- Allows overriding the model name

**Why a factory function?**
- **Consistency**: All agents use the same configuration
- **Flexibility**: Can change the model in one place
- **Testability**: Easy to mock in tests

### 5. Agent Factory Pattern

Each lesson has its own agent in `lib/agents/lX.ts`. Let's look at L1:

```typescript
import { createAgent } from "langchain";
import { makeLLM } from "../llm";
import { makeExecuteSqlTool } from "../tools/execute_sql";
import { getSchema } from "../db";

const SYSTEM_PROMPT = `
You are a careful SQLite analyst.

Rules:
- Think step-by-step.
- When you need data, call the tool \`execute_sql\` with ONE SELECT query.
- Read-only only; no INSERT/UPDATE/DELETE/ALTER/DROP/CREATE/REPLACE/TRUNCATE.
- Limit to 5 rows unless user explicitly asks otherwise.
- If the tool returns 'Error:', revise the SQL and try again.
- Limit the number of attempts to 5.
- Prefer explicit column lists; avoid SELECT *.

Database schema:
{{SCHEMA}}
`;

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL1Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
    return createAgent({
      model: llm,
      tools: [makeExecuteSqlTool()],
      systemPrompt: prompt,
    });
  })();
  return _agentPromise;
}
```

**Key patterns**:

1. **Singleton caching**: `_agentPromise` ensures the agent is created once
2. **Lazy initialization**: Agent is only created when first requested
3. **Schema injection**: Database schema is fetched and inserted into the prompt
4. **Tool composition**: Tools are created via factories (`makeExecuteSqlTool()`)

**Why this pattern?**
- **Performance**: Creating an agent is expensive (loads schema, initializes tools)
- **Memory efficiency**: One agent instance shared across all requests
- **Hot reload safe**: Works with Next.js development mode

**Analogy**: Think of it like a coffee machine. You don't buy a new machine every time you want coffee — you use the same one over and over.

### 6. API Routes with SSE Streaming

Each lesson has an API route that streams responses back to the frontend:

```typescript
// app/api/l1/chat/route.ts
import { NextRequest } from "next/server";
import { HumanMessage } from "@langchain/core/messages";
import { getL1Agent } from "@/lib/agents/l1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY) {
    return new Response("OPENROUTER_API_KEY not set", { status: 500 });
  }

  const { message } = await req.json();
  if (typeof message !== "string" || !message.trim()) {
    return new Response("Invalid message", { status: 400 });
  }

  const agent = await getL1Agent();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      try {
        const eventStream = await agent.stream(
          { messages: [new HumanMessage(message)] },
          { streamMode: "messages" }
        );
        for await (const [msg, metadata] of eventStream) {
          if (req.signal.aborted) break;
          const type = (msg as any).getType?.() ?? (msg as any).type;
          const text =
            typeof (msg as any).content === "string"
              ? (msg as any).content
              : Array.isArray((msg as any).content)
                ? ((msg as any).content as any[])
                    .map((b: any) => (typeof b === "string" ? b : b?.text ?? ""))
                    .join("")
                : "";

          if (type === "ai" && text) {
            send({ type: "ai", content: text });
          } else if (type === "tool") {
            send({ type: "tool", name: (msg as any).name ?? "tool", content: text });
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (e: any) {
        send({ type: "error", content: e?.message ?? String(e) });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
```

**What it does**:
1. Validates the request (checks for API key, valid message)
2. Gets the agent (creates it if needed)
3. Starts streaming from the agent
4. For each message chunk, sends it as SSE (Server-Sent Events)
5. Sends `[DONE]` when finished

**What is SSE?**
Server-Sent Events is a way for the server to push data to the client over a single HTTP connection. Unlike WebSockets, it's one-way (server → client) and uses standard HTTP.

**Why SSE instead of WebSockets?**
- **Simpler**: No need for a separate WebSocket server
- **HTTP-friendly**: Works with load balancers, proxies, CDNs
- **Auto-reconnect**: Browsers automatically reconnect if connection drops
- **Perfect for streaming**: AI responses are one-way (server → client)

**Analogy**: Think of SSE like a live news ticker. The server keeps sending updates, and the client displays them as they arrive.

### 7. Component Architecture

The `components/` folder contains reusable React components. Let's look at the most important one:

#### `components/Chat.tsx` — Generic Chat UI

```typescript
"use client";
import { useEffect, useRef, useState } from "react";
import MessageBubble from "./MessageBubble";

type ToolCall = { name: string; content: string };
type Message = { role: "human" | "ai"; content: string; toolCalls: ToolCall[] };

type Props = {
  endpoint: string;
  threadId?: string;
  placeholder?: string;
  initialMessage?: string;
};

export default function Chat({ endpoint, threadId, placeholder, initialMessage }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(initialMessage ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    const userMsg: Message = { role: "human", content: input, toolCalls: [] };
    setMessages((m) => [...m, userMsg, { role: "ai", content: "", toolCalls: [] }]);
    setInput("");
    setIsLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMsg.content, thread_id: threadId }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`Request failed: ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") {
            try { await reader.cancel(); } catch {}
            return;
          }
          let evt: { type: string; content: string; name?: string };
          try { evt = JSON.parse(payload); } catch { continue; }
          setMessages((m) => {
            if (m.length === 0) return m;
            const next = m.slice();
            const last = { ...next[next.length - 1] };
            if (evt.type === "ai") last.content += evt.content;
            else if (evt.type === "tool") last.toolCalls = [...last.toolCalls, { name: evt.name ?? "tool", content: evt.content }];
            else if (evt.type === "error") last.content += `\n\n_⚠️ ${evt.content}_`;
            next[next.length - 1] = last;
            return next;
          });
        }
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        setMessages((m) => {
          if (m.length === 0) return m;
          const next = m.slice();
          const last = { ...next[next.length - 1] };
          last.content = last.content || `_⚠️ ${e?.message ?? String(e)}_`;
          next[next.length - 1] = last;
          return next;
        });
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-200px)]">
      <div ref={containerRef} className="flex-1 overflow-y-auto space-y-4 pb-4">
        {messages.length === 0 && (
          <p className="text-gray-400 text-sm text-center mt-12">
            {placeholder ?? "Ask a question..."}
          </p>
        )}
        {messages.map((m, i) => (
          <MessageBubble key={i} message={m} />
        ))}
      </div>
      <form onSubmit={onSubmit} className="flex gap-2 pt-2 border-t">
        <input
          className="flex-1 border rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
          placeholder={placeholder ?? "Type a message..."}
        />
        <button
          className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white px-4 rounded-lg text-sm font-medium"
          disabled={isLoading || !input.trim()}
        >
          {isLoading ? "Thinking…" : "Send"}
        </button>
      </form>
    </div>
  );
}
```

**What it does**:
- Manages chat state (messages, input, loading)
- Sends messages to the API endpoint
- Streams responses back and updates the UI in real-time
- Handles errors gracefully
- Auto-scrolls to the latest message

**Why is it generic?**
- **Reusable**: All 9 lessons use the same chat component
- **Configurable**: Pass different `endpoint` for different lessons
- **Flexible**: Optional `threadId` for lessons with memory (L6, L9)

**Key features**:
- **AbortController**: Allows canceling requests if user navigates away
- **Buffer parsing**: Handles partial SSE chunks correctly
- **Functional state updates**: Avoids stale closures in async code

### 8. Database Singleton Pattern

The database singleton is one of the most important patterns in this project. Let's break it down:

```typescript
// lib/db.ts
type GlobalCache = typeof globalThis & {
  __dbPromise?: Promise<SqlDatabase>;
};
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

**Step-by-step**:

1. **Check if connection exists**: `if (g.__dbPromise) return g.__dbPromise;`
   - If we already have a connection, return it immediately
   
2. **Create connection asynchronously**: `g.__dbPromise = (async () => { ... })();`
   - Start creating the connection
   - Store the Promise (not the result) so multiple callers can wait
   
3. **Initialize DataSource**: Creates a TypeORM connection to SQLite
   - `path.join(process.cwd(), "Chinook.db")` ensures the path is correct
   
4. **Wrap in LangChain**: `SqlDatabase.fromDataSourceParams` adapts TypeORM to LangChain's interface

5. **Return the Promise**: Callers can `await getDb()` to get the connection

**Why store a Promise, not the result?**
- Multiple API requests might call `getDb()` simultaneously
- If we stored the result, the second caller would get `undefined` (connection not ready yet)
- By storing the Promise, both callers wait for the same connection

**Analogy**: Think of it like ordering pizza. You call once, and everyone waits for the same delivery. You don't call twice and get two pizzas.

### 9. Tool Factory Pattern

Tools are created via factory functions:

```typescript
// lib/tools/execute_sql.ts
import { tool } from "langchain";
import { z } from "zod";
import { getDb } from "../db";

export const makeExecuteSqlTool = () =>
  tool(
    async ({ query }: { query: string }) => {
      try {
        return await (await getDb()).run(query);
      } catch (e: any) {
        return `Error: ${e?.message ?? String(e)}`;
      }
    },
    {
      name: "execute_sql",
      description: "Execute a READ-ONLY SQLite SELECT query and return results.",
      schema: z.object({ query: z.string() }),
    }
  );
```

**Why a factory?**
- **Lazy database access**: `getDb()` is only called when the tool is invoked
- **Fresh tool instance**: Each agent gets its own tool instance
- **Testability**: Easy to create tools with different configurations

**Error handling**:
- Catches errors and returns them as strings
- Allows the LLM to see the error and retry with a different query
- Prevents the entire request from failing

### 10. Deployment with Docker

The project includes Docker configuration for easy deployment:

```yaml
# docker-compose.yml
services:
  app:
    build: .
    ports:
      - "3000:3000"
    env_file: .env.local
    restart: unless-stopped
    volumes:
      - ./Chinook.db:/app/Chinook.db:ro
```

**What it does**:
- Builds a Docker image from the Dockerfile
- Exposes port 3000
- Loads environment variables from `.env.local`
- Mounts the database file as read-only
- Automatically restarts if the app crashes

**Why Docker?**
- **Consistency**: Same environment on every machine
- **Isolation**: Dependencies don't conflict with host system
- **Scalability**: Easy to run multiple instances
- **Deployment**: One command to deploy anywhere

## Code Walkthrough

Let's trace a request from start to finish:

### 1. User types a message

**File**: `app/l1/page.tsx`
```typescript
<Chat endpoint="/api/l1/chat" />
```

The user sees the L1 page, which renders the `Chat` component.

### 2. User submits the form

**File**: `components/Chat.tsx`
```typescript
async function onSubmit(e: React.FormEvent) {
  const userMsg: Message = { role: "human", content: input, toolCalls: [] };
  setMessages((m) => [...m, userMsg, { role: "ai", content: "", toolCalls: [] }]);
  
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: userMsg.content, thread_id: threadId }),
    signal: controller.signal,
  });
```

The `Chat` component:
- Adds the user message to the UI
- Adds an empty AI message placeholder
- Sends a POST request to `/api/l1/chat`

### 3. API route receives the request

**File**: `app/api/l1/chat/route.ts`
```typescript
export async function POST(req: NextRequest) {
  const { message } = await req.json();
  const agent = await getL1Agent();
```

The API route:
- Parses the JSON body
- Gets the L1 agent (creates it if needed)

### 4. Agent is created (first time only)

**File**: `lib/agents/l1.ts`
```typescript
export async function getL1Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
    return createAgent({
      model: llm,
      tools: [makeExecuteSqlTool()],
      systemPrompt: prompt,
    });
  })();
  return _agentPromise;
}
```

The agent factory:
- Checks if agent already exists
- Creates LLM instance
- Fetches database schema
- Creates the agent with tools and prompt

### 5. Agent streams a response

**File**: `app/api/l1/chat/route.ts`
```typescript
const eventStream = await agent.stream(
  { messages: [new HumanMessage(message)] },
  { streamMode: "messages" }
);
for await (const [msg, metadata] of eventStream) {
  if (type === "ai" && text) {
    send({ type: "ai", content: text });
  } else if (type === "tool") {
    send({ type: "tool", name: (msg as any).name ?? "tool", content: text });
  }
}
```

The agent:
- Processes the user message
- Decides to call a tool (e.g., `execute_sql`)
- Executes the tool
- Generates a response
- Streams each chunk back as SSE

### 6. Tool is invoked

**File**: `lib/tools/execute_sql.ts`
```typescript
async ({ query }: { query: string }) => {
  try {
    return await (await getDb()).run(query);
  } catch (e: any) {
    return `Error: ${e?.message ?? String(e)}`;
  }
}
```

The tool:
- Gets the database connection
- Runs the SQL query
- Returns results (or error message)

### 7. Frontend receives chunks

**File**: `components/Chat.tsx`
```typescript
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buffer = "";
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split("\n\n");
  buffer = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.startsWith("data: ")) continue;
    const payload = line.slice(6);
    if (payload === "[DONE]") {
      try { await reader.cancel(); } catch {}
      return;
    }
    let evt: { type: string; content: string; name?: string };
    try { evt = JSON.parse(payload); } catch { continue; }
    setMessages((m) => {
      const next = m.slice();
      const last = { ...next[next.length - 1] };
      if (evt.type === "ai") last.content += evt.content;
      else if (evt.type === "tool") last.toolCalls = [...last.toolCalls, { name: evt.name ?? "tool", content: evt.content }];
      next[next.length - 1] = last;
      return next;
    });
  }
}
```

The frontend:
- Reads the response stream
- Parses SSE chunks
- Updates the UI with each chunk
- Appends AI text to the last message
- Adds tool calls to the last message

### 8. User sees the response

**File**: `components/MessageBubble.tsx`
```typescript
{message.toolCalls.length > 0 && (
  <div className="mb-2 space-y-1">
    {message.toolCalls.map((tc, j) => (
      <details key={j} className="text-xs">
        <summary className="cursor-pointer opacity-80 select-none">
          🔧 {tc.name}
        </summary>
        <pre className="mt-1 p-2 bg-gray-900 text-gray-100 rounded text-[11px] whitespace-pre-wrap overflow-x-auto">
          {tc.content}
        </pre>
      </details>
    ))}
  </div>
)}
<div className={`markdown text-sm ${isHuman ? "text-white" : "text-gray-900"}`}>
  {message.content ? (
    <ReactMarkdown>{message.content}</ReactMarkdown>
  ) : (
    <span className="opacity-50">…</span>
  )}
</div>
```

The `MessageBubble` component:
- Displays tool calls in collapsible sections
- Renders AI text as markdown
- Shows a loading indicator if content is empty

## Key Takeaways

- **Three-layer architecture**: Frontend (app/), API routes (app/api/), shared infrastructure (lib/)
- **File-based routing**: Next.js App Router maps folders to URLs automatically
- **Agent factory pattern**: Each lesson has a singleton agent created on first use
- **Database singleton**: Stored in `globalThis` to survive hot reloads
- **SSE streaming**: Real-time responses over standard HTTP
- **Generic components**: `Chat` component reused across all lessons
- **Tool factories**: Lazy database access, fresh tool instances
- **Docker deployment**: One-command deployment to any VPS

## Next Steps

Now that you understand the architecture, here's what to explore next:

1. **Add a new lesson**: Create `app/l10/page.tsx`, `app/api/l10/chat/route.ts`, and `lib/agents/l10.ts`
2. **Modify an existing lesson**: Change the system prompt in `lib/agents/l1.ts`
3. **Add a new tool**: Create `lib/tools/my_tool.ts` and add it to an agent
4. **Experiment with streaming**: Try different `streamMode` values in L3
5. **Deploy to a VPS**: Use `docker-compose up -d` to deploy

Questions? Ask me to explain any part in more detail!