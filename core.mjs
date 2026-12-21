// netlify/lib/core.mjs
// Shared server-side logic for PHYSIORehab Center GBP Auto-Pilot.
// Imported by every function in netlify/functions/. Never shipped to the browser.
// All secrets are read here via process.env — never in index.html.

import { getStore } from "@netlify/blobs";

/* ------------------------------------------------------------------ */
/* Clinic configuration (pre-configured defaults)                      */
/* ------------------------------------------------------------------ */

export const CLINIC = {
  brand: "PHYSIORehab Center",
  doctor: "Dr. Shoaib Rana",
  credentials: "BPT, MPT (Ortho)",
  regNo: "BPT/2623",
  phone: "+91 78180 03432",
  whatsapp: "917818003432",
  timings: "Mon–Sun, 9:00 AM – 10:00 PM",
  city: "Meerut",
  services: [
    "Physiotherapist in Meerut",
    "Chiropractor in Meerut",
    "Slip Disc Treatment",
    "Sciatica",
    "Cervical Spondylosis",
    "Frozen Shoulder",
    "Knee Pain",
    "Sports Rehab",
    "Dry Needling",
    "Cupping / Hijama",
    "IASTM",
    "TMR",
    "Home Physiotherapy Meerut",
  ],
  branches: {
    pillokhri: {
      key: "pillokhri",
      name: "Pillokhri Road (Main Clinic)",
      short: "Pillokhri Road",
      address: "Pillokhri Road, Near Moti Wala Pul & Kanch ka Pul, Meerut",
      locality: "Pillokhri Road",
    },
    pallavpuram: {
      key: "pallavpuram",
      name: "Pallavpuram, Modipuram",
      short: "Pallavpuram",
      address: "Pallavpuram, Modipuram, Meerut",
      locality: "Pallavpuram, Modipuram",
    },
    saket: {
      key: "saket",
      name: "Saket, Christian Colony",
      short: "Saket",
      address: "Saket, Christian Colony, Meerut",
      locality: "Saket",
    },
  },
};

export const BRANCH_KEYS = Object.keys(CLINIC.branches);

// Pseudo-branch used when "All Branches" is selected for content generation.
export const ALL_BRANCHES = {
  key: "all",
  name: "All 3 branches",
  short: "All Branches",
  address: "Pillokhri Road, Pallavpuram (Modipuram) and Saket — Meerut",
  locality: "Pillokhri Road, Pallavpuram and Saket",
};

export function getBranch(key) {
  if (!key || key === "all") return ALL_BRANCHES;
  return CLINIC.branches[key] || null;
}

/* ------------------------------------------------------------------ */
/* Environment helpers                                                 */
/* ------------------------------------------------------------------ */

export function env(name, fallback = "") {
  const v = process.env[name];
  return v === undefined || v === null || String(v).trim() === "" ? fallback : String(v).trim();
}

const GBP_VARS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN", "GBP_ACCOUNT_ID", "GBP_LOCATION_IDS"];

export function gbpConfigured() {
  return GBP_VARS.every((k) => env(k)) && Object.keys(getBranchLocationMap()).length > 0;
}

export function oauthConfigured() {
  return ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"].every((k) => env(k));
}

export function envReport() {
  const keys = [
    "DASHBOARD_PIN",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    ...GBP_VARS,
    "ALERT_WEBHOOK_URL",
    "WHATSAPP_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
    "ALERT_WHATSAPP_TO",
    "POST_IMAGE_URL",
  ];
  return Object.fromEntries(keys.map((k) => [k, Boolean(env(k))]));
}

function accountPath() {
  const raw = env("GBP_ACCOUNT_ID");
  return raw.startsWith("accounts/") ? raw : `accounts/${raw}`;
}

function cleanLocationId(raw) {
  return String(raw).trim().replace(/^.*locations\//, "");
}

/**
 * GBP_LOCATION_IDS accepts either:
 *   "pillokhri:1111,pallavpuram:2222,saket:3333"   (recommended)
 *   "1111,2222,3333"                                (order = pillokhri, pallavpuram, saket)
 * Values may also be full resource names ("locations/1111").
 */
export function getBranchLocationMap() {
  const raw = env("GBP_LOCATION_IDS");
  if (!raw) return {};
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const map = {};
  parts.forEach((part, i) => {
    const m = part.match(/^([a-z]+)\s*[:=]\s*(.+)$/i);
    if (m && CLINIC.branches[m[1].toLowerCase()]) {
      map[m[1].toLowerCase()] = cleanLocationId(m[2]);
    } else if (BRANCH_KEYS[i]) {
      map[BRANCH_KEYS[i]] = cleanLocationId(part);
    }
  });
  return map;
}

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(Math.max(1000, timeoutMs)) });
}

