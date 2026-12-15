import { createFileRoute } from "@tanstack/react-router";
import { SUPABASE_URL } from "@/integrations/supabase/env";

// Compatibilidade com cadastros antigos. Toda a validação ocorre na Edge Function.
const endpoint = SUPABASE_URL + "/functions/v1/asaas-webhook";
export const Route = createFileRoute("/api/public/billing/asaas")({
  server: {
    handlers: {
      GET: async () => {
        const res = await fetch(endpoint, { redirect: "error", cache: "no-store" });
        return Response.json({ ok: res.ok }, { status: res.status });
      },
      POST: async ({ request }) => {
        const token = request.headers.get("asaas-access-token");
        if (!token) return new Response(null, { status: 401 });
        const response = await fetch(endpoint, {
          method: "POST",
          redirect: "error",
          headers: { "Content-Type": "application/json", "asaas-access-token": token },
          body: await request.arrayBuffer(),
          signal: AbortSignal.timeout(15000),
        });
        return new Response(null, { status: response.status });
      },
    },
  },
});
