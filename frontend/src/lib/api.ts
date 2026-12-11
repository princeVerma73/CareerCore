export interface WorkspaceSession {
  userId: string;
  label: string;
  mode: "workspace" | "supabase";
  token?: string;
}

export interface AuthConfig {
  supabase_auth_enabled: boolean;
  storage_backend: string;
  active_user_id: string;
}

export interface ResumeProfile {
  name?: string;
  skills?: string[];
  experience?: string[];
  projects?: string[];
  education?: string[];
  strengths?: string[];
  resume_filename?: string;
  cached_at?: string;
}

export interface JobSpec {
  job_id: string;
  title: string;
  company?: string;
  location?: string;
  source?: string;
  description?: string;
  required_skills: string[];
  preferred_skills: string[];
  experience_requirements: string[];
  responsibilities: string[];
}

export interface JobMatchSummary {
  job_id: string;
  job_title: string;
  company?: string;
  required_skill_coverage: number | null;
  preferred_skill_coverage: number | null;
  matched_required: string[];
  missing_required: string[];
}

export interface MarketSkillStat {
  skill: string;
  job_count: number;
  demand_percentage: number;
  candidate_has_skill: boolean;
  missing_count: number;
}

export interface JobSkillGapItem {
  job_id: string;
  job_title: string;
  company?: string;
  matched_required: string[];
  missing_required: string[];
  matched_preferred: string[];
  missing_preferred: string[];
  required_skill_coverage: number | null;
  preferred_skill_coverage: number | null;
}

export interface CareerState {
  candidate_name?: string;
  target_roles?: string[];
  career_stage?: string;
  jobs_analyzed?: number;
  market_skill_coverage?: number | null;
  current_skills?: string[];
  frequently_required_skills?: string[];
  common_candidate_skills?: string[];
  recurring_skill_gaps?: string[];
  market_skill_stats?: MarketSkillStat[];
  job_skill_gaps?: JobSkillGapItem[];
  summary?: string;
  last_updated?: string;
}

export interface ReadinessDimensions {
  required_skill_coverage: number;
  preferred_skill_coverage: number;
  project_evidence: number;
  experience_alignment: number;
  interview_preparation: number;
}

export interface RoleReadiness {
  job_id?: string;
  job_title: string;
  company?: string;
  overall_score: number;
  dimensions: ReadinessDimensions;
  next_actions?: string[];
}

export interface RoadmapMission {
  id: string;
  skill: string;
  category?: string;
  why_it_matters?: string;
  target_competency?: string;
  learning_objectives?: string[];
  practical_exercise?: string;
  mini_project?: string;
  estimated_hours?: number;
  priority_score: number;
  job_frequency?: number;
  status: "not_started" | "in_progress" | "completed" | string;
  notes?: string;
}

export interface InterviewTurn {
  turn: number;
  question: string;
  answer?: string;
  evaluation?: {
    technical?: number;
    reasoning?: number;
    relevance?: number;
    clarity?: number;
    practical?: number;
    overall_score?: number;
    strengths?: string;
    gaps?: string;
  };
}

export interface InterviewSession {
  session_id: string;
  target_role: string;
  interview_type: string;
  difficulty: string;
  max_questions: number;
  current_turn: number;
  status: string;
  turns: InterviewTurn[];
  summary?: {
    session_score?: number;
    overall_strengths?: string;
    improvement_areas?: string;
    next_steps?: string;
  };
  created_at?: string;
}

export interface InterviewSummaryItem {
  session_id: string;
  target_role: string;
  status: string;
  interview_type: string;
  turns_completed: number;
  max_questions: number;
  created_at?: string;
}

export interface DataSummary {
  status: string;
  user_id: string;
  storage_location: string;
  has_resume: boolean;
  candidate_name: string | null;
  resume_files_count: number;
  resume_files: { name: string; size_bytes: number }[];
  career_state_present: boolean;
  career_state_updated?: string | null;
  roadmap_missions_count: number;
  interview_sessions_count: number;
  privacy_notice: string;
}

export interface StatusOverview {
  user_id: string;
  storage_backend: string;
  resume_ingested: boolean;
  career_state_loaded: boolean;
  jobs_analyzed: number;
  roadmap_missions: number;
  interview_sessions: number;
}

