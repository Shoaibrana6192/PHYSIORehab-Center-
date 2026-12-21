// netlify/functions/manual-action.mjs
// On-demand endpoint for the dashboard: POST /api/action  { action: "...", ...params }
// Every request must carry the header  x-dashboard-pin: <DASHBOARD_PIN>.
//
// Actions:
//   verify-pin        → check PIN
//   status            → env check, settings, last sync; {deep:true} also tests Google + Gemini
//   discover          → list your GBP accounts & locations (to fill GBP_ACCOUNT_ID / GBP_LOCATION_IDS)
//   get-settings / save-settings
//   list-reviews      → {branch} live reviews (or mock reviews in Sandbox Mode) + pending queue
//   generate-reply    → {review, tone, extra} Gemini draft (works in Sandbox Mode)
//   publish-reply     → {branch, reviewId, comment} approve & publish (simulated in Sandbox Mode)
//   dismiss-pending   → {reviewId} remove from queue without replying
//   generate-post     → {type, branch, keywords[], festival, language}
//   publish-post      → {post, branch} publish localPost (simulated in Sandbox Mode)
//   keyword-gap       → {text} competitor keyword/category gap analysis
//   sync-now          → run a short review auto-pilot cycle immediately
//   activity          → activity log + post history

import { createHash, timingSafeEqual } from "node:crypto";
import {
  CLINIC,
  BRANCH_KEYS,
  json,
  env,
  sleep,
  envReport,
  gbpConfigured,
  oauthConfigured,
  getBranchLocationMap,
  getSettings,
  saveSettings,
  getPending,
  savePending,
  getActivity,
  logActivity,
  getPostHistory,
  addPostHistory,
  getMeta,
  getSandboxState,
  saveSandboxState,
  getAccessToken,
  listAccounts,
  listLocations,
  listReviews,
  replyToReview,
  createLocalPost,
  buildLocalPostBody,
  draftReply,
  generatePost,
  keywordGap,
  gemini,
  geminiModel,
  runAutoReplyCycle,
  MOCK_REVIEWS,
  POST_TYPES,
} from "../lib/core.mjs";

export const config = { path: "/api/action" };

// Synchronous Netlify functions time out at ~10 s by default, so keep each call short.
const AI_TIMEOUT = 9000;

function checkPin(req) {
  const expected = env("DASHBOARD_PIN");
  if (!expected) return json({ error: "DASHBOARD_PIN is not set in Netlify environment variables." }, 503);
  const given = req.headers.get("x-dashboard-pin") || "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b) ? true : null;
}

function requireBranch(branch) {
  if (!BRANCH_KEYS.includes(branch)) throw Object.assign(new Error("Choose a specific branch (not All Branches) for this action."), { status: 400 });
  return branch;
}

