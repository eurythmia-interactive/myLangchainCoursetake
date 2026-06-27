import { NextRequest } from "next/server";
import { HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { getL9Agent } from "@/lib/agents/l9";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY) {
    return new Response("OPENROUTER_API_KEY not set", { status: 500 });
  }

  const body = await req.json();
  const { message, thread_id, resume } = body;

  const agent = await getL9Agent();
  const encoder = new TextEncoder();
  const config = { configurable: { thread_id } };

  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      try {
        let result: any;
        if (resume) {
          result = await agent.invoke(new Command({ resume }), config);
        } else {
          if (typeof message !== "string" || !message.trim()) {
            send({ type: "error", content: "Invalid message" });
            controller.close();
            return;
          }
          result = await agent.invoke({ messages: [new HumanMessage(message)] }, config);
        }

        if ("__interrupt__" in result) {
          send({ type: "__interrupt__", data: result.__interrupt__ });
        } else {
          const lastMsg = result.messages?.at(-1);
          if (lastMsg) {
            send({ type: "ai", content: typeof lastMsg.content === "string" ? lastMsg.content : JSON.stringify(lastMsg.content) });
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
