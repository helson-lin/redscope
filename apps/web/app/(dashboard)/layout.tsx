"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import {
  AnimatedToastStack,
  useAnimatedToastStack,
} from "@/components/motion/animated-toast-stack";
import {
  CommandPalette,
  type CommandItem,
} from "@/components/motion/command-palette";
import {
  BarChart3,
  FileText,
  LayoutDashboard,
  Settings2,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { Sidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { Loader } from "@/components/motion/loader";
import { useAuth } from "@/lib/auth";
import { labelForPathname } from "@/lib/dashboard/navigation";
import {
  DashboardContext,
  type DashboardContextValue,
} from "@/lib/dashboard/dashboard-context";
import {
  parseXhsWorkbook,
  type ContentItem,
  type XhsImportResult,
} from "@/lib/xhs-import";
import { fetchLatestImport, saveImport } from "@/lib/import-api";
import { describeRun } from "@/components/dashboard/xhs-sync-panel";
import type { XhsSyncRun } from "@redscope/contracts";

// 每个菜单模块是独立路由（app/(dashboard)/*/page.tsx），这个布局在同一分组的路由间共享、不会重新挂载，
// 因此把导入/账号/内容等跨页面状态放在这里，通过 DashboardContext 下发。刷新页面时 Next.js
// 按当前 URL 直接渲染对应的 page，不会像原来的单页 state 那样跳回默认标签。
/**
 * Provide shared dashboard state and reload persisted reports after imports.
 * @param children Active dashboard route content.
 * @returns Authenticated layout or session loading state.
 * Side effects include fetching reports, routing unauthenticated users, and saving imports.
 */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const active = labelForPathname(pathname);
  const { status } = useAuth();

  const [collapsed, setCollapsed] = useState(false);
  const [draft, setDraft] = useState<XhsImportResult | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imported, setImported] = useState<XhsImportResult | null>(null);
  const [accountData, setAccountData] = useState<XhsImportResult | null>(null);
  const [contentData, setContentData] = useState<XhsImportResult | null>(null);
  const [phase, setPhase] = useState<"empty" | "review" | "done">("empty");
  const [activeSheet, setActiveSheet] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedNoteItemId, setSelectedNoteItemId] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [commandOpen, setCommandOpen] = useState(false);
  const { toasts, showToast, dismissToast, updateToast } = useAnimatedToastStack({
    limit: 3,
  });

  const commandItems: CommandItem[] = [
    {
      id: "ai-assistant",
      label: "打开 AI 助手",
      group: "导航",
      icon: Sparkles,
      keywords: ["AI", "对话", "选题"],
      onSelect: () => router.push("/"),
    },
    {
      id: "overview",
      label: "打开数据概览",
      group: "导航",
      icon: LayoutDashboard,
      keywords: ["概览", "overview"],
      onSelect: () => router.push("/overview"),
    },
    {
      id: "trend",
      label: "打开趋势分析",
      group: "导航",
      icon: BarChart3,
      keywords: ["趋势", "trend"],
      onSelect: () => router.push("/trends"),
    },
    {
      id: "content",
      label: "打开笔记分析",
      group: "导航",
      icon: FileText,
      keywords: ["笔记", "内容"],
      onSelect: () => router.push("/content"),
    },
    {
      id: "import",
      label: "导入新数据",
      group: "操作",
      icon: UploadCloud,
      keywords: ["上传", "导入"],
      onSelect: () => {
        router.push("/import");
        inputRef.current?.click();
      },
    },
    {
      id: "settings",
      label: "打开设置",
      group: "导航",
      icon: Settings2,
      keywords: ["设置", "主题", "字号", "webhook", "通知"],
      onSelect: () => router.push("/settings"),
    },
  ];

  const loadLatest = useCallback(() => {
    return Promise.allSettled([
      fetchLatestImport(),
      fetchLatestImport("xiaohongshu-30-day"),
      fetchLatestImport("xiaohongshu-note-list"),
    ]).then(([latest, account, content]) => {
      if (latest.status === "fulfilled") setImported(latest.value);
      else console.error("加载最新导入失败", latest.reason);
      if (account.status === "fulfilled") setAccountData(account.value);
      else console.error("加载账号数据失败", account.reason);
      if (content.status === "fulfilled") setContentData(content.value);
      else console.error("加载内容数据失败", content.reason);
    });
  }, []);

  useEffect(() => {
    if (status === "authenticated") void loadLatest();
  }, [loadLatest, status]);

  // 未登录时跳回登录页；会话检查完成前只显示加载态，避免闪现受保护内容
  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login");
  }, [status, router]);

  const handleSynced = useCallback(
    (run: XhsSyncRun) => {
      if (run.files.some((file) => file.outcome === "imported"))
        void loadLatest();
      showToast({
        title:
          run.status === "failed"
            ? "同步失败"
            : run.status === "partial"
              ? "同步部分完成"
              : "同步完成",
        description: describeRun(run),
        status: run.status === "failed" ? "error" : "success",
      });
    },
    [loadLatest, showToast],
  );

  const handleFile = useCallback(async (file?: File) => {
    if (!file) return;
    setError("");
    if (!/\.(xlsx|xls|csv)$/i.test(file.name))
      return setError("请选择 XLSX、XLS 或 CSV 文件。");
    if (file.size > 20 * 1024 * 1024)
      return setError("文件超过 20 MB，请拆分后重试。");
    setParsing(true);
    try {
      const result = await parseXhsWorkbook(file);
      setDraft(result);
      setSelectedFile(file);
      setActiveSheet(0);
      setPhase("review");
    } catch (cause) {
      console.error(cause);
      setError("文件解析失败，请确认文件未损坏且没有设置密码。");
      setPhase("empty");
    } finally {
      setParsing(false);
    }
  }, []);

  const resetImport = useCallback(() => {
    setDraft(null);
    setSelectedFile(null);
    setPhase("empty");
    setActiveSheet(0);
    setError("");
    setSelectedNoteItemId("");
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const commitImport = useCallback(async () => {
    if (!draft || !selectedFile) return;
    if (draft.source === "xiaohongshu-note-detail" && !selectedNoteItemId)
      return;
    const committed = {
      ...draft,
      importedAt: new Date().toISOString(),
      noteDetail: draft.noteDetail
        ? { ...draft.noteDetail, sourceItemId: selectedNoteItemId }
        : draft.noteDetail,
    };
    setSaving(true);
    setError("");
    try {
      const persisted = await saveImport(committed, selectedFile);
      setDraft(persisted);
      setImported(persisted);
      if (persisted.source === "xiaohongshu-note-list")
        setContentData(persisted);
      if (persisted.source === "xiaohongshu-30-day") {
        setAccountData(persisted);
        await loadLatest();
      }
      setPhase("done");
      showToast({
        title: "数据导入完成",
        description: `${persisted.fileName} 已保存，可开始分析。`,
        status: "success",
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "写入数据库失败，请稍后重试。",
      );
    } finally {
      setSaving(false);
    }
  }, [draft, selectedFile, selectedNoteItemId, showToast, loadLatest]);

  const handleContentUpdated = useCallback(
    (updated: ContentItem) => {
      const replaceItem = (current: XhsImportResult | null) =>
        current
          ? {
              ...current,
              contentItems: current.contentItems.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : current;
      setContentData(replaceItem);
      setImported((current) =>
        current?.id === contentData?.id ? replaceItem(current) : current,
      );
      showToast({
        title: "笔记数据已保存",
        description: `${updated.title} 的指标和封面已更新。`,
        status: "success",
      });
    },
    [contentData?.id, showToast],
  );

  const contextValue: DashboardContextValue = {
    accountData,
    contentData,
    imported,
    draft,
    phase,
    parsing,
    saving,
    error,
    activeSheet,
    selectedNoteItemId,
    setActiveSheet,
    setSelectedNoteItemId,
    chooseFile: () => inputRef.current?.click(),
    resetImport,
    commitImport: () => void commitImport(),
    handleSynced,
    handleContentUpdated,
    showToast,
  };

  if (status !== "authenticated") {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--surface-inset)]">
        <Loader
          variant="spinner"
          size={22}
          label="正在进入工作台"
          className="text-[var(--text-faint)]"
        />
      </div>
    );
  }

  return (
    <main
      className="fixed inset-0 flex h-screen max-h-screen min-h-0 gap-3 overflow-hidden bg-[var(--surface-inset)] p-3 text-sm tracking-[0.005em] text-[var(--foreground)]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (pathname === "/import")
          void handleFile(event.dataTransfer.files[0]);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="sr-only"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
      <Sidebar
        active={active}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        importPending={phase === "review"}
        onOpenCommand={() => setCommandOpen(true)}
      />

      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--background)] shadow-[0_1px_2px_rgba(0,0,0,.025)]">
        <Topbar active={active} />
        <div
          className={
            active === "AI 助手"
              ? "min-h-0 flex-1 overflow-hidden"
              : "min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          }
        >
          <DashboardContext.Provider value={contextValue}>
            {children}
          </DashboardContext.Provider>
        </div>
      </section>
      <CommandPalette
        items={commandItems}
        open={commandOpen}
        onOpenChange={setCommandOpen}
        placeholder="搜索数据或执行操作…"
        emptyMessage="没有匹配的数据或操作"
      />
      <AnimatedToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onUpdate={updateToast}
        position="top-right"
        fixed
        className="max-w-[min(360px,calc(100vw-2rem))]"
      />
      {!shouldReduceMotion && (
        <motion.div
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
          className="pointer-events-none fixed inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[var(--brand-accent)]/20 to-transparent"
        />
      )}
    </main>
  );
}
