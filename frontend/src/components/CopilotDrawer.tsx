import React, { useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import type { AIModelInfo } from "../types";

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
  meta?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  models: AIModelInfo[];
  contextSnapshot: Record<string, unknown>;
}

const QUICK_PROMPTS = [
  "Evaluate current 3D implant fit & breach risk",
  "Suggest osteotomy & alignment adjustments",
  "Explain why the ±1 size margin was chosen",
  "Summarize hospital kit & sterilisation ROI",
];

const renderInlineFormatting = (line: string): React.ReactNode[] => {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={i} className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-sky-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{part}</span>;
  });
};

const FormattedCopilotText: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        const cleanItalic = line.startsWith("_") && line.endsWith("_") ? line.slice(1, -1) : null;
        if (cleanItalic) {
          return (
            <p key={idx} className="text-[11px] italic text-slate-400">
              {renderInlineFormatting(cleanItalic)}
            </p>
          );
        }
        if (line.startsWith("- ")) {
          return (
            <div key={idx} className="flex gap-1.5 pl-1">
              <span className="text-sky-400">•</span>
              <div>{renderInlineFormatting(line.slice(2))}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
};

export const CopilotDrawer: React.FC<Props> = ({ open, onClose, models, contextSnapshot }) => {
  const [selectedModel, setSelectedModel] = useState<string>("medgemma");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      content:
        "OrthoCopilot active. I receive live patient geometry, 3D simulator stem clearances, and hospital kit metrics on every query. Ask about cortical clearance, alignment adjustments, or kit sizing.",
      meta: "Context-Aware · System Snapshot Attached",
    },
  ]);

  if (!open) return null;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const nextHistory = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);
    try {
      const resp = await fetch("/api/ai/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: selectedModel,
          message: trimmed,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          contextSnapshot,
        }),
      });
      const data = await resp.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || data.error || "No response returned.",
          meta: `${data.modelUsed || selectedModel} (${data.providerMode || "api"})`,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Request failed: ${err instanceof Error ? err.message : "Network error"}`,
          meta: "Error",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const activeModelMeta = models.find((m) => m.id === selectedModel);

  return (
    <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-slate-800 bg-[#0D1320] shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-sky-400" />
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100">OrthoCopilot</div>
            <div className="text-[11px] font-mono text-slate-400">Live Case & Simulator Context Attached</div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          aria-label="Close Copilot"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-slate-800 bg-[#111827] px-4 py-2.5">
        <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Inference Model
        </label>
        <select
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          className="w-full rounded border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
        >
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} {m.configured ? "● Ready" : "○ Local Rules Fallback"}
            </option>
          ))}
        </select>
        {activeModelMeta && (
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>{activeModelMeta.role}</span>
            <span className="font-mono text-slate-500">{activeModelMeta.envVar}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 px-4 py-2">
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            onClick={() => sendMessage(qp)}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#131B2B] px-2 py-1 text-[11px] text-slate-300 hover:border-sky-500/60 hover:text-sky-300 disabled:opacity-50"
          >
            <Sparkles className="h-3 w-3 text-sky-400" />
            {qp}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs leading-relaxed">
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`rounded border p-3 ${
              msg.role === "user"
                ? "ml-6 border-sky-500/30 bg-sky-950/30 text-slate-100"
                : "mr-2 border-slate-800 bg-[#111827] text-slate-200"
            }`}
          >
            <FormattedCopilotText content={msg.content} />
            {msg.meta && <div className="mt-1.5 font-mono text-[10px] text-slate-500">{msg.meta}</div>}
          </div>
        ))}
        {loading && (
          <div className="rounded border border-slate-800 bg-[#111827] p-3 font-mono text-xs text-sky-400">
            Evaluating live surgical telemetry...
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="border-t border-slate-800 bg-[#111827] p-3"
      >
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about fit, breach risk, angles, or kit..."
            className="flex-1 rounded border border-slate-700 bg-[#090D16] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-2 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
};
