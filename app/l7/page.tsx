"use client";
import { useState } from "react";
import AboutPanel from "@/components/AboutPanel";
import ContactCard from "@/components/ContactCard";

const EXAMPLE_TRANSCRIPT = `We talked with John Doe. He works over at Example. His number is, let's see,
five, five, five, one two three, four, five, six seven. Did you get that?
And, his email was john at example.com. He wanted to order 50 boxes of Captain Crunch.`;

export default function L7Page() {
  const [transcript, setTranscript] = useState(EXAMPLE_TRANSCRIPT);
  const [result, setResult] = useState<{ name: string; email: string; phone: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>("");

  async function handleExtract() {
    if (!transcript.trim() || isLoading) return;
    setIsLoading(true);
    setResult(null);
    setError("");

    try {
      const res = await fetch("/api/l7/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: transcript }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unknown error");
      } else if (data.structuredResponse) {
        setResult(data.structuredResponse);
      } else {
        setError("No structured response returned");
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main>
      <AboutPanel
        title="L7: Structured Output"
        description="Agent returns a typed object via responseFormat: ZodSchema. Extracts contact info (name, email, phone) from a conversation transcript."
      />
      <div className="mb-4">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Conversation Transcript
        </label>
        <textarea
          className="w-full border rounded-lg p-3 text-sm h-32 focus:outline-none focus:ring-2 focus:ring-blue-400"
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          disabled={isLoading}
          placeholder="Paste a conversation transcript..."
        />
      </div>
      <button
        onClick={handleExtract}
        className="mb-6 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg text-sm font-medium"
        disabled={isLoading || !transcript.trim()}
      >
        {isLoading ? "Extracting..." : "Extract Contact Info"}
      </button>
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
          {error}
        </div>
      )}
      {result && (
        <div>
          <h3 className="font-semibold text-gray-900 mb-3">Extracted Contact</h3>
          <ContactCard name={result.name} email={result.email} phone={result.phone} />
        </div>
      )}
    </main>
  );
}
