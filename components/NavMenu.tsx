"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const lessons = [
  { href: "/", label: "Home" },
  { href: "/l1", label: "L1: SQL Agent" },
  { href: "/l2", label: "L2: Haiku" },
  { href: "/l3", label: "L3: Streaming" },
  { href: "/l4", label: "L4: Calculator" },
  { href: "/l5", label: "L5: MCP Time" },
  { href: "/l6", label: "L6: Memory" },
  { href: "/l7", label: "L7: Structured" },
  { href: "/l8", label: "L8: Dynamic" },
  { href: "/l9", label: "L9: HITL" },
];

export default function NavMenu() {
  const pathname = usePathname();
  return (
    <nav className="sticky top-0 z-50 bg-white border-b shadow-sm">
      <div className="max-w-7xl mx-auto px-4">
        <div className="flex items-center gap-1 overflow-x-auto py-2">
          {lessons.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`px-3 py-1.5 text-sm rounded-md whitespace-nowrap transition-colors ${
                pathname === l.href
                  ? "bg-blue-500 text-white"
                  : "text-gray-700 hover:bg-gray-100"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </nav>
  );
}
