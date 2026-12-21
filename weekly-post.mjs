// netlify/functions/weekly-post.mjs
// Scheduled Function — Google Business Profile posts (localPosts, mybusiness v4).
//
// netlify.toml schedule: "30 4,12 * * 1,4,6"  (cron is in UTC; IST = UTC + 5:30)
//   04:30 UTC = 10:00 AM IST   →  Monday & Thursday: keyword-optimised SEO post
//   12:30 UTC =  6:00 PM IST   →  Saturday: "Free Sunday Medical & Assessment Camp" EVENT post
// The single cron fires 6 times a week; this function works out which slot it is (in IST)
// and skips the other 3 firings (e.g. Monday 6 PM, Saturday 10 AM).
//
// In Sandbox Mode (default) posts are generated and saved to "Post history" in the
// dashboard for copy-paste, but nothing is published to Google.

import {
  CLINIC,
  BRANCH_KEYS,
  env,
  istParts,
  getSettings,
  saveSettings,
  generatePost,
  buildLocalPostBody,
  createLocalPost,
  getBranchLocationMap,
  gbpConfigured,
  addPostHistory,
  logActivity,
  setMeta,
} from "../lib/core.mjs";

function detectSlot(now = new Date()) {
  const p = istParts(now);
  // Allow ±1 hour of scheduler drift.
  if ((p.dow === 1 || p.dow === 4) && p.hour >= 9 && p.hour <= 11) return "seo";
  if (p.dow === 6 && p.hour >= 17 && p.hour <= 19) return "camp";
  return null;
}

export default async (req) => {
  const t0 = Date.now();
  const left = () => 25000 - (Date.now() - t0);

  let body = {};
  try {
    body = await req.json();
  } catch {
    /* optional */
  }

  // body.slot lets you test locally: netlify functions:invoke weekly-post --payload '{"slot":"camp"}'
  // (Scheduled functions cannot be called by URL in production.)
  const slot = ["seo", "camp"].includes(body.slot) ? body.slot : detectSlot();
  if (!slot) {
    console.log("[weekly-post] not a posting slot in IST — skipping.");
    return new Response(JSON.stringify({ ok: true, skipped: "not a posting slot" }), { status: 200 });
  }

  if (env("AUTOMATION_PAUSED") === "true") {
    await logActivity({ type: "post", status: "skipped", msg: "AUTOMATION_PAUSED=true — scheduled post skipped." });
    return new Response(JSON.stringify({ ok: true, skipped: "paused" }), { status: 200 });
  }

  const settings = await getSettings();
  if (slot === "seo" && !settings.autoPostEnabled) {
    await logActivity({ type: "post", status: "skipped", msg: "Scheduled SEO post skipped (turned off in dashboard)." });
    return new Response(JSON.stringify({ ok: true, skipped: "autoPost disabled" }), { status: 200 });
  }
  if (slot === "camp" && !settings.campEnabled) {
    await logActivity({ type: "post", status: "skipped", msg: "Sunday Camp post skipped (turned off in dashboard)." });
    return new Response(JSON.stringify({ ok: true, skipped: "camp disabled" }), { status: 200 });
  }

  const live = !settings.sandboxMode && gbpConfigured();
  const map = getBranchLocationMap();
  const branches = (slot === "camp" ? settings.campBranches : settings.postBranches).filter((b) => BRANCH_KEYS.includes(b));

  // Topic rotation: Monday = Treatment Awareness, Thursday = Patient Tips; service rotates each run.
  const rotation = Number(settings.rotation) || 0;
  const service = CLINIC.services[rotation % CLINIC.services.length];
  const type = slot === "camp" ? "camp" : istParts().dow === 4 ? "tips" : "awareness";

  const results = [];
  const logs = [];

  for (const branchKey of branches) {
    if (left() < 9000) {
      logs.push({ type: "post", status: "error", branch: branchKey, msg: "Ran out of time before this branch — will post next slot." });
      break;
    }
    const b = CLINIC.branches[branchKey];
    const keywords =
      type === "camp"
        ? ["Free physiotherapy camp Meerut", "Physiotherapist in Meerut", `Physiotherapy ${b.locality}`]
        : [service, "Physiotherapist in Meerut", `Physiotherapy clinic ${b.locality}`];
    try {
      const post = await generatePost({
        type,
        branchKey,
        keywords,
        language: settings.postLanguage,
        settings,
        timeoutMs: Math.min(14000, left() - 5000),
      });

      if (live && map[branchKey]) {
        const created = await createLocalPost(map[branchKey], buildLocalPostBody(post));
        results.push({ branch: branchKey, published: true, name: created.name, state: created.state });
        await addPostHistory({ ...post, status: "published", source: "schedule", googleName: created.name || null });
        logs.push({ type: "post", status: "published", branch: branchKey, msg: `Published "${post.title}" (${post.typeLabel}).` });
      } else {
        results.push({ branch: branchKey, published: false, preview: true });
        await addPostHistory({ ...post, status: "preview", source: "schedule" });
        logs.push({
          type: "post",
          status: "preview",
          branch: branchKey,
          msg: `Sandbox: generated "${post.title}" — ready to copy-paste from Post history.`,
        });
      }
    } catch (e) {
      console.error(`[weekly-post] ${branchKey}:`, e);
      results.push({ branch: branchKey, error: e.message });
      logs.push({ type: "post", status: "error", branch: branchKey, msg: e.message });
    }
  }

  if (slot === "seo") await saveSettings({ rotation: rotation + 1 });
  await logActivity(logs);
  await setMeta({ lastPostRun: new Date().toISOString(), lastPostSlot: slot });

  console.log("[weekly-post]", JSON.stringify({ slot, type, live, results }));
  return new Response(JSON.stringify({ ok: true, slot, type, live, results }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
};
