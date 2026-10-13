import { Sparkles } from "lucide-react";
import { NotFoundGlitch } from "@/components/motion/not-found/glitch";

export default function NotFound() {
  return (
    <main className="light min-h-screen bg-[var(--surface-inset)] p-3 text-[var(--foreground)]">
      <section className="relative min-h-[calc(100vh-1.5rem)] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--background)] shadow-[0_1px_2px_rgba(0,0,0,.035)]">
        <div className="absolute left-5 top-5 z-10 flex items-center gap-2.5 sm:left-7 sm:top-6">
          <span className="flex size-8 items-center justify-center rounded-lg bg-[var(--brand-accent)] text-white shadow-sm">
            <Sparkles className="size-4" />
          </span>
          <div>
            <p className="text-[13px] font-semibold tracking-[-0.02em]">
              RedScope
            </p>
          </div>
        </div>

        <NotFoundGlitch
          className="min-h-[calc(100vh-1.5rem)] px-6"
          title="页面走丢了"
          description="这个地址不存在，或对应页面已经被移动。"
          homeHref="/"
          homeLabel="返回工作台"
          browseHref={null}
        />
      </section>
    </main>
  );
}
