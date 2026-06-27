import { createAgent } from "langchain";
import { makeLLM } from "../llm";
import { getMcpTools } from "../mcp/time_client";

const SYSTEM_PROMPT = "You are a helpful assistant.";

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL5Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    const mcpTools = await getMcpTools();
    return createAgent({
      model: llm,
      tools: mcpTools,
      systemPrompt: SYSTEM_PROMPT,
    });
  })();
  return _agentPromise;
}
