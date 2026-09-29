import type { AppSettings, Theme } from '@redscope/contracts'

// 整套主题预设。每个主题在 globals.css 里以 html[data-theme='…'] 覆盖全部语义令牌，
// 这里只负责：选项元数据 + 设置页卡片迷你预览用的几个代表色（预览色是写死的示意值，
// 不参与实际渲染逻辑）。
export type ThemePreset = {
  id: Theme
  label: string
  description: string
  preview: { bg: string; card: string; text: string; accent: string }
}

export const themePresets: ThemePreset[] = [
  {
    id: 'redscope',
    label: 'RedScope（默认）',
    description: '暖灰纸面 + 珊瑚红，产品原生风格',
    preview: { bg: '#f7f6f2', card: '#ffffff', text: '#282622', accent: '#e74b4b' },
  },
  {
    id: 'notion',
    label: 'Notion',
    description: '纯白纸面 + 近黑墨色，克制灰阶与链接蓝',
    preview: { bg: '#ffffff', card: '#ffffff', text: '#37352f', accent: '#2383e2' },
  },
  {
    id: 'codex',
    label: 'Codex',
    description: '冷调纸白 + 近黑，OpenAI 绿强调，工具感更强',
    preview: { bg: '#fcfcfa', card: '#ffffff', text: '#1a1a18', accent: '#0f9d76' },
  },
  {
    id: 'vscode',
    label: 'VSCode',
    description: 'Dark+ 暗色编辑器风格，灰阶 + 链接蓝',
    preview: { bg: '#1e1e1e', card: '#252526', text: '#e7e7e7', accent: '#3794ff' },
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude 米杏纸面 + 赤陶橙，温暖克制',
    preview: { bg: '#faf9f5', card: '#ffffff', text: '#1f1e1d', accent: '#d97757' },
  },
  {
    id: 'comet',
    label: 'Comet',
    description: '纸白 + 墨青 + 青碧强调，冷静信息感',
    preview: { bg: '#fcfcf9', card: '#ffffff', text: '#13343b', accent: '#20808d' },
  },
]

export const fontScaleOptions: Array<{ key: AppSettings['fontScale']; label: string }> = [
  { key: 'sm', label: '小' },
  { key: 'md', label: '标准' },
  { key: 'lg', label: '大' },
  { key: 'xl', label: '特大' },
]

// 全局按 html 根字号缩放（其余组件都用 Tailwind 的 rem 单位），这样字号调整对整个界面生效，
// 不需要挨个组件适配。
export const fontScalePercent: Record<AppSettings['fontScale'], string> = {
  sm: '87.5%',
  md: '100%',
  lg: '112.5%',
  xl: '125%',
}

export function applyThemeSettings(settings: Pick<AppSettings, 'theme' | 'fontScale'>) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  // 主题切换 = 在根元素上换 data-theme，CSS 侧由 globals.css 的 [data-theme] 块接管全部令牌
  root.dataset.theme = settings.theme
  root.style.setProperty('--app-font-size', fontScalePercent[settings.fontScale])
}
