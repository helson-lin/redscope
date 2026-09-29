"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { AlertCircle, Eye, EyeOff, Lock, User } from "lucide-react";
import { Loader } from "@/components/motion/loader";
import { useAuth } from "@/lib/auth";
import { SPRING_PANEL } from "@/lib/ease";

export default function LoginPage() {
  const router = useRouter();
  const { status, login } = useAuth();
  const reduce = useReducedMotion();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // 已登录用户访问登录页时直接回工作台
  useEffect(() => {
    if (status === "authenticated") router.replace("/");
  }, [status, router]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (!username.trim() || !password) {
      setError("请输入账号和密码");
      return;
    }
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "登录失败，请稍后重试");
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--background)] px-4">
      {/* 背景装饰：品牌红与暖灰的柔和光晕 */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-[-18%] size-[560px] -translate-x-1/2 rounded-full bg-[var(--brand-accent)]/[0.07] blur-3xl" />
        <div className="absolute bottom-[-28%] right-[-8%] size-[460px] rounded-full bg-[var(--primary)]/[0.05] blur-3xl" />
      </div>

      <motion.div
        className="relative w-full max-w-sm"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_PANEL}
      >
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] p-8 shadow-[var(--surface-card-shadow)]">
          {/* 品牌 */}
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="RedScope logo"
              className="size-11 shrink-0 object-contain"
            />
            <div>
              <p className="text-lg font-semibold tracking-[-0.02em] text-[var(--foreground)]">
                RedScope
              </p>
            </div>
          </div>

          {/* 标题 */}
          <h1 className="mt-8 text-2xl font-semibold tracking-[-0.02em] text-[var(--foreground)]">
            登录工作台
          </h1>
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
            登录后查看数据概览、趋势与笔记分析。
          </p>

          {/* 表单 */}
          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            <label className="block">
              <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
                账号
              </span>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-faint)]" />
                <input
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="请输入账号"
                  className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--card)] pl-9 pr-3 text-sm text-[var(--text-body)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--brand-accent)]/15"
                />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">
                密码
              </span>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-faint)]" />
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="请输入密码"
                  className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--card)] pl-9 pr-10 text-sm text-[var(--text-body)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--brand-accent)]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-secondary)]"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </label>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-[var(--status-critical-tint)] px-3 py-2.5 text-sm leading-5 text-[var(--status-critical-text)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary)] text-sm font-medium text-white transition hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {submitting ? (
                <Loader
                  variant="spinner"
                  size={16}
                  label="正在登录"
                  className="text-white"
                />
              ) : (
                "登录"
              )}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--text-faint)]">
          RedScope · 小红书数据导入与分析工作台
        </p>
      </motion.div>
    </div>
  );
}
