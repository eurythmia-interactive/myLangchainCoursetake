import { createAgent, dynamicSystemPromptMiddleware } from "langchain";
import { z } from "zod";
import { makeLLM } from "../llm";
import { makeExecuteSqlTool } from "../tools/execute_sql";

export const RuntimeContextSchema = z.object({
  isEmployee: z.boolean(),
});
export type RuntimeContext = z.infer<typeof RuntimeContextSchema>;

const SYSTEM_BASE = `You are a careful SQLite analyst.

Rules:
- Think step-by-step.
- When you need data, call the tool \`execute_sql\` with ONE SELECT query.
- Read-only only; no INSERT/UPDATE/DELETE/ALTER/DROP/CREATE/REPLACE/TRUNCATE.
- Limit to 5 rows unless user explicitly asks otherwise.
%s
- If the tool returns 'Error:', revise the SQL and try again.
- Prefer explicit column lists; avoid SELECT *.`;

const dynamicSystemPrompt = dynamicSystemPromptMiddleware((state, runtime) => {
  const ctx = runtime.context as RuntimeContext;
  return !ctx.isEmployee
    ? SYSTEM_BASE.replace("%s", "- Limit access to these tables: Album, Artist, Genre, Playlist, PlaylistTrack, Track.")
    : SYSTEM_BASE.replace("%s", "");
});

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL8Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    return createAgent({
      model: llm,
      tools: [makeExecuteSqlTool()],
      contextSchema: RuntimeContextSchema,
      middleware: [dynamicSystemPrompt],
    });
  })();
  return _agentPromise;
}
