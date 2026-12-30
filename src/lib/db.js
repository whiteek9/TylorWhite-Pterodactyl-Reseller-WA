'use strict'
const fs = require('fs')
const path = require('path')

const DEFAULTS = { users: {}, admins: [], premiums: [], owners: [], bans: {}, orders: {}, servers: {}, settings: {}, counters: { order: 0, server: 0 } }

function createDb(file) {
  let data = structuredClone(DEFAULTS)
  try { data = { ...structuredClone(DEFAULTS), ...JSON.parse(fs.readFileSync(file, 'utf8')) } } catch {}
  let timer = null
  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, file)
  }
  function saveSoon() { clearTimeout(timer); timer = setTimeout(() => { try { save() } catch (e) { console.error('[db]', e.message) } }, 250) }
  return { data, save, saveSoon, file }
}
module.exports = { createDb, DEFAULTS }
