"use client";
import { useState } from "react";

type Props = {
  onSubmit: (a: number, b: number, op: "add" | "subtract" | "multiply" | "divide") => void;
  isLoading: boolean;
};

export default function CalculatorForm({ onSubmit, isLoading }: Props) {
  const [a, setA] = useState("3.14");
  const [b, setB] = useState("2.71");
  const [op, setOp] = useState<"add" | "subtract" | "multiply" | "divide">("multiply");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(parseFloat(a), parseFloat(b), op);
      }}
      className="flex flex-wrap gap-2 items-end"
    >
      <div>
        <label className="block text-xs text-gray-600 mb-1">a</label>
        <input
          type="number"
          step="any"
          value={a}
          onChange={(e) => setA(e.target.value)}
          className="border rounded p-2 w-24"
          disabled={isLoading}
        />
      </div>
      <div>
        <label className="block text-xs text-gray-600 mb-1">operation</label>
        <select
          value={op}
          onChange={(e) => setOp(e.target.value as any)}
          className="border rounded p-2"
          disabled={isLoading}
        >
          <option value="add">+</option>
          <option value="subtract">−</option>
          <option value="multiply">×</option>
          <option value="divide">÷</option>
        </select>
      </div>
      <div>
        <label className="block text-xs text-gray-600 mb-1">b</label>
        <input
          type="number"
          step="any"
          value={b}
          onChange={(e) => setB(e.target.value)}
          className="border rounded p-2 w-24"
          disabled={isLoading}
        />
      </div>
      <button
        type="submit"
        className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 text-white px-4 py-2 rounded"
        disabled={isLoading}
      >
        =
      </button>
    </form>
  );
}
