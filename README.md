# PHYSIORehab Center — GBP AI Auto-Pilot

A private Google Business Profile automation dashboard for **PHYSIORehab Center** (Dr. Shoaib Rana, BPT, MPT Ortho), running on **Netlify** with **Gemini AI**.

| Feature | How it works |
|---|---|
| Review Auto-Pilot | Every 6 h: 4★–5★ reviews get an AI reply published automatically. 1★–3★ are **always held** for your approval and trigger an alert |
| AI Posts | Mon & Thu 10 AM IST keyword posts · Saturday 6 PM IST "Free Sunday Medical & Assessment Camp" event post |
| Sandbox / Preview | Test AI replies and posts with sample reviews **before** Google approves your API access |
| Competitor gap | Paste a competitor's GBP text, get missing keywords, categories and a new description |
| Security | PIN lock (`DASHBOARD_PIN`); every secret lives only in Netlify env vars, read inside functions |

---

## 1. Files

```
index.html                         Dashboard (only file published as a web page)
netlify.toml                       Build, cron schedules, security headers
package.json                       One dependency: @netlify/blobs (stores settings & queue)
netlify/lib/core.mjs               Shared logic: Google APIs, Gemini, prompts, storage
netlify/functions/auto-reply.mjs   Scheduled: every 6 hours
netlify/functions/weekly-post.mjs  Scheduled: Mon/Thu 10 AM + Sat 6 PM IST
netlify/functions/manual-action.mjs  Dashboard API at /api/action
```

> **Why `@netlify/blobs`?** The held-review queue, your toggles (sandbox, tone, auto-reply) and the activity log must survive between function runs. Netlify Blobs is Netlify's built-in storage, needs zero setup, and is free on all plans. Everything else uses native `fetch`.

---

## 2. Deploy to Netlify (10 minutes)

1. Put these files in a **private** GitHub repo (keep the folder structure exactly).
2. Netlify → **Add new site → Import an existing project** → pick the repo.
   Build settings are read from `netlify.toml`; you don't need to change anything.
3. Before the first deploy, add environment variables (next section). At minimum: `DASHBOARD_PIN` and `GEMINI_API_KEY`.
4. Deploy. Open your site URL and unlock with your PIN.
5. You're in **Sandbox Mode**. Go to *Reviews* → **✨ AI draft** on a sample review, and *AI Posts* → **Generate post**, to test Gemini right away.

> Changing environment variables requires a **redeploy** (Deploys → Trigger deploy → Deploy site) before functions see the new values.

---

## 3. Environment variables

Netlify → **Site configuration → Environment variables → Add a variable**. Scope: *Functions* (or All).

