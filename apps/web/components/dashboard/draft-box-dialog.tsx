"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Trash2, X } from "lucide-react";
import { studioSourceKindLabels, type StudioDraftSummary } from "@redscope/contracts";
import { MorphingModal } from "../motion/morphing-modal";
import { deleteStoredDraft, fetchDraftSummaries } from "../../lib/import-api";
import { draftStatusLabel } from "../../lib/drafts";

function time(value: string) {
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * 草稿箱弹窗：打开时读取草稿列表，可以打开草稿继续编辑或删除草稿。Esc 或遮罩关闭。
 * @param props.open 是否打开。
 * @param props.currentId 编辑器中当前草稿的 id，用于标记「当前」。
 * @param props.onClose 关闭回调。
 * @param props.onOpen 选择打开某篇草稿时调用（弹窗随后关闭）。
 * @param props.onDeleted 删除成功后调用，参数为被删除草稿的 id。
 * @remarks 没有保存内容的早期记录只能查看，不能打开；已发布的草稿不能删除（服务端会拒绝并给出原因）。
 */
export function DraftBoxDialog({
  open,
  currentId,
  onClose,
  onOpen,
  onDeleted,
}: {
  open: boolean;
  currentId: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const [drafts, setDrafts] = useState<StudioDraftSummary[] | null>(null);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDrafts(null);
    setError("");
    fetchDraftSummaries()
      .then((list) => { if (!cancelled) setDrafts(list); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "读取草稿箱失败"); });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => { cancelled = true; window.removeEventListener("keydown", onKey); };
  }, [open]);

  async function remove(draft: StudioDraftSummary) {
    if (!window.confirm(`删除草稿「${draft.title}」？此操作无法撤销。`)) return;
    setDeleting(draft.id);
    setError("");
    try {
      await deleteStoredDraft(draft.id);
      setDrafts((current) => current?.filter((item) => item.id !== draft.id) ?? null);
      onDeleted(draft.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <MorphingModal viewId={open ? "draft-box" : null} onClose={onClose} placement="center" className="max-h-[calc(100vh-48px)] max-w-[640px] bg-[var(--card)]">
      <div role="dialog" aria-modal="true" aria-labelledby="draft-box-title" className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 id="draft-box-title" className="text-lg font-semibold tracking-[-0.01em]">草稿箱</h2>
          <button type="button" onClick={onClose} aria-label="关闭草稿箱" className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)]">
            <X className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {error && <p role="alert" className="mb-3 text-xs text-[var(--status-critical-text)]">{error}</p>}
          {!drafts ? (
            !error && <p className="text-sm text-[var(--muted-foreground)]">正在读取草稿箱…</p>
          ) : drafts.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">草稿箱还是空的。在内容工坊生成的草稿会自动保存到这里。</p>
          ) : (
            <ul className="space-y-2">
              {drafts.map((draft) => (
                <li key={draft.id} className="flex items-center gap-3 rounded-lg border border-[var(--border)] px-3 py-2.5">
                  <FileText className="size-4 shrink-0 text-[var(--text-faint)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {draft.title}
                      {draft.id === currentId && <span className="ml-2 rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-xs font-normal text-[var(--text-secondary)]">当前</span>}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-faint)]">
                      {draftStatusLabel(draft)} · {studioSourceKindLabels[draft.sourceKind]} · {time(draft.updatedAt)} 更新
                      {!draft.hasContent && " · 早期记录，没有保存草稿内容"}
                    </p>
                  </div>
                  {draft.hasContent && draft.id !== currentId && (
                    <button type="button" onClick={() => { onOpen(draft.id); onClose(); }} className="shrink-0 rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">
                      打开
                    </button>
                  )}
                  {draft.status !== "linked" && (
                    <button type="button" onClick={() => void remove(draft)} disabled={deleting !== null} aria-label={`删除草稿「${draft.title}」`} className="shrink-0 rounded-lg p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--status-critical-text)] disabled:opacity-50">
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </MorphingModal>
  );
}
