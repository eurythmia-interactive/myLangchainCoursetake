import { createAgent } from "langchain";
import { makeLLM } from "../llm";
import { makeCalculatorTool } from "../tools/calculator";

const SYSTEM_PROMPT = "You are a helpful assistant.";

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL4Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    return createAgent({
      model: llm,
      tools: [makeCalculatorTool()],
      systemPrompt: SYSTEM_PROMPT,
    });
  })();
  return _agentPromise;
}
