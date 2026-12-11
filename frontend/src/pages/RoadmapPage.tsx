import { useEffect, useState } from "react";
import { BookOpen, CheckCircle2, Play, RefreshCw } from "lucide-react";
import { api, type RoadmapMission } from "../lib/api";

interface RoadmapPageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function RoadmapPage({ workspaceKey, onNotify }: RoadmapPageProps) {
  const [missions, setMissions] = useState<RoadmapMission[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  async function loadRoadmap() {
    setLoading(true);
    try {
      const res = await api.getRoadmap();
      setMissions(res.missions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load roadmap.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadRoadmap();
  }, [workspaceKey]);

  async function handleGenerate() {
    setGenerating(true);
    try {
      await api.generateRoadmap(8, true);
      onNotify("Learning roadmap generated from your skill gaps.", "success");
      await loadRoadmap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to generate roadmap.", "error");
    } finally {
      setGenerating(false);
    }
  }

  async function handleStart(id: string) {
    try {
      await api.startMission(id);
      onNotify("Mission marked in progress.", "info");
      await loadRoadmap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not update mission.", "error");
    }
  }

  async function handleComplete(id: string) {
    try {
      await api.completeMission(id);
      onNotify("Mission completed!", "success");
      await loadRoadmap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not complete mission.", "error");
    }
  }

  const completedCount = missions.filter((m) => m.status === "completed").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gray-200 bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Learning Roadmap</h1>
          <p className="mt-1 text-sm text-gray-600">
            Prioritized study milestones and proof-of-work exercises ranked by market demand frequency.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {missions.length > 0 && (
            <span className="rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700">
              {completedCount} / {missions.length} Completed
            </span>
          )}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-4 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${generating ? "animate-spin" : ""}`} />
            {generating ? "Generating..." : "Generate / Refresh Roadmap"}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-sm text-gray-600">
          Loading learning milestones...
        </div>
      ) : missions.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-10 text-center">
          <BookOpen className="mx-auto mb-3 h-7 w-7 text-gray-400" />
          <h2 className="text-base font-bold text-gray-900">No Study Milestones Yet</h2>
          <p className="mt-1 text-sm text-gray-600">
            Run compatibility matching first, then click Generate / Refresh Roadmap.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {missions.map((m) => {
            const isCompleted = m.status === "completed";
            const isInProgress = m.status === "in_progress";
            return (
              <article
                key={m.id}
                className="flex flex-col justify-between rounded-lg border border-gray-200 bg-white p-6"
              >
                <div>
                  <div className="mb-3 flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
                    <div>
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          isCompleted
                            ? "border-green-200 bg-green-50 text-green-800"
                            : isInProgress
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-gray-200 bg-gray-50 text-gray-600"
                        }`}
                      >
                        {isCompleted ? "Completed" : isInProgress ? "In Progress" : "Not Started"}
                      </span>
                      <h3 className="mt-2 text-lg font-bold text-gray-900">{m.skill}</h3>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-bold text-gray-900">
                        Priority {m.priority_score}
                      </div>
                      <div className="text-xs text-gray-500">~{m.estimated_hours || 10} hrs</div>
                    </div>
                  </div>

                  <div className="space-y-3 text-sm text-gray-700">
                    {m.why_it_matters && (
                      <p>
                        <strong className="font-semibold text-gray-900">Why it matters: </strong>
                        {m.why_it_matters}
                      </p>
                    )}
                    {m.target_competency && (
                      <p>
                        <strong className="font-semibold text-gray-900">Target competency: </strong>
                        {m.target_competency}
                      </p>
                    )}
                    {(m.learning_objectives || []).length > 0 && (
                      <ul className="list-disc space-y-1 pl-4 text-xs text-gray-600">
                        {m.learning_objectives!.map((obj, i) => (
                          <li key={i}>{obj}</li>
                        ))}
                      </ul>
                    )}
                    {m.practical_exercise && (
                      <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-xs">
                        <div className="font-semibold uppercase tracking-wide text-gray-600">
                          Proof-of-Work Exercise
                        </div>
                        <p className="mt-1 text-gray-800">{m.practical_exercise}</p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-gray-100 pt-4">
                  {!isInProgress && !isCompleted && (
                    <button
                      type="button"
                      onClick={() => handleStart(m.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start Milestone
                    </button>
                  )}
                  {!isCompleted && (
                    <button
                      type="button"
                      onClick={() => handleComplete(m.id)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Complete
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
