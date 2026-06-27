import { NextRequest } from "next/server";
import { HumanMessage } from "@langchain/core/messages";
import { getL4Agent } from "@/lib/agents/l4";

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
    const agent = await getL4Agent();
    const result = await agent.invoke({ messages: [new HumanMessage(message)] });
    const lastMsg = result.messages.at(-1);
    return Response.json({
      result: lastMsg?.content ?? "",
      messages: result.messages.map((m: any) => ({
        type: m.type,
        content: m.content,
        name: m.name,
      })),
    });
  } catch (e: any) {
    return Response.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
