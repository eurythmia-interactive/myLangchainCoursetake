import { createAgent } from "langchain";
import { makeLLM } from "../llm";
import { makeCheckHaikuTool } from "../tools/check_haiku";

const SYSTEM_PROMPT = "You are a sports poet who only writes Haiku. You always check your work.";

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL2Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    return createAgent({
      model: llm,
      tools: [makeCheckHaikuTool()],
      systemPrompt: SYSTEM_PROMPT,
    });
  })();
  return _agentPromise;
}
