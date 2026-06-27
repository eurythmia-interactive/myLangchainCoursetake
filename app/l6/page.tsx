"use client";
import { useEffect, useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import Chat from "@/components/Chat";

export default function L6Page() {
  const [threadId, setThreadId] = useState<string>("");
  const [threads, setThreads] = useState<string[]>([]);

  useEffect(() => {
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
    setThreadId(id);
    const stored = localStorage.getItem("l6_threads");
    if (stored) {
      try { setThreads(JSON.parse(stored)); } catch {}
    }
  }, []);

  useEffect(() => {
    if (threadId) {
      const updated = [threadId, ...threads.filter((t) => t !== threadId)].slice(0, 10);
      setThreads(updated);
      localStorage.setItem("l6_threads", JSON.stringify(updated));
    }
  }, [threadId]);

  return (
    <main>
      <AboutPanel
        title="L6: Memory"
        description="SQL agent with MemorySaver checkpointer. The agent remembers prior turns within a thread. Thread ID persists in localStorage."
      />
      <div className="mb-4 flex items-center gap-4 text-sm">
        <span className="text-gray-600">
          Thread: <code className="text-xs bg-gray-100 px-2 py-0.5 rounded">{threadId.slice(0, 8)}…</code>
        </span>
        <button
          onClick={() => {
            const id = crypto.randomUUID();
            setThreadId(id);
          }}
          className="text-blue-500 hover:text-blue-600 text-xs"
        >
          New Thread
        </button>
      </div>
      <Chat
        endpoint="/api/l6/chat"
        threadId={threadId}
        placeholder="Ask about Chinook. The agent will remember your conversation."
      />
    </main>
  );
}
