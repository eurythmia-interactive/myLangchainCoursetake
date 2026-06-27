import { MultiServerMCPClient } from "@langchain/mcp-adapters";

type GlobalCache = typeof globalThis & {
  __mcpToolsPromise?: Promise<any[]>;
};
const g = globalThis as GlobalCache;

export async function getMcpTools() {
  if (g.__mcpToolsPromise) return g.__mcpToolsPromise;
  g.__mcpToolsPromise = (async () => {
    const client = new MultiServerMCPClient({
      mcpServers: {
        time: {
          transport: "stdio",
          command: "npx",
          args: ["-y", "@theo.foobar/mcp-time"],
        },
      },
      useStandardContentBlocks: true,
    });
    return client.getTools();
  })();
  return g.__mcpToolsPromise;
}
