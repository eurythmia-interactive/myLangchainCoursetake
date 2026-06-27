"use client";
import { useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import CalculatorForm from "@/components/CalculatorForm";

type Message = { type: string; content: string; name?: string };

export default function L4Page() {
  const [result, setResult] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  async function handleCalc(a: number, b: number, op: "add" | "subtract" | "multiply" | "divide") {
    setIsLoading(true);
    setResult("");
    setMessages([]);

    try {
      const prompt = `Calculate ${a} ${op} ${b}`;
      const res = await fetch("/api/l4/calc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult(`Error: ${data.error}`);
      } else {
        setResult(data.result);
        setMessages(data.messages ?? []);
      }
    } catch (e: any) {
      setResult(`Error: ${e?.message ?? String(e)}`);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main>
      <AboutPanel
        title="L4: Calculator Tool"
        description="Single tool with error handling. The agent retries when the tool throws (e.g., division by zero). Demonstrates robust tool design."
      />
      <div className="mb-6">
        <CalculatorForm onSubmit={handleCalc} isLoading={isLoading} />
      </div>
      {result && (
        <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-lg">
          <h3 className="font-semibold text-green-900 mb-2">Result</h3>
          <p className="text-lg font-mono text-green-800">{result}</p>
        </div>
      )}
      {messages.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-gray-900">Message History</h3>
          {messages.map((m, i) => (
            <div key={i} className="p-3 bg-gray-50 border rounded text-sm">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-medium text-gray-700">{m.type}</span>
                {m.name && <span className="text-xs text-gray-500">({m.name})</span>}
              </div>
              <pre className="text-xs whitespace-pre-wrap">{typeof m.content === "string" ? m.content : JSON.stringify(m.content, null, 2)}</pre>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
