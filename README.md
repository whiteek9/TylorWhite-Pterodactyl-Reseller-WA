# 👑 Tylor White Pterodactyl reseller — WhatsApp version

WhatsApp bot that sells and auto-creates Pterodactyl panel servers.
Same work as the Telegram reseller, adapted to WhatsApp text commands.
**Owner = the person hosting the bot** (the bot links to the owner's
WhatsApp number). Owner/credit: **Tylor White**.

- Monthly **$1.50** (KES 195) — 512MB RAM · 2GB disk · 50% CPU
- Lifetime **$10** (KES 1,300) — 1GB RAM · 5GB disk · 100% CPU
- Payment: M-Pesa **0703247129** / PayPal, owner approves, panel auto-created

## Setup on Pterodactyl (step by step)

1. Create a server with a Node.js egg (SPARTA-28: egg **15**, location **1**),
   or import `egg-tylorwhite-pterodactyl-reseller-wa.json`.
2. Upload `TylorWhite-Pterodactyl-Reseller-WA.zip`, Unarchive it in Files.
   `package.json` + `src/` must be in the root.
3. Start the server. First run prompts in the console, in order:
   - **OWNER WhatsApp number** with country code (e.g. `+254712345678`)
   - **Pterodactyl Application API key** (Admin → Application API;
     Servers + Users Read&Write, Nodes/Allocations/Locations/Eggs Read)
   - **Payment info** (blank = M-Pesa 0703247129 / PayPal default)
   Panel URL defaults to `https://panel.sparta28-panel.boxd.sh`,
   egg 15, location 1. Answers save to `data/config.json` (mode 0600).
4. The console prints a **pairing code** in a big box. On the owner phone:
   WhatsApp → Settings → Linked devices → Link a device →
   *Link with phone number instead* → enter the code.
5. Once linked, the bot DMs the owner:
   > 👑 Tylor White Pterodactyl reseller is up and running successfully ✅
6. Buyers DM the owner number and send `.menu` / `.buy monthly`.

Env vars (`.env.example`) can replace the prompts: `OWNER_NUMBER`,
`PTERODACTYL_API_KEY`, `PTERODACTYL_URL`, `PTERO_EGG_ID`,
`PTERO_LOCATION_ID`, `PAYMENT_INFO`, `MPESA_NUMBER`, `USD_KES_RATE`.

> ⚠️ Keep `data/` safe: it holds the WhatsApp session (`data/auth`),
> config with API key, and the sales database. Deleting `data/auth`
> means pairing again. Never share session files — they are a login.

## Commands

| Command | Who | What |
|---|---|---|
| `.menu` | all | Image menu + commands |
| `.buy monthly` / `.buy lifetime` | all (DM) | Order: server name → password → mpesa/paypal → proof |
| `.myservers` | all | Your servers + expiry |
| `.manual [1-6]` | all | Step-by-step panel guide |
| `.music <song>` | all | Audio + video |
| `.recent movie\|tv\|series` | all | Latest releases |
| `.checkwa +2547…` | all | 🟢 running / 🔴 likely banned / ⚪ not on WhatsApp |
| `.id` | all | Your number + role |
| `.chat <msg>`, `.chatbot on/off` | all | AI chat |
| `.create` | premium | 1 free lifetime server (cannot sell) |
| `.approve ord1` / `.reject ord1` | admin | Approve payment proof → auto-create |
| `.issue 2547… lifetime [ram disk cpu]` | admin | Issue free panel |
| `.pending` | admin | Pending orders |
| `.botservers` / `.allservers` | admin | Bot-created / all panel servers |
| `.allusers` / `.users` | admin | Panel users / bot user stats |
| `.deleteserver 2547…` | admin | Delete user's bot server(s), confirm yes |
| `.ban 2547… [reason]` / `.unban` | admin | Ban spammers |
| `.addprem/.delprem 2547…` | owner | Premium role |
| `.addowner/.delowner 2547…` | owner | Co-owner (create + sell + admin) |
| `.addadmin/.deladmin 2547…` | owner | Admin role |

Examples: `.issue 254712345678 lifetime 2048 10240 200` (2GB/10GB/2 cores),
`.music Burna Boy Last Last`, `.checkwa +263778817765`.

## Notes / limits

- M-Pesa is a personal number: no STK PIN prompt (needs Paybill/Till +
  Daraja). Owner verifies code/amount in SMS before `.approve`.
- `.checkwa` uses the bot's own linked socket (`onWhatsApp` + profile/
  device signals). "Likely banned" is a signature, not an official
  WhatsApp verdict; fully banned/removed numbers read as not on WhatsApp.
- Music uses public no-key providers with preview fallback; full-track
  success depends on provider/host availability.
- Anti-zombie watchdog reconnects after 30 min of silence (login kept).
- One linked device session per number; don't run two copies at once.

Run tests: `npm test`
