"use client";
import AboutPanel from "@/components/AboutPanel";
import Chat from "@/components/Chat";

export default function L2Page() {
  return (
    <main>
      <AboutPanel
        title="L2: Messages & Haiku Checker"
        description="Demonstrates agent.invoke() with a simple check_haiku_lines tool. The agent writes haiku and validates them. Shows message types and usage_metadata."
      />
      <Chat
        endpoint="/api/l2/chat"
        placeholder="Ask the agent to write a haiku. Try: 'Write a haiku about the ocean.'"
      />
    </main>
  );
}
