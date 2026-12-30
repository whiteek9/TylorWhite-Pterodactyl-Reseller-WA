'use strict'
const { PLANS, expiryFor, isExpired, expiringSoon } = require('./lib/plans')
const { getSong } = require('./lib/music')
const moviesLib = require('./lib/movies')
const { askChatbot } = require('./lib/chatbot')

const BOT_NAME = 'Tylor White Pterodactyl reseller'
const MENU_IMAGES = [
  'https://www.image2url.com/r2/default/images/1798627993483-1ab12701-13c6-4de9-8986-1078f9cf70f6.jpeg',
  'https://www.image2url.com/r2/default/images/1798628041001-98ff84e5-4159-464f-9b39-5abf856d3c45.jpeg',
  'https://www.image2url.com/r2/default/images/1798628085807-a1e8829c-dc15-4d87-9a7c-e0b1de8c06a9.jpeg',
  'https://files.catbox.moe/mwhmtj.jpg',
  'https://files.catbox.moe/qzf6vw.jpeg',
  'https://files.catbox.moe/ep9vkw.jpeg',
  'https://files.catbox.moe/oaydld.jpeg',
  'https://files.catbox.moe/qy7bq5.jpeg'
]
const MANUAL = [
  ['📖 *Manual 1/6 — Getting your panel*', '1️⃣ Send .buy monthly or .buy lifetime\n2️⃣ Enter server name (or auto)\n3️⃣ Choose panel password (min 8) or auto\n4️⃣ Pay M-Pesa (enter your number, send exact KES to 0703247129) or PayPal\n5️⃣ Send confirmation code/screenshot caption\n6️⃣ Owner approves → bot DMs panel link, username + password. Save them!'],
  ['📖 *Manual 2/6 — Login & console*', '1️⃣ Open panel link, login with username + password from bot\n2️⃣ Tap your server name\n3️⃣ Console = live logs + commands. Type at bottom, Enter\n4️⃣ Start / Restart / Stop / Kill (force stop if stuck)\n5️⃣ Wait for running/online before testing'],
  ['📖 *Manual 3/6 — Uploading files*', '1️⃣ Files → Upload → choose zip\n2️⃣ ⋮ on zip → Unarchive/Unzip\n3️⃣ package.json must be in root, not inside a folder\n4️⃣ Tap file → edit → Save\n5️⃣ Delete old files before new version\n⚠️ Never share session/auth files or .env'],
  ['📖 *Manual 4/6 — Startup & settings*', '1️⃣ Startup shows start command (npm start)\n2️⃣ package.json needs a "start" script e.g. node index.js\n3️⃣ Settings: rename, reinstall (⚠️ wipes files), backups before changes\n4️⃣ Network shows IP:port allocation'],
  ['📖 *Manual 5/6 — WhatsApp/Telegram bots*', 'WhatsApp: start server, pairing code/QR in console, WhatsApp → Linked devices.\nTelegram: token in config/.env, restart, one server per token (409 = duplicate).\nBot silent? Check console errors, restart, RAM/disk not full.'],
  ['📖 *Manual 6/6 — Renew, expiry & help*', 'Monthly: warn 3 days before, suspend on expiry. Renew: .myservers then ask owner / buy again. Lifetime never expires.\nRules: no spam/abuse/mining, respect limits, backups are yours.\nStuck? Screenshot console error + server name to owner.']
]

const digits = (v) => String(v || '').replace(/\D/g, '')
const jidDigits = (jid) => digits(String(jid || '').split('@')[0].split(':')[0])
const isPnJid = (jid) => String(jid || '').endsWith('@s.whatsapp.net')
const isLidJid = (jid) => String(jid || '').endsWith('@lid')
const toJid = (number) => `${digits(number)}@s.whatsapp.net`

function extractText(msg) {
  const m = msg?.message || {}
  return String(
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title || ''
  ).trim()
}
// LID-safe identity: prefer phone-number JID from alt fields, never invent
// a phone number from LID digits.
function senderInfo(msg) {
  const key = msg?.key || {}
  const remoteJid = key.remoteJid || ''
  const participant = key.participant || ''
  const alt = key.remoteJidAlt || key.participantAlt || msg?.senderPn || msg?.participantPn || ''
  const pnJid = [participant, alt, remoteJid].find(isPnJid) || ''
  const rawJid = participant || remoteJid
  const id = pnJid ? jidDigits(pnJid) : (isLidJid(rawJid) ? `lid:${jidDigits(rawJid)}` : jidDigits(rawJid))
  const replyJid = pnJid && remoteJid.endsWith('@g.us') ? remoteJid : (pnJid || remoteJid)
  return { id, pnJid, rawJid, remoteJid, replyJid, isGroup: remoteJid.endsWith('@g.us'), fromMe: Boolean(key.fromMe), pushName: msg?.pushName || '' }
}
function parseCommand(text) {
  const t = String(text || '').trim()
  if (!t.startsWith('.')) return null
  const [raw, ...rest] = t.slice(1).split(/\s+/)
  return { cmd: raw.toLowerCase(), args: rest, argText: rest.join(' ') }
}

