'use client'

import { useEffect } from 'react'
import { fetchSettings } from '@/lib/import-api'
import { applyThemeSettings } from '@/lib/dashboard/theme-settings'

// 挂在根布局里，任何页面（包括未登录时的 /login）加载后都尝试把用户保存的主题色 / 字号应用到
// document 根元素上。未登录时接口会 401，直接吞掉即可——界面回退到 globals.css 里的默认值。
export function ThemeSettingsApplier() {
  useEffect(() => {
    let cancelled = false
    fetchSettings()
      .then((settings) => { if (!cancelled) applyThemeSettings(settings) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [])
  return null
}
