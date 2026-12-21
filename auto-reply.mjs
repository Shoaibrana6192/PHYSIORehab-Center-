// netlify/functions/auto-reply.mjs
// Scheduled Function — runs every 6 hours (schedule is set in netlify.toml: "0 */6 * * *").
//
// What it does on each run:
//   1. Fetches the latest reviews for every branch in GBP_LOCATION_IDS (mybusiness v4).
//   2. 4★–5★ unanswered  → Gemini writes an SEO-friendly reply → published automatically
//                           (only if "Auto-reply 4★ & 5★" is ON in the dashboard).
//   3. 1★–3★ unanswered  → NEVER auto-published. Gemini drafts a polite reply, the review
//                           is added to the "Pending Approval" queue, and an alert is sent to
//                           ALERT_WEBHOOK_URL and/or WhatsApp Cloud API (if configured).
//   4. Nothing is published while Sandbox Mode is ON (the default).
//
// Netlify scheduled functions have a 30-second limit, so work is time-boxed (24 s) and
// anything left over is picked up on the next run (or via "Sync now" in the dashboard).

import { runAutoReplyCycle, env } from "../lib/core.mjs";

export default async (req) => {
  let nextRun = null;
  try {
    ({ next_run: nextRun } = await req.json());
  } catch {
    /* body is optional */
  }

  const maxAutoReplies = Math.max(1, Math.min(20, Number(env("MAX_AUTO_REPLIES_PER_RUN", "8")) || 8));

  try {
    const result = await runAutoReplyCycle({ budgetMs: 24000, maxAutoReplies, source: "schedule" });
    console.log("[auto-reply] done", JSON.stringify({ ...result, nextRun }));
    return new Response(JSON.stringify({ ok: true, result, nextRun }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (e) {
    console.error("[auto-reply] failed:", e);
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
};
