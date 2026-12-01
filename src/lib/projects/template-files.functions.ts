import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Arquivos das tarefas padrão do modelo de projeto. Ficam no bucket privado
 * "task-attachments" em `tt/<empresa>/<id>.<ext>` e a lista vai em
 * `project_template_tasks.attachments` (migração 40). Ao aplicar o modelo, cada arquivo
 * é copiado para a tarefa do projeto (vira anexo normal da tarefa).
 */

const uuid = z.string().uuid();
type Db = { from: (t: string) => any; rpc: (fn: string, a?: Record<string, unknown>) => any };

export type TemplateFile = { id: string; name: string; path: string; size: number; mime: string };

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db & { storage: any };
}

async function assertMember(db: Db, organizationId: string) {
  const { data, error } = await db.rpc("is_org_member", { _org: organizationId });
  if (error) throw new Error(error.message);
  if (data !== true) throw new Error("Sem acesso a esta empresa.");
}

export const templateFilePrefix = (organizationId: string) => `tt/${organizationId}/`;

export const uploadTemplateTaskFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    if (!(d instanceof FormData)) throw new Error("Envio inválido.");
    const organizationId = uuid.parse(d.get("organizationId"));
    const file = d.get("file");
    if (!(file instanceof File)) throw new Error("Selecione um arquivo.");
    return { organizationId, file };
  })
  .handler(async ({ data, context }): Promise<TemplateFile> => {
    await assertMember(context.supabase as unknown as Db, data.organizationId);
    const { readAttachment, ATTACHMENT_BUCKET } = await import("./attachments.server");
    const f = await readAttachment(data.file);
    const id = crypto.randomUUID();
    const path = `${templateFilePrefix(data.organizationId)}${id}.${f.ext}`;
    const up = await (await admin()).storage
      .from(ATTACHMENT_BUCKET)
      .upload(path, f.bytes, { contentType: f.mime, upsert: false });
    if (up.error) throw new Error(`Falha ao guardar o arquivo: ${up.error.message}`);
    return { id, name: f.name, path, size: f.bytes.length, mime: f.mime };
  });

export const templateTaskFileUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, path: z.string().min(1).max(300), name: z.string().max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertMember(context.supabase as unknown as Db, data.organizationId);
    if (!data.path.startsWith(templateFilePrefix(data.organizationId))) throw new Error("Arquivo inválido.");
    const { signedDownloadUrl } = await import("./attachments.server");
    return { url: await signedDownloadUrl(await admin(), data.path, data.name) };
  });
