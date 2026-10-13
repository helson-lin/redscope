import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

globalThis.__profileFormDashboard = () => ({ showToast() {} })
globalThis.__profileFormApi = { fetchAccountProfile: () => new Promise(() => {}), updateAccountProfile: async () => ({}) }
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/dashboard/dashboard-context') return { url: 'data:text/javascript,export const useDashboard=globalThis.__profileFormDashboard', shortCircuit: true }
  if (specifier === '@/lib/import-api') return { url: 'data:text/javascript,export const fetchAccountProfile=(...a)=>globalThis.__profileFormApi.fetchAccountProfile(...a);export const updateAccountProfile=(...a)=>globalThis.__profileFormApi.updateAccountProfile(...a)', shortCircuit: true }
  return next(specifier, context)
} })
const { AccountProfileForm } = await import('./account-profile-form.tsx')

test('account profile form shows a loading placeholder before the profile arrives', () => {
  const html = renderToStaticMarkup(createElement(AccountProfileForm))
  assert.match(html, /正在加载账号画像/)
  assert.doesNotMatch(html, /保存账号画像/)
})
