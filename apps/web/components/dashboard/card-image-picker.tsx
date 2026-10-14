"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import type { StudioCardImage } from "@redscope/contracts";
import { uploadStudioAsset } from "../../lib/import-api";
import { cardImageUrl } from "../../lib/studio-cards";

/** 上传前在浏览器里先做的大小检查，与服务端上限一致。 */
export const maxCardImageBytes = 5 * 1024 * 1024

/**
 * 卡片或封面的配图选择：已选时显示缩略图和移除按钮；未选时列出素材自带的图片（点击即选）和「上传截图」按钮。
 * @param props.label 用于无障碍名称，例如「卡片 2」。
 * @param props.value 当前配图，可为 null。
 * @param props.candidates 素材自带的远程图片地址（X 原图、GitHub README 截图）。
 * @param props.disabled 是否禁用。
 * @param props.onChange 选择、上传成功或移除时调用。
 * @remarks 上传调用 uploadStudioAsset，失败时在组件内显示错误；超过 5 MB 的文件在上传前就会被拒绝。
 */
export function CardImagePicker({
  label,
  value,
  candidates,
  disabled = false,
  onChange,
}: {
  label: string;
  value: StudioCardImage | null;
  candidates: string[];
  disabled?: boolean;
  onChange: (image: StudioCardImage | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > maxCardImageBytes) { setError("截图超过 5 MB"); return; }
    setUploading(true);
    try {
      onChange({ kind: "asset", id: await uploadStudioAsset(file) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "截图上传失败");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  if (value) {
    return (
      <div className="flex items-center gap-2">
        <img src={cardImageUrl(value)} alt={`${label}的配图`} className="h-14 w-14 rounded-md border border-[var(--border)] object-cover" />
        <button type="button" disabled={disabled} onClick={() => onChange(null)} aria-label={`移除${label}的配图`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] disabled:opacity-50">
          <X className="size-3" />移除配图
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {candidates.map((url, index) => (
          <button key={url} type="button" disabled={disabled || uploading} onClick={() => onChange({ kind: "remote", url })} aria-label={`为${label}选择素材图片 ${index + 1}`} className="overflow-hidden rounded-md border border-[var(--border)] hover:border-[var(--brand-accent)] disabled:opacity-50">
            <img src={cardImageUrl({ kind: "remote", url })} alt="" loading="lazy" className="h-12 w-12 object-cover" />
          </button>
        ))}
        <button type="button" disabled={disabled || uploading} onClick={() => input.current?.click()} className="inline-flex h-12 items-center gap-1.5 rounded-md border border-dashed border-[var(--border-strong)] px-3 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50">
          {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
          {uploading ? "上传中…" : "上传截图"}
        </button>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden aria-label={`为${label}上传截图`} onChange={(event) => void upload(event.target.files?.[0])} />
      </div>
      {error && <p role="alert" className="text-xs text-[var(--status-critical-text)]">{error}</p>}
    </div>
  );
}
