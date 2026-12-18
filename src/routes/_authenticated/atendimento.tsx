import { createFileRoute } from "@tanstack/react-router";
import { WhatsAppPage } from "@/components/WhatsAppPanel";

export const Route = createFileRoute("/_authenticated/atendimento")({
  head: () => ({ meta: [{ title: "WhatsApp · Atendimento — Core Suite" }] }),
  component: WhatsAppPage,
});
