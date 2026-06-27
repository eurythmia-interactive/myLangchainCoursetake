import { createAgent } from "langchain";
import { z } from "zod";
import { makeLLM } from "../llm";

export const ContactInfoSchema = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
});

let _agentPromise: Promise<ReturnType<typeof createAgent>> | null = null;

export async function getL7Agent() {
  if (_agentPromise) return _agentPromise;
  _agentPromise = (async () => {
    const llm = makeLLM();
    return createAgent({
      model: llm,
      tools: [],
      responseFormat: ContactInfoSchema,
    });
  })();
  return _agentPromise;
}
