"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, ChevronDown, LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";

function initialsOf(name?: string | null) {
  if (!name) return "RS";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function Topbar({ active }: { active: string }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    void logout();
  };

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-4 sm:px-6">
      <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
        <span>RedScope</span>
        <span>/</span>
        <span className="font-medium text-[var(--foreground)]">{active}</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          aria-label="通知"
          className="rounded-lg p-1.5 text-[var(--text-faint)] hover:bg-[var(--card)]"
        >
          <Bell className="size-4" />
        </button>
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="ml-1 flex items-center gap-1.5 rounded-full p-0.5 pr-1 transition hover:bg-[var(--card)]"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-[var(--primary)] text-xs font-semibold text-white">
              {initialsOf(user?.name)}
            </span>
            <ChevronDown
              className={`size-3.5 text-[var(--text-faint)] transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>

          {open && (
            <div
              role="menu"
              className="absolute right-0 top-full z-50 mt-2 w-56 origin-top-right overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-[0_4px_16px_rgba(0, 0, 0,.08),0_12px_32px_rgba(0, 0, 0,.08)]"
            >
              <div className="flex items-center gap-2.5 px-2.5 py-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-xs font-semibold text-white">
                  {initialsOf(user?.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--foreground)]">
                    {user?.name}
                  </p>
                  <p className="truncate text-xs text-[var(--text-faint)]">
                    @{user?.username}
                  </p>
                </div>
              </div>
              <div className="mx-2 h-px bg-[var(--surface-inset)]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleLogout}
                className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-[var(--status-critical-text)] transition hover:bg-[var(--status-critical-tint)]"
              >
                <LogOut className="size-4" />
                退出登录
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
