'use strict'
const crypto = require('crypto')

// Provider chain ported from BAYMAX play/video engines, no-key endpoints only.
// Live-tested 2026-12-30 from this VM: several public APIs closed connections,
// so providers race in parallel groups and the first valid file wins; iTunes/
// Deezer preview + YouTube link is the last-resort fallback. Override/extend
// with MUSIC_APIS="https://host/api?url={url},..." and MUSIC_VIDEO_APIS.
const AUDIO_APIS = [
  'https://eliteprotech-apis.zone.id/ytmp3?url={url}',
  'https://api.vreden.my.id/api/v1/download/youtube/audio?url={url}&quality=128',
  'https://api.siputzx.my.id/api/dl/youtube/mp3?url={url}',
  'https://api.ryzendesu.vip/api/downloader/ytmp3?url={url}',
  'https://api.agatz.xyz/api/ytmp3?url={url}',
  'https://api.davidcyriltech.my.id/download/ytmp3?url={url}',
  'https://apis.davidcyriltech.my.id/youtube/mp3?url={url}',
  'https://api.paxsenix.biz.id/dl/ytmp3?url={url}',
  'https://api.zenzxz.my.id/api/downloader/ytmp3?url={url}',
  'https://widipe.com/download/ytdl?url={url}',
  'https://api.nekolabs.my.id/downloader/youtube/v1?url={url}&format=mp3',
  'https://api.dreaded.site/api/ytdl/audio?url={url}'
]
const YT_ID_RE = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?v=)([A-Za-z0-9_-]{11})/i
const MAX_BYTES = 49 * 1024 * 1024 // Telegram bot upload limit is 50MB
const HEADERS = { 'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36', accept: '*/*' }
const cache = new Map()