const STORAGE_KEYS = {
  userId: "careercore_user_id",
  label: "careercore_user_label",
  mode: "careercore_auth_mode",
  token: "careercore_access_token",
} as const;

export function getStoredWorkspace(): WorkspaceSession {
  try {
    const userId = localStorage.getItem(STORAGE_KEYS.userId)?.trim();
    if (!userId) {
      return { userId: "default_user", label: "default_user", mode: "workspace" };
    }
    return {
      userId,
      label: localStorage.getItem(STORAGE_KEYS.label) || userId,
      mode: (localStorage.getItem(STORAGE_KEYS.mode) as "workspace" | "supabase") || "workspace",
      token: localStorage.getItem(STORAGE_KEYS.token) || undefined,
    };
  } catch {
    return { userId: "default_user", label: "default_user", mode: "workspace" };
  }
}

export function setStoredWorkspace(ws: WorkspaceSession): void {
  localStorage.setItem(STORAGE_KEYS.userId, ws.userId);
  localStorage.setItem(STORAGE_KEYS.label, ws.label || ws.userId);
  localStorage.setItem(STORAGE_KEYS.mode, ws.mode);
  if (ws.token) {
    localStorage.setItem(STORAGE_KEYS.token, ws.token);
  } else {
    localStorage.removeItem(STORAGE_KEYS.token);
  }
}