function createBot({ getSock, sock, db, cfg, panel, music = { getSong }, movies = moviesLib, chatbot = { askChatbot } }) {
  const pending = new Map()
  const sentIds = new Set()
  const ownerNumber = digits(cfg.ownerNumber || cfg.ownerId || '')
  const getSocket = () => (typeof getSock === 'function' ? getSock() : sock)
  db.data.users ||= {}; db.data.admins ||= []; db.data.premiums ||= []; db.data.owners ||= []
  db.data.bans ||= {}; db.data.orders ||= {}; db.data.servers ||= {}; db.data.counters ||= { order: 0, server: 0 }

  const isOwner = (id) => String(id) === ownerNumber || db.data.owners.includes(String(id))
  const isAdmin = (id) => isOwner(id) || db.data.admins.includes(String(id))
  const isPremium = (id) => isAdmin(id) || db.data.premiums.includes(String(id))
  const isBanned = (id) => Boolean(db.data.bans[String(id)])

  async function send(jid, content) {
    const s = getSocket()
    if (!s) throw new Error('WhatsApp socket not connected')
    const payload = typeof content === 'string' ? { text: content } : content
    const res = await s.sendMessage(jid, payload)
    const mid = res?.key?.id
    if (mid) { sentIds.add(mid); if (sentIds.size > 500) sentIds.delete(sentIds.values().next().value) }
    return res
  }
  const sendText = (jid, text) => send(jid, { text })

  function ensureUserRecord(info) {
    const id = String(info.id)
    if (!db.data.users[id]) {
      db.data.users[id] = { id, firstName: info.pushName || '', firstSeenAt: new Date().toISOString(), menuIndex: 0, chatbot: false }
      db.saveSoon()
    } else if (info.pushName && !db.data.users[id].firstName) { db.data.users[id].firstName = info.pushName; db.saveSoon() }
    return db.data.users[id]
  }

  function menuText(u, id) {
    return `👑 *${BOT_NAME}*\nWelcome${u.firstName ? `, ${u.firstName}` : ''}! 👋\n\n💰 Monthly *$1.50/month* (KES 195) · Lifetime *$10* (KES 1,300)\n🖥 Monthly: 512MB RAM · 2GB disk · 50% CPU\n🖥 Lifetime: 1GB RAM · 5GB disk · 100% CPU\n\n*Commands*\n🛒 .buy monthly | .buy lifetime\n🖥 .myservers\n📖 .manual  (pages: .manual 2)\n🎵 .music <song>\n🎬 .recent movie | tv | series\n✅ .checkwa +2547XXXXXXXX\n🪪 .id\n🤖 .chat <message> · .chatbot on/off\n${isPremium(id) ? '⭐ .create — premium free server\n' : ''}${isAdmin(id) ? '👑 Admin: .issue .approve .reject .botservers .allservers .allusers .users .deleteserver .ban .unban\n' : ''}${isOwner(id) ? '👑 Owner: .addprem .addowner .addadmin (+ .del…)\n' : ''}\n_Owner: Tylor White_`
  }
  async function sendMenu(jid, u, id) {
    const caption = menuText(u, id)
    const start = (u.menuIndex || 0) % MENU_IMAGES.length
    u.menuIndex = (u.menuIndex || 0) + 1; db.saveSoon()
    for (let i = 0; i < MENU_IMAGES.length; i++) {
      try { return await send(jid, { image: { url: MENU_IMAGES[(start + i) % MENU_IMAGES.length] }, caption }) }
      catch (e) { console.error('[menu-image] failed', e.message) }
    }
    return sendText(jid, caption)
  }

  async function provision({ telegramId, waId, firstName, planId, serverName, customPassword, resources, orderId }) {
    const buyerId = String(waId || telegramId)
    const { user, password, created } = await panel.ensureUser({ userId: buyerId, firstName, customPassword })
    const server = await panel.createServer({ userId: user.id, name: serverName || `${PLANS[planId].name}-${buyerId}`, planId, resources })
    const recordId = `srv${++db.data.counters.server}`
    const record = {
      id: recordId, telegramId: buyerId, waId: buyerId, panelUserId: user.id, panelServerId: server.id,
      identifier: server.identifier || '', name: server.name || serverName, planId, status: 'active',
      createdAt: new Date().toISOString(), expiresAt: expiryFor(planId), orderId: orderId || null
    }
    db.data.servers[recordId] = record; db.save()
    const passLine = created && (password || customPassword)
      ? `🔑 Password: ${customPassword || password}`
      : '🔑 Password: the one you chose / your existing panel password (ask owner to reset if forgotten)'
    await sendText(toJid(buyerId),
      `🎉 *Your panel is ready!*\n\n🖥 Server: *${record.name}*\n📦 Plan: ${PLANS[planId].name}\n🌐 Panel: ${cfg.panelUrl}\n👤 Username: ${user.username}\n${passLine}\n⏰ Expires: ${record.expiresAt ? record.expiresAt.slice(0, 10) : 'never (lifetime)'}\n\nSend .manual for step-by-step panel guide. Save these details!`)
    return record
  }

  async function notifyOwners(text) {
    const targets = [...new Set([ownerNumber, ...db.data.owners, ...db.data.admins].filter(Boolean))]
    for (const t of targets) { try { await sendText(toJid(t), text) } catch {} }
  }

  function startOrder(info, planId, kind) {
    const orderId = `ord${++db.data.counters.order}`
    db.data.orders[orderId] = {
      id: orderId, telegramId: String(info.id), waId: String(info.id), firstName: info.pushName || '',
      planId, amountUsd: PLANS[planId].priceUsd, status: kind === 'premium' ? 'premium' : 'awaiting-details',
      createdAt: new Date().toISOString()
    }
    db.save()
    pending.set(String(info.id), { action: 'serverName', orderId, premium: kind === 'premium' })
    return orderId
  }

  async function handlePending(info, text, msg) {
    const state = pending.get(String(info.id))
    if (!state) return false
    const jid = info.replyJid
    const order = state.orderId ? db.data.orders[state.orderId] : null

    if (state.action === 'serverName' && order) {
      const name = text.trim()
      if (name.toLowerCase() !== 'auto' && (name.length < 3 || name.length > 40)) { await sendText(jid, '⚠️ Server name must be 3–40 characters, or send *auto*.'); return true }
      order.serverName = name.toLowerCase() === 'auto' ? '' : name; db.save()
      pending.set(String(info.id), { action: 'password', orderId: order.id, premium: state.premium })
      await sendText(jid, '🔑 Choose your *panel password* (min 8 characters), or send *auto* for a generated one:')
      return true
    }
    if (state.action === 'password' && order) {
      const pw = text.trim()
      if (pw.toLowerCase() !== 'auto' && pw.length < 8) { await sendText(jid, '⚠️ Password too short (min 8), or send *auto*.'); return true }
      order.customPassword = pw.toLowerCase() === 'auto' ? null : pw; db.save()
      pending.delete(String(info.id))
      if (state.premium) {
        await sendText(jid, '⭐ Creating your premium server…')
        try {
          const rec = await provision({ waId: info.id, firstName: info.pushName, planId: 'lifetime', serverName: order.serverName, customPassword: order.customPassword, orderId: order.id })
          order.status = 'completed'; order.customPassword = null; db.save()
          await sendText(jid, `✅ Premium server *${rec.name}* created. Login details sent to your DM.`)
        } catch (e) { order.status = 'failed'; db.save(); await sendText(jid, `❌ Create failed: ${e.message}`) }
        return true
      }
      order.status = 'awaiting-payment'; db.save()
      pending.set(String(info.id), { action: 'payMethod', orderId: order.id })
      await sendText(jid, `🧾 *Order ${order.id}* — ${PLANS[order.planId].name} $${order.amountUsd.toFixed(2)}\n🖥 Server: ${order.serverName || 'auto'}\n\nReply *mpesa* or *paypal* to pay:`)
      return true
    }
    if (state.action === 'payMethod' && order) {
      const method = text.trim().toLowerCase()
      if (method === 'mpesa' || method === 'm-pesa') {
        pending.set(String(info.id), { action: 'mpesaNumber', orderId: order.id })
        await sendText(jid, '📱 Send your *M-Pesa number* (e.g. 0712345678):')
        return true
      }
      if (method === 'paypal') {
        order.method = 'PayPal'; order.status = 'awaiting-proof'; db.save()
        pending.set(String(info.id), { action: 'proof', orderId: order.id })
        await sendText(jid, `💳 *Pay with PayPal*\nSend *$${order.amountUsd.toFixed(2)}* to *${cfg.paypalEmail || '2510899@students.kcau.ac.ke'}*\n${cfg.paymentInfo ? `\n${cfg.paymentInfo}\n` : ''}\n✅ After paying, send the *transaction ID / proof* here. Panel is created once owner confirms.`)
        return true
      }
      await sendText(jid, 'Reply *mpesa* or *paypal*:'); return true
    }
    if (state.action === 'mpesaNumber' && order) {
      const raw = digits(text)
      const local = raw.startsWith('254') ? `0${raw.slice(3)}` : raw
      if (!/^0[17]\d{8}$/.test(local)) { await sendText(jid, '⚠️ Invalid Kenyan M-Pesa number. Example: 0712345678'); return true }
      const kes = Math.round(order.amountUsd * (cfg.usdKesRate || 130))
      order.method = 'M-Pesa'; order.mpesaNumber = local; order.amountKes = kes; order.status = 'awaiting-proof'; db.save()
      pending.set(String(info.id), { action: 'proof', orderId: order.id })
      await sendText(jid, `📱 *Pay with M-Pesa*\n\n1️⃣ M-Pesa → Send Money\n2️⃣ Number: *${cfg.mpesaNumber || '0703247129'}*\n3️⃣ Amount: *KES ${kes}* (${PLANS[order.planId].name} $${order.amountUsd.toFixed(2)})\n4️⃣ Enter PIN\n\n✅ After paying, send the *M-Pesa confirmation code* (e.g. QK12ABC345) here. Panel is created once owner confirms.`)
      return true
    }
    if (state.action === 'proof' && order) {
      const proof = text.trim() || '[image proof]'
      order.proof = proof; order.status = 'pending'; db.save()
      pending.delete(String(info.id))
      await sendText(jid, `🧾 Proof received for *${order.id}*. Owner will confirm and your panel will be created automatically. ⏳`)
      await notifyOwners(`🧾 *New payment proof*\nOrder: ${order.id}\nUser: ${order.firstName || 'Customer'} +${order.waId}\nPlan: ${PLANS[order.planId].name} $${order.amountUsd.toFixed(2)}${order.amountKes ? ` (KES ${order.amountKes})` : ''}\nMethod: ${order.method || '-'}${order.mpesaNumber ? ` · M-Pesa ${order.mpesaNumber}` : ''}\nServer: ${order.serverName || 'auto'}\nProof: ${proof}\n\nApprove: .approve ${order.id}\nReject: .reject ${order.id}`)
      return true
    }
    if (state.action === 'deleteConfirm') {
      pending.delete(String(info.id))
      if (!/^(yes|y|confirm)$/i.test(text.trim())) { await sendText(jid, '❌ Delete cancelled.'); return true }
      for (const recId of state.recordIds) {
        const srv = db.data.servers[recId]; if (!srv) continue
        try { await panel.deleteServer(srv.panelServerId) } catch (e) { if (e.status !== 404) { await sendText(jid, `❌ Delete failed (${srv.name}): ${e.message}`); continue } }
        delete db.data.servers[recId]; db.save()
        try { await sendText(toJid(srv.waId || srv.telegramId), `🗑️ Your server *${srv.name}* was deleted by an admin.`) } catch {}
        await sendText(jid, `✅ Deleted *${srv.name}* (user +${srv.waId || srv.telegramId}).`)
      }
      return true
    }
    if (state.action === 'wacheck') { pending.delete(String(info.id)); await runWaCheck(jid, text); return true }
    if (state.action === 'music') { pending.delete(String(info.id)); await handleMusic(jid, text); return true }
    return false
  }

  async function handleMusic(jid, query) {
    if (!query.trim()) { await sendText(jid, '🎵 Usage: .music <song name>'); return }
    await sendText(jid, `🎵 Searching *${query}*…`)
    try {
      const r = await music.getSong(query)
      const title = `${r.track.title}${r.track.artist ? ` — ${r.track.artist}` : ''}`
      let sentAny = false
      if (r.audio?.buffer) { await send(jid, { audio: r.audio.buffer, mimetype: r.audio.mime || 'audio/mpeg', fileName: `${r.track.title}.mp3` }); sentAny = true }
      if (r.video?.buffer) { await send(jid, { video: r.video.buffer, caption: `🎬 ${title}` }); sentAny = true }
      if (!sentAny && r.preview?.url) { await send(jid, { audio: { url: r.preview.url }, mimetype: 'audio/mp4' }); sentAny = true; await sendText(jid, `🎵 Preview only: ${title}${r.track.url ? `\n${r.track.url}` : ''}`) }
      if (!sentAny) await sendText(jid, `❌ Could not download *${title}*.${r.track.url ? `\n${r.track.url}` : ''}`)
      else if (r.audio?.buffer) await sendText(jid, `🎵 ${title}`)
    } catch (e) { await sendText(jid, `❌ Music failed: ${e.message}`) }
  }

  async function runWaCheck(jid, number) {
    const num = digits(number)
    if (num.length < 9 || num.length > 15) { await sendText(jid, '⚠️ Invalid number. Use country code, e.g. .checkwa +254712345678'); return }
    const s = getSocket()
    if (!s?.onWhatsApp) { await sendText(jid, '⚠️ Checker socket unavailable right now.'); return }
    await sendText(jid, '⏳ Checking WhatsApp number…')
    try {
      const target = toJid(num)
      const res = await s.onWhatsApp(target)
      const exists = Boolean(res?.[0]?.exists)
      if (!exists) { await sendText(jid, `❌ *+${num}*\n⚪ *NOT ON WHATSAPP* — no account (or fully banned/removed).`); return }
      let pic = null, about = null, devices = null
      try { pic = await s.profilePictureUrl(target, 'image') } catch {}
      try { about = (await s.fetchStatus(target))?.status || null } catch {}
      try { const d = await s.getUSyncDevices([target], false, false); devices = Array.isArray(d) ? d.length : null } catch {}
      if (!pic && !about && (devices === 0 || devices === 1)) {
        await sendText(jid, `🚫 *+${num}*\n🔴 *LIKELY BANNED* — registered but profile/devices gone (ban signature).`)
      } else {
        await sendText(jid, `✅ *+${num}*\n🟢 *RUNNING* — on WhatsApp and active.${about ? `\n📝 About: ${about}` : ''}`)
      }
    } catch (e) { await sendText(jid, `❌ Check failed: ${e.message}`) }
  }

  async function sweep() {
    for (const srv of Object.values(db.data.servers)) {
      try {
        if (isExpired(srv)) {
          await panel.suspend(srv.panelServerId); srv.status = 'suspended'; db.save()
          await sendText(toJid(srv.waId || srv.telegramId), `⏸ Your monthly server *${srv.name}* expired and was suspended. Buy/renew to restore.`)
        } else if (expiringSoon(srv) && !srv.warnedAt) {
          srv.warnedAt = new Date().toISOString(); db.save()
          await sendText(toJid(srv.waId || srv.telegramId), `⚠️ Your server *${srv.name}* expires ${String(srv.expiresAt).slice(0, 10)}. Renew soon to avoid suspension.`)
        }
      } catch (e) { console.error('[sweep]', e.message) }
    }
  }

  async function handleMessage(msg) {
    const info = senderInfo(msg)
    if (!info.remoteJid || info.remoteJid === 'status@broadcast') return
    if (msg?.key?.id && sentIds.has(msg.key.id)) return
    const text = extractText(msg)
    if (!text) return
    // Owner (hosting number) commands arrive fromMe; allow dot-commands only.
    if (info.fromMe && !text.startsWith('.') && !pending.has(ownerNumber)) return
    const effectiveId = info.fromMe ? ownerNumber : String(info.id)
    const effInfo = { ...info, id: effectiveId }
    const u = ensureUserRecord(effInfo)
    const jid = info.replyJid
    if (isBanned(effectiveId) && !isAdmin(effectiveId)) return

    const parsed = parseCommand(text)
    if (!parsed) {
      if (await handlePending(effInfo, text, msg)) return
      if (u.chatbot && !info.isGroup) {
        try { const r = await chatbot.askChatbot(text); await sendText(jid, r.answer) } catch { await sendText(jid, '🤖 Send .menu for commands.') }
      }
      return
    }
    const { cmd, args, argText } = parsed
    const adminOnly = async () => { await sendText(jid, '⛔ Admins only.'); return true }
    const ownerOnly = async () => { await sendText(jid, '⛔ Owner only.'); return true }

    switch (cmd) {
      case 'menu': case 'start': case 'help': return sendMenu(jid, u, effectiveId)
      case 'id': case 'getid': return sendText(jid, `🪪 *Your ID*\nNumber: +${effectiveId}\nName: ${info.pushName || u.firstName || '-'}\nRole: ${isOwner(effectiveId) ? '👑 Owner' : isAdmin(effectiveId) ? '🛡 Admin' : isPremium(effectiveId) ? '⭐ Premium' : '👤 User'}`)
      case 'manual': {
        const page = Math.min(Math.max((Number(args[0]) || 1) - 1, 0), MANUAL.length - 1)
        return sendText(jid, `${MANUAL[page][0]}\n\n${MANUAL[page][1]}\n\n${page < MANUAL.length - 1 ? `Next: .manual ${page + 2}` : 'End. .menu'}`)
      }
      case 'buy': {
        if (info.isGroup) return sendText(jid, '🛒 DM me to buy (password/proof stay private): .buy monthly')
        const planId = (args[0] || '').toLowerCase()
        if (!PLANS[planId]) return sendText(jid, '🛒 *Buy Panel*\n\n.monthly — use: *.buy monthly* ($1.50 / KES 195, 512MB/2GB/50%)\n.lifetime — use: *.buy lifetime* ($10 / KES 1,300, 1GB/5GB/100%)')
        startOrder(effInfo, planId, 'buy')
        return sendText(jid, `🛒 *${PLANS[planId].name}* — $${PLANS[planId].priceUsd.toFixed(2)}\n\n🖥 What should your *server name* be? Send a name, or *auto*:`)
      }
      case 'create': {
        if (!isPremium(effectiveId)) return sendText(jid, '⭐ Premium only. Ask the owner to add you (.addprem).')
        if (info.isGroup) return sendText(jid, '⭐ DM me to create (password stays private): .create')
        if (!isAdmin(effectiveId) && Object.values(db.data.servers).some((x) => String(x.waId || x.telegramId) === effectiveId && x.planId === 'lifetime')) {
          return sendText(jid, '⭐ Premium includes *1 free server* — you already have one. Buy another plan or ask an admin.')
        }
        startOrder(effInfo, 'lifetime', 'premium')
        return sendText(jid, '⭐ *Premium server* — free lifetime\n\n🖥 What should your *server name* be? Send a name, or *auto*:')
      }
      case 'myservers': {
        const list = Object.values(db.data.servers).filter((x) => String(x.waId || x.telegramId) === effectiveId)
        if (!list.length) return sendText(jid, '🖥 No servers yet. Send .buy monthly or .buy lifetime')
        return sendText(jid, `🖥 *My Servers (${list.length})*\n\n` + list.map((x) => `• *${x.name}* (${x.identifier || ''})\n  ${PLANS[x.planId].name} · ${x.status} · expires ${x.expiresAt ? x.expiresAt.slice(0, 10) : 'never'}`).join('\n') + `\n\n🌐 ${cfg.panelUrl}`)
      }
      case 'music': case 'song': case 'play': return handleMusic(jid, argText)
      case 'recent': {
        const kind = (args[0] || '').toLowerCase()
        if (!['movie', 'movies', 'tv', 'series'].includes(kind)) return sendText(jid, '🎬 *Recent releases*\n.recent movie\n.recent tv\n.recent series')
        await sendText(jid, '⏳ Loading latest…')
        try {
          const items = await movies.recent(kind === 'movies' ? 'movie' : kind, 10)
          const label = { movie: '🎥 Latest Movies', movies: '🎥 Latest Movies', tv: '📺 TV Shows Today', series: '🍿 Recent Series' }[kind]
          return sendText(jid, `${label}\n\n` + items.map((x, i) => `${i + 1}. *${x.title}*${x.year ? ` (${x.year})` : ''}${x.genre ? ` · ${x.genre}` : ''}${x.extra ? ` · ${x.extra}` : ''}${x.link ? `\n${x.link}` : ''}`).join('\n'))
        } catch (e) { return sendText(jid, `❌ Recent failed: ${e.message}`) }
      }
      case 'checkwa': case 'checkwhatsapp': {
        if (!args[0]) { pending.set(effectiveId, { action: 'wacheck' }); return sendText(jid, '✅ Send the WhatsApp number with country code, e.g. +254712345678') }
        return runWaCheck(jid, args[0])
      }
      case 'chat': {
        if (!argText) return sendText(jid, '🤖 Usage: .chat <message>')
        const r = await chatbot.askChatbot(argText); return sendText(jid, r.answer)
      }
      case 'chatbot': {
        u.chatbot = (args[0] || '').toLowerCase() === 'on' ? true : (args[0] || '').toLowerCase() === 'off' ? false : !u.chatbot
        db.save(); return sendText(jid, `🤖 Chatbot ${u.chatbot ? 'ON ✅ (DM me normally)' : 'OFF'}`)
      }
      case 'approve': case 'reject': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const order = db.data.orders[args[0]]
        if (!order) return sendText(jid, `❌ Order not found. Usage: .${cmd} ord1`)
        if (cmd === 'reject') {
          if (order.status === 'completed') return sendText(jid, '⚠️ Already completed.')
          order.status = 'rejected'; order.customPassword = null; db.save()
          try { await sendText(toJid(order.waId), `❌ Order *${order.id}* was rejected. Contact owner if you paid.`) } catch {}
          return sendText(jid, `❌ Rejected ${order.id}.`)
        }
        if (order.status === 'completed') return sendText(jid, `⚠️ ${order.id} already completed (no duplicate server).`)
        if (order.status !== 'pending') return sendText(jid, `⚠️ ${order.id} is ${order.status}, not pending proof.`)
        order.status = 'provisioning'; db.save()
        try {
          const rec = await provision({ waId: order.waId, firstName: order.firstName, planId: order.planId, serverName: order.serverName, customPassword: order.customPassword, orderId: order.id })
          order.status = 'completed'; order.customPassword = null; db.save()
          return sendText(jid, `✅ Approved ${order.id} — server *${rec.name}* created for +${order.waId}.`)
        } catch (e) { order.status = 'pending'; db.save(); return sendText(jid, `❌ Provision failed (order back to pending): ${e.message}`) }
      }
      case 'issue': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const target = digits(args[0]); const planId = (args[1] || '').toLowerCase()
        if (!target || !PLANS[planId]) return sendText(jid, 'Usage: .issue 2547XXXXXXXX monthly|lifetime [ram disk cpu]\nExample: .issue 254712345678 lifetime 2048 10240 200')
        const resources = args[2] !== undefined ? { memory: Number(args[2]) || 0, disk: Number(args[3]) || 5120, cpu: Number(args[4]) || 100 } : null
        try {
          const rec = await provision({ waId: target, planId, resources })
          return sendText(jid, `🎁 Issued *${rec.name}* to +${target} (${PLANS[planId].name}). Login details DM'd to them.`)
        } catch (e) { return sendText(jid, `❌ Issue failed: ${e.message}`) }
      }
      case 'addprem': case 'delprem': case 'addowner': case 'delowner': case 'addadmin': case 'deladmin': {
        if (!isOwner(effectiveId)) return ownerOnly()
        const target = digits(args[0])
        if (!target) return sendText(jid, `Usage: .${cmd} 2547XXXXXXXX`)
        const listName = cmd.includes('prem') ? 'premiums' : cmd.includes('owner') ? 'owners' : 'admins'
        const adding = cmd.startsWith('add')
        if (adding && !db.data[listName].includes(target)) db.data[listName].push(target)
        if (!adding) db.data[listName] = db.data[listName].filter((x) => x !== target)
        db.save()
        if (adding) { try { await sendText(toJid(target), listName === 'premiums' ? '⭐ You are now *Premium*! Send .create for your free server.' : listName === 'owners' ? '👑 You are now an *Owner* (create + sell + admin). Send .menu' : '🛡 You are now an *Admin*. Send .menu') } catch {} }
        return sendText(jid, `${adding ? '✅ Added' : '🗑 Removed'} +${target} ${adding ? 'to' : 'from'} ${listName}.`)
      }
      case 'botservers': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const list = Object.values(db.data.servers)
        if (!list.length) return sendText(jid, '🖥 No servers created through the bot yet.')
        return sendText(jid, `🖥 *Bot Servers (${list.length})*\n_Manual panel servers not listed._\n\n` + list.map((x, i) => `${i + 1}. *${x.name}* (${x.identifier || ''})\n   👤 +${x.waId || x.telegramId} · ${PLANS[x.planId].name} · ${x.status}\n   📅 ${String(x.createdAt).slice(0, 10)} · expires ${x.expiresAt ? x.expiresAt.slice(0, 10) : 'never'}`).join('\n\n'))
      }
      case 'allservers': {
        if (!isAdmin(effectiveId)) return adminOnly()
        try {
          const list = await panel.listServers()
          const botIds = new Set(Object.values(db.data.servers).map((x) => x.panelServerId))
          return sendText(jid, `🌐 *All Servers in panel (${list.length})*\n🤖 bot · ✋ manual\n\n` + list.map((x, i) => {
            const lim = x.limits || {}
            const mem = lim.memory ? `${Math.round(lim.memory / 1024 * 10) / 10}GB` : '∞'
            const disk = lim.disk ? `${Math.round(lim.disk / 1024 * 10) / 10}GB` : '∞'
            const owner = x.relationships?.user?.attributes?.username || x.user
            return `${i + 1}. *${x.name}* (${x.identifier || ''}) ${botIds.has(x.id) ? '🤖' : '✋'}\n   👤 ${owner} · RAM ${mem} · Disk ${disk} · CPU ${lim.cpu || '∞'}%${x.suspended ? ' · ⏸ suspended' : ''}`
          }).join('\n\n'))
        } catch (e) { return sendText(jid, `❌ Could not list panel servers: ${e.message}`) }
      }
      case 'allusers': {
        if (!isAdmin(effectiveId)) return adminOnly()
        try {
          const users = await panel.listUsers()
          const botIds = new Set(Object.keys(db.data.users))
          return sendText(jid, `👥 *All Users in panel (${users.length})*\n🤖 bot · ✋ manual\n\n` + users.map((pu, i) => {
            const srv = pu.relationships?.servers?.data?.length ?? '?'
            const ext = pu.external_id ? String(pu.external_id) : ''
            return `${i + 1}. 👤 *${pu.username}* (#${pu.id})${pu.root_admin ? ' 👑 root' : ''}\n   ${pu.email || ''} · ${srv} server(s)${ext ? ` · WA +${ext}${botIds.has(ext) ? ' 🤖' : ''}` : ' · ✋ manual'}`
          }).join('\n\n'))
        } catch (e) { return sendText(jid, `❌ Could not list panel users: ${e.message}`) }
      }
      case 'users': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const list = Object.values(db.data.users)
        const recent = list.slice(-15).reverse().map((x) => `👤 ${x.firstName || 'User'} +${x.id}`)
        return sendText(jid, `👥 *Users*\n\n📊 Total ever accessed: *${list.length}*\n⭐ Premium: ${db.data.premiums.length} · 👑 Owners: ${db.data.owners.length + 1} · 🛡 Admins: ${db.data.admins.length}\n🚫 Banned: ${Object.keys(db.data.bans).length}\n🖥 Bot servers: ${Object.keys(db.data.servers).length}\n\n*Recent users:*\n${recent.join('\n') || 'None yet.'}`)
      }
      case 'deleteserver': case 'delete': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const target = digits(args[0])
        if (!target) return sendText(jid, 'Usage: .deleteserver 2547XXXXXXXX')
        const list = Object.values(db.data.servers).filter((x) => String(x.waId || x.telegramId) === target)
        if (!list.length) return sendText(jid, `🗑 No bot servers for +${target}.`)
        pending.set(effectiveId, { action: 'deleteConfirm', recordIds: list.map((x) => x.id) })
        return sendText(jid, `🗑 Delete ${list.length} server(s) of +${target}?\n${list.map((x) => `• *${x.name}* (${x.identifier || ''})`).join('\n')}\n⚠️ Permanently deletes server + files.\nReply *yes* to confirm, anything else cancels.`)
      }
      case 'ban': case 'unban': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const target = digits(args[0])
        if (!target) return sendText(jid, `Usage: .${cmd} 2547XXXXXXXX [reason]`)
        if (cmd === 'ban') { db.data.bans[target] = { reason: args.slice(1).join(' ') || 'spam/abuse', at: new Date().toISOString() }; db.save(); return sendText(jid, `🚫 Banned +${target}.`) }
        delete db.data.bans[target]; db.save(); return sendText(jid, `✅ Unbanned +${target}.`)
      }
      case 'pending': case 'orders': {
        if (!isAdmin(effectiveId)) return adminOnly()
        const list = Object.values(db.data.orders).filter((o) => o.status === 'pending')
        if (!list.length) return sendText(jid, '🧾 No pending orders.')
        return sendText(jid, '🧾 *Pending orders*\n\n' + list.map((o) => `${o.id} · +${o.waId} · ${PLANS[o.planId].name} $${o.amountUsd.toFixed(2)}\nProof: ${o.proof || '-'}\n.approve ${o.id} | .reject ${o.id}`).join('\n\n'))
      }
      default:
        return sendText(jid, '❓ Unknown command. Send .menu')
    }
  }

  return { handleMessage, sendMenu, sweep, isOwner, isAdmin, isPremium, pending, MENU_IMAGES, MANUAL }
}
module.exports = { createBot, extractText, senderInfo, parseCommand, MENU_IMAGES, MANUAL, BOT_NAME }
