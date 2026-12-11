import { useEffect, useState } from "react";
import { ArrowRight, RefreshCw, Upload } from "lucide-react";
import {
  api,
  type CareerState,
  type JobMatchSummary,
  type ResumeProfile,
  type StatusOverview,
} from "../lib/api";
import type { NavTab } from "../components/TopNav";

interface OverviewPageProps {
  workspaceKey: string;
  onNavigate: (tab: NavTab) => void;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function OverviewPage({ workspaceKey, onNavigate, onNotify }: OverviewPageProps) {
  const [loading, setLoading] = useState(true);
  const [runningMatch, setRunningMatch] = useState(false);
  const [status, setStatus] = useState<StatusOverview | null>(null);
  const [state, setState] = useState<CareerState | null>(null);
  const [profile, setProfile] = useState<ResumeProfile | null>(null);
  const [matches, setMatches] = useState<JobMatchSummary[]>([]);

  async function loadOverview() {
    setLoading(true);
    try {
      const [statusRes, stateRes, profileRes, matchRes] = await Promise.all([
        api.getStatus().catch(() => null),
        api.getCareerState().catch(() => null),
        api.getResumeProfile().catch(() => null),
        api.getMatchingResults().catch(() => null),
      ]);
      setStatus(statusRes);
      setState(stateRes?.state ?? null);
      setProfile(profileRes?.profile ?? null);
      setMatches(matchRes?.job_matches ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, [workspaceKey]);

  async function handleRunMatcher() {
    setRunningMatch(true);
    try {
      await api.runMatching();
      onNotify("Compatibility matching updated across active roles.", "success");
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Matching failed.", "error");
    } finally {
      setRunningMatch(false);
    }
  }

  const candidateName = state?.candidate_name || profile?.name || null;
  const skills = state?.current_skills || profile?.skills || [];
  const recurringGaps = state?.recurring_skill_gaps || [];
  const topMatches = [...matches]
    .sort((a, b) => (b.required_skill_coverage ?? 0) - (a.required_skill_coverage ?? 0))
    .slice(0, 5);

  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 bg-gray-50 p-8 text-sm text-gray-600">
        Loading workspace overview...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Two-Column Hero / Workspace Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Welcome & Readiness Summary */}
        <section className="rounded-lg border border-gray-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-5">
            <div>
              <span className="inline-block rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                {state?.career_stage || "Candidate Workspace"}
              </span>
              <h1 className="mt-2 text-2xl font-bold text-gray-900">
                {candidateName ? `Welcome back, ${candidateName}` : "Career Readiness Overview"}
              </h1>
              <p className="mt-1 text-sm text-gray-600">
                {candidateName
                  ? state?.summary || "Resume profile indexed. Run compatibility matching to evaluate target roles."
                  : "Upload a resume (PDF or image) to extract your verified skills and benchmark against job specifications."}
              </p>
            </div>
          </div>

          {/* 4-Cell Structural Metrics Grid */}
          <div className="mt-5 grid grid-cols-2 divide-x divide-y divide-gray-200 rounded-md border border-gray-200 bg-gray-50 sm:grid-cols-4 sm:divide-y-0">
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Market Coverage
              </div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {state?.market_skill_coverage != null ? `${state.market_skill_coverage}%` : "—"}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Jobs Evaluated
              </div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {state?.jobs_analyzed ?? status?.jobs_analyzed ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Roadmap Missions
              </div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {status?.roadmap_missions ?? 0}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Mock Interviews
              </div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {status?.interview_sessions ?? 0}
              </div>
            </div>
          </div>

          {/* Quick Triggers */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("resume")}
              className="inline-flex items-center gap-2 rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
            >
              <Upload className="h-4 w-4" />
              {profile?.name ? "Update Resume" : "Upload Resume"}
            </button>
            <button
              type="button"
              onClick={handleRunMatcher}
              disabled={runningMatch || !profile?.name}
              className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${runningMatch ? "animate-spin" : ""}`} />
              {runningMatch ? "Matching..." : "Run Compatibility Matcher"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("readiness")}
              className="inline-flex items-center gap-1.5 px-2 py-2 text-sm font-semibold text-green-700 hover:text-green-800"
            >
              View Readiness Breakdown
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>

        {/* Right: Top Matched Roles */}
        <section className="rounded-lg border border-gray-200 bg-white p-6 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between border-b border-gray-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-gray-900">Top Matched Roles</h2>
              <p className="text-xs text-gray-500">Sorted by required skill coverage</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("jobs")}
              className="text-xs font-semibold text-green-700 hover:text-green-800"
            >
              All Roles →
            </button>
          </div>

          {topMatches.length > 0 ? (
            <div className="divide-y divide-gray-200 rounded-md border border-gray-200">
              {topMatches.map((m) => (
                <div key={m.job_id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-gray-900">{m.job_title}</div>
                    <div className="truncate text-xs text-gray-500">{m.company || "Company"}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold text-gray-900">
                      {m.required_skill_coverage != null ? `${m.required_skill_coverage}%` : "N/A"}
                    </div>
                    <div className="text-[11px] text-gray-500">
                      {m.matched_required.length} matched · {m.missing_required.length} missing
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-gray-300 bg-gray-50 p-6 text-center">
              <p className="text-sm font-medium text-gray-700">No role matches computed yet</p>
              <p className="mt-1 text-xs text-gray-500">
                Upload and analyze a resume, then run the compatibility matcher.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Two-Column Grid: Recurring Gaps & Verified Skills */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="text-base font-bold text-gray-900">Top Recurring Skill Gaps</h3>
          <p className="mt-1 text-xs text-gray-500">
            High-demand skills appearing across ≥40% of postings that are missing from your resume.
          </p>
          {recurringGaps.length > 0 ? (
            <div className="mt-4 divide-y divide-gray-200 rounded-md border border-gray-200">
              {recurringGaps.slice(0, 8).map((gap) => (
                <div key={gap} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                  <span className="font-medium text-gray-900">{gap}</span>
                  <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                    Missing
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-gray-500">No recurring skill gaps identified yet.</p>
          )}
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="text-base font-bold text-gray-900">
            Verified Candidate Skills ({skills.length})
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            Extracted directly from your indexed resume without fabricated additions.
          </p>
          {skills.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {skills.map((skill) => (
                <span
                  key={skill}
                  className="rounded border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-800"
                >
                  {skill}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-sm text-gray-500">Upload a resume to populate your verified skill list.</p>
          )}
        </section>
      </div>
    </div>
  );
}
