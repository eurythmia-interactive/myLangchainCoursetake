import Link from "next/link";

const lessons = [
  {
    href: "/l1",
    number: "L1",
    title: "Fast SQL Agent",
    description: "Basic SQL agent with contextSchema and tool calling",
  },
  {
    href: "/l2",
    number: "L2",
    title: "Messages & Tools",
    description: "Haiku checker with usage_metadata inspection",
  },
  {
    href: "/l3",
    number: "L3",
    title: "Streaming Playground",
    description: "Three streamMode options: values, messages, custom",
  },
  {
    href: "/l4",
    number: "L4",
    title: "Calculator Tool",
    description: "Error handling and retry logic in tools",
  },
  {
    href: "/l5",
    number: "L5",
    title: "MCP Time Tool",
    description: "External MCP server integration via stdio",
  },
  {
    href: "/l6",
    number: "L6",
    title: "Memory",
    description: "SQL agent with MemorySaver and thread persistence",
  },
  {
    href: "/l7",
    number: "L7",
    title: "Structured Output",
    description: "Contact info extractor with Zod schema",
  },
  {
    href: "/l8",
    number: "L8",
    title: "Dynamic Prompts",
    description: "Runtime system prompt based on user context",
  },
  {
    href: "/l9",
    number: "L9",
    title: "Human-in-the-Loop",
    description: "SQL agent with approve/reject approval flow",
  },
];

export default function Home() {
  return (
    <main>
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">
          LangChain V1 Essentials
        </h1>
        <p className="text-gray-600">
          9 interactive lessons demonstrating LangChain TypeScript patterns
        </p>
        <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-full text-sm">
          <span className="w-2 h-2 bg-green-500 rounded-full"></span>
          <span className="text-blue-900">DeepSeek on OpenRouter</span>
        </div>
      </header>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {lessons.map((lesson) => (
          <Link
            key={lesson.href}
            href={lesson.href}
            className="block p-6 bg-white border border-gray-200 rounded-lg shadow-sm hover:shadow-md hover:border-blue-300 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 w-10 h-10 bg-blue-500 text-white rounded-lg flex items-center justify-center font-bold text-sm">
                {lesson.number}
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-lg font-semibold text-gray-900 mb-1">
                  {lesson.title}
                </h2>
                <p className="text-sm text-gray-600">{lesson.description}</p>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
