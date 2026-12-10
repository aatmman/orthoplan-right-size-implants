import React, { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import { runCopilotApi, type RuntimeMode } from "../apiClient";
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
  runtimeMode: RuntimeMode;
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
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={i} className="rounded bg-subtle px-1 py-0.5 font-mono text-xs text-primary">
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
            <p key={idx} className="text-xs italic text-ink-secondary">
              {renderInlineFormatting(cleanItalic)}
            </p>
          );
        }
        if (line.startsWith("- ")) {
          return (
            <div key={idx} className="flex gap-1.5 pl-1">
              <span className="text-primary">•</span>
              <div>{renderInlineFormatting(line.slice(2))}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
};

export const CopilotDrawer: React.FC<Props> = ({ open, onClose, models, contextSnapshot, runtimeMode }) => {
  const [selectedModel, setSelectedModel] = useState<string>("medgemma");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      content:
        "OrthoCopilot active. I receive live patient geometry, 3D simulator stem clearances, and hospital kit metrics on every query. Ask about cortical clearance, alignment adjustments, or kit sizing.",
      meta: "Context-aware · System snapshot attached",
    },
  ]);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open]);

  if (!open) return null;

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const nextHistory = [...messages, { role: "user" as const, content: trimmed }];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);
    try {
      const data = await runCopilotApi(runtimeMode, {
        model: selectedModel,
        message: trimmed,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        contextSnapshot,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || "No response returned.",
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
    <aside className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
      <div className="flex items-center justify-between border-b border-line bg-surface px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <div className="text-base font-semibold text-ink">OrthoCopilot</div>
            <div className="text-sm text-ink-secondary">Live case & simulator context attached</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
          aria-label="Close Copilot"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto bg-app/50">
        <div className="border-b border-line bg-subtle/50 px-4 py-3">
          <label className="mb-1.5 block text-sm font-medium text-ink-secondary">Inference model</label>
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} {m.configured ? "● Ready" : "○ Local rules fallback"}
              </option>
            ))}
          </select>
          {activeModelMeta && (
            <div className="mt-2 flex items-center justify-between text-sm text-ink-secondary">
              <span>{activeModelMeta.role}</span>
              <span className="font-mono text-ink-muted">{activeModelMeta.envVar}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-line bg-subtle/30 px-4 py-2.5">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => sendMessage(qp)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink-secondary transition-all hover:border-primary/40 hover:bg-primary-soft hover:text-primary disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 text-primary" />
              {qp}
            </button>
          ))}
        </div>

        <div className="space-y-3 px-4 py-4 text-base leading-relaxed">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`rounded-card border p-3.5 shadow-sm ${
                msg.role === "user"
                  ? "ml-6 border-primary/20 bg-primary-soft text-ink"
                  : "mr-2 border-line bg-surface text-ink"
              }`}
            >
              <FormattedCopilotText content={msg.content} />
              {msg.meta && <div className="mt-2 text-sm text-ink-muted">{msg.meta}</div>}
            </div>
          ))}
          {loading && (
            <div className="rounded-card border border-primary/20 bg-primary-soft p-4 text-sm font-semibold text-primary animate-pulse">
              Evaluating live surgical telemetry...
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="border-t border-line bg-surface p-3"
      >
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about fit, breach risk, angles, or kit..."
            className="flex-1 rounded-lg border border-line bg-subtle/40 px-3.5 py-2.5 text-base text-ink placeholder:text-ink-muted focus:border-primary focus:bg-surface focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  );
};
