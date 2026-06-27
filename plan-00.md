Here is the comprehensive, step-by-step master instruction set designed specifically to be fed into an AI code assistant (like opencode.ai, Cursor, or Aider). It contains zero implementation code, focusing strictly on architecture, file structure, dependencies, and logical requirements.

***

# Master Instruction Set: Next.js LangGraph SQL Agent

**Context for AI Assistant:** You are tasked with building a production-ready Next.js (App Router) application that wraps a LangGraph SQL Agent. The agent uses an SQLite database (`Chinook.db`) to answer analytical questions. The LLM is hosted via OpenRouter (DeepSeek model). The frontend must stream the agent's thoughts and final answers in real-time.

## Phase 1: Environment & Project Initialization

**Task 1.1: Scaffold the Next.js Application**
*   Initialize a new Next.js project using the App Router.
*   Ensure TypeScript and Tailwind CSS are enabled.
*   Use the `src` directory structure if preferred, but ensure the `app` directory is used for routing.

**Task 1.2: Install Required Dependencies**
Install the following exact packages. Do not use legacy LangChain packages; use the modular ones:
*   **LangChain Core & Umbrella:** `langchain`, `@langchain/core`
*   **LangGraph:** `@langchain/langgraph`
*   **LLM Providers:** `@langchain/openai` (We will use this for OpenRouter)
*   **Database & ORM:** `typeorm`, `better-sqlite3`, `@langchain/community` (specifically for the `SqlDatabase` wrapper if needed, or use the classic `@langchain/classic/sql_db` as seen in the reference files).
*   **Validation:** `zod`
*   **Environment:** `dotenv` (if running standalone scripts, though Next.js handles `.env.local` natively).

**Task 1.3: Configure Environment Variables**
*   Create a `.env.local` file in the project root.
*   Add `OPENROUTER_API_KEY` (Required for the DeepSeek model).
*   Add `LANGSMITH_API_KEY`, `LANGSMITH_TRACING=true`, and `LANGSMITH_PROJECT` (Optional, for debugging).

**Task 1.4: Database Asset Placement**
*   Instruct the user to place the `Chinook.db` SQLite file in the absolute root of the Next.js project (same level as `package.json`), *not* inside the `public` or `app` folders, to ensure TypeORM can resolve the relative path correctly during server execution.

## Phase 2: Database Singleton Layer

**Task 2.1: Create the Database Module**
*   Create a new file at `lib/db.ts`.
*   **CRITICAL NEXT.JS CONSTRAINT:** Next.js hot module replacement (HMR) will re-evaluate files on save. If TypeORM initializes a new SQLite connection on every reload, the database will lock or crash. 
*   Implement a Singleton pattern by attaching the initialized TypeORM `DataSource` and the LangChain `SqlDatabase` instance to `globalThis`.
*   Create an asynchronous `getDb()` function that checks `globalThis` for an existing connection. If it exists and is initialized, return it. If not, initialize the `DataSource` (type: `sqlite`, database: `./Chinook.db`), create the `SqlDatabase` wrapper, save both to `globalThis`, and return the wrapper.

## Phase 3: LangGraph Agent & Tool Configuration

**Task 3.1: Create the Agent Module**
*   Create a new file at `lib/agent.ts`.

**Task 3.2: Configure the OpenRouter LLM**
*   Import `ChatOpenAI` from `@langchain/openai`.
*   Instantiate the model. 
*   **CRITICAL OPENROUTER CONSTRAINT:** You must override the default OpenAI base URL. Set the `configuration.baseURL` to `https://openrouter.ai/api/v1`.
*   Set the `model` parameter to the DeepSeek model ID (e.g., `deepseek/deepseek-chat` or `deepseek/deepseek-r1` depending on the exact OpenRouter routing string).
*   Pass the `OPENROUTER_API_KEY` from `process.env`.

**Task 3.3: Define the SQL Execution Tool**
*   Import `tool` from `langchain` and `z` from `zod`.
*   Create the `execute_sql` tool.
*   The tool's schema must be a Zod object expecting a single string parameter named `query`.
*   The tool's execution function must accept the query, retrieve the database instance (either via closure if initialized at the module level, or via runtime context), and execute the query.
*   Wrap the execution in a try/catch block. If an error occurs, return the error message as a string so the LLM can self-correct, rather than throwing and crashing the graph.
*   Set the tool description to explicitly state it is for READ-ONLY SQLite SELECT queries.

**Task 3.4: Define the System Prompt**
*   Create a comprehensive system prompt string.
*   Include strict rules: Think step-by-step, use explicit column names (no `SELECT *`), limit to 5 rows by default, strictly forbid write operations (INSERT/UPDATE/DELETE/DROP), and instruct the model to retry up to 5 times if the tool returns an "Error:" string.

