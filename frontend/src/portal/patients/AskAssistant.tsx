import React, { useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { runCopilotApi } from "../../apiClient";

/** Plain text for the small chat box: drop markdown marks and internal prompt words. */
const tidy = (t: string) =>
  t
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^(\s*)\*\s+/gm, "$1• ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/LIVE WORKSTATION STATE SNAPSHOT/gi, "current plan")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Small "ask the assistant" box. Sends the question with the case's current numbers as context. */
export function AskAssistant({ context, suggestions }: { context: Record<string, unknown>; suggestions: string[] }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ role: "user" | "assistant"; content: string; model?: string }[]>([]);
  const ask = async (text: string) => {
    if (!text.trim()) return;
    const history = log.map(({ role, content }) => ({ role, content }));
    setLog((l) => [...l, { role: "user", content: text }]);
    setQ("");
    setBusy(true);
    try {
      const r = await runCopilotApi("live_api", { model: "groq_llama", message: text, history, contextSnapshot: context });
      setLog((l) => [...l, { role: "assistant", content: r.reply, model: r.modelUsed }]);
    } catch (e: any) {
      setLog((l) => [...l, { role: "assistant", content: `Could not reach the assistant: ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-[12px] border border-[#D9E3F7] bg-white">
      <div className="flex items-center gap-2 border-b border-[#E8EEF8] px-3 py-2 text-[12.5px] font-semibold text-[#1E40AF]">
        <Sparkles className="h-4 w-4" /> Ask the assistant
      </div>
      <div className="max-h-64 space-y-2 overflow-y-auto px-3 py-2 text-[12.5px]">
        {log.length === 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button key={s} onClick={() => ask(s)} className="rounded-full border border-[#D9E3F7] bg-[#F5F8FF] px-2.5 py-1 text-[11.5px] text-[#1E40AF] hover:bg-[#EAF0FF]">
                {s}
              </button>
            ))}
          </div>
        )}
        {log.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-6 rounded-lg bg-[#1E40AF] px-2.5 py-1.5 text-white" : "mr-2 whitespace-pre-wrap rounded-lg bg-[#F4F6FA] px-2.5 py-1.5 text-ink"}>
            {tidy(m.content)}
            {m.model && <div className="mt-1 text-[10px] text-ink-muted">{m.model}</div>}
          </div>
        ))}
        {busy && <Loader2 className="h-4 w-4 animate-spin text-[#1E40AF]" />}
      </div>
      <form
        className="flex gap-1.5 border-t border-[#E8EEF8] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <input className="input h-8 flex-1 text-[12.5px]" placeholder="Ask about this plan…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary btn-sm h-8 px-2.5" disabled={busy || !q.trim()}>
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
      <div className="px-3 pb-2 text-[10.5px] text-ink-muted">Decision support only. The surgeon decides.</div>
    </div>
  );
}