function sniffAudio(buf) {
  if (!buf || buf.length < 12) return null
  if (buf.subarray(0, 3).toString('latin1') === 'ID3') return 'audio/mpeg'
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg'
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4'
  if (buf.subarray(0, 4).toString('latin1') === 'OggS') return 'audio/ogg'
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF') return 'audio/wav'
  if (buf[0] === 0x1a && buf[1] === 0x45) return 'audio/webm'
  return null
}
function isVideoBuffer(buf) {
  if (!buf || buf.length < 1024) return false
  return buf.subarray(4, 8).toString('ascii') === 'ftyp' || buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
}
function bestMediaLink(root, kind) {
  const found = []
  const walk = (node, key, depth) => {
    if (depth > 6 || node == null) return
    if (typeof node === 'string') {
      if (!/^https?:\/\//i.test(node)) return
      if (/\.(?:jpe?g|png|webp|gif|svg)(?:\?|$)/i.test(node)) return
      if (/(?:youtube\.com|youtu\.be|ytimg\.com)(?!.*\.(?:mp3|m4a|mp4|webm))/i.test(node) && !/googlevideo/i.test(node)) return
      let score = 0
      if (kind === 'audio' && /\.(?:mp3|m4a|opus|ogg|webm|wav)(?:\?|$)/i.test(node)) score += 5
      if (kind === 'video' && /\.(?:mp4|webm|mkv)(?:\?|$)/i.test(node)) score += 5
      if (/download|dl|audio|video|dlink|file|url/i.test(key)) score += 3
      if (/thumb|image|cover|poster|icon/i.test(key)) score -= 6
      found.push({ url: node, score })
      return
    }
    if (Array.isArray(node)) return node.forEach((x) => walk(x, key, depth + 1))
    if (typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1)
  }
  walk(root, '', 0)
  found.sort((a, b) => b.score - a.score)
  return found[0] && found[0].score > -1 ? found[0].url : ''
}
async function fetchBuf(url, { timeoutMs = 60000, fetchImpl = globalThis.fetch, max = MAX_BYTES } = {}) {
  const r = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const len = Number(r.headers.get('content-length') || 0)
  if (len > max) throw new Error('file too large for Telegram (50MB)')
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > max) throw new Error('file too large for Telegram (50MB)')
  return buf
}
async function fetchJson(url, { timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  const r = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}
function findVideoRenderer(node, out) {
  if (!node || typeof node !== 'object') return
  if (node.videoRenderer?.videoId) { out.push(node.videoRenderer); return }
  for (const v of Object.values(node)) findVideoRenderer(v, out)
}
async function searchTrack(query, { fetchImpl = globalThis.fetch } = {}) {
  const id = String(query).match(YT_ID_RE)?.[1]
  if (id) return { id, title: 'YouTube track', artist: '', url: `https://www.youtube.com/watch?v=${id}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }
  // XCASPER YouTube Music search (BAYMAX primary)
  try {
    const data = await fetchJson(`https://ytm.xcasper.space/api/search?q=${encodeURIComponent(query)}`, { timeoutMs: 6000, fetchImpl })
    const hit = (data?.results || []).find((x) => x?.videoId && ['song', 'video'].includes(String(x.type || '').toLowerCase()))
    if (hit) return { id: hit.videoId, title: hit.title || query, artist: (hit.artists || []).map((a) => a?.name).filter(Boolean).join(', '), url: `https://www.youtube.com/watch?v=${hit.videoId}`, thumb: hit.thumbnail || `https://i.ytimg.com/vi/${hit.videoId}/hqdefault.jpg` }
  } catch {}
  // YouTube Innertube search fallback
  const r = await fetchImpl('https://www.youtube.com/youtubei/v1/search?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': HEADERS['user-agent'], 'x-youtube-client-name': '1', 'x-youtube-client-version': '2.20240101.00.00' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20240101.00.00', hl: 'en', gl: 'US' } }, query }),
    signal: AbortSignal.timeout(20000)
  })
  if (!r.ok) throw new Error(`YouTube search HTTP ${r.status}`)
  const found = []
  findVideoRenderer((await r.json()).contents, found)
  if (!found.length) throw new Error('No song found')
  const v = found[0]
  return { id: v.videoId, title: v.title?.runs?.map((x) => x.text).join('') || query, artist: v.ownerText?.runs?.[0]?.text || '', url: `https://www.youtube.com/watch?v=${v.videoId}`, thumb: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` }
}
async function providerAudio(template, track, fetchImpl) {
  const url = template.replace('{url}', encodeURIComponent(track.url))
  const first = await fetchBuf(url, { timeoutMs: 20000, fetchImpl })
  if (sniffAudio(first) && first.length > 100 * 1024) return { buffer: first, mime: sniffAudio(first), provider: new URL(url).hostname }
  const json = JSON.parse(first.toString('utf8'))
  const link = bestMediaLink(json, 'audio')
  if (!link) throw new Error('no download link')
  const buf = await fetchBuf(link, { timeoutMs: 90000, fetchImpl })
  if (!sniffAudio(buf) || buf.length < 100 * 1024) throw new Error('invalid audio')
  return { buffer: buf, mime: sniffAudio(buf), provider: new URL(url).hostname }
}
async function downloadAudio(track, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const errors = []
  // XCASPER direct first (fast when up)
  try {
    const buf = await fetchBuf(`https://ytm.xcasper.space/api/download/${encodeURIComponent(track.id)}`, { timeoutMs: 90000, fetchImpl })
    if (sniffAudio(buf) && buf.length > 100 * 1024) return { buffer: buf, mime: sniffAudio(buf), provider: 'ytm.xcasper.space' }
    throw new Error('invalid audio')
  } catch (e) { errors.push(`xcasper: ${e.message}`) }
  const apis = [...String(env.MUSIC_APIS || '').split(',').map((x) => x.trim()).filter(Boolean), ...AUDIO_APIS]
  for (let i = 0; i < apis.length; i += 6) {
    const group = apis.slice(i, i + 6).map((t) => providerAudio(t, track, fetchImpl).catch((e) => { errors.push(`${new URL(t).hostname}: ${e.message}`); throw e }))
    try { return await Promise.any(group) } catch {}
  }
  throw new Error(`audio providers failed: ${errors.slice(0, 4).join(' | ')}`)
}
const SAVETUBE_KEY = Buffer.from('C5D58EF67A7584E4A29F6C35BBC4EB12', 'hex')
async function savetubeVideo(track, fetchImpl) {
  const headers = { 'content-type': 'application/json', origin: 'https://yt.savetube.me', 'user-agent': HEADERS['user-agent'] }
  const cdn = (await fetchJson('https://media.savetube.vip/api/random-cdn', { fetchImpl }))?.cdn
  if (!cdn) throw new Error('SaveTube CDN unavailable')
  const infoR = await fetchImpl(`https://${cdn}/v2/info`, { method: 'POST', headers, body: JSON.stringify({ url: track.url }), signal: AbortSignal.timeout(30000) })
  const info = await infoR.json().catch(() => null)
  if (!info?.data) throw new Error('SaveTube info failed')
  const raw = Buffer.from(info.data, 'base64')
  const decipher = crypto.createDecipheriv('aes-128-cbc', SAVETUBE_KEY, raw.subarray(0, 16))
  const meta = JSON.parse(Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString())
  const dlR = await fetchImpl(`https://${cdn}/download`, { method: 'POST', headers, body: JSON.stringify({ downloadType: 'video', quality: '360', key: meta.key }), signal: AbortSignal.timeout(30000) })
  const dl = await dlR.json().catch(() => null)
  if (!dl?.data?.downloadUrl) throw new Error('SaveTube download link failed')
  const buf = await fetchBuf(dl.data.downloadUrl, { timeoutMs: 120000, fetchImpl })
  if (!isVideoBuffer(buf)) throw new Error('invalid video')
  return { buffer: buf, provider: 'savetube' }
}
async function downloadVideo(track, { fetchImpl = globalThis.fetch } = {}) {
  const errors = []
  try {
    const buf = await fetchBuf(`https://ytv.xcasper.space/api/download/${encodeURIComponent(track.id)}?format=mp4&quality=360`, { timeoutMs: 120000, fetchImpl })
    if (isVideoBuffer(buf)) return { buffer: buf, provider: 'ytv.xcasper.space' }
    throw new Error('invalid video')
  } catch (e) { errors.push(`xcasper: ${e.message}`) }
  try { return await savetubeVideo(track, fetchImpl) } catch (e) { errors.push(`savetube: ${e.message}`) }
  throw new Error(`video providers failed: ${errors.join(' | ')}`)
}
async function previewAudio(query, { fetchImpl = globalThis.fetch } = {}) {
  try {
    const data = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=1`, { timeoutMs: 6000, fetchImpl })
    const hit = data?.results?.[0]
    if (hit?.previewUrl) return { url: hit.previewUrl, title: hit.trackName, artist: hit.artistName, provider: 'itunes-preview' }
  } catch {}
  const data = await fetchJson(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=1`, { timeoutMs: 6000, fetchImpl })
  const hit = data?.data?.[0]
  if (hit?.preview) return { url: hit.preview, title: hit.title, artist: hit.artist?.name || '', provider: 'deezer-preview' }
  throw new Error('no preview available')
}
async function getSong(query, opts = {}) {
  const key = String(query).toLowerCase().trim()
  if (cache.has(key)) return cache.get(key)
  let track
  try {
    track = await searchTrack(query, opts)
  } catch (e) {
    const preview = await previewAudio(query, opts)
    return { track: { title: preview.title || query, artist: preview.artist || '', url: '' }, audio: null, audioError: e.message, video: null, videoError: e.message, preview }
  }
  const [audio, video] = await Promise.allSettled([downloadAudio(track, opts), downloadVideo(track, opts)])
  const result = {
    track,
    audio: audio.status === 'fulfilled' ? audio.value : null,
    audioError: audio.status === 'rejected' ? audio.reason.message : null,
    video: video.status === 'fulfilled' ? video.value : null,
    videoError: video.status === 'rejected' ? video.reason.message : null
  }
  if (!result.audio) {
    try { result.preview = await previewAudio(query, opts) } catch (e) { result.previewError = e.message }
  }
  if (result.audio || result.video || result.preview) cache.set(key, result)
  return result
}
module.exports = { AUDIO_APIS, sniffAudio, isVideoBuffer, bestMediaLink, searchTrack, downloadAudio, downloadVideo, previewAudio, getSong, MAX_BYTES }
