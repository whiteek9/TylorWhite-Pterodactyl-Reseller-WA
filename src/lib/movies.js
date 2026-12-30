'use strict'
// Recent movies / TV / series from free public APIs (no key):
// - Movies: Apple iTunes top movies RSS
// - TV Shows: TVMaze today's schedule
// - Series: TVMaze running scripted shows, newest premieres first
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}
async function recentMovies(limit = 10) {
  const data = await getJson(`https://itunes.apple.com/us/rss/topmovies/limit=${limit}/json`)
  return (data.feed?.entry || []).map((e) => ({
    title: e['im:name']?.label || 'Unknown',
    year: (e['im:releaseDate']?.label || '').slice(0, 4),
    genre: e.category?.attributes?.label || '',
    link: e.link?.[0]?.attributes?.href || e.id?.label || ''
  }))
}
async function recentTv(limit = 10) {
  const today = new Date().toISOString().slice(0, 10)
  const data = await getJson(`https://api.tvmaze.com/schedule?country=US&date=${today}`)
  const seen = new Set(); const out = []
  for (const ep of data) {
    const show = ep.show || {}
    if (!show.name || seen.has(show.id)) continue
    seen.add(show.id)
    out.push({ title: show.name, year: (show.premiered || '').slice(0, 4), genre: (show.genres || []).join(', '), link: show.url || '', extra: `S${ep.season} E${ep.number} today` })
    if (out.length >= limit) break
  }
  return out
}
async function recentSeries(limit = 10) {
  const pages = await Promise.all([0, 1, 2, 3].map((p) => getJson(`https://api.tvmaze.com/shows?page=${p}`).catch(() => [])))
  return pages.flat()
    .filter((s) => s.status === 'Running' && s.type === 'Scripted' && s.premiered)
    .sort((a, b) => String(b.premiered).localeCompare(String(a.premiered)))
    .slice(0, limit)
    .map((s) => ({ title: s.name, year: String(s.premiered).slice(0, 4), genre: (s.genres || []).join(', '), link: s.url || '', extra: s.rating?.average ? `⭐ ${s.rating.average}` : '' }))
}
async function recent(kind, limit = 10) {
  if (kind === 'movie') return recentMovies(limit)
  if (kind === 'tv') return recentTv(limit)
  return recentSeries(limit)
}
module.exports = { recent, recentMovies, recentTv, recentSeries }
