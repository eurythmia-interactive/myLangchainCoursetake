import { tool } from "langchain";
import { z } from "zod";

export const makeCheckHaikuTool = () =>
  tool(
    ({ text }: { text: string }) => {
      const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length !== 3) {
        return `Incorrect! This haiku has ${lines.length} lines. A haiku must have exactly 3 lines.`;
      }
      return "Correct, This haiku has 3 lines.";
    },
    {
      name: "check_haiku_lines",
      description: "Checks if the given haiku text has exactly 3 lines.",
      schema: z.object({ text: z.string().describe("The haiku text to check") }),
    }
  );
