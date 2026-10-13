import Link from "next/link";
import { ChevronLeft, CircleHelp, Menu, Search, Settings2 } from "lucide-react";
import { navigation } from "@/lib/dashboard/navigation";

/**
 * 渲染导航侧栏，展开时展示完整品牌，收起时展示独立图标。
 * @param props 当前导航、折叠状态、导入状态及折叠和搜索回调。
 * @returns 侧栏 React 元素。
 * @remarks 点击折叠或搜索按钮时调用对应回调；渲染本身无副作用。
 */
export function Sidebar({
  active,
  collapsed,
  onCollapsedChange,
  importPending,
  onOpenCommand,
}: {
  active: string;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  importPending: boolean;
  onOpenCommand: () => void;
}) {
  return (
    <aside
      className={`hidden h-full shrink-0 flex-col px-2 py-3 transition-[width] duration-200 md:flex ${collapsed ? "w-14" : "w-60"}`}
    >
      <div
        className={`mb-7 flex h-8 items-center ${collapsed ? "justify-center" : "justify-between"}`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <img
            src={collapsed ? "/brand/redscope-icon.png" : "/brand/redscope-logo.png"}
            alt="RedScope"
            width={collapsed ? 32 : 180}
            height={collapsed ? 32 : 60}
            className={collapsed ? "size-8 shrink-0 object-contain" : "h-10 w-[180px] shrink-0 object-contain"}
          />
        </div>
        {!collapsed && (
          <button
            onClick={() => onCollapsedChange(true)}
            aria-label="收起侧边栏"
            className="rounded-md p-1.5 text-[var(--text-faint)] hover:bg-[var(--card)]/60"
          >
            <ChevronLeft className="size-4" />
          </button>
        )}
      </div>
      {collapsed && (
        <button
          onClick={() => onCollapsedChange(false)}
          aria-label="展开侧边栏"
          className="mb-5 self-center rounded-md p-1.5 text-[var(--text-faint)] hover:bg-[var(--card)]/60"
        >
          <Menu className="size-4" />
        </button>
      )}
      {!collapsed && (
        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="打开全局搜索"
          className="mb-6 flex h-9 items-center gap-2 rounded-lg bg-[var(--border)] px-2.5 text-sm text-[var(--text-secondary)]"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">搜索数据</span>
          <kbd className="rounded border border-[var(--border-faint)] bg-[var(--card)]/50 px-1 text-xs">
            ⌘K
          </kbd>
        </button>
      )}
      <nav className="space-y-6">
        {navigation.map((group) => (
          <div key={group.label}>
            <p
              className={`mb-1.5 px-2.5 text-xs font-medium tracking-[0.06em] text-[var(--muted-foreground)] ${collapsed ? "sr-only" : ""}`}
            >
              {group.label}
            </p>
            <div className="space-y-1">
              {group.items.map(({ label, href, icon: Icon }) => (
                <Link
                  key={label}
                  href={href}
                  title={collapsed ? label : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${active === label ? "bg-[var(--card)] font-medium text-[var(--foreground)] shadow-[0_1px_2px_rgba(0,0,0,.035)]" : "text-[var(--text-secondary)] hover:bg-[var(--card)]/55"} ${collapsed ? "justify-center" : ""}`}
                >
                  <Icon className="size-4 shrink-0" />
                  {!collapsed && <span>{label}</span>}
                  {!collapsed && label === "数据导入" && importPending && (
                    <i className="ml-auto size-1.5 rounded-full bg-[var(--brand-accent)]" />
                  )}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="mt-auto space-y-1">
        <Link
          href="/settings"
          title={collapsed ? "设置" : undefined}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${active === "设置" ? "bg-[var(--card)] font-medium text-[var(--foreground)] shadow-[0_1px_2px_rgba(0,0,0,.035)]" : "text-[var(--text-secondary)] hover:bg-[var(--card)]/55"} ${collapsed ? "justify-center" : ""}`}
        >
          <Settings2 className="size-4" />
          {!collapsed && <span>设置</span>}
        </Link>
        <button
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--card)]/55 ${collapsed ? "justify-center" : ""}`}
        >
          <CircleHelp className="size-4" />
          {!collapsed && <span>帮助</span>}
        </button>
      </div>
    </aside>
  );
}
