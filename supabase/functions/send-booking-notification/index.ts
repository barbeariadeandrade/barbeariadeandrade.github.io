import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAPS_URL = "https://www.google.com/maps/search/?api=1&query=Waldemar%20Jacob%20Michel%2C%2035%2C%20Passo%20Fundo%2C%20RS%2C%2099060-469";
const BARBERSHOP_ADDRESS = "Waldemar Jacob Michel, 35, Passo Fundo/RS";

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
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const appId = Deno.env.get("ONESIGNAL_APP_ID")!;
    const restKey = Deno.env.get("ONESIGNAL_REST_API_KEY")!;
    if (!supabaseUrl || !anonKey || !serviceKey || !appId || !restKey) {
      return json({ error: "Faltam secrets obrigatórios no Supabase." }, 500);
    }

    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "");
    if (!token) return json({ error: "Não autenticado." }, 401);

    const authClient = createClient(supabaseUrl, anonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return json({ error: "Sessão inválida." }, 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const { appointment_id: appointmentId } = await req.json();
    if (typeof appointmentId !== "string") return json({ error: "Agendamento inválido." }, 400);

    const { data: appointment, error: appointmentError } = await admin
      .from("appointments")
      .select("id, client_id, barber_id, starts_at, status")
      .eq("id", appointmentId)
      .maybeSingle();

    if (appointmentError || !appointment) return json({ error: "Agendamento não encontrado." }, 404);
    if (appointment.client_id !== user.id) return json({ error: "Sem permissão para este agendamento." }, 403);
    if (!["pending", "confirmed"].includes(appointment.status)) return json({ error: "Agendamento não está ativo." }, 409);

    const [{ data: client }, { data: barber }] = await Promise.all([
      admin.from("profiles").select("full_name").eq("id", appointment.client_id).maybeSingle(),
      admin.from("barbers").select("display_name,user_id").eq("id", appointment.barber_id).maybeSingle(),
    ]);

    const formattedDate = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(appointment.starts_at));
    const clientName = client?.full_name || "Cliente";
    const barberName = barber?.display_name || "Barbeiro";
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Key ${restKey}`,
    };

    const sendPush = async (externalId: string, heading: string, message: string) => {
      const response = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers,
        body: JSON.stringify({
          app_id: appId,
          target_channel: "push",
          include_aliases: { external_id: [externalId] },
          headings: { pt: heading },
          contents: { pt: message },
          url: MAPS_URL,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(JSON.stringify(result));
      return result;
    };

    const clientResult = await sendPush(
      appointment.client_id,
      "Agendamento confirmado — Barbearia De Andrade",
      `Olá, ${clientName}! Seu horário com ${barberName} está confirmado para ${formattedDate}. Endereço: ${BARBERSHOP_ADDRESS}. Toque na notificação para abrir o Google Maps.`,
    );

    let barberResult = null;
    if (barber?.user_id) {
      barberResult = await sendPush(
        barber.user_id,
        "Novo agendamento — Barbearia De Andrade",
        `${clientName} agendou com você para ${formattedDate}. Local: ${BARBERSHOP_ADDRESS}. Toque na notificação para abrir o Google Maps.`,
      );
    }

    return json({
      ok: true,
      client_notification_id: clientResult?.id ?? null,
      barber_notification_id: barberResult?.id ?? null,
    });
  } catch (error) {
    console.error("send-booking-notification:", error);
    return json({ error: error instanceof Error ? error.message : "Erro interno." }, 500);
  }
});
