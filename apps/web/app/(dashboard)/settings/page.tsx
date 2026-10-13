"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Bell, Check, Palette, Send, Type } from "lucide-react";
import type { AppSettings } from "@redscope/contracts";
import { Loader } from "@/components/motion/loader";
import { AccountProfileForm } from "@/components/dashboard/account-profile-form";
import { SegmentedControl } from "@/components/dashboard/trend-parts";
import { useDashboard } from "@/lib/dashboard/dashboard-context";
import { fetchSettings, testWebhook, updateSettings } from "@/lib/import-api";
import {
  applyThemeSettings,
  fontScaleOptions,
  themePresets,
} from "@/lib/dashboard/theme-settings";

export default function SettingsPage() {
  const { showToast } = useDashboard();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSettings()
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
      })
      .catch((cause) => {
        if (!cancelled)
          setLoadError(cause instanceof Error ? cause.message : "加载设置失败");
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 外观（主题 / 字号）改动立即预览 + 静默保存，不需要单独的保存按钮
  async function persistAppearance(
    patch: Partial<Pick<AppSettings, "theme" | "fontScale">>,
  ) {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    applyThemeSettings(next);
    try {
      await updateSettings(patch);
    } catch (cause) {
      showToast({
        title: "外观设置未能保存",
        description:
          cause instanceof Error ? cause.message : "请检查网络后重试",
        status: "error",
      });
    }
  }

  // 开关点击立即生效（乐观更新，失败回滚），URL / 阈值仍走「保存」按钮
  async function toggleWebhook() {
    if (!settings) return;
    const previous = settings;
    const enabled = !previous.webhookEnabled;
    setSettings({ ...previous, webhookEnabled: enabled });
    try {
      await updateSettings({ webhookEnabled: enabled });
    } catch (cause) {
      setSettings(previous);
      showToast({
        title: "Webhook 开关保存失败",
        description: cause instanceof Error ? cause.message : "请稍后重试",
        status: "error",
      });
    }
  }

  async function saveWebhook() {
    if (!settings) return;
    setSavingWebhook(true);
    try {
      const updated = await updateSettings({
        webhookEnabled: settings.webhookEnabled,
        webhookType: settings.webhookType,
        webhookUrl: settings.webhookUrl?.trim() || null,
        fluctuationThresholdPercent: settings.fluctuationThresholdPercent,
      });
      setSettings(updated);
      showToast({ title: "Webhook 设置已保存", status: "success" });
    } catch (cause) {
      showToast({
        title: "保存失败",
        description: cause instanceof Error ? cause.message : "请稍后重试",
        status: "error",
      });
    } finally {
      setSavingWebhook(false);
    }
  }

  async function sendTest() {
    if (!settings?.webhookUrl) return;
    setTesting(true);
    try {
      await testWebhook(settings.webhookUrl);
      showToast({
        title: "测试通知已发送",
        description: "请检查 Bark 是否收到推送。",
        status: "success",
      });
    } catch (cause) {
      showToast({
        title: "测试通知发送失败",
        description:
          cause instanceof Error
            ? cause.message
            : "请检查 Webhook 地址是否正确",
        status: "error",
      });
    } finally {
      setTesting(false);
    }
  }

  if (!loaded) {
    return (
      <div className="flex min-h-[390px] items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)]">
        <div className="text-center">
          <Loader
            variant="spinner"
            size={22}
            label="正在加载设置"
            className="mx-auto text-[var(--brand-accent)]"
          />
          <p className="mt-3 text-sm text-[var(--muted-foreground)]">正在加载设置…</p>
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <p className="rounded-2xl border border-[var(--status-critical-border)] bg-[var(--status-critical-tint)] px-4 py-3 text-sm text-[var(--status-critical-text)]">
        {loadError || "加载设置失败，请刷新重试。"}
      </p>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto w-full max-w-4xl space-y-6"
    >
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">设置</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          维护账号画像，调整界面外观，配置数据波动的 Webhook 通知。
        </p>
      </div>

      <div className="space-y-6">
        <AccountProfileForm />

        <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="mb-4 flex items-center gap-2 text-[var(--foreground)]">
            <Palette className="size-4" />
            <h2 className="text-base font-medium">外观</h2>
          </div>

        <div className="mb-5">
          <p className="mb-2 text-xs font-medium text-[var(--muted-foreground)]">主题</p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {themePresets.map((preset) => {
              const selected = settings.theme === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => void persistAppearance({ theme: preset.id })}
                  className={`group rounded-xl border p-3 text-left transition-[border-color,box-shadow] ${
                    selected
                      ? "border-[var(--brand-accent)] shadow-[var(--surface-card-shadow-active)]"
                      : "border-[var(--border)] hover:border-[var(--border-strong)] hover:shadow-[var(--surface-card-shadow-hover)]"
                  }`}
                >
                  {/* 迷你预览：背景 / 文字 / 强调色，示意各主题的整体观感 */}
                  <span
                    className="mb-2.5 flex h-14 flex-col justify-end gap-1 rounded-lg border p-2"
                    style={{
                      backgroundColor: preset.preview.bg,
                      borderColor: preset.id === 'vscode' ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.06)',
                    }}
                  >
                    <span
                      className="block h-1.5 w-3/4 rounded-full"
                      style={{ backgroundColor: preset.preview.text, opacity: 0.85 }}
                    />
                    <span
                      className="block h-1.5 w-1/2 rounded-full"
                      style={{ backgroundColor: preset.preview.text, opacity: 0.35 }}
                    />
                    <span
                      className="block h-2 w-6 rounded-full"
                      style={{ backgroundColor: preset.preview.accent }}
                    />
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--foreground)]">
                    {preset.label}
                    {selected && <Check className="size-3.5 text-[var(--brand-accent)]" />}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-[var(--muted-foreground)]">
                    {preset.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
            <Type className="size-3.5" />
            字号
          </p>
          <SegmentedControl
            label="字号"
            options={fontScaleOptions.map((option) => ({
              key: option.key,
              label: option.label,
            }))}
            value={settings.fontScale}
            onChange={(value) => void persistAppearance({ fontScale: value })}
            layoutId="settings-font-scale"
          />
        </div>
      </section>

        <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="mb-1 flex items-center gap-2 text-[var(--foreground)]">
            <Bell className="size-4" />
            <h2 className="text-base font-medium">数据波动通知</h2>
          </div>
        <p className="mb-4 text-xs text-[var(--muted-foreground)]">
          某条笔记的观看、点赞、评论、收藏、转发或涨粉数比上一次导入变化超过设定幅度时，通过
          Bark 推送提醒。
        </p>

        <label className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5">
          <span className="min-w-0 truncate text-sm text-[var(--text-body)]">
            启用 Webhook 通知
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={settings.webhookEnabled}
            onClick={() => void toggleWebhook()}
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${settings.webhookEnabled ? "bg-[var(--brand-accent)]" : "bg-[var(--border-strong)]"}`}
          >
            {/* 滑块必须显式写 left-0.5：绝对定位缺 left 会回退到静态位置，
                而 button 的内部布局会把内容居中，滑块初始就被推到右侧并越出轨道 */}
            <span
              className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-[var(--card)] shadow transition-transform ${settings.webhookEnabled ? "translate-x-4" : "translate-x-0"}`}
            />
          </button>
        </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
                Bark 推送地址
              </span>
              <input
                value={settings.webhookUrl ?? ""}
                onChange={(event) =>
                  setSettings({ ...settings, webhookUrl: event.target.value })
                }
                placeholder="https://api.day.app/你的KEY"
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
                Webhook 类型
              </span>
              <select
                value={settings.webhookType}
                disabled
                className="h-9 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--muted-foreground)] outline-none"
              >
                <option value="bark">Bark</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
                波动阈值（%）
              </span>
              <input
                type="number"
                min={5}
                max={1000}
                step={5}
                value={settings.fluctuationThresholdPercent}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    fluctuationThresholdPercent:
                      Number(event.target.value) || 0,
                  })
                }
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm tabular-nums text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15"
              />
            </label>
          </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={() => void saveWebhook()}
            disabled={savingWebhook}
            className="rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {savingWebhook ? "保存中…" : "保存 Webhook 设置"}
          </button>
          <button
            type="button"
            onClick={() => void sendTest()}
            disabled={testing || !settings.webhookUrl}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send className="size-3.5" />
            {testing ? "发送中…" : "发送测试通知"}
          </button>
        </div>
        </section>
      </div>
    </motion.div>
  );
}
