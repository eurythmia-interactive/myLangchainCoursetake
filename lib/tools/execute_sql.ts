import { tool } from "langchain";
import { z } from "zod";
import { getDb } from "../db";

export const makeExecuteSqlTool = () =>
  tool(
    async ({ query }: { query: string }) => {
      try {
        return await (await getDb()).run(query);
      } catch (e: any) {
        return `Error: ${e?.message ?? String(e)}`;
      }
    },
    {
      name: "execute_sql",
      description: "Execute a READ-ONLY SQLite SELECT query and return results.",
      schema: z.object({ query: z.string() }),
    }
  );
