import { NextRequest } from "next/server";
import { HumanMessage } from "@langchain/core/messages";
import { getL8Agent } from "@/lib/agents/l8";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY) {
    return new Response("OPENROUTER_API_KEY not set", { status: 500 });
  }

  const { message, isEmployee } = await req.json();
  if (typeof message !== "string" || !message.trim()) {
    return new Response("Invalid message", { status: 400 });
  }

  const agent = await getL8Agent();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      try {
        const eventStream = await agent.stream(
          { messages: [new HumanMessage(message)] },
          { streamMode: "messages", context: { isEmployee: !!isEmployee } }
        );
        for await (const [msg, metadata] of eventStream) {
          if (req.signal.aborted) break;
          const type = (msg as any).getType?.() ?? (msg as any).type;
          const text =
            typeof (msg as any).content === "string"
              ? (msg as any).content
              : Array.isArray((msg as any).content)
                ? ((msg as any).content as any[])
                    .map((b: any) => (typeof b === "string" ? b : b?.text ?? ""))
                    .join("")
                : "";

          if (type === "ai" && text) {
            send({ type: "ai", content: text });
          } else if (type === "tool") {
            send({ type: "tool", name: (msg as any).name ?? "tool", content: text });
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (e: any) {
        send({ type: "error", content: e?.message ?? String(e) });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
