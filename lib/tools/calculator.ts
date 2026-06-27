import { tool } from "langchain";
import { z } from "zod";

export const makeCalculatorTool = () =>
  tool(
    ({ a, b, operation }: { a: number; b: number; operation: "add" | "subtract" | "multiply" | "divide" }) => {
      if (operation === "add") return a + b;
      if (operation === "subtract") return a - b;
      if (operation === "multiply") return a * b;
      if (operation === "divide") {
        if (b === 0) throw new Error("Division by zero is not allowed.");
        return a / b;
      }
      throw new Error(`Invalid operation: ${operation}`);
    },
    {
      name: "real_number_calculator",
      description: "Perform basic arithmetic operations on two real numbers.",
      schema: z.object({
        a: z.number(),
        b: z.number(),
        operation: z.enum(["add", "subtract", "multiply", "divide"]),
      }),
    }
  );
