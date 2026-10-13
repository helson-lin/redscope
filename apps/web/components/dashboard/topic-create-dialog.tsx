"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import type { Topic } from "@redscope/contracts";
import { BottomSheet } from "@/components/motion/bottom-sheet";
import { MorphingModal } from "@/components/motion/morphing-modal";
import { createTopic } from "@/lib/import-api";

const inputClass =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15";

const emptyDraft = { title: "", pillar: "", angle: "", rationale: "" };

/**
 * 新建选题的弹窗：桌面端居中弹窗、移动端底部抽屉。每次打开都清空表单并聚焦标题，Esc 或点击遮罩关闭。
 * @param props.open 是否打开。
 * @param props.pillars 账号画像的内容支柱，作为可选归类；为空时提示去设置页填写。
 * @param props.onClose 关闭回调（取消、Esc、遮罩、新建成功后都会调用）。
 * @param props.onCreated 新建或命中同名选题后的回调，created 为 false 表示选题库已有同名选题。
 * @remarks 提交时调用 createTopic；失败时在弹窗内显示错误并保留已填内容。
 */
export function TopicCreateDialog({
  open,
  pillars,
  onClose,
  onCreated,
}: {
  open: boolean;
  pillars: string[];
  onClose: () => void;
  onCreated: (topic: Topic, created: boolean) => void;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  // 父组件重新渲染会换掉 onClose；放进 ref，避免表单在输入过程中被重置
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraft(emptyDraft);
    setError("");
    const timer = setTimeout(() => titleRef.current?.focus(), 50);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(timer); window.removeEventListener("keydown", onKey); };
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const { topic, created } = await createTopic({
        title: draft.title,
        angle: draft.angle,
        rationale: draft.rationale,
        pillar: draft.pillar || null,
      });
      onCreated(topic, created);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加入选题失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  const form = (
    <form onSubmit={submit} className="space-y-4 p-5">
      <label className="block space-y-1.5 text-sm">
        <span className="text-xs text-[var(--muted-foreground)]">选题标题</span>
        <input
          ref={titleRef}
          value={draft.title}
          maxLength={100}
          required
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          placeholder="例：实测 3 款 AI 选题工具"
          className={`${inputClass} h-9`}
        />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-xs text-[var(--muted-foreground)]">内容支柱</span>
        <select value={draft.pillar} onChange={(event) => setDraft({ ...draft, pillar: event.target.value })} className={`${inputClass} h-9`}>
          <option value="">未归类</option>
          {pillars.map((pillar) => <option key={pillar} value={pillar}>{pillar}</option>)}
        </select>
        {!pillars.length && <span className="block text-xs text-[var(--text-faint)]">在设置页填写账号画像的内容支柱后，可以按支柱归类选题。</span>}
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-xs text-[var(--muted-foreground)]">切入角度 <span className="text-[var(--text-faint)]">选填</span></span>
        <textarea value={draft.angle} maxLength={1000} rows={2} onChange={(event) => setDraft({ ...draft, angle: event.target.value })} placeholder="例：同一需求横向对比，给出什么情况用哪个" className={`${inputClass} resize-y py-2`} />
      </label>
      <label className="block space-y-1.5 text-sm">
        <span className="text-xs text-[var(--muted-foreground)]">为什么值得做 <span className="text-[var(--text-faint)]">选填</span></span>
        <textarea value={draft.rationale} maxLength={2000} rows={2} onChange={(event) => setDraft({ ...draft, rationale: event.target.value })} placeholder="例：同类对比笔记收藏高，但缺少明确结论" className={`${inputClass} resize-y py-2`} />
      </label>
      {error && <p role="alert" className="text-xs text-[var(--status-critical-text)]">{error}</p>}
      <div className="flex items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--muted-foreground)]">与已有选题同名时不会重复加入。</p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">取消</button>
          <button type="submit" disabled={saving || !draft.title.trim()} className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60">
            <Plus className="size-3.5" />
            {saving ? "加入中…" : "加入选题库"}
          </button>
        </div>
      </div>
    </form>
  );

  if (isMobile) {
    return (
      <BottomSheet open={open} onOpenChange={(next) => { if (!next) onClose(); }} snapPoints={[0.8, 0.96]} defaultSnap={0} title="添加选题" className="bg-[var(--card)]">
        <div className="min-h-0 overflow-y-auto">{form}</div>
      </BottomSheet>
    );
  }

  return (
    <MorphingModal viewId={open ? "topic-create" : null} onClose={onClose} placement="center" className="max-h-[calc(100vh-48px)] max-w-[520px] bg-[var(--card)]">
      <div role="dialog" aria-modal="true" aria-labelledby="topic-create-title" className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 id="topic-create-title" className="text-lg font-semibold tracking-[-0.01em] text-[var(--foreground)]">添加选题</h2>
          <button type="button" onClick={onClose} aria-label="关闭添加选题弹窗" className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)]">
            <X className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{form}</div>
      </div>
    </MorphingModal>
  );
}