export function istParts(date = new Date()) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: p.weekday, // "Mon", "Tue", ...
    dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** Next Sunday in IST (today if it is Sunday before noon). */
export function nextSundayIST(from = new Date()) {
  const p = istParts(from);
  const add = p.dow === 0 ? (p.hour < 12 ? 0 : 7) : 7 - p.dow;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + add));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function formatDateLong({ year, month, day }) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function parseHHMM(s, fallback) {
  const m = String(s || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  return { hours: Math.min(23, Number(m[1])), minutes: Math.min(59, Number(m[2])) };
}

function to12h(s) {
  const t = parseHHMM(s, { hours: 10, minutes: 0 });
  const h = t.hours % 12 || 12;
  return `${h}:${String(t.minutes).padStart(2, "0")} ${t.hours < 12 ? "AM" : "PM"}`;
}

function firstName(name = "") {
  const n = String(name).trim().split(/\s+/)[0] || "";
  return /^[\p{L}][\p{L}.'-]{1,}$/u.test(n) ? n : "";
}

/* ------------------------------------------------------------------ */
/* Persistent storage (Netlify Blobs)                                  */
/* ------------------------------------------------------------------ */

const memory = new Map(); // fallback when Blobs is unavailable (e.g. plain local node)

function store() {
  try {
    return getStore({ name: "physiorehab-gbp", consistency: "strong" });
  } catch {
    return null;
  }
}

async function readJSON(key, fallback) {
  const s = store();
  if (s) {
    try {
      const v = await s.get(key, { type: "json" });
      if (v !== null && v !== undefined) return v;
      return fallback;
    } catch (e) {
      console.warn(`[blobs] read ${key} failed:`, e.message);
    }
  }
  return memory.has(key) ? structuredClone(memory.get(key)) : fallback;
}

async function writeJSON(key, value) {
  memory.set(key, structuredClone(value));
  const s = store();
  if (!s) return;
  try {
    await s.setJSON(key, value);
  } catch (e) {
    console.warn(`[blobs] write ${key} failed:`, e.message);
  }
}

export const DEFAULT_SETTINGS = {
  sandboxMode: true, // safe default: nothing is published until you switch to Live
  autoReplyEnabled: true, // auto-publish 4★–5★ replies
  tone: "english", // english | hinglish | hindi
  autoPostEnabled: true, // Mon/Thu SEO posts
  campEnabled: true, // Saturday → Sunday Free Camp post
  postBranches: [...BRANCH_KEYS],
  campBranches: [...BRANCH_KEYS],
  campStart: "10:00",
  campEnd: "14:00",
  postLanguage: "english",
  rotation: 0,
};

export async function getSettings() {
  const saved = await readJSON("settings", {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(patch = {}) {
  const current = await getSettings();
  const next = { ...current };
  const bool = (k) => {
    if (k in patch) next[k] = Boolean(patch[k]);
  };
  ["sandboxMode", "autoReplyEnabled", "autoPostEnabled", "campEnabled"].forEach(bool);
  if (["english", "hinglish", "hindi"].includes(patch.tone)) next.tone = patch.tone;
  if (["english", "hinglish", "hindi"].includes(patch.postLanguage)) next.postLanguage = patch.postLanguage;
  for (const k of ["postBranches", "campBranches"]) {
    if (Array.isArray(patch[k])) next[k] = patch[k].filter((b) => BRANCH_KEYS.includes(b));
  }
  for (const k of ["campStart", "campEnd"]) {
    if (typeof patch[k] === "string" && /^\d{1,2}:\d{2}$/.test(patch[k])) next[k] = patch[k];
  }
  if (Number.isInteger(patch.rotation)) next.rotation = patch.rotation;
  await writeJSON("settings", next);
  return next;
}

export async function getPending() {
  return readJSON("pending", {});
}
export async function savePending(p) {
  await writeJSON("pending", p);
}

export async function getActivity() {
  return readJSON("activity", []);
}

export async function logActivity(entries) {
  const list = Array.isArray(entries) ? entries : [entries];
  if (!list.length) return;
  const current = await getActivity();
  const stamped = list.map((e) => ({ at: new Date().toISOString(), ...e }));
  await writeJSON("activity", [...stamped.reverse(), ...current].slice(0, 150));
}

export async function getPostHistory() {
  return readJSON("posts", []);
}

export async function addPostHistory(entry) {
  const current = await getPostHistory();
  await writeJSON("posts", [{ at: new Date().toISOString(), ...entry }, ...current].slice(0, 60));
}

export async function getMeta() {
  return readJSON("meta", {});
}
export async function setMeta(patch) {
  const m = await getMeta();
  await writeJSON("meta", { ...m, ...patch });
}

export async function getSandboxState() {
  return readJSON("sandbox", { replied: {} });
}
export async function saveSandboxState(s) {
  await writeJSON("sandbox", s);
}

/* ------------------------------------------------------------------ */
/* Google OAuth2 + Business Profile APIs                               */
/* ------------------------------------------------------------------ */

let tokenCache = { token: null, exp: 0 };
let tokenInFlight = null;

export async function getAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.exp - 60_000) return tokenCache.token;
  if (!tokenInFlight) tokenInFlight = refreshAccessToken().finally(() => (tokenInFlight = null));
  return tokenInFlight;
}

async function refreshAccessToken() {
  if (!oauthConfigured()) throw new Error("Google OAuth env vars missing (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN).");
  const res = await fetchWithTimeout(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env("GOOGLE_CLIENT_ID"),
        client_secret: env("GOOGLE_CLIENT_SECRET"),
        refresh_token: env("GOOGLE_REFRESH_TOKEN"),
        grant_type: "refresh_token",
      }),
    },
    10000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Google OAuth failed: ${data.error_description || data.error || res.status}. If it says invalid_grant, your refresh token expired or was revoked — regenerate it (see README).`);
  }
  tokenCache = { token: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

async function gfetch(url, { method = "GET", body, timeoutMs = 12000 } = {}) {
  const token = await getAccessToken();
  const res = await fetchWithTimeout(
    url,
    {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    },
    timeoutMs
  );
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = data?.error?.message || data?.raw?.slice(0, 200) || `HTTP ${res.status}`;
    let hint = "";
    if (res.status === 429 || /quota/i.test(msg)) hint = " (Quota is 0 until Google approves your GBP API access request.)";
    if (res.status === 403) hint = " (Check the APIs are enabled and the Google account owns/manages this profile.)";
    const err = new Error(`Google API ${res.status}: ${msg}${hint}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const STAR = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

function normalizeReview(r, branch) {
  return {
    id: r.reviewId,
    branch,
    author: r.reviewer?.isAnonymous ? "A Google user" : r.reviewer?.displayName || "A Google user",
    stars: STAR[r.starRating] || 0,
    text: (r.comment || "").trim(),
    createTime: r.createTime || r.updateTime || null,
    replied: Boolean(r.reviewReply?.comment),
    replyText: r.reviewReply?.comment || "",
  };
}

/** Accounts — mybusinessaccountmanagement v1 */
export async function listAccounts() {
  const data = await gfetch("https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20");
  return (data.accounts || []).map((a) => ({ name: a.name, accountName: a.accountName, type: a.type }));
}

/** Locations — mybusinessbusinessinformation v1 */
export async function listLocations(accountName) {
  const acc = accountName || accountPath();
  const url = `https://mybusinessbusinessinformation.googleapis.com/v1/${acc}/locations?readMask=name,title,storefrontAddress&pageSize=100`;
  const data = await gfetch(url);
  return (data.locations || []).map((l) => ({
    name: l.name,
    id: cleanLocationId(l.name),
    title: l.title,
    address: [l.storefrontAddress?.addressLines?.join(", "), l.storefrontAddress?.locality].filter(Boolean).join(", "),
  }));
}

/** Reviews — mybusiness v4 */
export async function listReviews(locationId, branch, { maxPages = 2, timeoutMs = 12000 } = {}) {
  const base = `https://mybusiness.googleapis.com/v4/${accountPath()}/locations/${locationId}/reviews`;
  let pageToken = "";
  const out = [];
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({ pageSize: "50", orderBy: "updateTime desc" });
    if (pageToken) qs.set("pageToken", pageToken);
    const data = await gfetch(`${base}?${qs}`, { timeoutMs });
    (data.reviews || []).forEach((r) => out.push(normalizeReview(r, branch)));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

/** Reply — mybusiness v4 updateReply (PUT .../reviews/{id}/reply) */
export async function replyToReview(locationId, reviewId, comment) {
  const url = `https://mybusiness.googleapis.com/v4/${accountPath()}/locations/${locationId}/reviews/${encodeURIComponent(reviewId)}/reply`;
  return gfetch(url, { method: "PUT", body: { comment: String(comment).slice(0, 4000) } });
}

/** Posts — mybusiness v4 localPosts.create */
export async function createLocalPost(locationId, postBody) {
  const url = `https://mybusiness.googleapis.com/v4/${accountPath()}/locations/${locationId}/localPosts`;
  return gfetch(url, { method: "POST", body: postBody, timeoutMs: 15000 });
}

/* ------------------------------------------------------------------ */
/* Gemini                                                              */
/* ------------------------------------------------------------------ */

export function geminiModel() {
  return env("GEMINI_MODEL", "gemini-2.5-flash");
}

function parseJSONLoose(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("Gemini returned text that is not valid JSON. Try again.");
  }
}

export async function gemini({ system, prompt, temperature = 0.7, json: wantJSON = true, maxTokens = 2048, timeoutMs = 20000 }) {
  const key = env("GEMINI_API_KEY");
  if (!key) throw new Error("GEMINI_API_KEY is not set in Netlify environment variables.");
  const model = geminiModel();
  const generationConfig = { temperature, maxOutputTokens: maxTokens };
  if (wantJSON) generationConfig.responseMimeType = "application/json";
  // Keep latency low (serverless time limits). Override with GEMINI_THINKING_BUDGET if you like.
  const budget = env("GEMINI_THINKING_BUDGET");
  if (budget !== "") generationConfig.thinkingConfig = { thinkingBudget: Number(budget) };
  else if (/^gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      }),
    },
    timeoutMs
  ).catch((e) => {
    throw new Error(e.name === "TimeoutError" ? "Gemini took too long to respond. Please try again." : `Gemini network error: ${e.message}`);
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini API ${res.status}: ${data?.error?.message || "request failed"}`);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!text) throw new Error(`Gemini returned no text (reason: ${cand?.finishReason || data.promptFeedback?.blockReason || "unknown"}).`);
  return wantJSON ? parseJSONLoose(text) : text;
}

/* ------------------------------------------------------------------ */
/* Prompts                                                             */
/* ------------------------------------------------------------------ */

const TONES = {
  english: "Professional, warm English (natural Indian English is fine).",
  hinglish:
    "Warm Hinglish — a natural Hindi + English mix written in Roman (Latin) script, e.g. 'Aapka bahut shukriya…'. Keep medical/service terms in English.",
  hindi: "Polite, simple Hindi in Devanagari script. Keep service names such as Slip Disc, Sciatica, Dry Needling in English.",
};

export async function draftReply(review, tone = "english", { extra = "", timeoutMs = 15000 } = {}) {
  const branch = getBranch(review.branch) || CLINIC.branches.pillokhri;
  const locality = branch.key === "all" ? "Meerut" : `${branch.locality}, Meerut`;
  const system = `You write public owner replies to Google reviews for ${CLINIC.brand}, a physiotherapy & chiropractic clinic in Meerut led by ${CLINIC.doctor} (${CLINIC.credentials}).
Branch for this review: ${branch.name} — ${branch.address}.

Rules:
- Language & tone: ${TONES[tone] || TONES.english}
- Greet the reviewer by first name only if a real first name is given; otherwise use no name.
- Privacy: never reveal, confirm or add health details, diagnoses or treatments the reviewer did not mention themselves. Never promise a cure or guaranteed results.
- Local SEO, done naturally: mention at most ONE relevant service (prefer one the reviewer mentioned; else choose from: ${CLINIC.services.join(", ")}) and the location "${locality}" once. It must read like a real person wrote it — no keyword lists, no hashtags, no URLs.
- Positive (4–5★): 45–90 words, grateful, specific to what they wrote, invite them to share with family/friends. At most one emoji.
- Critical (1–3★): 50–110 words, calm and genuinely apologetic, never argue, make excuses, or blame the patient; acknowledge their specific concern; invite them to call ${CLINIC.phone} so ${CLINIC.doctor} can personally look into it. Do not admit or deny liability. No emojis.
- Rating-only review (no text): 1–2 short sentences.
- Sign off: "— ${CLINIC.doctor}, ${CLINIC.brand}" (write the sign-off in the reply's language).

Return only JSON: {"reply": "<reply text>"}`;
  const prompt = `Star rating: ${review.stars}/5
Reviewer name: ${review.author || "Unknown"} (first name to use: ${firstName(review.author) || "none"})
Review text: """${(review.text || "(no text — rating only)").slice(0, 3000)}"""
${extra ? `Extra instruction from the clinic owner: ${String(extra).slice(0, 500)}` : ""}`;
  const out = await gemini({ system, prompt, temperature: 0.8, maxTokens: 700, timeoutMs });
  const reply = String(out.reply || "").trim();
  if (!reply) throw new Error("Gemini returned an empty reply.");
  return reply.slice(0, 4000);
}

export const POST_TYPES = {
  awareness: "Treatment Awareness",
  tips: "Patient Tips",
  festival: "Festival Greeting",
  camp: "Sunday Free Camp",
};

export async function generatePost({ type = "awareness", branchKey = "all", keywords = [], festival = "", language = "english", settings, timeoutMs = 15000 }) {
  const branch = getBranch(branchKey) || ALL_BRANCHES;
  const s = settings || DEFAULT_SETTINGS;
  const kw = (keywords.length ? keywords : ["Physiotherapist in Meerut"]).slice(0, 8);
  let brief = "";
  let event = null;

  if (type === "awareness") {
    brief = `Treatment awareness: explain in simple words what "${kw[0]}" helps with, common symptoms people ignore, and how ${CLINIC.doctor}'s team assesses and treats it (evidence-based physiotherapy). Educational, trustworthy, not salesy.`;
  } else if (type === "tips") {
    brief = `Patient tips: 3–5 practical, safe self-care tips related to "${kw[0]}" (posture, ergonomics, movement, when to seek help). Make them easy to follow at home or at work.`;
  } else if (type === "festival") {
    if (!festival) throw new Error("Please enter the festival name for a Festival post.");
    brief = `Festival greeting for ${String(festival).slice(0, 60)}: warm wishes from ${CLINIC.doctor} and the ${CLINIC.brand} team (about 60%), plus one gentle, festival-relevant health or posture tip (about 40%). Respectful and inclusive.`;
  } else if (type === "camp") {
    const day = nextSundayIST();
    const dateStr = formatDateLong(day);
    const where = branch.key === "all" ? "all 3 PHYSIORehab Center branches in Meerut" : branch.address;
    brief = `Event announcement: FREE Sunday Medical & Assessment Camp on ${dateStr}, ${to12h(s.campStart)} – ${to12h(s.campEnd)}, at ${where}. Free pain & posture assessment and expert advice by ${CLINIC.doctor} (${CLINIC.credentials}) for back pain, neck pain, knee pain, frozen shoulder, sciatica and sports injuries. Encourage people to bring elders and family members and any previous reports/X-rays/MRI.`;
    event = { day, dateStr };
  } else {
    throw new Error(`Unknown post type: ${type}`);
  }

  const system = `You are the local SEO copywriter for ${CLINIC.brand} (${branch.name}, Meerut), a physiotherapy & chiropractic clinic led by ${CLINIC.doctor}. Open ${CLINIC.timings}.
Write ONE Google Business Profile post.

Hard rules (Google rejects posts that break them):
- NO phone numbers, NO URLs/website links, NO email addresses. The post already has a "Call now" button.
- NO prices or discounts (a free camp is fine). No guaranteed results or cure claims. For red-flag symptoms (numbness, bladder issues, severe trauma) advise seeing a doctor promptly.
- Summary: 700–1,200 characters, short paragraphs or a short list, at most 3 emojis, no ALL-CAPS words, at most 2 hashtags.
- Mention "${branch.key === "all" ? "Meerut" : `${branch.locality}, Meerut`}" once and "${CLINIC.brand}" once.
- Work 2–4 of the target keywords in naturally (primary keyword in the first sentence). No keyword stuffing.
- Language: ${TONES[language] || TONES.english}
- End with a soft call to action such as "Tap Call to book your assessment."

Return only JSON: {"title": "<headline, max 58 characters>", "summary": "<post text>", "keywords_used": ["..."]}`;
  const prompt = `Post type: ${POST_TYPES[type]}
Brief: ${brief}
Target keywords: ${kw.join(", ")}`;

  const out = await gemini({ system, prompt, temperature: 0.85, maxTokens: 1400, timeoutMs });
  let title = String(out.title || POST_TYPES[type]).trim();
  if (title.length > 58) title = title.slice(0, 57).replace(/\s+\S*$/, "") + "…";
  let summary = String(out.summary || "").trim();
  // Safety net: strip phone numbers / URLs Gemini may still have added.
  summary = summary.replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/(\+?\d[\d\s-]{8,}\d)/g, "").replace(/[ \t]{2,}/g, " ");
  if (summary.length > 1500) summary = summary.slice(0, 1497).replace(/\s+\S*$/, "") + "…";
  if (!summary) throw new Error("Gemini returned an empty post.");
  return {
    type,
    typeLabel: POST_TYPES[type],
    branch: branch.key,
    title,
    summary,
    keywords_used: Array.isArray(out.keywords_used) ? out.keywords_used.slice(0, 8) : [],
    language,
    event: event ? { ...event, start: s.campStart, end: s.campEnd } : null,
  };
}

