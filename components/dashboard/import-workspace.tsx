import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  FileSpreadsheet,
  LayoutDashboard,
  X,
} from "lucide-react";
import { Loader } from "@/components/motion/loader";
import { EmptyImport } from "@/components/dashboard/empty-import";
import { SheetStatus } from "@/components/dashboard/sheet-status";
import { SheetPreview } from "@/components/dashboard/sheet-preview";
import { NoteDetailPicker } from "@/components/dashboard/note-detail-picker";
import { XhsSyncPanel } from "@/components/dashboard/xhs-sync-panel";
import { Stepper } from "@/components/dashboard/stepper";
import {
  formatDate,
  formatFileSize,
  type ContentItem,
  type XhsImportResult,
} from "@/lib/xhs-import";
import { sourceLabel } from "@/lib/dashboard/format";
import type { XhsSyncRun } from "@redscope/contracts";

export function ImportWorkspace({
  draft,
  phase,
  parsing,
  saving,
  error,
  activeSheet,
  contentItems,
  selectedSourceItemId,
  onSelectSourceItemId,
  onChoose,
  onSheetChange,
  onReset,
  onCommit,
  onOpenDashboard,
  onSynced,
}: {
  draft: XhsImportResult | null;
  phase: "empty" | "review" | "done";
  parsing: boolean;
  saving: boolean;
  error: string;
  activeSheet: number;
  contentItems: ContentItem[];
  selectedSourceItemId: string;
  onSelectSourceItemId: (id: string) => void;
  onChoose: () => void;
  onSheetChange: (index: number) => void;
  onReset: () => void;
  onCommit: () => void;
  onOpenDashboard: () => void;
  onSynced: (run: XhsSyncRun) => void;
}) {
  const currentSheet = draft?.sheets[activeSheet];
  const isNoteDetail = draft?.source === "xiaohongshu-note-detail";
  const noteDetailBlocked =
    isNoteDetail && (contentItems.length === 0 || !selectedSourceItemId);
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full"
    >
      <div className="mb-7 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--foreground)]">
            导入小红书数据
          </h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">
            连接账号自动同步，或上传导出文件手动导入。
          </p>
        </div>
        <div className="w-full max-w-md">
          <Stepper step={phase === "empty" ? 1 : phase === "review" ? 2 : 3} />
        </div>
      </div>

      {parsing && (
        <div className="flex min-h-[390px] items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)]">
          <div className="text-center">
            <Loader
              variant="spinner"
              size={22}
              label="正在读取工作表与字段"
              className="mx-auto text-[var(--brand-accent)]"
            />
            <p className="mt-3 text-sm text-[var(--muted-foreground)]">正在读取工作表与字段…</p>
          </div>
        </div>
      )}
      {!parsing && phase === "empty" && (
        <div className="space-y-4">
          <XhsSyncPanel onSynced={onSynced} />
          <EmptyImport onChoose={onChoose} error={error} />
        </div>
      )}

      {!parsing && draft && phase === "review" && currentSheet && (
        <div className="space-y-4">
          <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:flex-row sm:items-center">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-accent-tint)] text-[var(--brand-accent)]">
              <FileSpreadsheet className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium text-[var(--foreground)]">
                {draft.fileName}
              </p>
              <p className="mt-1 text-xs text-[var(--text-faint)]">
                {formatFileSize(draft.fileSize)} · {sourceLabel(draft.source)} ·
                本地解析
              </p>
            </div>
            <div className="grid grid-cols-3 gap-5 border-t border-[var(--border)] pt-3 text-center sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
              {[
                [draft.sheets.length, "工作表"],
                [draft.totalRows, "数据行"],
                [
                  draft.sheets.reduce((sum, sheet) => sum + sheet.issueRows, 0),
                  "异常行",
                ],
              ].map(([value, label]) => (
                <div key={label}>
                  <p className="text-lg font-semibold text-[var(--foreground)]">
                    {value}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-faint)]">{label}</p>
                </div>
              ))}
            </div>
            <button
              onClick={onReset}
              aria-label="移除文件"
              className="self-start rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-secondary)]"
            >
              <X className="size-4" />
            </button>
          </section>

          <div
            className={`grid gap-4 ${isNoteDetail ? "lg:grid-cols-[260px_260px_minmax(0,1fr)]" : "lg:grid-cols-[290px_minmax(0,1fr)]"}`}
          >
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3">
              <div className="flex items-center justify-between px-2 pb-2 pt-1">
                <h2 className="text-sm font-medium text-[var(--foreground)]">
                  工作表识别
                </h2>
                <span className="text-xs text-[var(--text-faint)]">
                  {draft.sheets.length} / {draft.sheets.length}
                </span>
              </div>
              <div className="space-y-1">
                {draft.sheets.map((sheet, index) => (
                  <SheetStatus
                    key={sheet.name}
                    sheet={sheet}
                    active={index === activeSheet}
                    onClick={() => onSheetChange(index)}
                  />
                ))}
              </div>
            </section>
            {isNoteDetail && (
              <NoteDetailPicker
                contentItems={contentItems}
                selectedItemId={selectedSourceItemId}
                onSelect={onSelectSourceItemId}
              />
            )}
            <SheetPreview sheet={currentSheet} />
          </div>

          {isNoteDetail && (
            <section className="flex gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--text-faint)]" />
              <p className="text-sm leading-6 text-[var(--text-secondary)]">
                {contentItems.length === 0
                  ? "尚未导入笔记列表明细表，无法关联具体笔记。请先在小红书后台导出「笔记列表明细」并完成导入，再回来导入这份单篇数据明细。"
                  : selectedSourceItemId
                    ? "已选择笔记，可以确认导入。"
                    : "这份明细文件本身不包含笔记标题或发布时间，请从左侧列表里手动选择这份数据对应的笔记。"}
              </p>
            </section>
          )}

          {(draft.warnings.length > 0 || error) && (
            <section className="flex gap-3 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-tint)] px-4 py-3">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--status-warn)]" />
              <div>
                <p className="text-sm font-medium text-[var(--status-warn-text)]">导入提示</p>
                {error && (
                  <p className="mt-1 text-xs text-[var(--brand-accent-strong)]">{error}</p>
                )}
                {draft.warnings.map((warning) => (
                  <p key={warning} className="mt-1 text-xs text-[var(--status-warn-text)]">
                    {warning}
                  </p>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-col-reverse justify-between gap-3 border-t border-[var(--border-strong)] pt-4 sm:flex-row sm:items-center">
            <button
              onClick={onReset}
              disabled={saving}
              className="rounded-lg px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--card)] disabled:opacity-50"
            >
              重新选择
            </button>
            <button
              onClick={onCommit}
              disabled={saving || noteDetailBlocked}
              className="flex items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-70"
            >
              {saving ? (
                <>
                  <Loader variant="dots" size={14} label="正在归档并写入" />
                  正在归档并写入
                </>
              ) : (
                <>
                  确认导入 {draft.sheets.length} 个工作表
                  <ArrowRight className="size-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {!parsing && draft && phase === "done" && (
        <div className="overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--card)]">
          <div className="relative flex min-h-[330px] flex-col items-center justify-center px-6 py-12 text-center">
            <div className="absolute inset-x-0 top-0 h-1 bg-[var(--brand-accent)]" />
            <span className="flex size-14 items-center justify-center rounded-full bg-[var(--status-good-tint)] text-[var(--status-good-text)]">
              <Check className="size-6" strokeWidth={2.2} />
            </span>
            <h2 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--foreground)]">
              数据已导入
            </h2>
            <p className="mt-2 max-w-md text-base leading-7 text-[var(--text-secondary)]">
              原文件已归档，已写入{" "}
              {draft.source === "xiaohongshu-note-list"
                ? `${draft.contentItems.length} 条内容记录`
                : `${draft.totalRows} 行数据`}
              。字段格式已经统一，可以开始查看分析。
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <button
                onClick={onOpenDashboard}
                className="flex items-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--primary-hover)]"
              >
                <LayoutDashboard className="size-3.5" />
                查看
                {draft.source === "xiaohongshu-note-list"
                  ? "笔记分析"
                  : "数据概览"}
              </button>
              <button
                onClick={onReset}
                className="rounded-lg border border-[var(--border-strong)] px-4 py-2.5 text-sm text-[var(--muted-foreground)] hover:bg-[var(--background)]"
              >
                继续导入
              </button>
            </div>
          </div>
          <div className="grid border-t border-[var(--surface-inset)] bg-[var(--surface-subtle)] sm:grid-cols-3">
            {[
              [
                draft.dateRange
                  ? `${formatDate(draft.dateRange.start)} – ${formatDate(draft.dateRange.end)}`
                  : "未识别",
                "数据周期",
              ],
              [
                `${draft.sheets.reduce((sum, sheet) => sum + sheet.validRows, 0)} 行`,
                "有效记录",
              ],
              [
                new Date(draft.importedAt).toLocaleString("zh-CN", {
                  hour12: false,
                }),
                "导入时间",
              ],
            ].map(([value, label], index) => (
              <div
                key={label}
                className={`px-5 py-4 text-center ${index ? "border-t border-[var(--surface-inset)] sm:border-l sm:border-t-0" : ""}`}
              >
                <p className="text-sm font-medium text-[var(--text-body)]">{value}</p>
                <p className="mt-1 text-xs text-[var(--text-faint)]">{label}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}