**Task 3.5: Initialize the LangGraph Agent**
*   Import `createReactAgent` (or `createAgent` depending on the exact LangGraph prebuilt version being used) and `MemorySaver` from `@langchain/langgraph`.
*   Initialize the `MemorySaver` checkpointer for conversational memory.
*   Compile the agent graph by passing the OpenRouter LLM, the array containing the `execute_sql` tool, the system prompt, and the checkpointer.
*   Export the compiled agent.

## Phase 4: Next.js API Route (Streaming Backend)

**Task 4.1: Create the Route Handler**
*   Create a new file at `app/api/chat/route.ts`.
*   **CRITICAL NEXT.JS CONSTRAINT:** Explicitly export `const runtime = 'nodejs'`. TypeORM and SQLite cannot run in the Vercel Edge runtime.

**Task 4.2: Implement the POST Handler**
*   The handler should accept a POST request and parse the JSON body to extract the user's `message` and a `thread_id` (for conversational memory).
*   Call the `getDb()` function from `lib/db.ts` to ensure the database is ready.

**Task 4.3: Stream the LangGraph Execution**
*   Import `HumanMessage` from `@langchain/core/messages`.
*   Invoke the agent's `.stream()` method. 
*   Pass the user message wrapped in a `HumanMessage`.
*   **CRITICAL STREAMING CONSTRAINT:** Set `streamMode` to `"messages"` (or `"values"` depending on desired granularity, but `"messages"` is best for token-by-token UI streaming).
*   Pass the `thread_id` inside the `configurable` object.

**Task 4.4: Format as Server-Sent Events (SSE)**
*   Create a `ReadableStream`.
*   Iterate over the async generator returned by LangGraph.
*   For each chunk, extract the text content.
*   Use a `TextEncoder` to format the data as SSE (`data: {JSON_STRING}\n\n`). The JSON should include the message type (e.g., "ai", "tool") and the content.
*   Send a final `[DONE]` event when the stream finishes.
*   Return a new `Response` object with the `ReadableStream`, setting headers for `Content-Type: text/event-stream`, `Cache-Control: no-cache`, and `Connection: keep-alive`.

## Phase 5: Frontend Chat Interface (Streaming UI)

**Task 5.1: Create the Client Component**
*   Create a new file at `app/page.tsx`.
*   Add the `"use client"` directive at the very top, as this component requires browser APIs (fetch streaming, state).

**Task 5.2: State Management**
*   Use React `useState` to manage:
    1.  An array of `messages` (objects containing `role` and `content`).
    2.  The current `input` string from the text box.
    3.  An `isLoading` boolean to disable the form during streaming.

**Task 5.3: Implement the Streaming Fetch Logic**
*   Create a submit handler that prevents default form submission.
*   Append the user's message to the `messages` state array.
*   Append an empty placeholder AI message to the array.
*   Use the native `fetch` API to POST to `/api/chat` with the message and a hardcoded or generated `thread_id`.
*   **CRITICAL STREAMING CONSTRAINT:** Do not use `await response.json()`. Instead, get the `response.body.getReader()`.
*   Create a loop using `reader.read()`. Decode the chunks using `TextDecoder`.
*   Parse the SSE lines. Look for lines starting with `data: `.
*   Parse the JSON payload. If the content exists, append it to the placeholder AI message in the state array to create a typewriter effect.
*   Break the loop when the `[DONE]` sentinel is received or the stream closes.

**Task 5.4: Build the UI Layout**
*   Render a scrollable container for the chat history.
*   Map over the `messages` array, rendering distinct styles for "human" and "ai" roles.
*   Render a form at the bottom with an `<input>` for typing and a `<button>` to send. Disable both if `isLoading` is true.

## Phase 6: Verification & Edge Cases

**Task 6.1: Testing Instructions**
*   Start the Next.js development server.
*   Verify that modifying a file does not crash the app with "Database Locked" errors (validates the Singleton pattern).
*   Ask a question like "What are all the tables?" to verify tool calling.
*   Ask a complex question like "Which genre has the longest tracks on average?" to verify multi-step reasoning and streaming.

**Task 6.2: Troubleshooting Directives**
*   If the LLM fails to call the tool, verify that the OpenRouter model ID is correct and that the model supports function calling. (DeepSeek models generally do, but formatting can sometimes be strict).
*   If the UI freezes, check that the API route is correctly flushing the SSE chunks and the frontend reader loop is not blocking.
*   If TypeORM throws an error about missing tables, ensure the `Chinook.db` file is not corrupted and is located in the correct relative path.

*** 

**End of Instructions.** Feed this exact prompt to your AI coding assistant to generate the complete, working application.