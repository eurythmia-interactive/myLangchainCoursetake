"use client";
import AboutPanel from "@/components/AboutPanel";
import Chat from "@/components/Chat";

export default function L5Page() {
  return (
    <main>
      <AboutPanel
        title="L5: MCP Time Tool"
        description="Agent with MCP tools from an external stdio server (@anthropic/mcp-time). Demonstrates integration with external tool providers."
      />
      <Chat
        endpoint="/api/l5/chat"
        placeholder="Ask about time. Try: 'What time is it in Tokyo?'"
      />
    </main>
  );
}
