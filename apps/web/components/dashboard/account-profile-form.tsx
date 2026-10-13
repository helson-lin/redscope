"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { UserRound, X } from "lucide-react";
import {
  accountGoalLabels,
  accountGoalSchema,
  type AccountGoal,
  type AccountProfile,
} from "@redscope/contracts";
import { useDashboard } from "@/lib/dashboard/dashboard-context";
import { fetchAccountProfile, updateAccountProfile } from "@/lib/import-api";

const maxPillars = 6;
const inputClass =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15";

type TextField = "positioning" | "audience" | "stage" | "persona" | "avoid" | "benchmarkAccounts";

const textFields: Array<{ key: TextField; label: string; placeholder: string; max: number; multiline?: boolean; wide?: boolean }> = [
  { key: "positioning", label: "定位 / 赛道", placeholder: "例：AI 效率工具测评，偏实操", max: 200, wide: true },
  { key: "audience", label: "目标人群", placeholder: "例：一线城市 22-30 岁职场新人", max: 200 },
  { key: "stage", label: "账号阶段", placeholder: "例：起号期，粉丝约 2k", max: 100 },
  { key: "persona", label: "人设与语气", placeholder: "例：踩坑过来人，口语化、不说教", max: 200, wide: true },
  { key: "avoid", label: "禁区", placeholder: "例：不接医美广告，不做标题党", max: 300, multiline: true },
  { key: "benchmarkAccounts", label: "对标账号", placeholder: "例：@某某效率、@某某工具箱", max: 300, multiline: true },
];

/**
 * 设置页里的「账号画像」表单：读取、编辑并保存账号画像，供 AI 诊断与对话助手使用。
 * 加载失败时显示错误文本；保存结果通过 dashboard toast 反馈。
 */
export function AccountProfileForm() {
  const { showToast } = useDashboard();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pillarDraft, setPillarDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAccountProfile()
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((cause) => {
        if (!cancelled)
          setLoadError(cause instanceof Error ? cause.message : "加载账号画像失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!profile) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
        <p className="text-sm text-[var(--muted-foreground)]">
          {loadError || "正在加载账号画像…"}
        </p>
      </section>
    );
  }

  function addPillar() {
    if (!profile) return;
    const value = pillarDraft.trim().slice(0, 12);
    if (!value || profile.contentPillars.includes(value) || profile.contentPillars.length >= maxPillars) {
      setPillarDraft("");
      return;
    }
    setProfile({ ...profile, contentPillars: [...profile.contentPillars, value] });
    setPillarDraft("");
  }

  function onPillarKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === "," || event.key === "，") {
      event.preventDefault();
      addPillar();
    }
  }

  async function save() {
    if (!profile) return;
    setSaving(true);
    try {
      const { updatedAt: _updatedAt, ...update } = profile;
      // 点保存时输入框里还没回车的支柱也一并提交（onBlur 的 setState 此时尚未生效）
      const draft = pillarDraft.trim().slice(0, 12);
      if (draft && !update.contentPillars.includes(draft) && update.contentPillars.length < maxPillars)
        update.contentPillars = [...update.contentPillars, draft];
      setProfile(await updateAccountProfile(update));
      setPillarDraft("");
      showToast({ title: "账号画像已保存", description: "之后的 AI 诊断和对话会使用新画像。", status: "success" });
    } catch (cause) {
      showToast({
        title: "保存失败",
        description: cause instanceof Error ? cause.message : "请稍后重试",
        status: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
      <div className="mb-1 flex items-center gap-2 text-[var(--foreground)]">
        <UserRound className="size-4" />
        <h2 className="text-base font-medium">账号画像</h2>
      </div>
      <p className="mb-4 text-xs text-[var(--muted-foreground)]">
        AI 诊断和对话助手会参考这里的定位、人群和目标来判断笔记表现、给出选题建议。内容支柱同时作为 AI 打标签的固定标签。
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {textFields.slice(0, 3).map((field) => (
          <ProfileTextField key={field.key} field={field} value={profile[field.key]} onChange={(value) => setProfile({ ...profile, [field.key]: value })} />
        ))}

        <label className="block">
          <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">当前首要目标</span>
          <select
            value={profile.goal ?? ""}
            onChange={(event) =>
              setProfile({ ...profile, goal: event.target.value ? (event.target.value as AccountGoal) : null })
            }
            className={`${inputClass} h-9`}
          >
            <option value="">未设置</option>
            {accountGoalSchema.options.map((goal) => (
              <option key={goal} value={goal}>
                {accountGoalLabels[goal]}
              </option>
            ))}
          </select>
        </label>

        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
            内容支柱（最多 {maxPillars} 个，每个不超过 12 字，回车添加）
          </span>
          <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2 py-1.5 focus-within:border-[var(--brand-accent)]/50 focus-within:ring-2 focus-within:ring-[var(--brand-accent)]/15">
            {profile.contentPillars.map((pillar) => (
              <span
                key={pillar}
                className="flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs text-[var(--text-body)]"
              >
                {pillar}
                <button
                  type="button"
                  aria-label={`移除内容支柱 ${pillar}`}
                  onClick={() =>
                    setProfile({ ...profile, contentPillars: profile.contentPillars.filter((item) => item !== pillar) })
                  }
                  className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {profile.contentPillars.length < maxPillars && (
              <input
                value={pillarDraft}
                maxLength={12}
                onChange={(event) => setPillarDraft(event.target.value)}
                onKeyDown={onPillarKeyDown}
                onBlur={addPillar}
                placeholder={profile.contentPillars.length ? "" : "例：工具测评、效率教程"}
                className="h-6 min-w-[8rem] flex-1 bg-transparent px-1 text-sm text-[var(--foreground)] outline-none"
              />
            )}
          </div>
        </div>

        {textFields.slice(3).map((field) => (
          <ProfileTextField key={field.key} field={field} value={profile[field.key]} onChange={(value) => setProfile({ ...profile, [field.key]: value })} />
        ))}
      </div>

      <div className="mt-5 flex items-center gap-3 border-t border-[var(--border)] pt-4">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "保存中…" : "保存账号画像"}
        </button>
        {profile.updatedAt && (
          <span className="text-xs text-[var(--muted-foreground)]">
            上次保存：{new Date(profile.updatedAt).toLocaleString("zh-CN")}
          </span>
        )}
      </div>
    </section>
  );
}

function ProfileTextField({
  field,
  value,
  onChange,
}: {
  field: (typeof textFields)[number];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={`block ${field.wide || field.multiline ? "sm:col-span-2" : ""}`}>
      <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">{field.label}</span>
      {field.multiline ? (
        <textarea
          value={value}
          maxLength={field.max}
          rows={2}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.placeholder}
          className={`${inputClass} resize-y py-2`}
        />
      ) : (
        <input
          value={value}
          maxLength={field.max}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.placeholder}
          className={`${inputClass} h-9`}
        />
      )}
    </label>
  );
}
