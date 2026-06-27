"use client";
import { useEffect, useRef, useState } from "react";
import MessageBubble from "./MessageBubble";

type ToolCall = { name: string; content: string };
type Message = { role: "human" | "ai"; content: string; toolCalls: ToolCall[] };

type Props = {
  endpoint: string;
  threadId?: string;
  placeholder?: string;
  initialMessage?: string;
};

export default function Chat({ endpoint, threadId, placeholder, initialMessage }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState(initialMessage ?? "");
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    const userMsg: Message = { role: "human", content: input, toolCalls: [] };
    setMessages((m) => [...m, userMsg, { role: "ai", content: "", toolCalls: [] }]);
    setInput("");
    setIsLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMsg.content, thread_id: threadId }),
        signal: controller.signal,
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
          let evt: { type: string; content: string; name?: string };
          try { evt = JSON.parse(payload); } catch { continue; }
          setMessages((m) => {
            if (m.length === 0) return m;
            const next = m.slice();
            const last = { ...next[next.length - 1] };
            if (evt.type === "ai") last.content += evt.content;
            else if (evt.type === "tool") last.toolCalls = [...last.toolCalls, { name: evt.name ?? "tool", content: evt.content }];
            else if (evt.type === "error") last.content += `\n\n_⚠️ ${evt.content}_`;
            next[next.length - 1] = last;
            return next;
          });
        }
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        setMessages((m) => {
          if (m.length === 0) return m;
          const next = m.slice();
          const last = { ...next[next.length - 1] };
          last.content = last.content || `_⚠️ ${e?.message ?? String(e)}_`;
          next[next.length - 1] = last;
          return next;
        });
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-200px)]">
      <div ref={containerRef} className="flex-1 overflow-y-auto space-y-4 pb-4">
        {messages.length === 0 && (
          <p className="text-gray-400 text-sm text-center mt-12">
            {placeholder ?? "Ask a question..."}
          </p>
        )}
        {messages.map((m, i) => (
          <MessageBubble key={i} message={m} />
        ))}
      </div>
      <form onSubmit={onSubmit} className="flex gap-2 pt-2 border-t">
        <input
          className="flex-1 border rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
          placeholder={placeholder ?? "Type a message..."}
        />
        <button
          className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white px-4 rounded-lg text-sm font-medium"
          disabled={isLoading || !input.trim()}
        >
          {isLoading ? "Thinking…" : "Send"}
        </button>
      </form>
    </div>
  );
}
