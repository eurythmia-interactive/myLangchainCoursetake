import { createAgent } from "langchain";
import { makeLLM } from "../llm";
import { makeWeatherTool } from "../tools/weather";

const SYSTEM_PROMPT = "You are a helpful assistant.";

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL3Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    return createAgent({
      model: llm,
      tools: [makeWeatherTool()],
      systemPrompt: SYSTEM_PROMPT,
    });
  })();
  return _agentPromise;
}
