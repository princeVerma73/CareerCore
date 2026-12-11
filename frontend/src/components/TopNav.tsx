import { User, Upload } from "lucide-react";
import type { WorkspaceSession } from "../lib/api";

export type NavTab =
  | "overview"
  | "resume"
  | "jobs"
  | "readiness"
  | "roadmap"
  | "interview"
  | "advisor";

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "resume", label: "Resume Profile" },
  { id: "jobs", label: "Job Board" },
  { id: "readiness", label: "Skill Gap & Readiness" },
  { id: "roadmap", label: "Learning Roadmap" },
  { id: "interview", label: "Mock Interview" },
  { id: "advisor", label: "Advisor & Privacy" },
];

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  workspace: WorkspaceSession;
  onOpenWorkspaceModal: () => void;
}

export function TopNav({
  activeTab,
  onSelectTab,
  workspace,
  onOpenWorkspaceModal,
}: TopNavProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        {/* Left: Brand Mark */}
        <button
          type="button"
          onClick={() => onSelectTab("overview")}
          className="flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-green-600 text-xs font-bold tracking-tight text-white">
            CC
          </span>
          <div>
            <div className="text-sm font-bold tracking-tight text-gray-900">CareerCore</div>
            <div className="text-[11px] font-medium text-gray-500">Career Intelligence Portal</div>
          </div>
        </button>

        {/* Center: Horizontal Navigation Links */}
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-gray-100 font-semibold text-gray-900"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Workspace Switcher Pill + Primary Green CTA */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenWorkspaceModal}
            className="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-gray-300 hover:bg-gray-100"
            title="Switch workspace or sign in"
          >
            <User className="h-3.5 w-3.5 text-gray-500" />
            <span className="max-w-[140px] truncate">{workspace.label}</span>
            <span className="border-l border-gray-300 pl-2 text-[11px] font-semibold text-green-700">
              Switch
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("resume")}
            className="inline-flex items-center gap-1.5 rounded-md bg-green-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-green-700"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Upload Resume</span>
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Navigation Bar */}
      <div className="flex gap-1 overflow-x-auto border-t border-gray-100 px-4 py-2 lg:hidden">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${
                isActive
                  ? "bg-gray-900 text-white"
                  : "bg-gray-50 text-gray-600 hover:bg-gray-100"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
