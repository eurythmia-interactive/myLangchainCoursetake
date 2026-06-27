"use client";
import AboutPanel from "@/components/AboutPanel";
import Chat from "@/components/Chat";

export default function L1Page() {
  return (
    <main>
      <AboutPanel
        title="L1: Fast SQL Agent"
        description="Basic SQL agent that queries the Chinook database. Uses contextSchema to inject the database handle and execute_sql tool. Demonstrates tool calling with error recovery."
      />
      <Chat
        endpoint="/api/l1/chat"
        placeholder="Ask about the Chinook database. Try: 'Which genre has the longest tracks on average?'"
      />
    </main>
  );
}
