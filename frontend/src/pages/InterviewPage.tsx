import { useEffect, useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { api, type InterviewSession, type InterviewSummaryItem } from "../lib/api";

interface InterviewPageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function InterviewPage({ workspaceKey, onNotify }: InterviewPageProps) {
  const [sessions, setSessions] = useState<InterviewSummaryItem[]>([]);
  const [activeSession, setActiveSession] = useState<InterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);

  const [targetRole, setTargetRole] = useState("Machine Learning Engineer");
  const [interviewType, setInterviewType] = useState("technical");
  const [difficulty, setDifficulty] = useState("mid");
  const [maxQuestions, setMaxQuestions] = useState(4);
  const [answerText, setAnswerText] = useState("");

  async function loadSessions() {
    setLoading(true);
    try {
      const res = await api.listInterviews();
      setSessions(res.sessions || []);
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setActiveSession(null);
    loadSessions();
  }, [workspaceKey]);

  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await api.createInterview({
        target_role: targetRole.trim() || "AI/ML Engineer",
        interview_type: interviewType,
        difficulty,
        max_questions: maxQuestions,
      });
      setActiveSession(created);
      onNotify("Mock interview session started.", "success");
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to start interview.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleOpenSession(sessionId: string) {
    try {
      const data = await api.getInterviewResults(sessionId);
      setActiveSession(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load session.", "error");
    }
  }

  async function handleDeleteSession(sessionId: string) {
    try {
      await api.deleteInterview(sessionId);
      onNotify("Interview session deleted.", "info");
      if (activeSession?.session_id === sessionId) setActiveSession(null);
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not delete session.", "error");
    }
  }

  async function handleSubmitAnswer(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession || !answerText.trim()) {
      onNotify("Please enter your response before submitting.", "error");
      return;
    }
    setSubmittingAnswer(true);
    try {
      const updated = await api.submitAnswer(activeSession.session_id, answerText.trim());
      setActiveSession(updated);
      setAnswerText("");
      onNotify("Response evaluated on 5-point rubric.", "success");
      await loadSessions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Answer submission failed.", "error");
    } finally {
      setSubmittingAnswer(false);
    }
  }

  if (activeSession) {
    const isCompleted = activeSession.status === "completed";
    const pendingTurn = activeSession.turns.find((t) => !t.answer);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gray-200 bg-white p-6">
          <div>
            <h1 className="text-xl font-bold text-gray-900">
              Mock Interview: {activeSession.target_role}
            </h1>
            <p className="mt-1 text-xs text-gray-600">
              Type: {activeSession.interview_type} · Difficulty: {activeSession.difficulty} · Status:{" "}
              <span className="font-semibold text-gray-900">{activeSession.status}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSession(null)}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Sessions
          </button>
        </div>

        {/* Completed Turns + 5-Point Rubric Scorecard */}
        <div className="space-y-4">
          {activeSession.turns.map((turn) => {
            const ev = turn.evaluation;
            return (
              <div
                key={turn.turn}
                className="rounded-lg border border-gray-200 bg-white p-6 space-y-4"
              >
                <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Question {turn.turn} of {activeSession.max_questions}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-gray-900">{turn.question}</p>
                </div>

                {turn.answer && (
                  <div className="text-sm text-gray-700">
                    <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Your Response
                    </div>
                    <p className="mt-1 whitespace-pre-line">{turn.answer}</p>
                  </div>
                )}

                {ev && ev.overall_score !== undefined && (
                  <div className="border-t border-gray-200 pt-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-gray-700">
                        5-Point Rubric Scorecard
                      </span>
                      <span className="rounded border border-green-200 bg-green-50 px-2.5 py-0.5 text-xs font-bold text-green-800">
                        Overall: {ev.overall_score} / 10
                      </span>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-y divide-gray-200 rounded-md border border-gray-200 bg-gray-50 sm:grid-cols-5 sm:divide-y-0">
                      {[
                        ["Technical", ev.technical],
                        ["Reasoning", ev.reasoning],
                        ["Relevance", ev.relevance],
                        ["Clarity", ev.clarity],
                        ["Practical", ev.practical],
                      ].map(([label, score]) => (
                        <div key={String(label)} className="p-3">
                          <div className="text-[11px] font-medium text-gray-500">{label}</div>
                          <div className="mt-0.5 text-sm font-bold text-gray-900">
                            {score ?? 0} / 10
                          </div>
                        </div>
                      ))}
                    </div>
                    {ev.strengths && (
                      <p className="mt-3 text-xs text-green-800">
                        <strong>Strengths:</strong> {ev.strengths}
                      </p>
                    )}
                    {ev.gaps && (
                      <p className="mt-1 text-xs text-amber-800">
                        <strong>Improvements:</strong> {ev.gaps}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Answer Editor or Final Summary */}
        {!isCompleted && pendingTurn ? (
          <form
            onSubmit={handleSubmitAnswer}
            className="rounded-lg border border-gray-200 bg-white p-6 space-y-4"
          >
            <label className="block text-sm font-bold text-gray-900">
              Your Answer (Question {pendingTurn.turn})
            </label>
            <textarea
              rows={5}
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="Provide a clear, structured technical explanation with concrete examples..."
              className="w-full rounded-md border border-gray-300 bg-white p-3 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingAnswer}
                className="rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                {submittingAnswer ? "Evaluating..." : "Submit Response"}
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-lg border border-green-200 bg-green-50 p-6 space-y-2">
            <div className="text-sm font-bold text-green-900">
              Session Completed · Average Score: {activeSession.summary?.session_score ?? 0} / 10
            </div>
            {activeSession.summary?.overall_strengths && (
              <p className="text-xs text-green-900">
                <strong>Overall Strengths:</strong> {activeSession.summary.overall_strengths}
              </p>
            )}
            {activeSession.summary?.improvement_areas && (
              <p className="text-xs text-green-900">
                <strong>Focus Areas:</strong> {activeSession.summary.improvement_areas}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Start Session */}
      <section className="rounded-lg border border-gray-200 bg-white p-6 lg:col-span-5">
        <h1 className="text-xl font-bold text-gray-900">Mock Interview</h1>
        <p className="mt-1 text-sm text-gray-600">
          Adaptive interview practice tailored to your verified skills and evaluated on a 5-point rubric.
        </p>

        <form onSubmit={handleStartSession} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Target Role
            </label>
            <input
              type="text"
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Type
              </label>
              <select
                value={interviewType}
                onChange={(e) => setInterviewType(e.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
              >
                <option value="technical">Technical</option>
                <option value="behavioral">Behavioral</option>
                <option value="project-based">Project-based</option>
                <option value="mixed">Mixed</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Difficulty
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
              >
                <option value="entry">Entry</option>
                <option value="mid">Mid</option>
                <option value="senior">Senior</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
              Questions ({maxQuestions})
            </label>
            <input
              type="range"
              min={2}
              max={6}
              value={maxQuestions}
              onChange={(e) => setMaxQuestions(Number(e.target.value))}
              className="w-full accent-green-600"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            {creating ? "Generating Opening Question..." : "Begin Mock Interview"}
          </button>
        </form>
      </section>

      {/* Right: Past Sessions */}
      <section className="rounded-lg border border-gray-200 bg-white p-6 lg:col-span-7">
        <h2 className="mb-4 text-base font-bold text-gray-900">Interview Session History</h2>
        {loading ? (
          <p className="text-sm text-gray-600">Loading sessions...</p>
        ) : sessions.length === 0 ? (
          <div className="rounded-md border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-500">
            No interview sessions recorded in this workspace yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-gray-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
                <tr>
                  <th className="px-4 py-2.5">Target Role</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Progress</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {sessions.map((s) => (
                  <tr key={s.session_id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-semibold text-gray-900">{s.target_role}</td>
                    <td className="px-4 py-3 text-xs capitalize text-gray-600">
                      {s.interview_type}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${
                          s.status === "completed"
                            ? "border-green-200 bg-green-50 text-green-800"
                            : "border-gray-200 bg-gray-100 text-gray-700"
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {s.turns_completed} / {s.max_questions}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenSession(s.session_id)}
                          className="rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSession(s.session_id)}
                          className="rounded border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                          title="Delete session"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
