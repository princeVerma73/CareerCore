import { useEffect, useState } from "react";
import { Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { api, type JobMatchSummary, type JobSpec } from "../lib/api";

interface JobsPageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function JobsPage({ workspaceKey, onNotify }: JobsPageProps) {
  const [jobs, setJobs] = useState<JobSpec[]>([]);
  const [total, setTotal] = useState(0);
  const [disclaimer, setDisclaimer] = useState("");
  const [matchMap, setMatchMap] = useState<Record<string, JobMatchSummary>>({});
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "local" | "custom">("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [runningMatch, setRunningMatch] = useState(false);

  // Selected job detail drawer
  const [selectedJob, setSelectedJob] = useState<JobSpec | null>(null);

  // Add Custom Job drawer/modal
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("Remote");
  const [reqSkillsText, setReqSkillsText] = useState("");
  const [prefSkillsText, setPrefSkillsText] = useState("");
  const [description, setDescription] = useState("");
  const [extractWithLlm, setExtractWithLlm] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);

  async function loadJobs(targetPage = page, search = query) {
    setLoading(true);
    try {
      const [jobsRes, matchRes] = await Promise.all([
        api.listJobs({ q: search || undefined, page: targetPage, page_size: 20 }),
        api.getMatchingResults().catch(() => null),
      ]);
      setJobs(jobsRes.jobs || []);
      setTotal(jobsRes.total || 0);
      setDisclaimer(jobsRes.dataset_disclaimer || "");
      const map: Record<string, JobMatchSummary> = {};
      for (const m of matchRes?.job_matches || []) {
        map[m.job_id] = m;
      }
      setMatchMap(map);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load jobs.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadJobs(1, "");
    setQuery("");
    setPage(1);
  }, [workspaceKey]);

  async function handleRunMatcher() {
    setRunningMatch(true);
    try {
      await api.runMatching();
      onNotify("Compatibility matching completed.", "success");
      await loadJobs(page, query);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Matching failed.", "error");
    } finally {
      setRunningMatch(false);
    }
  }

  async function handleSaveCustomJob(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      onNotify("Job title is required.", "error");
      return;
    }
    const splitSkills = (raw: string) =>
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

    setSavingCustom(true);
    try {
      await api.createCustomJob({
        title: title.trim(),
        company: company.trim() || "Custom Company",
        location: location.trim() || "Remote",
        description: description.trim(),
        required_skills: splitSkills(reqSkillsText),
        preferred_skills: splitSkills(prefSkillsText),
        extract_with_llm: extractWithLlm,
      });
      onNotify("Custom job description added to your workspace.", "success");
      setDrawerOpen(false);
      setTitle("");
      setCompany("");
      setLocation("Remote");
      setReqSkillsText("");
      setPrefSkillsText("");
      setDescription("");
      setExtractWithLlm(false);
      await loadJobs(1, query);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not save custom job.", "error");
    } finally {
      setSavingCustom(false);
    }
  }

  async function handleDeleteCustom(jobId: string) {
    try {
      await api.deleteCustomJob(jobId);
      if (selectedJob?.job_id === jobId) setSelectedJob(null);
      onNotify("Custom job removed.", "info");
      await loadJobs(page, query);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not delete custom job.", "error");
    }
  }

  const filteredJobs = jobs.filter((j) => {
    if (sourceFilter === "custom") return j.source === "custom";
    if (sourceFilter === "local") return j.source !== "custom";
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gray-200 bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Job Board & Specifications</h1>
          <p className="mt-1 text-sm text-gray-600">
            {disclaimer || "Benchmark your resume against curated specifications and custom job descriptions."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Custom Job Description
          </button>
          <button
            type="button"
            onClick={handleRunMatcher}
            disabled={runningMatch}
            className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runningMatch ? "animate-spin" : ""}`} />
            {runningMatch ? "Matching..." : "Run Compatibility Matcher"}
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            loadJobs(1, query);
          }}
          className="flex flex-1 items-center gap-2"
        >
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by role title, company, or skill..."
              className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-9 pr-3 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-md border border-gray-300 bg-white px-3.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-1 rounded-md border border-gray-200 bg-white p-1">
          {(["all", "local", "custom"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSourceFilter(s)}
              className={`rounded px-2.5 py-1 text-xs font-semibold capitalize ${
                sourceFilter === s ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50"
              }`}
            >
              {s === "local" ? "Curated" : s}
            </button>
          ))}
        </div>
      </div>

      {/* Structured Job Table */}
      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        {loading ? (
          <div className="p-6 text-sm text-gray-600">Loading job specifications...</div>
        ) : filteredJobs.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">No job specifications match your filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
                <tr>
                  <th className="px-4 py-3">Role & Company</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Required Match</th>
                  <th className="px-4 py-3">Required Skills</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {filteredJobs.map((job) => {
                  const match = matchMap[job.job_id];
                  const cov = match?.required_skill_coverage;
                  return (
                    <tr
                      key={job.job_id}
                      onClick={() => setSelectedJob(job)}
                      className="cursor-pointer transition-colors hover:bg-gray-50"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-gray-900">{job.title}</span>
                          {job.source === "custom" && (
                            <span className="rounded border border-green-200 bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-green-700">
                              Custom
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-500">{job.company || "Company"}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-gray-600">
                        {job.location || "Remote / India"}
                      </td>
                      <td className="px-4 py-3.5">
                        {cov != null ? (
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${
                              cov >= 70
                                ? "border-green-200 bg-green-50 text-green-800"
                                : cov >= 40
                                  ? "border-amber-200 bg-amber-50 text-amber-800"
                                  : "border-gray-200 bg-gray-100 text-gray-700"
                            }`}
                          >
                            {cov}%
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">Not matched</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex max-w-sm flex-wrap gap-1">
                          {(job.required_skills || []).slice(0, 5).map((skill) => (
                            <span
                              key={skill}
                              className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-700"
                            >
                              {skill}
                            </span>
                          ))}
                          {(job.required_skills || []).length > 5 && (
                            <span className="rounded border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-500">
                              +{job.required_skills.length - 5}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedJob(job)}
                            className="rounded border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                          >
                            Inspect
                          </button>
                          {job.source === "custom" && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustom(job.job_id)}
                              className="rounded border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                              title="Delete custom job"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-gray-200 bg-gray-50 px-4 py-2.5 text-xs text-gray-500">
          Showing {filteredJobs.length} of {total} job specifications
        </div>
      </div>

      {/* Job Details Drawer */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex justify-end bg-gray-900/30">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-gray-200 bg-white">
            <div className="flex items-start justify-between border-b border-gray-200 p-6">
              <div>
                <h2 className="text-lg font-bold text-gray-900">{selectedJob.title}</h2>
                <p className="mt-1 text-xs text-gray-600">
                  {selectedJob.company || "Company"} · {selectedJob.location || "Remote"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-6 text-sm">
              {selectedJob.description && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Description
                  </h3>
                  <p className="whitespace-pre-line text-gray-700">{selectedJob.description}</p>
                </div>
              )}
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Required Skills ({selectedJob.required_skills.length})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedJob.required_skills.map((s) => (
                    <span
                      key={s}
                      className="rounded border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-800"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
              {selectedJob.preferred_skills.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Preferred Skills
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedJob.preferred_skills.map((s) => (
                      <span
                        key={s}
                        className="rounded border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {selectedJob.responsibilities.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Responsibilities
                  </h3>
                  <ul className="list-disc space-y-1 pl-4 text-gray-700">
                    {selectedJob.responsibilities.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Custom Job Description Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-gray-900/35">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-gray-200 bg-white">
            <div className="flex items-start justify-between border-b border-gray-200 p-6">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Add Custom Job Description</h2>
                <p className="mt-1 text-xs text-gray-600">
                  Saved strictly to your active workspace and included when running compatibility matching.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomJob} className="flex flex-1 flex-col overflow-y-auto p-6">
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Job Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Forward Deployed AI Engineer"
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                      Company
                    </label>
                    <input
                      type="text"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      placeholder="e.g., Acme Systems"
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                      Location
                    </label>
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g., Bengaluru / Remote"
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Required Skills (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={reqSkillsText}
                    onChange={(e) => setReqSkillsText(e.target.value)}
                    placeholder="Python, FastAPI, PostgreSQL, Docker, RAG"
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Preferred Skills (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={prefSkillsText}
                    onChange={(e) => setPrefSkillsText(e.target.value)}
                    placeholder="Kubernetes, TypeScript, LangGraph"
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Job Description
                  </label>
                  <textarea
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Paste full job description text here..."
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-700">
                  <input
                    type="checkbox"
                    checked={extractWithLlm}
                    onChange={(e) => setExtractWithLlm(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-600"
                  />
                  Auto-extract skills from description via Groq if Required Skills is left blank
                </label>
              </div>
              <div className="mt-6 flex items-center justify-end gap-2 border-t border-gray-200 pt-4">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {savingCustom ? "Saving..." : "Save Job Spec"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