| Variable | Required | Example / notes |
|---|---|---|
| `DASHBOARD_PIN` | ✅ | 6–10 digits. Don't use 1234 or your phone number |
| `GEMINI_API_KEY` | ✅ | From <https://aistudio.google.com/apikey> |
| `GEMINI_MODEL` | optional | Default `gemini-2.5-flash`. Change any time, e.g. a newer Flash model, with no code edit |
| `GOOGLE_CLIENT_ID` | for Live | OAuth client (step 4) |
| `GOOGLE_CLIENT_SECRET` | for Live | OAuth client (step 4) |
| `GOOGLE_REFRESH_TOKEN` | for Live | From OAuth Playground (step 4) |
| `GBP_ACCOUNT_ID` | for Live | Digits only, e.g. `112233445566778899000` |
| `GBP_LOCATION_IDS` | for Live | `pillokhri:111…,pallavpuram:222…,saket:333…` |
| `ALERT_WEBHOOK_URL` | optional | Receives a JSON POST when a 1★–3★ review arrives (Make.com / Zapier / Pabbly → WhatsApp, Telegram, email) |
| `WHATSAPP_TOKEN` | optional | Meta WhatsApp Cloud API permanent token |
| `WHATSAPP_PHONE_NUMBER_ID` | optional | Cloud API sender phone-number ID |
| `ALERT_WHATSAPP_TO` | optional | Default `917818003432` |
| `WHATSAPP_API_VERSION` | optional | Default `v23.0` |
| `POST_IMAGE_URL` | optional | Public **https** JPG/PNG (≥ 400×300) attached to every post |
| `MAX_AUTO_REPLIES_PER_RUN` | optional | Default `8` (keeps each run under Netlify's 30 s limit) |
| `GEMINI_THINKING_BUDGET` | optional | Leave empty. Set only if you switch to a model that needs it |
| `AUTOMATION_PAUSED` | optional | `true` = emergency stop for all scheduled automation |

---

## 4. Google Cloud: OAuth2 refresh token

Use the **same Google account that owns/manages the three PHYSIORehab Center profiles**.

### 4.1 Project and APIs
1. Go to <https://console.cloud.google.com/> → create a project, e.g. `physiorehab-gbp`.
2. **APIs & Services → Library**, enable all three:
   - **My Business Account Management API**
   - **My Business Business Information API**
   - **Google My Business API** (v4: reviews, replies, localPosts)

   You'll only see some of these after GBP API access is approved (section 5). Enable whatever is visible now and the rest after approval.

### 4.2 OAuth consent screen
1. **APIs & Services → OAuth consent screen** (or *Google Auth Platform → Branding/Audience*).
2. User type: **External**. App name: `PHYSIORehab GBP`. Add your email as support and developer contact.
3. Scope: `https://www.googleapis.com/auth/business.manage`
4. Add your Google account as a **Test user**.
5. ⚠️ **Important:** while the app's publishing status is *Testing*, refresh tokens **expire after 7 days**. Click **Publish app → In production**. For your own account you don't need Google verification: you'll see an "unverified app" warning once, and you click *Advanced → Continue*.

### 4.3 OAuth client
1. **Credentials → Create credentials → OAuth client ID** → type **Web application**.
2. Authorized redirect URI: `https://developers.google.com/oauthplayground`
3. Copy the **Client ID** and **Client secret**, and save them as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in Netlify.

### 4.4 Get the refresh token
1. Open <https://developers.google.com/oauthplayground>.
2. ⚙️ (top-right) → tick **Use your own OAuth credentials** → paste the Client ID and secret.
3. Left box "Input your own scopes": `https://www.googleapis.com/auth/business.manage` → **Authorize APIs** → sign in with the clinic Google account → Allow.
4. **Exchange authorization code for tokens** → copy the **Refresh token** → save it as `GOOGLE_REFRESH_TOKEN` in Netlify → redeploy.

### 4.5 Find account and location IDs (after API approval)
Dashboard → **Settings → 🔎 Find my account & location IDs**. It lists your account and each location with its ID. Save them:

```
GBP_ACCOUNT_ID   = 112233445566778899000
GBP_LOCATION_IDS = pillokhri:1234567890123456789,pallavpuram:2345678901234567890,saket:3456789012345678901
```
Redeploy, then press **🩺 Test Google & Gemini**.

---

## 5. Google Business Profile API access (Basic API Access)

Every Business Profile API has a quota of **0** until Google approves you. Calls fail with `429 / quota` errors until then, which is why Sandbox Mode exists.

1. Check the prerequisites at <https://developers.google.com/my-business/content/prereqs>. In short: a **verified** Business Profile that has been active for a while (Google currently asks for 60+ days), a website that matches the business, and a Google Cloud project.
2. Submit the **GBP API access request form** linked from that page (choose *Application for Basic API Access*). Use the same email as the Cloud project owner and give the project number from Cloud console → Project settings.
3. Approval usually takes a few days to a few weeks and arrives by email. Then check **APIs & Services → Quotas**: the My Business APIs should show non-zero quota (for example 300 QPM).
4. Enable any of the three APIs you couldn't see before (4.1).

**Until approval:** keep Sandbox ON. Scheduled `weekly-post` still generates posts on schedule and saves them to **Post history**, so you can tap **📋 Copy** and paste them into Google manually.

---

## 6. Going live

1. All Google variables set, redeployed, and **🩺 Test** shows ✅ for Google and Gemini.
2. **Settings → turn Sandbox OFF** → confirm.
3. Press **⟳ Sync reviews now** on Overview to run a first pass.
4. From now on:
   - `auto-reply` runs at 05:30, 11:30, 17:30 and 23:30 IST.
   - `weekly-post` runs Mon & Thu 10:00 AM and Sat 6:00 PM IST.
   - 1★–3★ reviews show in **Reviews → Pending approval** with an AI draft. Edit it, then **✓ Approve & publish**, or tap **🟢 Alert on WhatsApp** to send it to +91 78180 03432.

Emergency stop: set `AUTOMATION_PAUSED=true` and redeploy, or switch Sandbox back ON.

---

## 7. Alerts for 1★–3★ reviews

The dashboard's **Alert on WhatsApp** button always works: it opens WhatsApp with the review and draft filled in.

For **automatic** alerts from the scheduled function, pick one:

- **Easiest:** `ALERT_WEBHOOK_URL` = a Make.com / Zapier / Pabbly webhook. It receives
  `{"source":"physiorehab-gbp","text":"…","reviews":[{id,branch,stars,author,text}]}`. Connect it to WhatsApp, Telegram, SMS or email.
- **WhatsApp Cloud API (Meta):** set `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`. Note that Meta only delivers free-form text if `ALERT_WHATSAPP_TO` has messaged your business number in the last 24 h; otherwise you need an approved template. The webhook route avoids this.

---

## 8. Good to know

- **Scheduled functions only run on the published production deploy**, and cron is in **UTC** (already converted to IST in `netlify.toml`). To run one now: Netlify → *Functions* → `auto-reply` → **Run now**, or use the dashboard's **Sync now**.
- **Time limits:** scheduled functions get 30 s and dashboard calls ~10 s. AI calls are time-boxed, and anything unfinished is picked up on the next run.
- **Post rules:** Google often rejects posts containing phone numbers or links. The AI is told to leave them out (and the code strips them as a safety net); every post gets a **Call now** button that uses the phone number on your profile.
- **Reply quality:** replies mention one service plus the locality naturally. Keyword-stuffed replies look spammy to patients and don't help ranking. Replies never add health details the patient didn't write themselves.
- **Local testing:** `npm i -g netlify-cli` → `netlify link` → `netlify dev` (dashboard at <http://localhost:8888>). Test a scheduled post with `netlify functions:invoke weekly-post --payload '{"slot":"camp"}'`.
- **Security:** the PIN is checked server-side on every request, and wrong PINs are slowed down. The dashboard is `noindex` and only `index.html` is published. Keep the GitHub repo private, and rotate `DASHBOARD_PIN` if you share your screen.

---

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| `DASHBOARD_PIN is not set` | Add it in Netlify env vars, then redeploy |
| `Google OAuth failed: invalid_grant` | Refresh token expired/revoked. Make sure the consent screen is **In production** (4.2), then repeat 4.4 |
| `Google API 429` / quota | GBP API access is not approved yet (section 5). Stay in Sandbox |
| `Google API 403` | API not enabled (4.1), or this Google account doesn't manage the location |
| `Google API 404` on reviews | Wrong `GBP_ACCOUNT_ID` / location ID. Use *Find my account & location IDs* |
| `Gemini API 404` | `GEMINI_MODEL` name is wrong or retired. Set a current model name |
| `Gemini took too long` | Try again; or use a Flash model (fastest) |
| Post rejected by Google | Check the post in GBP; remove any phone number, link or medical claim and republish |
