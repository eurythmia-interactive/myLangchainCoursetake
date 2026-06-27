"use client";
import { useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import StreamLog from "@/components/StreamLog";

type LogEntry = {
  mode: string;
  data: any;
  timestamp: number;
};

export default function L3Page() {
  const [mode, setMode] = useState<"values" | "messages" | "custom">("messages");
  const [input, setInput] = useState("What's the weather in San Francisco?");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  async function handleRun() {
    if (!input.trim() || isLoading) return;
    setLogs([]);
    setIsLoading(true);

    try {
      const res = await fetch("/api/l3/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: input, mode }),
      });
      if (!res.ok || !res.body) {
        throw new Error(`Request failed: ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6);
          if (payload === "[DONE]") {
            try { await reader.cancel(); } catch {}
            return;
          }
          let evt: any;
          try { evt = JSON.parse(payload); } catch { continue; }
          setLogs((prev) => [...prev, { mode: evt.type, data: evt, timestamp: Date.now() }]);
        }
      }
    } catch (e: any) {
      setLogs((prev) => [...prev, { mode: "error", data: { message: e?.message ?? String(e) }, timestamp: Date.now() }]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main>
      <AboutPanel
        title="L3: Streaming Playground"
        description="Three streamMode options: 'values' (full state per step), 'messages' (token-by-token), 'custom' (tool runtime.writer events). Watch the raw event shapes in the log."
      />
      <div className="mb-4 space-y-3">
        <div className="flex gap-2">
          <label className="text-sm font-medium">Mode:</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as any)}
            className="border rounded px-2 py-1 text-sm"
            disabled={isLoading}
          >
            <option value="values">values</option>
            <option value="messages">messages</option>
            <option value="custom">custom</option>
          </select>
        </div>
        <div className="flex gap-2">
          <input
            className="flex-1 border rounded-lg p-2 text-sm"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isLoading}
            placeholder="Ask a question..."
          />
          <button
            onClick={handleRun}
            className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white px-4 rounded-lg text-sm font-medium"
            disabled={isLoading || !input.trim()}
          >
            {isLoading ? "Streaming..." : "Run"}
          </button>
        </div>
      </div>
      <StreamLog logs={logs} />
    </main>
  );
}
