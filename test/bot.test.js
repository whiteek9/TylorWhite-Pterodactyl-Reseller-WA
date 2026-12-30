'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { PLANS, planResources, expiryFor } = require('../src/lib/plans')
const { createDb } = require('../src/lib/db')
const { createBot, parseCommand, senderInfo, extractText } = require('../src/bot')
const { normalizeNumber, isValidNumber, mergeConfig, envConfig } = require('../src/lib/config')

const OWNER = '254700000001'
function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-wa-'))
  const db = createDb(path.join(dir, 'db.json'))
  const cfg = { ownerNumber: OWNER, panelUrl: 'https://panel.example.com', panelApiKey: 'k', eggId: 15, locationId: 1, mpesaNumber: '0703247129', paypalEmail: '2510899@students.kcau.ac.ke', usdKesRate: 130, paymentInfo: 'M-Pesa: 0703247129', plans: { monthly: { memory: 512, disk: 2048, cpu: 50 }, lifetime: { memory: 1024, disk: 5120, cpu: 100 } } }
  const sent = []
  let seq = 0
  const sock = {
    sendMessage: async (jid, content) => { sent.push({ jid, content }); return { key: { id: `m${++seq}` } } },
    onWhatsApp: async (jid) => (jid.startsWith('2547123') ? [{ exists: true, jid }] : []),
    profilePictureUrl: async () => 'https://example.com/pic.jpg',
    fetchStatus: async () => ({ status: 'Hey there' }),
    getUSyncDevices: async () => [{}, {}]
  }
  let serverSeq = 0
  const panel = {
    configured: () => true,
    validate: async () => ({ ok: true }),
    ensureUser: async ({ userId, customPassword }) => ({ user: { id: 7, username: `wa${userId}` }, password: customPassword || 'gen-pass-1', created: true }),
    createServer: async ({ name }) => ({ id: ++serverSeq, identifier: `abc${serverSeq}`, name }),
    listServers: async () => [{ id: 1, name: 'BotSrv', identifier: 'abc1', limits: { memory: 1024, disk: 5120, cpu: 100 }, relationships: { user: { attributes: { username: 'wa1' } } } }],
    listUsers: async () => [{ id: 7, username: 'wa2547', email: 'wa@x.local', external_id: '254712345678', relationships: { servers: { data: [{}] } } }],
    suspend: async () => {}, unsuspend: async () => {}, deleteServer: async () => {}
  }
  const bot = createBot({
    sock, db, cfg, panel,
    music: { getSong: async () => ({ track: { title: 'Song', artist: 'Artist', url: 'https://youtu.be/x' }, audio: { buffer: Buffer.alloc(10), mime: 'audio/mpeg' }, video: { buffer: Buffer.alloc(10) } }) },
    movies: { recent: async () => [{ title: 'Film', year: '2026', genre: 'Drama', link: 'https://example.com' }] },
    chatbot: { askChatbot: async () => ({ answer: 'hello from bot' }) }
  })
  return { bot, db, cfg, sent, sock }
}
const dm = (number, text, extra = {}) => ({ key: { remoteJid: `${number}@s.whatsapp.net`, fromMe: false, id: `in${Math.random()}` }, pushName: 'User', message: { conversation: text }, ...extra })
const lastText = (sent) => sent.at(-1)?.content?.text || sent.at(-1)?.content?.caption || ''

test('plans caps and expiry', () => {
  assert.equal(PLANS.monthly.priceUsd, 1.5); assert.equal(PLANS.lifetime.priceUsd, 10)
  assert.deepEqual(planResources('monthly', {}), { memory: 512, disk: 2048, cpu: 50 })
  assert.deepEqual(planResources('lifetime', {}), { memory: 1024, disk: 5120, cpu: 100 })
  assert.equal(expiryFor('lifetime'), null)
})

test('config number normalization and defaults', () => {
  assert.equal(normalizeNumber('+254 712-345-678'), '254712345678')
  assert.equal(isValidNumber('+254712345678'), true)
  assert.equal(isValidNumber('0712345678'), false)
  const cfg = mergeConfig({ ownerNumber: '254700000001' }, envConfig())
  assert.equal(cfg.panelUrl, 'https://panel.sparta28-panel.boxd.sh')
  assert.equal(cfg.eggId, 15); assert.equal(cfg.locationId, 1)
})

test('command parsing and LID-safe sender info', () => {
  assert.deepEqual(parseCommand('.buy monthly'), { cmd: 'buy', args: ['monthly'], argText: 'monthly' })
  assert.equal(parseCommand('hello'), null)
  const lidMsg = { key: { remoteJid: '12345@lid', remoteJidAlt: '254712345678@s.whatsapp.net', fromMe: false }, message: { conversation: '.id' } }
  const info = senderInfo(lidMsg)
  assert.equal(info.id, '254712345678')
  assert.equal(info.replyJid, '254712345678@s.whatsapp.net')
  assert.equal(extractText({ message: { imageMessage: { caption: 'QK12ABC' } } }), 'QK12ABC')
})

