'use strict'
const fs = require('fs')
const path = require('path')
const { ensureConfig, DATA_DIR } = require('./lib/config')
const { createDb } = require('./lib/db')
const { createPanel } = require('./lib/pterodactyl')
const { createBot } = require('./bot')

const ALIVE_MESSAGE = '👑 Tylor White Pterodactyl reseller is up and running successfully ✅'
const AUTH_DIR = process.env.AUTH_DIR || path.join(DATA_DIR, 'auth')
const SILENCE_RECONNECT_MS = Number(process.env.MESSAGE_SILENCE_RECONNECT_MS || 30 * 60 * 1000)

let sock = null
let bot = null
let cfg = null
let connecting = null
let aliveSent = false
let lastMessageAt = Date.now()
let reconnectTimer = null
let failures = 0

function printPairingCode(code, ownerNumber) {
  const pretty = String(code).replace(/(.{4})(?=.)/g, '$1-')
  console.log('\n============================================================')
  console.log(`🔗 WHATSAPP PAIRING CODE for owner +${ownerNumber}`)
  console.log(`\n        ${pretty}\n`)
  console.log('On the owner phone: WhatsApp → Settings → Linked devices')
  console.log('→ Link a device → Link with phone number instead → enter code.')
  console.log('Code expires soon; restart the server for a fresh code.')
  console.log('============================================================\n')
}

async function connect() {
  if (connecting) return connecting
  connecting = (async () => {
    const baileys = await import('@whiskeysockets/baileys')
    const makeWASocket = baileys.default
    const { state, saveCreds } = await baileys.useMultiFileAuthState(AUTH_DIR)
    const { version } = await baileys.fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
    const logger = { level: 'silent', child: () => logger, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} }
    sock = makeWASocket({
      auth: state,
      version,
      logger,
      printQRInTerminal: false,
      browser: ['Tylor White Pterodactyl reseller', 'Chrome', '1.0'],
      markOnlineOnConnect: true,
      syncFullHistory: false
    })
    sock.ev.on('creds.update', saveCreds)
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return
      for (const msg of messages || []) {
        if (!msg?.message) continue
        if (!msg.key?.fromMe) lastMessageAt = Date.now()
        try { await bot.handleMessage(msg) } catch (e) { console.error('[wa] handle error:', e.message) }
      }
    })
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect } = update
      if (connection === 'open') {
        failures = 0
        lastMessageAt = Date.now()
        console.log(`[wa] connected as +${cfg.ownerNumber} — Tylor White Pterodactyl reseller running`)
        if (!aliveSent) {
          aliveSent = true
          try {
            await sock.sendMessage(`${cfg.ownerNumber}@s.whatsapp.net`, { text: ALIVE_MESSAGE })
            await sock.sendMessage(`${cfg.ownerNumber}@s.whatsapp.net`, { text: 'Send .menu to open the reseller menu. Buyers can DM this number and send .buy monthly or .buy lifetime.' })
            console.log('[wa] alive message sent to owner DM')
          } catch (e) { console.error('[wa] alive DM failed:', e.message); aliveSent = false }
        }
      }
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode
        const loggedOut = code === 401 || code === baileys.DisconnectReason?.loggedOut
        console.error(`[wa] connection closed (code=${code || '?'})${loggedOut ? ' — logged out, delete data/auth and restart to re-pair' : ' — reconnecting…'}`)
        sock = null
        connecting = null
        if (!loggedOut) {
          failures++
          const delay = Math.min(60000, 2000 * 2 ** Math.min(failures, 5)) + Math.floor(Math.random() * 1000)
          clearTimeout(reconnectTimer)
          reconnectTimer = setTimeout(() => connect().catch((e) => console.error('[wa] reconnect failed:', e.message)), delay)
        }
      }
    })
    if (!state.creds.registered) {
      // Give the socket a moment to reach WhatsApp, then request + print code.
      await new Promise((r) => setTimeout(r, 3000))
      try {
        const code = await sock.requestPairingCode(cfg.ownerNumber)
        printPairingCode(code, cfg.ownerNumber)
      } catch (e) {
        console.error('[wa] pairing code request failed:', e.message, '— restart server to retry.')
      }
    }
    return sock
  })()
  try { return await connecting } catch (e) { connecting = null; throw e }
}

async function main() {
  cfg = await ensureConfig()
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const db = createDb(path.join(DATA_DIR, 'db.json'))
  const panel = createPanel(cfg)
  bot = createBot({ getSock: () => sock, db, cfg, panel })
  if (panel.configured()) {
    panel.validate()
      .then(() => console.log(`[panel] connected to ${cfg.panelUrl}`))
      .catch((e) => console.error('[panel] connection check failed:', e.message))
  } else console.log('[panel] API key not set — set PTERODACTYL_API_KEY or restart and complete setup before selling.')
  await connect()
  // Expiry sweep hourly + anti-zombie: no real message for SILENCE window
  // while connected forces a clean reconnect (login kept, no re-pair).
  setInterval(() => bot.sweep().catch((e) => console.error('[sweep]', e.message)), 60 * 60 * 1000)
  if (SILENCE_RECONNECT_MS > 0) {
    setInterval(() => {
      if (sock && Date.now() - lastMessageAt > SILENCE_RECONNECT_MS) {
        console.log('[watchdog] no messages for a while — clean reconnect (zombie guard)')
        lastMessageAt = Date.now()
        try { sock.end(new Error('watchdog reconnect')) } catch {}
        sock = null; connecting = null
        connect().catch((e) => console.error('[watchdog] reconnect failed:', e.message))
      }
    }, 5 * 60 * 1000)
  }
}

if (require.main === module) {
  main().catch((e) => { console.error('[fatal]', e.message); process.exit(1) })
}
module.exports = { ALIVE_MESSAGE, printPairingCode }
