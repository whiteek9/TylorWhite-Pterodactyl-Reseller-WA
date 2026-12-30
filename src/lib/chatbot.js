'use strict'
// Chatbot ported from White MD/BAYMAX idea: OpenAI-compatible key if set,
// else the free Pollinations provider BAYMAX used, else a friendly fallback.
async function askChatbot(prompt, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const text = String(prompt || '').trim()
  if (!text) throw new Error('A message is required')
  const errors = []
  if (env.OPENAI_API_KEY) {
    try {
      const base = String(env.OPENAI_API_URL || 'https://api.openai.com/v1').replace(/\/+$/, '')
      const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
      const r = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: env.OPENAI_MODEL || 'gpt-4o-mini', messages: [{ role: 'system', content: 'You are the friendly assistant for TylorWhite Pterodactyl reseller. Be concise and helpful.' }, { role: 'user', content: text }] }),
        signal: AbortSignal.timeout(30000)
      })
      if (!r.ok) throw new Error(`OpenAI HTTP ${r.status}`)
      const data = await r.json()
      const answer = data?.choices?.[0]?.message?.content?.trim()
      if (answer) return { answer, provider: 'openai' }
      throw new Error('OpenAI empty answer')
    } catch (e) { errors.push(e.message) }
  }
  try {
    const r = await fetchImpl(`https://text.pollinations.ai/${encodeURIComponent(text)}?model=openai`, { signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw new Error(`Pollinations HTTP ${r.status}`)
    const answer = (await r.text()).trim()
    if (answer && !answer.startsWith('{"error')) return { answer, provider: 'pollinations' }
    throw new Error('Pollinations empty answer')
  } catch (e) { errors.push(e.message) }
  return { answer: fallbackAnswer(text), provider: 'fallback', errors }
}
function fallbackAnswer(text) {
  const q = text.toLowerCase()
  if (/\b(hi|hello|hey|habari|jambo)\b/.test(q)) return '👋 Hello! I can help with panels: Monthly is $1.50/month, Lifetime is $10. Send .buy to order, or .music <song>.'
  if (/price|cost|plan|bei/.test(q)) return '💰 Plans: Monthly $1.50/month · Lifetime $10 once. Send .buy to order.'
  if (/pay|mpesa|paypal/.test(q)) return '💳 Send .buy, choose a plan, and payment details will be shown. Then send your proof here.'
  if (/music|song|wimbo/.test(q)) return '🎵 Send .music <song name> — I will send audio and video.'
  return '🤖 I am here to help with panel servers, plans and music. Try asking about prices, or send .menu. (AI provider is temporarily unavailable.)'
}
module.exports = { askChatbot, fallbackAnswer }
