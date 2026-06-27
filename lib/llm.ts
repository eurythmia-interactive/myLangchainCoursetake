import { ChatOpenAI } from "@langchain/openai";

export const makeLLM = (model = "deepseek/deepseek-v4-pro") =>
  new ChatOpenAI({
    model,
    apiKey: process.env.OPENROUTER_API_KEY,
    configuration: { baseURL: "https://openrouter.ai/api/v1" },
    streaming: true,
  });
