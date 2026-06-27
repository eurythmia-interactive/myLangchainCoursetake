"use client";
import { useEffect, useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import ChatWithHITL from "@/components/ChatWithHITL";

export default function L9Page() {
  const [threadId, setThreadId] = useState<string>("");

  useEffect(() => {
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
    setThreadId(id);
  }, []);

  return (
    <main>
      <AboutPanel
        title="L9: Human-in-the-Loop"
        description="SQL agent with humanInTheLoopMiddleware. The agent pauses before each execute_sql call and waits for user approval. Demonstrates safe tool execution with explicit consent."
      />
      <div className="mb-4 text-sm text-gray-600">
        Thread: <code className="text-xs bg-gray-100 px-2 py-0.5 rounded">{threadId.slice(0, 8)}…</code>
      </div>
      <ChatWithHITL
        endpoint="/api/l9/chat"
        threadId={threadId}
        placeholder="Ask about Chinook. You'll approve each SQL query before it runs."
        onInterrupt={async (data) => {
          return { decisions: data.actionRequests.map(() => ({ type: "approve" })) };
        }}
      />
    </main>
  );
}
