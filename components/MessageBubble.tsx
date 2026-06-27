import ReactMarkdown from "react-markdown";

type ToolCall = { name: string; content: string };
type Message = { role: "human" | "ai"; content: string; toolCalls: ToolCall[] };

type Props = {
  message: Message;
};

export default function MessageBubble({ message }: Props) {
  const isHuman = message.role === "human";
  return (
    <div className={isHuman ? "text-right" : "text-left"}>
      <div
        className={`inline-block p-3 rounded-lg max-w-[85%] text-left ${
          isHuman ? "bg-blue-500 text-white" : "bg-white border border-gray-200 shadow-sm"
        }`}
      >
        {message.toolCalls.length > 0 && (
          <div className="mb-2 space-y-1">
            {message.toolCalls.map((tc, j) => (
              <details key={j} className="text-xs">
                <summary className="cursor-pointer opacity-80 select-none">
                  🔧 {tc.name}
                </summary>
                <pre className="mt-1 p-2 bg-gray-900 text-gray-100 rounded text-[11px] whitespace-pre-wrap overflow-x-auto">
                  {tc.content}
                </pre>
              </details>
            ))}
          </div>
        )}
        <div className={`markdown text-sm ${isHuman ? "text-white" : "text-gray-900"}`}>
          {message.content ? (
            <ReactMarkdown>{message.content}</ReactMarkdown>
          ) : (
            <span className="opacity-50">…</span>
          )}
        </div>
      </div>
    </div>
  );
}
