import { createClient } from "npm:@supabase/supabase-js@2";

type FlowPalUser = { id: string; line_user_id: string; timezone: string | null };
type FlowPalTask = { title: string; duration_minutes: number; due_at: string | null };
type StudySession = { id: string; title: string; starts_at: string };

const corsHeaders = { "Content-Type": "application/json" };

function localTime(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(date)
    .reduce<Record<string, string>>((result, part) => ({ ...result, [part.type]: part.value }), {});

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function summary(tasks: FlowPalTask[]) {
  if (!tasks.length) return "You have no remaining tasks. Enjoy the breathing room ✨";
  const items = tasks.slice(0, 5).map((task) => `• ${task.title} (${task.duration_minutes} min)`).join("\n");
  return `Flow check-in: ${tasks.length} task${tasks.length === 1 ? "" : "s"} left.\n${items}\n\nOpen FlowPal to see your plan.`;
}

async function pushLine(userId: string, text: string) {
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  if (!token) throw new Error("LINE_CHANNEL_ACCESS_TOKEN is not set in Supabase secrets.");

  const response = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ to: userId, messages: [{ type: "text", text }] }),
  });
  if (!response.ok) throw new Error(`LINE push failed (${response.status}).`);
}

Deno.serve(async (request) => {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRole) return new Response(JSON.stringify({ error: "Supabase credentials missing" }), { status: 500, headers: corsHeaders });

  const supabase = createClient(url, serviceRole, { auth: { autoRefreshToken: false, persistSession: false } });
  // The secret is generated and kept in Supabase Vault. The Edge Function only
  // sends the presented value to a service-role-only verifier, so the secret
  // never needs to be copied into Function environment variables.
  const presentedSecret = request.headers.get("x-flowpal-cron-secret");
  if (!presentedSecret) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
  }
  const { data: authorized, error: authError } = await supabase.rpc("verify_flowpal_cron_secret", {
    candidate: presentedSecret,
  });
  if (authError) {
    return new Response(JSON.stringify({ error: "Cron authorization failed" }), { status: 500, headers: corsHeaders });
  }
  if (!authorized) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
  }

  const now = new Date();
  const { data: users, error } = await supabase
    .from("flowpal_users")
    .select("id, line_user_id, timezone")
    .eq("reminders_enabled", true)
    .not("line_user_id", "is", null);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });

  let sent = 0;
  for (const user of (users ?? []) as FlowPalUser[]) {
    const current = localTime(now, user.timezone || "Asia/Tokyo");

    if (current.minute < 5 && [7, 10, 13, 16, 19, 22].includes(current.hour)) {
      const reminderType = `${current.date}-checkin-${current.hour}`;
      const { data: previous } = await supabase
        .from("reminder_log")
        .select("id")
        .eq("user_id", user.id)
        .eq("reminder_type", reminderType)
        .maybeSingle();

      if (!previous) {
        const { data: tasks } = await supabase
          .from("tasks")
          .select("title, duration_minutes, due_at")
          .eq("user_id", user.id)
          .neq("status", "done")
          .order("due_at", { ascending: true, nullsFirst: false });
        const greeting = current.hour === 7 ? "Good morning!\n\n" : "";
        await pushLine(user.line_user_id, greeting + summary((tasks ?? []) as FlowPalTask[]));
        await supabase.from("reminder_log").insert({ user_id: user.id, reminder_type: reminderType });
        sent += 1;
      }
    }

    // Cron can start several seconds late. A wider lookback prevents reminders
    // near the five-minute boundary from being skipped; the sent timestamp
    // still guarantees each session is pushed only once.
    const tenMinutesAgo = new Date(now.getTime() - 10 * 60_000).toISOString();
    const { data: sessions } = await supabase
      .from("study_sessions")
      .select("id, title, starts_at")
      .eq("user_id", user.id)
      .eq("status", "planned")
      .is("start_reminder_sent_at", null)
      .gte("starts_at", tenMinutesAgo)
      .lte("starts_at", now.toISOString());

    for (const session of (sessions ?? []) as StudySession[]) {
      await pushLine(user.line_user_id, `Time to start: ${session.title}.\n\nSend “start ${session.title}” when you begin.`);
      await supabase.from("study_sessions").update({ start_reminder_sent_at: now.toISOString() }).eq("id", session.id);
      sent += 1;
    }
  }

  return new Response(JSON.stringify({ ok: true, sent }), { headers: corsHeaders });
});
