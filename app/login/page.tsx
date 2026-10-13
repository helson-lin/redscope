"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { AlertCircle, Eye, EyeOff } from "lucide-react";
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
      setError("请输入用户名和密码");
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
    <main className="relative min-h-[100svh] overflow-x-hidden bg-[var(--background)] px-5 sm:px-8">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[clamp(17rem,46vw,45rem)] overflow-hidden">
        <Image
          src="/login-landscape.png"
          alt=""
          fill
          preload
          sizes="100vw"
          className="object-cover object-bottom max-sm:opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[var(--background)] via-[var(--background)]/15 to-transparent" />
      </div>

      <motion.header
        className="absolute inset-x-0 top-8 z-10 flex items-center justify-center sm:top-12"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.4 }}
      >
        <span className="text-xl font-semibold tracking-[-0.03em] text-[var(--foreground)]">
          RedScope
        </span>
      </motion.header>

      <motion.section
        className="relative z-10 mx-auto flex min-h-[100svh] w-full max-w-[430px] items-start pt-[clamp(7.75rem,19vh,11.75rem)] pb-12"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_PANEL}
        aria-labelledby="login-title"
      >
        <div className="w-full rounded-[1.25rem] border border-[var(--border-faint)] bg-[var(--card)] p-7 shadow-[var(--surface-card-shadow-active)] sm:p-9">
          <h1
            id="login-title"
            className="text-[1.75rem] font-semibold leading-tight tracking-[-0.035em] text-[var(--foreground)]"
          >
            登录 RedScope
          </h1>
          <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
            欢迎回来，继续洞察内容增长
          </p>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-[var(--text-body)]">
                用户名
              </span>
              <input
                type="text"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="请输入用户名"
                className="h-[3.25rem] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--card)] px-4 text-sm text-[var(--text-body)] outline-none transition-[border-color,box-shadow] placeholder:text-[var(--text-faint)] focus:border-[var(--brand-accent)] focus:ring-4 focus:ring-[var(--brand-accent)]/10"
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-medium text-[var(--text-body)]">
                密码
              </span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="请输入密码"
                  className="h-[3.25rem] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--card)] px-4 pr-12 text-sm text-[var(--text-body)] outline-none transition-[border-color,box-shadow] placeholder:text-[var(--text-faint)] focus:border-[var(--brand-accent)] focus:ring-4 focus:ring-[var(--brand-accent)]/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  aria-pressed={showPassword}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"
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
                className="flex items-start gap-2 rounded-xl border border-[var(--status-critical-border)] bg-[var(--status-critical-tint)] px-3 py-2.5 text-sm leading-5 text-[var(--status-critical-text)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-[3.25rem] w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] text-sm font-medium text-[var(--primary-foreground)] shadow-sm transition-[background-color,transform,opacity] hover:bg-[var(--primary-hover)] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/30 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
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
      </motion.section>
    </main>
  );
}
