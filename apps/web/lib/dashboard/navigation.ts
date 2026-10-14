import {
  BarChart3,
  FileText,
  History,
  Inbox,
  LayoutDashboard,
  Lightbulb,
  Send,
  Sparkles,
  UploadCloud,
  type LucideIcon,
} from "lucide-react";

export type NavGroup = {
  label: string;
  items: Array<{ label: string; href: string; icon: LucideIcon }>;
};

export const navigation: NavGroup[] = [
  {
    label: "工作台",
    items: [
      { label: "AI 助手", href: "/", icon: Sparkles },
      { label: "选题池", href: "/feeds", icon: Inbox },
      { label: "选题库", href: "/topics", icon: Lightbulb },
      { label: "内容工坊", href: "/studio", icon: Sparkles },
      { label: "发布追踪", href: "/published", icon: Send },
      { label: "数据概览", href: "/overview", icon: LayoutDashboard },
      { label: "趋势分析", href: "/trends", icon: BarChart3 },
      { label: "笔记分析", href: "/content", icon: FileText },
    ],
  },
  {
    label: "数据管理",
    items: [
      { label: "数据导入", href: "/import", icon: UploadCloud },
      { label: "导入记录", href: "/history", icon: History },
    ],
  },
];

// “设置”不在主导航分组里（侧边栏把它渲染在底部，和“帮助”放一起），单独补一条映射，
// 否则刷新 /settings 时顶部标题和侧边栏高亮会回退成默认的第一个菜单项。
const extraRoutes: Array<{ label: string; href: string }> = [
  { label: "设置", href: "/settings" },
];

// 每个菜单模块对应独立路由：侧边栏高亮态和顶部标题都从当前路径反查，而不是内存里的 state，
// 这样刷新页面会停留在当前路由，不会跳回默认页
export function labelForPathname(pathname: string): string {
  for (const group of navigation) {
    for (const item of group.items) {
      if (item.href === pathname) return item.label;
    }
  }
  for (const route of extraRoutes) {
    if (route.href === pathname) return route.label;
  }
  return navigation[0].items[0].label;
}

export function hrefForLabel(label: string): string {
  for (const group of navigation) {
    for (const item of group.items) {
      if (item.label === label) return item.href;
    }
  }
  return "/";
}
