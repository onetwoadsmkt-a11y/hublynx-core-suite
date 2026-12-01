// Server-only — copia os arquivos das tarefas padrão do modelo para as tarefas do projeto.
import type { TemplateFile } from "./template-files.functions";

type Db = { from: (t: string) => any; storage: any };

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}
const templateFilePrefix = (organizationId: string) => `tt/${organizationId}/`;

/**
 * Copia os arquivos do modelo para as tarefas do projeto recém-criadas.
 * Melhor esforço: um arquivo que falha não impede os outros.
 */
export async function copyTemplateFilesToTasks(
  pairs: Array<{ taskId: string; files: TemplateFile[] }>,
  ctx: { projectId: string; organizationId: string; userId: string | null },
) {
  const list = pairs.filter((p) => p.files.length);
  if (!list.length || !ctx.userId) return;
  const db = await admin();
  const { ATTACHMENT_BUCKET } = await import("./attachments.server");
  for (const { taskId, files } of list) {
    for (const f of files) {
      if (!f.path.startsWith(templateFilePrefix(ctx.organizationId))) continue;
      try {
        const id = crypto.randomUUID();
        const ext = (f.path.split(".").pop() ?? "bin").toLowerCase();
        const to = `p/${ctx.projectId}/${taskId}/${id}.${ext}`;
        const cp = await db.storage.from(ATTACHMENT_BUCKET).copy(f.path, to);
        if (cp.error) continue;
        await db.from("task_attachments").insert({
          id,
          task_id: taskId,
          project_id: ctx.projectId,
          organization_id: ctx.organizationId,
          owner_id: ctx.userId,
          uploaded_by: ctx.userId,
          uploader_kind: "equipe",
          name: f.name,
          size: f.size,
          mime: f.mime,
          storage_path: to,
          note: "Do modelo do projeto",
        });
      } catch {
        // segue com os próximos
      }
    }
  }
}