test('menu sends image with caption', async () => {
  const { bot, sent } = harness()
  await bot.handleMessage(dm('254712345678', '.menu'))
  assert.ok(sent.at(-1).content.image?.url.match(/image2url|catbox/))
  assert.match(sent.at(-1).content.caption, /Tylor White Pterodactyl reseller/)
  assert.match(sent.at(-1).content.caption, /\.buy monthly/)
})

test('buy flow mpesa proof then owner approve provisions', async () => {
  const { bot, db, sent } = harness()
  const buyer = '254712345678'
  await bot.handleMessage(dm(buyer, '.buy monthly'))
  await bot.handleMessage(dm(buyer, 'My Cool Server'))
  await bot.handleMessage(dm(buyer, 'mypassword123'))
  assert.match(lastText(sent), /mpesa.*paypal/i)
  await bot.handleMessage(dm(buyer, 'mpesa'))
  await bot.handleMessage(dm(buyer, '0712345678'))
  assert.match(lastText(sent), /KES 195/)
  assert.match(lastText(sent), /0703247129/)
  await bot.handleMessage(dm(buyer, 'QK12ABC345'))
  const order = Object.values(db.data.orders)[0]
  assert.equal(order.status, 'pending')
  assert.ok(sent.some((x) => x.jid === `${OWNER}@s.whatsapp.net` && /New payment proof/.test(x.content.text || '')))
  await bot.handleMessage(dm(OWNER, `.approve ${order.id}`))
  assert.equal(db.data.orders[order.id].status, 'completed')
  assert.equal(Object.keys(db.data.servers).length, 1)
  assert.ok(sent.some((x) => x.jid === `${buyer}@s.whatsapp.net` && /Your panel is ready/.test(x.content.text || '') && /mypassword123/.test(x.content.text)))
  // double approve: no duplicate
  await bot.handleMessage(dm(OWNER, `.approve ${order.id}`))
  assert.equal(Object.keys(db.data.servers).length, 1)
})

test('premium create once, issue, roles, users lists', async () => {
  const { bot, db, sent } = harness()
  await bot.handleMessage(dm(OWNER, '.addprem 254799999999'))
  assert.deepEqual(db.data.premiums, ['254799999999'])
  await bot.handleMessage(dm('254799999999', '.create'))
  await bot.handleMessage(dm('254799999999', 'PremSrv'))
  await bot.handleMessage(dm('254799999999', 'auto'))
  assert.equal(Object.keys(db.data.servers).length, 1)
  await bot.handleMessage(dm('254799999999', '.create'))
  assert.match(lastText(sent), /1 free server/)
  await bot.handleMessage(dm(OWNER, '.issue 254788888888 lifetime 2048 10240 200'))
  assert.equal(Object.keys(db.data.servers).length, 2)
  await bot.handleMessage(dm(OWNER, '.users'))
  assert.match(lastText(sent), /Total ever accessed/)
  await bot.handleMessage(dm(OWNER, '.allusers'))
  assert.match(lastText(sent), /All Users in panel/)
  await bot.handleMessage(dm(OWNER, '.allservers'))
  assert.match(lastText(sent), /All Servers/)
  await bot.handleMessage(dm('254711111111', '.issue 254700000000 lifetime'))
  assert.match(lastText(sent), /Admins only/)
})

test('checkwa, manual, music, recent, id, ban', async () => {
  const { bot, sent } = harness()
  await bot.handleMessage(dm('254712345678', '.checkwa +254712345678'))
  assert.match(lastText(sent), /RUNNING/)
  await bot.handleMessage(dm('254712345678', '.checkwa +254700000000'))
  assert.match(lastText(sent), /NOT ON WHATSAPP/)
  await bot.handleMessage(dm('254712345678', '.manual 2'))
  assert.match(lastText(sent), /Manual 2\/6/)
  await bot.handleMessage(dm('254712345678', '.music Shape of You'))
  assert.ok(sent.some((x) => x.content.audio))
  await bot.handleMessage(dm('254712345678', '.recent movie'))
  assert.match(lastText(sent), /Latest Movies/)
  await bot.handleMessage(dm(OWNER, '.ban 254766666666 spam'))
  const before = sent.length
  await bot.handleMessage(dm('254766666666', '.menu'))
  assert.equal(sent.length, before)
})

test('delete server by user id with confirm', async () => {
  const { bot, db, sent } = harness()
  await bot.handleMessage(dm(OWNER, '.issue 254755555555 monthly'))
  assert.equal(Object.keys(db.data.servers).length, 1)
  await bot.handleMessage(dm(OWNER, '.deleteserver 254755555555'))
  assert.match(lastText(sent), /Reply \*yes\*/)
  await bot.handleMessage(dm(OWNER, 'yes'))
  assert.equal(Object.keys(db.data.servers).length, 0)
})
