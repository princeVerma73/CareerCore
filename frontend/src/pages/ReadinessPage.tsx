import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, type CareerState, type RoleReadiness } from "../lib/api";

interface ReadinessPageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function ReadinessPage({ workspaceKey, onNotify }: ReadinessPageProps) {
  const [loading, setLoading] = useState(true);
  const [runningMatch, setRunningMatch] = useState(false);
  const [state, setState] = useState<CareerState | null>(null);
  const [readiness, setReadiness] = useState<Record<string, RoleReadiness>>({});
  const [disclaimer, setDisclaimer] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [stateRes, readinessRes] = await Promise.all([
        api.getCareerState().catch(() => null),
        api.getReadiness().catch((err) => {
          throw err;
        }),
      ]);
      setState(stateRes?.state ?? null);
      setReadiness(readinessRes?.readiness ?? {});
      setDisclaimer(readinessRes?.disclaimer ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run compatibility matching first.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [workspaceKey]);

  async function handleRunMatch() {
    setRunningMatch(true);
    try {
      await api.runMatching();
      onNotify("Readiness scores recomputed.", "success");
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Matching failed.", "error");
    } finally {
      setRunningMatch(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-sm text-gray-600">
        Computing deterministic readiness breakdown...
      </div>
    );
  }

  if (error && Object.keys(readiness).length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center">
        <h2 className="text-lg font-bold text-gray-900">Readiness Analysis Not Yet Available</h2>
        <p className="mt-1 text-sm text-gray-600">{error}</p>
        <button
          type="button"
          onClick={handleRunMatch}
          disabled={runningMatch}
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${runningMatch ? "animate-spin" : ""}`} />
          Run Compatibility Matcher
        </button>
      </div>
    );
  }

  const jobGaps = state?.job_skill_gaps ?? [];
  const gapByJobId = new Map(jobGaps.map((g) => [g.job_id, g]));
  const readinessEntries = Object.entries(readiness);

  return (
    <div className="space-y-6">
      {/* Header & Disclaimer */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Skill Gap & Readiness Breakdown</h1>
            <p className="mt-1 text-sm text-gray-600">
              Deterministic 0–100 weighted formula: Required Skills (40%) + Preferred (15%) + Projects (15%) + Experience (15%) + Interview Prep (15%).
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunMatch}
            disabled={runningMatch}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runningMatch ? "animate-spin" : ""}`} />
            Recalculate
          </button>
        </div>

        <div className="mt-4 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-xs text-gray-600">
          <strong className="font-semibold text-gray-900">Methodology Notice:</strong>{" "}
          {disclaimer ||
            "Readiness scores are analytical estimates based on normalized skill set comparisons; they are not hiring probabilities."}
        </div>
      </div>

      {/* Deterministic Score Breakdown Table */}
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="border-b border-gray-200 bg-gray-50 px-4 py-3">
          <h2 className="text-sm font-bold text-gray-900">Role-by-Role Readiness Matrix</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
              <tr>
                <th className="px-4 py-3">Target Role</th>
                <th className="px-4 py-3">Overall</th>
                <th className="px-4 py-3">Required (40%)</th>
                <th className="px-4 py-3">Preferred (15%)</th>
                <th className="px-4 py-3">Projects (15%)</th>
                <th className="px-4 py-3">Experience (15%)</th>
                <th className="px-4 py-3">Interview (15%)</th>
                <th className="px-4 py-3">Matched vs. Missing Normalized Skills</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 align-top">
              {readinessEntries.map(([jobId, r]) => {
                const gap = gapByJobId.get(jobId) || gapByJobId.get(r.job_id || "");
                const matched = gap?.matched_required ?? [];
                const missing = gap?.missing_required ?? [];
                const dims = r.dimensions;

                return (
                  <tr key={jobId} className="hover:bg-gray-50">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-gray-900">{r.job_title}</div>
                      <div className="text-xs text-gray-500">{r.company || "Company"}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-block rounded border border-green-200 bg-green-50 px-2 py-0.5 text-sm font-bold text-green-800">
                        {r.overall_score.toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-gray-800">
                      {dims.required_skill_coverage}%
                    </td>
                    <td className="px-4 py-3.5 text-gray-700">{dims.preferred_skill_coverage}%</td>
                    <td className="px-4 py-3.5 text-gray-700">{dims.project_evidence}%</td>
                    <td className="px-4 py-3.5 text-gray-700">{dims.experience_alignment}%</td>
                    <td className="px-4 py-3.5 text-gray-700">{dims.interview_preparation}%</td>
                    <td className="px-4 py-3.5">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                          {matched.length > 0 ? (
                            matched.map((s) => (
                              <span
                                key={`m-${s}`}
                                className="rounded border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800"
                              >
                                ✓ {s}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-gray-400">No matched required skills</span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {missing.map((s) => (
                            <span
                              key={`g-${s}`}
                              className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"
                            >
                              ✗ {s}
                            </span>
                          ))}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
