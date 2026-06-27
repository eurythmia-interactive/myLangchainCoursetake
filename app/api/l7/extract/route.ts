import { NextRequest } from "next/server";
import { HumanMessage } from "@langchain/core/messages";
import { getL7Agent } from "@/lib/agents/l7";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!process.env.OPENROUTER_API_KEY) {
    return Response.json({ error: "OPENROUTER_API_KEY not set" }, { status: 500 });
  }

  const { message } = await req.json();
  if (typeof message !== "string" || !message.trim()) {
    return Response.json({ error: "Invalid message" }, { status: 400 });
  }

  try {
    const agent = await getL7Agent();
    const result = await agent.invoke({ messages: [new HumanMessage(message)] });
    return Response.json({
      structuredResponse: (result as any).structuredResponse ?? null,
      messages: result.messages.map((m: any) => ({
        type: m.type,
        content: m.content,
      })),
    });
  } catch (e: any) {
    return Response.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
