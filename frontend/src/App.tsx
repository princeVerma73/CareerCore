import { useCallback, useEffect, useState } from "react";
import { TopNav, type NavTab } from "./components/TopNav";
import { WorkspaceModal } from "./components/WorkspaceModal";
import { getStoredWorkspace, type WorkspaceSession } from "./lib/api";
import { OverviewPage } from "./pages/OverviewPage";
import { ResumePage } from "./pages/ResumePage";
import { JobsPage } from "./pages/JobsPage";
import { ReadinessPage } from "./pages/ReadinessPage";
import { RoadmapPage } from "./pages/RoadmapPage";
import { InterviewPage } from "./pages/InterviewPage";
import { AdvisorPrivacyPage } from "./pages/AdvisorPrivacyPage";

interface ToastItem {
  id: number;
  message: string;
  type: "success" | "error" | "info";
}

const VALID_TABS: NavTab[] = [
  "overview",
  "resume",
  "jobs",
  "readiness",
  "roadmap",
  "interview",
  "advisor",
];

function tabFromHash(): NavTab {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0] as NavTab;
  if (raw === ("dashboard" as unknown as NavTab)) return "overview";
  if (raw === ("agent" as unknown as NavTab) || raw === ("privacy" as unknown as NavTab)) return "advisor";
  return VALID_TABS.includes(raw) ? raw : "overview";
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(() => tabFromHash());
  const [workspace, setWorkspace] = useState<WorkspaceSession>(() => getStoredWorkspace());
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onHash = () => setActiveTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((tab: NavTab) => {
    window.location.hash = `#/${tab}`;
    setActiveTab(tab);
  }, []);

  const notify = useCallback((message: string, type: "success" | "error" | "info" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const workspaceKey = workspace.userId;

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <TopNav
        activeTab={activeTab}
        onSelectTab={navigate}
        workspace={workspace}
        onOpenWorkspaceModal={() => setWorkspaceModalOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {activeTab === "overview" && (
          <OverviewPage workspaceKey={workspaceKey} onNavigate={navigate} onNotify={notify} />
        )}
        {activeTab === "resume" && <ResumePage workspaceKey={workspaceKey} onNotify={notify} />}
        {activeTab === "jobs" && <JobsPage workspaceKey={workspaceKey} onNotify={notify} />}
        {activeTab === "readiness" && <ReadinessPage workspaceKey={workspaceKey} onNotify={notify} />}
        {activeTab === "roadmap" && <RoadmapPage workspaceKey={workspaceKey} onNotify={notify} />}
        {activeTab === "interview" && <InterviewPage workspaceKey={workspaceKey} onNotify={notify} />}
        {activeTab === "advisor" && (
          <AdvisorPrivacyPage workspaceKey={workspaceKey} onNotify={notify} />
        )}
      </main>

      <WorkspaceModal
        isOpen={workspaceModalOpen}
        workspace={workspace}
        onClose={() => setWorkspaceModalOpen(false)}
        onWorkspaceChanged={(next) => {
          setWorkspace(next);
          notify(`Active workspace: ${next.label}`, "success");
        }}
      />

      {/* Crisp Flat Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`max-w-sm rounded-md border border-gray-200 bg-white px-4 py-3 text-xs font-medium text-gray-900 shadow-sm border-l-4 ${
              t.type === "success"
                ? "border-l-green-600"
                : t.type === "error"
                  ? "border-l-red-600"
                  : "border-l-gray-800"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
export default App;
