'use strict'
const PLANS = {
  monthly: { id: 'monthly', name: 'Monthly', priceUsd: 1.5, days: 30 },
  lifetime: { id: 'lifetime', name: 'Lifetime', priceUsd: 10, days: null }
}
function planResources(planId, cfg = {}) {
  const p = cfg.plans?.[planId] || {}
  if (planId === 'lifetime') return { memory: Number(p.memory || 1024), disk: Number(p.disk || 5120), cpu: Number(p.cpu || 100) }
  return { memory: Number(p.memory || 512), disk: Number(p.disk || 2048), cpu: Number(p.cpu || 50) }
}
function expiryFor(planId, from = Date.now()) {
  const plan = PLANS[planId]
  if (!plan || plan.days === null) return null
  return new Date(from + plan.days * 86400000).toISOString()
}
function isExpired(server, now = Date.now()) {
  return Boolean(server?.expiresAt && new Date(server.expiresAt).getTime() <= now && server.status === 'active')
}
function expiringSoon(server, now = Date.now(), withinDays = 3) {
  if (!server?.expiresAt || server.status !== 'active') return false
  const left = new Date(server.expiresAt).getTime() - now
  return left > 0 && left <= withinDays * 86400000
}
module.exports = { PLANS, planResources, expiryFor, isExpired, expiringSoon }
