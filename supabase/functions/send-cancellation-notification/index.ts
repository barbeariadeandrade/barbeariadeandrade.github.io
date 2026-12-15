import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const appId = Deno.env.get("ONESIGNAL_APP_ID")!;
    const restKey = Deno.env.get("ONESIGNAL_REST_API_KEY")!;
    if (!url || !anon || !service || !appId || !restKey) return json({ error: "Faltam secrets obrigatórios." }, 500);

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "");
    if (!token) return json({ error: "Não autenticado." }, 401);
    const auth = createClient(url, anon);
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (authError || !user) return json({ error: "Sessão inválida." }, 401);

    const admin = createClient(url, service);
    const { appointment_id: id } = await req.json();
    if (typeof id !== "string") return json({ error: "Agendamento inválido." }, 400);

    const { data: appt, error } = await admin.from("appointments")
      .select("id,client_id,barber_id,starts_at,status")
      .eq("id", id).maybeSingle();
    if (error || !appt) return json({ error: "Agendamento não encontrado." }, 404);
    if (appt.status !== "cancelled") return json({ error: "O agendamento ainda não está cancelado." }, 409);

    const [{ data: barber }, { data: client }] = await Promise.all([
      admin.from("barbers").select("display_name,user_id").eq("id", appt.barber_id).maybeSingle(),
      admin.from("profiles").select("full_name").eq("id", appt.client_id).maybeSingle(),
    ]);
    const isClient = appt.client_id === user.id;
    const isBarber = barber?.user_id === user.id;
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!isClient && !isBarber && profile?.role !== "admin") return json({ error: "Sem permissão." }, 403);
    if (!barber?.user_id) return json({ ok: true, sent: false, reason: "Barbeiro sem usuário vinculado." });

    const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(appt.starts_at));
    const response = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Key ${restKey}` },
      body: JSON.stringify({
        app_id: appId,
        target_channel: "push",
        include_aliases: { external_id: [barber.user_id] },
        headings: { pt: "Agendamento cancelado — Barbearia De Andrade" },
        contents: { pt: `${client?.full_name || "Um cliente"} cancelou o horário de ${date}.` },
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(JSON.stringify(result));
    return json({ ok: true, sent: true, notification_id: result?.id ?? null });
  } catch (error) {
    console.error("send-cancellation-notification:", error);
    return json({ error: error instanceof Error ? error.message : "Erro interno." }, 500);
  }
});