/** Build a v4 localPosts body from a generated post. */
export function buildLocalPostBody(post) {
  const languageCode = post.language === "hindi" ? "hi" : "en-IN";
  const body = {
    languageCode,
    summary: post.summary,
    callToAction: { actionType: "CALL" },
    topicType: "STANDARD",
  };
  if (post.type === "camp") {
    const day = post.event?.day || nextSundayIST();
    body.topicType = "EVENT";
    body.event = {
      title: (post.title || "Free Sunday Assessment Camp").slice(0, 58),
      schedule: {
        startDate: day,
        startTime: { ...parseHHMM(post.event?.start, { hours: 10, minutes: 0 }), seconds: 0, nanos: 0 },
        endDate: day,
        endTime: { ...parseHHMM(post.event?.end, { hours: 14, minutes: 0 }), seconds: 0, nanos: 0 },
      },
    };
  }
  const img = env("POST_IMAGE_URL");
  if (img && /^https:\/\//.test(img)) body.media = [{ mediaFormat: "PHOTO", sourceUrl: img }];
  return body;
}

export async function keywordGap(competitorText, { timeoutMs = 15000 } = {}) {
  const system = `You are a local SEO strategist for Google Business Profiles in India.
Our business: ${CLINIC.brand}, physiotherapy & chiropractic clinic with 3 branches in Meerut (Pillokhri Road, Pallavpuram/Modipuram, Saket). Led by ${CLINIC.doctor} (${CLINIC.credentials}).
Our current services/keywords: ${CLINIC.services.join(", ")}.

Compare the competitor's Google Business Profile text with ours and find gaps.
- Suggest only real Google Business Profile categories (e.g. "Physiotherapist", "Physical therapy clinic", "Chiropractor", "Sports medicine clinic", "Rehabilitation center", "Pain control clinic", "Orthopedic clinic") and only ones that honestly fit a physiotherapy clinic.
- Keywords should be phrases people in Meerut actually search (English and Hinglish), including locality modifiers.
- Do not suggest anything misleading or that implies services a physiotherapist cannot legally provide.

Return only JSON:
{"missing_keywords":[{"keyword":"","why":"","priority":"high|medium|low"}],
 "missing_categories":[{"category":"","why":""}],
 "missing_services":[{"service":"","why":""}],
 "competitor_strengths":[""],
 "description_suggestion":"<a GBP business description for us, max 740 characters, no phone numbers or URLs>",
 "quick_wins":[""]}`;
  const out = await gemini({ system, prompt: `Competitor GBP text:\n"""${String(competitorText).slice(0, 8000)}"""`, temperature: 0.5, maxTokens: 2500, timeoutMs });
  if (out.description_suggestion && out.description_suggestion.length > 750) {
    out.description_suggestion = out.description_suggestion.slice(0, 747) + "…";
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Alerts (webhook and/or WhatsApp Cloud API)                          */
/* ------------------------------------------------------------------ */

export async function sendAlert(text, payload = {}) {
  const results = [];
  const hook = env("ALERT_WEBHOOK_URL");
  if (hook) {
    try {
      const r = await fetchWithTimeout(hook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "physiorehab-gbp", text, ...payload }),
      }, 8000);
      results.push({ channel: "webhook", ok: r.ok, status: r.status });
    } catch (e) {
      results.push({ channel: "webhook", ok: false, error: e.message });
    }
  }
  const waToken = env("WHATSAPP_TOKEN");
  const waPhoneId = env("WHATSAPP_PHONE_NUMBER_ID");
  const waTo = env("ALERT_WHATSAPP_TO", CLINIC.whatsapp).replace(/\D/g, "");
  if (waToken && waPhoneId) {
    try {
      const v = env("WHATSAPP_API_VERSION", "v23.0");
      const r = await fetchWithTimeout(`https://graph.facebook.com/${v}/${waPhoneId}/messages`, {
        method: "POST",
        headers: { authorization: `Bearer ${waToken}`, "content-type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: waTo, type: "text", text: { body: text.slice(0, 4000) } }),
      }, 8000);
      results.push({ channel: "whatsapp", ok: r.ok, status: r.status });
    } catch (e) {
      results.push({ channel: "whatsapp", ok: false, error: e.message });
    }
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* Review auto-pilot cycle (used by auto-reply.mjs and "Sync now")     */
/* ------------------------------------------------------------------ */

export async function runAutoReplyCycle({ budgetMs = 24000, maxAutoReplies = 8, source = "schedule" } = {}) {
  const t0 = Date.now();
  const left = () => budgetMs - (Date.now() - t0);
  const settings = await getSettings();
  const summary = { source, autoReplied: 0, newlyHeld: 0, held: 0, deferred: 0, scanned: 0, alertsSent: 0, errors: [] };

  if (env("AUTOMATION_PAUSED") === "true") {
    await logActivity({ type: "sync", status: "skipped", msg: "AUTOMATION_PAUSED=true — review sync skipped." });
    return { ...summary, skipped: true, reason: "paused" };
  }
  if (settings.sandboxMode || !gbpConfigured()) {
    const reason = settings.sandboxMode ? "Sandbox mode is ON — no live Google calls made." : "Google Business Profile env vars are not fully set.";
    await logActivity({ type: "sync", status: "skipped", msg: reason });
    return { ...summary, skipped: true, reason };
  }

  const map = getBranchLocationMap();
  const pending = await getPending();
  const logs = [];

  const fetched = await Promise.all(
    Object.entries(map).map(async ([branch, loc]) => {
      try {
        return { branch, loc, reviews: await listReviews(loc, branch, { timeoutMs: Math.min(12000, left() - 2000) }) };
      } catch (e) {
        summary.errors.push(`${branch}: ${e.message}`);
        return { branch, loc, reviews: [], failed: true };
      }
    })
  );

  const newAlerts = [];
  for (const { branch, loc, reviews, failed } of fetched) {
    if (failed) continue;
    for (const r of reviews) if (r.replied && pending[r.id]) delete pending[r.id]; // answered elsewhere
    const unanswered = reviews.filter((r) => !r.replied);
    summary.scanned += unanswered.length;

    for (const r of unanswered) {
      const positive = r.stars >= 4;
      if (positive && settings.autoReplyEnabled) {
        if (summary.autoReplied >= maxAutoReplies || left() < 7000) {
          summary.deferred++;
          continue;
        }
        try {
          const reply = await draftReply(r, settings.tone, { timeoutMs: Math.min(12000, left() - 4000) });
          await replyToReview(loc, r.id, reply);
          summary.autoReplied++;
          delete pending[r.id];
          logs.push({ type: "reply", status: "published", branch, msg: `Auto-replied to ${r.stars}★ review by ${r.author}.` });
        } catch (e) {
          summary.errors.push(`reply ${r.id}: ${e.message}`);
        }
        continue;
      }
      // Hold for manual approval (always for 1–3★; also 4–5★ if auto-reply is off)
      if (!pending[r.id]) {
        pending[r.id] = { ...r, locationId: loc, draft: "", draftTone: settings.tone, addedAt: new Date().toISOString(), alerted: false };
        summary.newlyHeld++;
        logs.push({ type: "hold", status: "pending", branch, msg: `Held ${r.stars}★ review by ${r.author} for approval.` });
      }
      const p = pending[r.id];
      if (!p.draft && left() > 9000) {
        try {
          p.draft = await draftReply(r, settings.tone, { timeoutMs: Math.min(12000, left() - 4000) });
          p.draftTone = settings.tone;
        } catch (e) {
          summary.errors.push(`draft ${r.id}: ${e.message}`);
        }
      }
      if (!p.alerted && r.stars <= 3) {
        newAlerts.push(p);
        p.alerted = true;
      }
    }
  }

  summary.held = Object.keys(pending).length;
  await savePending(pending);

  if (newAlerts.length) {
    const lines = newAlerts.map((p) => `• ${p.stars}★ ${p.author} (${CLINIC.branches[p.branch]?.short || p.branch}): "${(p.text || "rating only").slice(0, 140)}"`);
    const text = `⚠️ ${CLINIC.brand}: ${newAlerts.length} new low-rating review(s) waiting for your approval.\n${lines.join("\n")}\nOpen your dashboard to approve the AI draft.`;
    const res = await sendAlert(text, { reviews: newAlerts.map(({ id, branch, stars, author, text: t }) => ({ id, branch, stars, author, text: t })) });
    summary.alertsSent = res.filter((r) => r.ok).length;
  }

  if (summary.errors.length) logs.push({ type: "sync", status: "error", msg: summary.errors.slice(0, 3).join(" | ") });
  logs.push({
    type: "sync",
    status: "ok",
    msg: `Sync (${source}): ${summary.autoReplied} auto-replied, ${summary.newlyHeld} newly held, ${summary.held} pending, ${summary.deferred} deferred.`,
  });
  await logActivity(logs);
  await setMeta({ lastSync: new Date().toISOString(), lastSyncSummary: summary });
  return summary;
}

/* ------------------------------------------------------------------ */
/* Sandbox mock data                                                   */
/* ------------------------------------------------------------------ */

export const MOCK_REVIEWS = [
  { id: "mock-1", branch: "pillokhri", author: "Rahul Sharma", stars: 5, text: "Had slip disc pain for 6 months. After 3 weeks of treatment with Dr. Shoaib Rana I can sit in office without pain. Very professional staff.", createTime: "2026-12-19T10:15:00Z" },
  { id: "mock-2", branch: "pallavpuram", author: "Neha Tyagi", stars: 4, text: "Frozen shoulder much better now. Clinic is clean. Sometimes waiting time is a bit long in the evening.", createTime: "2026-12-18T15:40:00Z" },
  { id: "mock-3", branch: "saket", author: "Imran Qureshi", stars: 2, text: "Appointment was at 7pm but I had to wait 40 minutes. Treatment was ok but nobody informed me about the delay.", createTime: "2026-12-18T19:05:00Z" },
  { id: "mock-4", branch: "pillokhri", author: "Pooja Verma", stars: 5, text: "Dry needling aur cupping se meri neck pain bahut jaldi theek ho gayi. Doctor sahab bahut ache se samjhate hain.", createTime: "2026-12-17T08:20:00Z" },
  { id: "mock-5", branch: "pallavpuram", author: "Amit K", stars: 1, text: "Charges were not explained clearly before the session. Felt rushed.", createTime: "2026-12-16T12:00:00Z" },
  { id: "mock-6", branch: "saket", author: "Sunita Devi", stars: 5, text: "", createTime: "2026-12-15T11:30:00Z" },
  { id: "mock-7", branch: "pillokhri", author: "Arjun Malik", stars: 3, text: "Knee pain rehab after my football injury is going fine. Exercises explained well, but parking near Pillokhri Road is difficult.", createTime: "2026-12-14T17:45:00Z" },
  { id: "mock-8", branch: "saket", author: "Fatima Khan", stars: 5, text: "Home physiotherapy for my father after his surgery. Very caring therapist, always on time.", createTime: "2026-12-13T09:10:00Z" },
];
