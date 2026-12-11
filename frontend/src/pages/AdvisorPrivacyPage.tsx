import { useEffect, useState } from "react";
import { Send, ShieldCheck, Trash2 } from "lucide-react";
import { api, type DataSummary } from "../lib/api";

interface AdvisorPrivacyPageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function AdvisorPrivacyPage({ workspaceKey, onNotify }: AdvisorPrivacyPageProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "I am your CareerCore Advisor. Ask about your skill gaps, role compatibility, roadmap priorities, or interview prep — all answers are grounded in your workspace data.",
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const [summary, setSummary] = useState<DataSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);

  async function loadSummary() {
    setLoadingSummary(true);
    try {
      const data = await api.getDataSummary();
      setSummary(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load data summary.", "error");
    } finally {
      setLoadingSummary(false);
    }
  }

  useEffect(() => {
    setMessages([
      {
        role: "assistant",
        content:
          "I am your CareerCore Advisor. Ask about your skill gaps, role compatibility, roadmap priorities, or interview prep — all answers are grounded in your workspace data.",
      },
    ]);
    setConfirmPurge(false);
    loadSummary();
  }, [workspaceKey]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || sending) return;

    const nextHistory = [...messages, { role: "user" as const, content: q }];
    setMessages(nextHistory);
    setInput("");
    setSending(true);

    try {
      const res = await api.sendChat(q, messages);
      setMessages([...nextHistory, { role: "assistant", content: res.response }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Advisor unavailable.";
      onNotify(msg, "error");
      setMessages([...nextHistory, { role: "assistant", content: `Error: ${msg}` }]);
    } finally {
      setSending(false);
    }
  }

  async function handlePurge() {
    setPurging(true);
    try {
      const res = await api.purgeData();
      onNotify(res.message || "Workspace data permanently purged.", "success");
      setConfirmPurge(false);
      await loadSummary();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Purge failed.", "error");
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Grounded Career Advisor Q&A */}
      <section className="flex flex-col rounded-lg border border-gray-200 bg-white lg:col-span-7">
        <div className="border-b border-gray-200 p-5">
          <h1 className="text-lg font-bold text-gray-900">Career Advisor Q&A</h1>
          <p className="mt-1 text-xs text-gray-600">
            Grounded strictly in your extracted resume, market gap analysis, roadmap, and interview scores.
          </p>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 p-5" style={{ minHeight: "360px", maxHeight: "480px" }}>
          {messages.map((m, i) => (
            <div
              key={i}
              className={`max-w-[85%] rounded-lg border px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                m.role === "user"
                  ? "ml-auto border-green-700 bg-green-600 text-white"
                  : "border-gray-200 bg-white text-gray-800"
              }`}
            >
              {m.content}
            </div>
          ))}
          {sending && (
            <div className="max-w-[60%] rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs text-gray-500">
              Reviewing your career state...
            </div>
          )}
        </div>

        <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-gray-200 bg-white p-4">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask which roles match best or what to study next..."
            className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </form>
      </section>

      {/* Right: Stored-Data Inspector & Purge */}
      <section className="rounded-lg border border-gray-200 bg-white p-6 lg:col-span-5">
        <div className="mb-4 flex items-center gap-2 border-b border-gray-200 pb-3">
          <ShieldCheck className="h-5 w-5 text-green-600" />
          <div>
            <h2 className="text-base font-bold text-gray-900">Data Privacy & Storage Inspector</h2>
            <p className="text-xs text-gray-500">Strict per-user isolation</p>
          </div>
        </div>

        {loadingSummary ? (
          <p className="text-sm text-gray-600">Inspecting workspace storage...</p>
        ) : summary ? (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-gray-600">{summary.privacy_notice}</p>

            <div className="divide-y divide-gray-200 rounded-md border border-gray-200 bg-gray-50 text-sm">
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Active User ID</span>
                <span className="font-mono text-xs font-semibold text-gray-900">{summary.user_id}</span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Storage Backend</span>
                <span className="text-xs font-semibold text-gray-900">{summary.storage_location}</span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Candidate Name</span>
                <span className="text-xs font-semibold text-gray-900">
                  {summary.candidate_name || "None"}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Resume Vectors</span>
                <span className="text-xs font-semibold text-gray-900">
                  {summary.has_resume ? "Indexed" : "Empty"}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Career State</span>
                <span className="text-xs font-semibold text-gray-900">
                  {summary.career_state_present ? "Saved" : "Empty"}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Roadmap Missions</span>
                <span className="text-xs font-semibold text-gray-900">
                  {summary.roadmap_missions_count}
                </span>
              </div>
              <div className="flex items-center justify-between px-3.5 py-2.5">
                <span className="text-xs font-medium text-gray-600">Interview Sessions</span>
                <span className="text-xs font-semibold text-gray-900">
                  {summary.interview_sessions_count}
                </span>
              </div>
            </div>

            {summary.resume_files.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Stored Resume Files
                </h3>
                <div className="divide-y divide-gray-200 rounded-md border border-gray-200 text-xs">
                  {summary.resume_files.map((f) => (
                    <div key={f.name} className="flex items-center justify-between px-3 py-2">
                      <span className="truncate font-mono text-gray-800">{f.name}</span>
                      <span className="text-gray-500">{Math.round(f.size_bytes / 1024)} KB</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-gray-200 pt-4">
              {!confirmPurge ? (
                <button
                  type="button"
                  onClick={() => setConfirmPurge(true)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Purge All Workspace Data
                </button>
              ) : (
                <div className="rounded-md border border-red-200 bg-red-50 p-3.5 space-y-3">
                  <p className="text-xs text-red-800">
                    Permanently delete only <strong>{summary.user_id}</strong>&apos;s rows across{" "}
                    <code className="font-mono">user_profiles</code>,{" "}
                    <code className="font-mono">user_match_history</code>,{" "}
                    <code className="font-mono">interview_sessions</code>, and{" "}
                    <code className="font-mono">resume_chunks</code>?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePurge}
                      disabled={purging}
                      className="flex-1 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {purging ? "Purging..." : "Yes, Delete My Data"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPurge(false)}
                      className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
