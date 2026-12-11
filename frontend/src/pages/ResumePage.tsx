import { useEffect, useRef, useState } from "react";
import { Upload, RefreshCw, FileText } from "lucide-react";
import { api, type ResumeProfile } from "../lib/api";

interface ResumePageProps {
  workspaceKey: string;
  onNotify: (msg: string, type?: "success" | "error" | "info") => void;
}

export function ResumePage({ workspaceKey, onNotify }: ResumePageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [profile, setProfile] = useState<ResumeProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>("");

  async function fetchProfile() {
    setLoading(true);
    try {
      const res = await api.getResumeProfile();
      setProfile(res.profile ?? null);
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchProfile();
  }, [workspaceKey]);

  async function handleFile(file: File) {
    setUploading(true);
    setStatusMessage(`Uploading and indexing ${file.name}...`);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const ingest = await api.uploadResume(formData);
      onNotify(`Indexed ${ingest.chunks_stored} chunks from ${file.name}.`, "success");
      setStatusMessage("Extracting structured candidate profile...");
      setAnalyzing(true);
      const analyzed = await api.analyzeResume(true);
      setProfile(analyzed.profile);
      setStatusMessage("");
      onNotify("Candidate profile extracted and saved.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Resume upload failed.";
      setStatusMessage(`Error: ${msg}`);
      onNotify(msg, "error");
    } finally {
      setUploading(false);
      setAnalyzing(false);
    }
  }

  async function handleReanalyze() {
    setAnalyzing(true);
    try {
      const res = await api.analyzeResume(true);
      setProfile(res.profile);
      onNotify("Resume profile refreshed.", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Analysis failed.", "error");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Drag-and-Drop Uploader */}
      <section className="rounded-lg border border-gray-200 bg-white p-6">
        <div className="mb-4">
          <h1 className="text-xl font-bold text-gray-900">Resume Profile & Ingestion</h1>
          <p className="mt-1 text-sm text-gray-600">
            Upload a PDF, PNG, or JPG resume (max 10 MB). Documents are chunked, embedded, and isolated to your active workspace.
          </p>
        </div>

        <div
          onClick={() => !uploading && fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) handleFile(dropped);
          }}
          className={`cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            dragActive
              ? "border-green-600 bg-green-50"
              : "border-gray-300 bg-gray-50 hover:border-gray-400"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              if (selected) handleFile(selected);
              e.target.value = "";
            }}
          />
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-700">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-gray-900">
            {uploading ? "Processing resume..." : "Drop your resume here, or click to browse"}
          </p>
          <p className="mt-1 text-xs text-gray-500">Accepted formats: PDF, PNG, JPG · Up to 10 MB</p>
          <div className="mt-4">
            <button
              type="button"
              disabled={uploading}
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 rounded-md bg-green-600 px-4 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              {uploading ? "Uploading..." : "Select File"}
            </button>
          </div>
          {statusMessage && (
            <p className="mt-3 text-xs font-medium text-gray-700">{statusMessage}</p>
          )}
        </div>
      </section>

      {/* Structured Candidate Profile Grid */}
      {loading ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-sm text-gray-600">
          Loading extracted profile...
        </div>
      ) : profile?.name ? (
        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Extracted Candidate Profile
              </div>
              <h2 className="mt-1 text-lg font-bold text-gray-900">{profile.name}</h2>
              {profile.resume_filename && (
                <p className="text-xs text-gray-500">Source: {profile.resume_filename}</p>
              )}
            </div>
            <button
              type="button"
              onClick={handleReanalyze}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? "animate-spin" : ""}`} />
              {analyzing ? "Re-analyzing..." : "Re-Analyze Profile"}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Skills & Strengths */}
            <div className="space-y-5">
              <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Technical & Core Skills ({(profile.skills || []).length})
                </h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(profile.skills || []).map((skill) => (
                    <span
                      key={skill}
                      className="rounded border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-800"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Documented Strengths
                </h3>
                <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-gray-700">
                  {(profile.strengths || []).length > 0 ? (
                    profile.strengths!.map((item, idx) => <li key={idx}>{item}</li>)
                  ) : (
                    <li className="list-none pl-0 text-gray-500">No strengths listed.</li>
                  )}
                </ul>
              </div>

              {(profile.education || []).length > 0 && (
                <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                    Education
                  </h3>
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-gray-700">
                    {profile.education!.map((edu, idx) => (
                      <li key={idx}>{edu}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Experience & Projects */}
            <div className="space-y-5">
              <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Work Experience & Internships
                </h3>
                <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-gray-700">
                  {(profile.experience || []).length > 0 ? (
                    profile.experience!.map((exp, idx) => <li key={idx}>{exp}</li>)
                  ) : (
                    <li className="list-none pl-0 text-gray-500">No experience entries extracted.</li>
                  )}
                </ul>
              </div>

              <div className="rounded-md border border-gray-200 bg-gray-50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Projects & Evidence
                </h3>
                <ul className="mt-3 list-disc space-y-2 pl-4 text-sm text-gray-700">
                  {(profile.projects || []).length > 0 ? (
                    profile.projects!.map((proj, idx) => <li key={idx}>{proj}</li>)
                  ) : (
                    <li className="list-none pl-0 text-gray-500">No projects extracted.</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-sm text-gray-600">
          No candidate profile analyzed for this workspace yet. Upload a resume above to begin.
        </section>
      )}
    </div>
  );
}
