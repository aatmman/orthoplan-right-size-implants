import React, { useEffect, useMemo, useState } from "react";
import { Bot, Box, FileImage, FileText, Layers, PackageCheck, Play, Search, X } from "lucide-react";

export interface CommandAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  icon: React.ReactNode;
  onRun: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: "case" | "simulator" | "sizing" | "kits" | "report") => void;
  onLoadDemo: () => void;
  onOpenCopilot: () => void;
  onReplayTour: () => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  onClose,
  onNavigate,
  onLoadDemo,
  onOpenCopilot,
  onReplayTour,
}) => {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  const actions: CommandAction[] = useMemo(
    () => [
      {
        id: "nav-case",
        label: "Go to Case & Imaging",
        category: "Navigation",
        shortcut: "1",
        icon: <FileImage className="h-4 w-4 text-primary" />,
        onRun: () => onNavigate("case"),
      },
      {
        id: "nav-sim",
        label: "Go to 3D Pre-Op Simulator",
        category: "Navigation",
        shortcut: "2",
        icon: <Box className="h-4 w-4 text-primary" />,
        onRun: () => onNavigate("simulator"),
      },
      {
        id: "nav-size",
        label: "Go to Sizing & Morphometry",
        category: "Navigation",
        shortcut: "3",
        icon: <Layers className="h-4 w-4 text-primary" />,
        onRun: () => onNavigate("sizing"),
      },
      {
        id: "nav-kits",
        label: "Go to Kits & Traceability",
        category: "Navigation",
        shortcut: "4",
        icon: <PackageCheck className="h-4 w-4 text-primary" />,
        onRun: () => onNavigate("kits"),
      },
      {
        id: "nav-report",
        label: "Open Printable Pre-Op Summary Report",
        category: "Navigation",
        shortcut: "5",
        icon: <FileText className="h-4 w-4 text-accent" />,
        onRun: () => onNavigate("report"),
      },
      {
        id: "act-demo",
        label: "Load Demo Case",
        category: "Actions",
        icon: <Play className="h-4 w-4 text-accent" />,
        onRun: onLoadDemo,
      },
      {
        id: "act-copilot",
        label: "Open OrthoCopilot Assistant",
        category: "Actions",
        icon: <Bot className="h-4 w-4 text-primary" />,
        onRun: onOpenCopilot,
      },
      {
        id: "act-tour",
        label: "Show First-Run Onboarding Tour",
        category: "Help",
        icon: <Play className="h-4 w-4 text-ink-secondary" />,
        onRun: onReplayTour,
      },
    ],
    [onNavigate, onLoadDemo, onOpenCopilot, onReplayTour]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].onRun();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-ink/40 px-4 pt-24 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-card border border-line bg-surface shadow-elevated"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 text-ink-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Jump to a screen, load demo case, or open OrthoCopilot..."
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-ink-secondary">No matching commands found.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.onRun();
                  onClose();
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                  idx === activeIdx ? "bg-primary-soft text-primary" : "text-ink hover:bg-subtle"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span className="font-medium">{item.label}</span>
                </span>
                <span className="flex items-center gap-2 text-xs text-ink-muted">
                  <span>{item.category}</span>
                  {item.shortcut && (
                    <kbd className="rounded border border-line bg-subtle px-1.5 py-0.5 font-mono text-xs text-ink-secondary">
                      {item.shortcut}
                    </kbd>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
