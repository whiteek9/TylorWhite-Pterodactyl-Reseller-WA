'use strict'
const fs = require('fs')
const path = require('path')
const readline = require('readline')

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data')
const CONFIG_FILE = path.join(DATA_DIR, 'config.json')
const DEFAULT_PANEL_URL = 'https://panel.sparta28-panel.boxd.sh'
const DEFAULT_PAYMENT = 'M-Pesa: 0703247129 | PayPal: 2510899@students.kcau.ac.ke'

function digits(value) { return String(value || '').replace(/\D/g, '') }
function normalizeNumber(value) {
  let n = digits(value)
  if (n.startsWith('00')) n = n.slice(2)
  return n
}
function isValidNumber(value) { const n = normalizeNumber(value); return n.length >= 9 && n.length <= 15 && !n.startsWith('0') }
function readFileConfig() { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) } catch { return {} } }
function saveFileConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${CONFIG_FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, CONFIG_FILE)
  try { fs.chmodSync(CONFIG_FILE, 0o600) } catch {}
}
function envConfig() {
  return {
    ownerNumber: normalizeNumber(process.env.OWNER_NUMBER || process.env.OWNER_ID || ''),
    panelUrl: String(process.env.PTERODACTYL_URL || DEFAULT_PANEL_URL).trim().replace(/\/+$/, ''),
    panelApiKey: String(process.env.PTERODACTYL_API_KEY || '').trim(),
    nestId: Number(process.env.PTERO_NEST_ID || 1) || 1,
    eggId: Number(process.env.PTERO_EGG_ID || 15) || 15,
    locationId: Number(process.env.PTERO_LOCATION_ID || 1) || 1,
    nodeId: Number(process.env.PTERO_NODE_ID || 1) || 1,
    dockerImage: String(process.env.PTERO_DOCKER_IMAGE || '').trim(),
    startup: String(process.env.PTERO_STARTUP || '').trim(),
    paymentInfo: String(process.env.PAYMENT_INFO || '').trim(),
    mpesaNumber: String(process.env.MPESA_NUMBER || '0703247129').trim(),
    paypalEmail: String(process.env.PAYPAL_EMAIL || '2510899@students.kcau.ac.ke').trim(),
    usdKesRate: Number(process.env.USD_KES_RATE || 130) || 130,
    plans: {
      monthly: { memory: 512, disk: 2048, cpu: 50 },
      lifetime: { memory: 1024, disk: 5120, cpu: 100 }
    }
  }
}
function mergeConfig(fileCfg, envCfg) {
  const cfg = { ...envCfg, ...fileCfg }
  // Env wins when explicitly set for secrets/owner; defaults fill the rest.
  if (envCfg.ownerNumber) cfg.ownerNumber = envCfg.ownerNumber
  if (envCfg.panelApiKey) cfg.panelApiKey = envCfg.panelApiKey
  if (process.env.PTERODACTYL_URL) cfg.panelUrl = envCfg.panelUrl
  if (envCfg.paymentInfo) cfg.paymentInfo = envCfg.paymentInfo
  cfg.ownerNumber = normalizeNumber(cfg.ownerNumber)
  cfg.panelUrl = String(cfg.panelUrl || DEFAULT_PANEL_URL).replace(/\/+$/, '')
  cfg.eggId = Number(cfg.eggId || 15) || 15
  cfg.locationId = Number(cfg.locationId || 1) || 1
  cfg.nestId = Number(cfg.nestId || 1) || 1
  cfg.mpesaNumber = cfg.mpesaNumber || '0703247129'
  cfg.paypalEmail = cfg.paypalEmail || '2510899@students.kcau.ac.ke'
  cfg.usdKesRate = Number(cfg.usdKesRate || 130) || 130
  cfg.plans = envCfg.plans
  return cfg
}
function mask(value) { const s = String(value || ''); return s.length <= 8 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-4)}` }

function createPrompter(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, output })
  const queue = []
  const waiters = []
  let closed = false
  rl.on('line', (line) => {
    if (waiters.length) waiters.shift()(String(line).trim())
    else queue.push(String(line).trim())
  })
  rl.on('close', () => { closed = true; while (waiters.length) waiters.shift()('') })
  return {
    ask(question) {
      output.write(question)
      if (queue.length) return Promise.resolve(queue.shift())
      if (closed) return Promise.resolve('')
      return new Promise((resolve) => waiters.push(resolve))
    },
    close() { try { rl.close() } catch {} }
  }
}

// First run on Pterodactyl/console: OWNER number -> panel API key -> payment.
// Panel URL / egg / location default to SPARTA-28 (egg 15, location 1).
async function ensureConfig({ ask } = {}) {
  const fileCfg = readFileConfig()
  let cfg = mergeConfig(fileCfg, envConfig())
  const needPrompt = !isValidNumber(cfg.ownerNumber) || !cfg.panelApiKey || !cfg.paymentInfo
  let prompter = null
  if (needPrompt && !ask) { prompter = createPrompter(); ask = prompter.ask }
  try {
    if (!isValidNumber(cfg.ownerNumber)) {
      console.log('\n👑 Tylor White Pterodactyl reseller (WhatsApp) — first-time setup')
      console.log('The OWNER is the person hosting this bot. The bot will link to the owner WhatsApp number.')
      for (let i = 0; i < 3 && !isValidNumber(cfg.ownerNumber); i++) {
        cfg.ownerNumber = normalizeNumber(await ask('Enter OWNER WhatsApp number with country code (e.g. +254712345678): '))
        if (!isValidNumber(cfg.ownerNumber)) console.log('⚠️ Invalid number. Use country code, no leading 0 (e.g. +254712345678).')
      }
    }
    if (!cfg.panelApiKey) cfg.panelApiKey = await ask(`Pterodactyl Application API key for ${cfg.panelUrl} (Admin > Application API, blank to set later): `)
    if (!cfg.paymentInfo) {
      const answer = await ask(`Payment info shown to buyers (blank = ${DEFAULT_PAYMENT}): `)
      cfg.paymentInfo = answer || DEFAULT_PAYMENT
    }
  } finally { if (prompter) prompter.close() }
  if (!isValidNumber(cfg.ownerNumber)) throw new Error('Setup incomplete: valid OWNER WhatsApp number required. Set OWNER_NUMBER env or type it in the console on first run.')
  saveFileConfig(cfg)
  console.log(`[setup] owner +${cfg.ownerNumber} · panel ${cfg.panelUrl} · egg ${cfg.eggId} · location ${cfg.locationId} · API key ${cfg.panelApiKey ? mask(cfg.panelApiKey) : 'not set'}`)
  return cfg
}
module.exports = { DATA_DIR, CONFIG_FILE, DEFAULT_PANEL_URL, DEFAULT_PAYMENT, digits, normalizeNumber, isValidNumber, readFileConfig, saveFileConfig, envConfig, mergeConfig, mask, ensureConfig }
