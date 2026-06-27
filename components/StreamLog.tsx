"use client";
import { useEffect, useRef } from "react";

type LogEntry = {
  mode: string;
  data: any;
  timestamp: number;
};

type Props = {
  logs: LogEntry[];
};

export default function StreamLog({ logs }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: "smooth" });
  }, [logs]);

  return (
    <div
      ref={containerRef}
      className="h-96 overflow-y-auto bg-gray-900 text-gray-100 p-4 rounded-lg font-mono text-xs"
    >
      {logs.length === 0 ? (
        <p className="text-gray-500">No events yet. Click "Run" to start streaming.</p>
      ) : (
        logs.map((log, i) => (
          <div key={i} className="mb-2 pb-2 border-b border-gray-700">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-blue-400 font-semibold">[{log.mode}]</span>
              <span className="text-gray-500 text-[10px]">
                {new Date(log.timestamp).toLocaleTimeString()}
              </span>
            </div>
            <pre className="whitespace-pre-wrap break-all">{JSON.stringify(log.data, null, 2)}</pre>
          </div>
        ))
      )}
    </div>
  );
}
