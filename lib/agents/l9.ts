import { createAgent, humanInTheLoopMiddleware } from "langchain";
import { MemorySaver } from "@langchain/langgraph";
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
- If the database is offline, ask user to try again later without further comment.

Database schema:
{{SCHEMA}}
`;

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL9Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    const checkpointer = new MemorySaver();
    const prompt = SYSTEM_PROMPT.replace("{{SCHEMA}}", await getSchema());
    return createAgent({
      model: llm,
      tools: [makeExecuteSqlTool()],
      systemPrompt: prompt,
      checkpointer,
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
  })();
  return _agentPromise;
}
