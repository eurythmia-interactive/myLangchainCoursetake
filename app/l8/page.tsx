"use client";
import { useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import Chat from "@/components/Chat";

export default function L8Page() {
  const [isEmployee, setIsEmployee] = useState(false);

  return (
    <main>
      <AboutPanel
        title="L8: Dynamic System Prompt"
        description="System prompt is rewritten at runtime via dynamicSystemPromptMiddleware based on a RuntimeContext flag (employee vs customer). Employees see all tables; customers see a restricted subset."
      />
      <div className="mb-4 flex items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isEmployee}
            onChange={(e) => setIsEmployee(e.target.checked)}
            className="rounded"
          />
          <span className="font-medium">Employee Mode</span>
        </label>
        <span className="text-xs text-gray-500">
          {isEmployee ? "Full database access" : "Restricted: Album, Artist, Genre, Playlist, PlaylistTrack, Track"}
        </span>
      </div>
      <Chat
        endpoint="/api/l8/chat"
        placeholder="Ask: 'What is the most costly purchase by Frank Harris?'"
        initialMessage="What is the most costly purchase by Frank Harris?"
      />
    </main>
  );
}