export function clearStoredWorkspace(): void {
  localStorage.removeItem(STORAGE_KEYS.userId);
  localStorage.removeItem(STORAGE_KEYS.label);
  localStorage.removeItem(STORAGE_KEYS.mode);
  localStorage.removeItem(STORAGE_KEYS.token);
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = 30000, headers: customHeaders, ...rest } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const ws = getStoredWorkspace();
  const defaultHeaders: Record<string, string> = {
    Accept: "application/json",
    "X-User-ID": ws.userId || "default_user",
  };

  if (ws.token) {
    defaultHeaders.Authorization = `Bearer ${ws.token}`;
  }
  if (!(rest.body instanceof FormData)) {
    defaultHeaders["Content-Type"] = "application/json";
  }

  try {
    const res = await fetch(endpoint, {
      ...rest,
      headers: {
        ...defaultHeaders,
        ...(customHeaders as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = data?.error?.detail ?? data?.detail ?? `HTTP ${res.status}: Request failed`;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return data as T;
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(`Request timed out after ${timeoutMs / 1000}s`);
    }
    throw err;
  }
}

export const api = {
  // Auth / Workspace
  getAuthConfig: () => request<AuthConfig>("/api/v1/auth/config", { timeoutMs: 5000 }),
  loginWorkspace: (payload: { identifier: string; password?: string; mode: "workspace" | "supabase" }) =>
    request<{
      status: string;
      auth_mode: "workspace" | "supabase";
      user_id: string;
      email?: string | null;
      display_name: string;
      access_token?: string | null;
    }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 15000,
    }),
  signupSupabase: (payload: { email: string; password: string }) =>
    request<{
      status: string;
      user_id: string;
      email: string;
      display_name: string;
      access_token?: string | null;
      requires_email_confirmation?: boolean;
    }>("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 15000,
    }),

  // Status
  getStatus: () => request<StatusOverview>("/api/v1/status", { timeoutMs: 5000 }),

  // Resume
  uploadResume: (formData: FormData) =>
    request<{ status: string; filename: string; chunks_stored: number; pages: number }>(
      "/api/v1/resume/upload",
      { method: "POST", body: formData, timeoutMs: 60000 }
    ),
  analyzeResume: (forceRefresh = false) =>
    request<{ status: string; profile: ResumeProfile }>("/api/v1/resume/analyze", {
      method: "POST",
      body: JSON.stringify({ force_refresh: forceRefresh }),
      timeoutMs: 60000,
    }),
  getResumeProfile: () =>
    request<{ status: string; profile?: ResumeProfile; message?: string }>("/api/v1/resume/profile"),

  // Jobs
  listJobs: (params: { q?: string; page?: number; page_size?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.page) sp.set("page", String(params.page));
    if (params.page_size) sp.set("page_size", String(params.page_size));
    const q = sp.toString();
    return request<{ total: number; page: number; page_size: number; dataset_disclaimer: string; jobs: JobSpec[] }>(
      `/api/v1/jobs${q ? `?${q}` : ""}`
    );
  },
  createCustomJob: (payload: {
    title: string;
    company: string;
    location: string;
    description: string;
    required_skills: string[];
    preferred_skills: string[];
    experience_requirements?: string[];
    responsibilities?: string[];
    extract_with_llm?: boolean;
  }) =>
    request<{ status: string; job: JobSpec }>("/api/v1/jobs/custom", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 45000,
    }),
  deleteCustomJob: (jobId: string) =>
    request<{ status: string; job_id: string }>(`/api/v1/jobs/custom/${encodeURIComponent(jobId)}`, {
      method: "DELETE",
    }),

  // Matching & Career State
  runMatching: (targetRoles: string[] = [], frequencyThreshold = 0.4) =>
    request<{ status: string; jobs_analyzed: number; market_skill_coverage: number | null; summary: string }>(
      "/api/v1/matching/run",
      {
        method: "POST",
        body: JSON.stringify({ target_roles: targetRoles, frequency_threshold: frequencyThreshold }),
        timeoutMs: 60000,
      }
    ),
  getMatchingResults: () =>
    request<{
      status: string;
      candidate_name?: string;
      target_roles?: string[];
      career_stage?: string;
      jobs_analyzed?: number;
      market_skill_coverage?: number | null;
      recurring_skill_gaps?: string[];
      job_matches?: JobMatchSummary[];
      summary?: string;
    }>("/api/v1/matching/results"),
  getCareerState: () => request<{ status: string; state?: CareerState }>("/api/v1/career/state"),
  getReadiness: () =>
    request<{ status: string; disclaimer: string; readiness: Record<string, RoleReadiness> }>(
      "/api/v1/career/readiness"
    ),

  // Roadmap
  getRoadmap: () =>
    request<{ count: number; missions: RoadmapMission[]; completed: number; in_progress: number }>(
      "/api/v1/roadmap"
    ),
  generateRoadmap: (maxMissions = 8, enrich = true) =>
    request<{ status: string; count: number; missions: RoadmapMission[] }>("/api/v1/roadmap/generate", {
      method: "POST",
      body: JSON.stringify({ max_missions: maxMissions, enrich_with_llm: enrich }),
      timeoutMs: 60000,
    }),
  startMission: (missionId: string) =>
    request<{ status: string }>(`/api/v1/roadmap/missions/${missionId}/start`, { method: "POST" }),
  completeMission: (missionId: string, notes = "") =>
    request<{ status: string }>(`/api/v1/roadmap/missions/${missionId}/complete`, {
      method: "POST",
      body: JSON.stringify({ notes }),
    }),

  // Interviews
  listInterviews: () => request<{ count: number; sessions: InterviewSummaryItem[] }>("/api/v1/interviews"),
  createInterview: (payload: {
    target_role: string;
    interview_type: string;
    difficulty: string;
    max_questions: number;
  }) =>
    request<InterviewSession>("/api/v1/interviews", {
      method: "POST",
      body: JSON.stringify(payload),
      timeoutMs: 45000,
    }),
  submitAnswer: (sessionId: string, answer: string) =>
    request<InterviewSession>(`/api/v1/interviews/${sessionId}/answer`, {
      method: "POST",
      body: JSON.stringify({ answer }),
      timeoutMs: 60000,
    }),
  getInterviewResults: (sessionId: string) =>
    request<InterviewSession>(`/api/v1/interviews/${sessionId}/results`),
  deleteInterview: (sessionId: string) =>
    request<{ status: string }>(`/api/v1/interviews/${sessionId}`, { method: "DELETE" }),

  // Career Advisor Chat
  sendChat: (message: string, history: { role: string; content: string }[] = []) =>
    request<{ status: string; response: string }>("/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({ message, history }),
      timeoutMs: 60000,
    }),

  // Data & Privacy
  getDataSummary: () => request<DataSummary>("/api/v1/data/summary"),
  purgeData: () => request<{ status: string; user_id: string; message: string }>("/api/v1/data/purge", {
    method: "DELETE",
  }),
};
