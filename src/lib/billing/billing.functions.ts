import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BillingCycle } from "./plans";

type Status = {
  isAdmin: boolean;
  configured: boolean;
  enabled: boolean;
  migrationMissing: boolean;
  environment: "produção" | "sandbox" | null;
  org: { name: string; status: string; trialExpiresAt: string | null };
  subscription: {
    plan: string | null;
    status: string | null;
    cycle: BillingCycle | null;
    billingStatus: string | null;
    periodEnd: string | null;
    lastPaymentAt: string | null;
    email: string | null;
  } | null;
};
type Payment = {
  id: string;
  value: number;
  dueDate: string;
  method: string;
  pix: { encodedImage: string; payload: string; expirationDate: string } | null;
  boleto: { identificationField: string } | null;
};

// O cliente da sessão encaminha o JWT. A função revalida usuário e vínculo com a empresa.
async function invoke<T>(
  client: Pick<SupabaseClient, "functions">,
  action: string,
  data: Record<string, unknown>,
): Promise<T> {
  const { data: result, error } = await client.functions.invoke("asaas-checkout", { body: { ...data, action } });
  if (error) {
    const details = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
    throw new Error(details?.error ?? "Não foi possível conectar ao serviço de cobrança.");
  }
  return result as T;
}

export const getBillingStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(({ data, context }) => invoke<Status>(context.supabase, "status", data));

export const startSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: z.string().uuid(),
        cycle: z.enum(["mensal", "anual"]), expectedPrice:z.number().positive(),revision:z.number().int().positive(),
        method: z.enum(["PIX", "BOLETO"]).default("PIX"),
        name: z.string().trim().min(3).max(120),
        document: z.string().trim().min(11).max(20),
        email: z.string().trim().email().max(160),
        phone: z.string().trim().max(30).optional(),
      })
      .parse(d),
  )
  .handler(({ data, context }) => invoke<{ started: boolean }>(context.supabase, "start", data));

export const getTransparentPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(
    async ({ data, context }) =>
      (await invoke<{ payment: Payment | null }>(context.supabase, "payment", data)).payment,
  );
