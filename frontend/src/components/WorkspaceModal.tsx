import { useEffect, useState } from "react";
import { X, LogOut } from "lucide-react";
import {
  api,
  clearStoredWorkspace,
  setStoredWorkspace,
  type WorkspaceSession,
} from "../lib/api";

interface WorkspaceModalProps {
  isOpen: boolean;
  workspace: WorkspaceSession;
  onClose: () => void;
  onWorkspaceChanged: (ws: WorkspaceSession) => void;
}

export function WorkspaceModal({
  isOpen,
  workspace,
  onClose,
  onWorkspaceChanged,
}: WorkspaceModalProps) {
  const [mode, setMode] = useState<"workspace" | "supabase">("workspace");
  const [handleInput, setHandleInput] = useState(
    workspace.userId === "default_user" ? "" : workspace.userId
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [supabaseEnabled, setSupabaseEnabled] = useState(false);
  const [storageBackend, setStorageBackend] = useState("Checking...");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setInfo(null);
    api
      .getAuthConfig()
      .then((cfg) => {
        setSupabaseEnabled(cfg.supabase_auth_enabled);
        setStorageBackend(cfg.storage_backend);
      })
      .catch(() => {
        setStorageBackend("Local Disk");
      });
  }, [isOpen]);

  if (!isOpen) return null;

  async function handleWorkspaceSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const id = handleInput.trim();
    if (!id) {
      setError("Please enter a workspace handle or email.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.loginWorkspace({ identifier: id, mode: "workspace" });
      const next: WorkspaceSession = {
        userId: res.user_id,
        label: res.display_name || res.user_id,
        mode: "workspace",
      };
      setStoredWorkspace(next);
      onWorkspaceChanged(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch workspace.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSupabaseAuth(action: "login" | "signup") {
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) {
      setError("Email and password are required.");
      return;
    }
    setSubmitting(true);
    try {
      if (action === "signup") {
        const res = await api.signupSupabase({ email: email.trim(), password });
        if (res.requires_email_confirmation) {
          setInfo("Account created. Confirm your email before signing in.");
          return;
        }
        const next: WorkspaceSession = {
          userId: res.user_id,
          label: res.display_name || email.trim(),
          mode: "supabase",
          token: res.access_token || undefined,
        };
        setStoredWorkspace(next);
        onWorkspaceChanged(next);
        onClose();
        return;
      }

      const res = await api.loginWorkspace({
        identifier: email.trim(),
        password,
        mode: "supabase",
      });
      const next: WorkspaceSession = {
        userId: res.user_id,
        label: res.display_name || email.trim(),
        mode: "supabase",
        token: res.access_token || undefined,
      };
      setStoredWorkspace(next);
      onWorkspaceChanged(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetDefault() {
    clearStoredWorkspace();
    const def: WorkspaceSession = {
      userId: "default_user",
      label: "default_user",
      mode: "workspace",
    };
    onWorkspaceChanged(def);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
      <div className="w-full max-w-md rounded-lg border border-gray-200 bg-white p-6">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Workspace & Account</h2>
            <p className="mt-1 text-xs text-gray-600">
              Active X-User-ID: <span className="font-mono font-semibold text-gray-900">{workspace.userId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
          <span>Persistence Backend</span>
          <span className="font-semibold text-gray-900">{storageBackend}</span>
        </div>

        {/* Mode Tabs */}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-md border border-gray-200 bg-gray-50 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("workspace");
              setError(null);
            }}
            className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === "workspace"
                ? "bg-white text-gray-900 shadow-xs border border-gray-200"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Workspace Handle
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("supabase");
              setError(null);
            }}
            className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              mode === "supabase"
                ? "bg-white text-gray-900 shadow-xs border border-gray-200"
                : "text-gray-600 hover:text-gray-900"
            }`}
          >
            Supabase Auth
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
            {info}
          </div>
        )}

        {mode === "workspace" ? (
          <form onSubmit={handleWorkspaceSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Handle or Email
              </label>
              <input
                type="text"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="e.g., alice@company.com or alice_dev"
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-green-600 focus:outline-none"
              />
              <p className="mt-1.5 text-xs text-gray-500">
                Stored in localStorage and sent via <code className="font-mono">X-User-ID</code> on every API request.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                {submitting ? "Switching..." : "Switch Workspace"}
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Default
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSupabaseAuth("login");
            }}
            className="space-y-3"
          >
            {!supabaseEnabled && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Supabase Auth is not configured in server <code className="font-mono">.env</code>. Use Workspace Handle instead.
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-600">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-green-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={!supabaseEnabled || submitting}
                className="flex-1 rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                Sign In
              </button>
              <button
                type="button"
                disabled={!supabaseEnabled || submitting}
                onClick={() => handleSupabaseAuth("signup")}
                className="rounded-md border border-gray-300 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Create Account
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