function liveMode(settings) {
  return !settings.sandboxMode && gbpConfigured();
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const pin = checkPin(req);
  if (pin instanceof Response) return pin;
  if (pin !== true) {
    await sleep(800); // slow down guessing
    return json({ error: "Invalid PIN" }, 401);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const action = String(body.action || "");
  try {
    const settings = await getSettings();
    const live = liveMode(settings);

    switch (action) {
      case "verify-pin":
        return json({ ok: true });

      case "status": {
        const out = {
          ok: true,
          brand: CLINIC.brand,
          env: envReport(),
          model: geminiModel(),
          gbpConfigured: gbpConfigured(),
          branchMap: Object.fromEntries(Object.entries(getBranchLocationMap()).map(([k, v]) => [k, `…${String(v).slice(-4)}`])),
          settings,
          live,
          meta: await getMeta(),
          paused: env("AUTOMATION_PAUSED") === "true",
        };
        if (body.deep) {
          const [g, ai] = await Promise.allSettled([
            (async () => {
              if (!oauthConfigured()) return { ok: false, msg: "OAuth env vars not set yet." };
              await getAccessToken();
              const accounts = await listAccounts();
              return { ok: true, msg: `OAuth OK — ${accounts.length} account(s) visible.` };
            })(),
            (async () => {
              const r = await gemini({ system: "Reply with JSON only.", prompt: 'Return {"ok":true}', maxTokens: 50, timeoutMs: 7000 });
              return { ok: Boolean(r.ok), msg: `Gemini OK (${geminiModel()}).` };
            })(),
          ]);
          out.google = g.status === "fulfilled" ? g.value : { ok: false, msg: g.reason?.message };
          out.gemini = ai.status === "fulfilled" ? ai.value : { ok: false, msg: ai.reason?.message };
        }
        return json(out);
      }

      case "discover": {
        if (!oauthConfigured()) return json({ error: "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN first." }, 400);
        const accounts = await listAccounts();
        const withLocations = [];
        for (const a of accounts.slice(0, 3)) {
          try {
            withLocations.push({ ...a, locations: await listLocations(a.name) });
          } catch (e) {
            withLocations.push({ ...a, locations: [], error: e.message });
          }
        }
        return json({ ok: true, accounts: withLocations });
      }

      case "get-settings":
        return json({ ok: true, settings, live });

      case "save-settings": {
        const patch = body.settings || {};
        if (patch.sandboxMode === false && !gbpConfigured()) {
          return json({ error: "Live mode needs all Google env vars (GOOGLE_*, GBP_ACCOUNT_ID, GBP_LOCATION_IDS). Staying in Sandbox." }, 400);
        }
        const next = await saveSettings(patch);
        if ("sandboxMode" in patch && patch.sandboxMode !== settings.sandboxMode) {
          await logActivity({ type: "settings", status: "ok", msg: next.sandboxMode ? "Switched to Sandbox / Preview mode." : "Switched to LIVE mode — automation will publish to Google." });
        }
        return json({ ok: true, settings: next, live: liveMode(next) });
      }

      case "list-reviews": {
        const branch = body.branch || "all";
        const pending = await getPending();
        if (!live) {
          const sb = await getSandboxState();
          const reviews = MOCK_REVIEWS.filter((r) => branch === "all" || r.branch === branch).map((r) => ({
            ...r,
            replied: Boolean(sb.replied[r.id]),
            replyText: sb.replied[r.id] || "",
            needsApproval: r.stars <= 3 || !settings.autoReplyEnabled,
            draft: pending[r.id]?.draft || "",
          }));
          return json({ ok: true, sandbox: true, reviews });
        }
        const map = getBranchLocationMap();
        const targets = Object.entries(map).filter(([b]) => branch === "all" || b === branch);
        const errors = [];
        const lists = await Promise.all(
          targets.map(([b, loc]) =>
            listReviews(loc, b, { maxPages: 1, timeoutMs: 8000 }).catch((e) => {
              errors.push(`${b}: ${e.message}`);
              return [];
            })
          )
        );
        const reviews = lists
          .flat()
          .map((r) => ({ ...r, needsApproval: r.stars <= 3 || !settings.autoReplyEnabled, draft: pending[r.id]?.draft || "" }))
          .sort((a, b) => String(b.createTime).localeCompare(String(a.createTime)));
        // Include held reviews older than the first page.
        const ids = new Set(reviews.map((r) => r.id));
        for (const p of Object.values(pending)) {
          if (!ids.has(p.id) && (branch === "all" || p.branch === branch)) reviews.push({ ...p, needsApproval: true, replied: false });
        }
        return json({ ok: true, sandbox: false, reviews, errors });
      }

      case "generate-reply": {
        const r = body.review || {};
        const review = {
          id: String(r.id || ""),
          branch: BRANCH_KEYS.includes(r.branch) ? r.branch : "pillokhri",
          author: String(r.author || "").slice(0, 80),
          stars: Math.min(5, Math.max(1, Number(r.stars) || 5)),
          text: String(r.text || "").slice(0, 3000),
        };
        const tone = ["english", "hinglish", "hindi"].includes(body.tone) ? body.tone : settings.tone;
        const reply = await draftReply(review, tone, { extra: body.extra, timeoutMs: AI_TIMEOUT });
        if (review.id) {
          const pending = await getPending();
          if (pending[review.id]) {
            pending[review.id].draft = reply;
            pending[review.id].draftTone = tone;
            await savePending(pending);
          }
        }
        return json({ ok: true, reply, tone, sandbox: !live });
      }

      case "publish-reply": {
        const branch = requireBranch(body.branch);
        const reviewId = String(body.reviewId || "");
        const comment = String(body.comment || "").trim();
        if (!reviewId) return json({ error: "Missing reviewId" }, 400);
        if (comment.length < 5 || comment.length > 4000) return json({ error: "Reply must be 5–4000 characters." }, 400);

        if (!live) {
          const sb = await getSandboxState();
          sb.replied[reviewId] = comment;
          await saveSandboxState(sb);
          await logActivity({ type: "reply", status: "preview", branch, msg: `Sandbox: simulated publishing reply to review ${reviewId}.` });
          return json({ ok: true, sandbox: true, msg: "Sandbox: reply saved locally (not sent to Google)." });
        }
        const loc = getBranchLocationMap()[branch];
        if (!loc) return json({ error: `No GBP location ID mapped for ${branch}.` }, 400);
        await replyToReview(loc, reviewId, comment);
        const pending = await getPending();
        const author = pending[reviewId]?.author || "reviewer";
        delete pending[reviewId];
        await savePending(pending);
        await logActivity({ type: "reply", status: "published", branch, msg: `Approved & published reply to ${author}.` });
        return json({ ok: true, sandbox: false, msg: "Reply published on Google." });
      }

      case "dismiss-pending": {
        const pending = await getPending();
        delete pending[String(body.reviewId || "")];
        await savePending(pending);
        return json({ ok: true });
      }

      case "generate-post": {
        const type = Object.keys(POST_TYPES).includes(body.type) ? body.type : "awareness";
        const branch = body.branch === "all" || BRANCH_KEYS.includes(body.branch) ? body.branch : "all";
        const keywords = Array.isArray(body.keywords) ? body.keywords.map((k) => String(k).slice(0, 60)).slice(0, 8) : [];
        const language = ["english", "hinglish", "hindi"].includes(body.language) ? body.language : settings.postLanguage;
        const post = await generatePost({ type, branchKey: branch, keywords, festival: String(body.festival || ""), language, settings, timeoutMs: AI_TIMEOUT });
        return json({ ok: true, post, sandbox: !live });
      }

      case "publish-post": {
        const post = body.post || {};
        if (!post.summary || String(post.summary).length > 1500) return json({ error: "Post text is missing or longer than 1,500 characters." }, 400);
        if (!Object.keys(POST_TYPES).includes(post.type)) return json({ error: "Unknown post type." }, 400);
        const clean = {
          type: post.type,
          typeLabel: POST_TYPES[post.type],
          title: String(post.title || "").slice(0, 58),
          summary: String(post.summary),
          language: ["english", "hinglish", "hindi"].includes(post.language) ? post.language : "english",
          event: post.type === "camp" ? post.event || null : null,
          keywords_used: Array.isArray(post.keywords_used) ? post.keywords_used.slice(0, 8) : [],
        };
        const branch = body.branch || "all";
        const targets = branch === "all" ? BRANCH_KEYS : [requireBranch(branch)];

        if (!live) {
          await addPostHistory({ ...clean, branch, status: "preview", source: "dashboard" });
          await logActivity({ type: "post", status: "preview", branch, msg: `Sandbox: saved "${clean.title}" to Post history (not sent to Google).` });
          return json({ ok: true, sandbox: true, msg: "Sandbox: saved to Post history. Use Copy to post manually." });
        }
        const map = getBranchLocationMap();
        const bodyGbp = buildLocalPostBody(clean);
        const results = [];
        for (const b of targets) {
          if (!map[b]) {
            results.push({ branch: b, ok: false, error: "no location ID" });
            continue;
          }
          try {
            const created = await createLocalPost(map[b], bodyGbp);
            results.push({ branch: b, ok: true, state: created.state });
          } catch (e) {
            results.push({ branch: b, ok: false, error: e.message });
          }
        }
        const okCount = results.filter((r) => r.ok).length;
        await addPostHistory({ ...clean, branch, status: okCount ? "published" : "error", source: "dashboard", results });
        await logActivity({ type: "post", status: okCount ? "published" : "error", branch, msg: `Published "${clean.title}" to ${okCount}/${targets.length} branch(es).` });
        return json({ ok: okCount > 0, sandbox: false, results, msg: `Published to ${okCount}/${targets.length} branch(es).` }, okCount ? 200 : 502);
      }

      case "keyword-gap": {
        const text = String(body.text || "").trim();
        if (text.length < 30) return json({ error: "Paste at least a few lines of the competitor's description/services." }, 400);
        const result = await keywordGap(text, { timeoutMs: AI_TIMEOUT });
        return json({ ok: true, result });
      }

      case "sync-now": {
        const result = await runAutoReplyCycle({ budgetMs: 7500, maxAutoReplies: 2, source: "dashboard" });
        return json({ ok: true, result });
      }

      case "activity": {
        const [activity, posts, pending] = await Promise.all([getActivity(), getPostHistory(), getPending()]);
        return json({ ok: true, activity: activity.slice(0, 60), posts: posts.slice(0, 30), pendingCount: Object.keys(pending).length });
      }

      default:
        return json({ error: `Unknown action "${action}"` }, 400);
    }
  } catch (e) {
    console.error(`[manual-action] ${action}:`, e);
    // Never forward Google's 401/403 as-is: the dashboard treats 401 as "wrong PIN".
    return json({ error: e.message || "Server error" }, e.status === 400 ? 400 : e.status ? 502 : 500);
  }
};
