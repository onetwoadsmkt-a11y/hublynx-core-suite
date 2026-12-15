import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlarmClock, X } from "lucide-react";

/**
 * "Seu plano venceu" no modelo aprovado: painel escuro à esquerda, texto e ações à direita.
 * `PlanExpiredDialog`: por cima do Core em modo só consulta (fecha e volta na próxima sessão).
 * `PlanExpiredScreen`: tela inteira (teste grátis encerrado, quando os dados ficam bloqueados).
 */

function Body({ title, text, isAdmin, onClose }: { title: string; text: string; isAdmin: boolean; onClose?: () => void }) {
  return (
    <div className="flex w-full max-w-2xl overflow-hidden rounded-2xl bg-card text-left shadow-2xl">
      <div className="hidden w-48 shrink-0 flex-col items-center justify-center gap-3 p-6 sm:flex" style={{ background: "var(--band-bg, #071A3D)", color: "var(--band-fg, #fff)" }}>
        <AlarmClock className="h-16 w-16 text-primary" aria-hidden="true" />
      </div>
      <div className="relative flex flex-1 flex-col gap-3.5 p-6 sm:p-8">
        {onClose && (
          <button type="button" aria-label="Fechar" onClick={onClose} className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-muted">
            <X className="h-5 w-5" />
          </button>
        )}
        <h2 className="pr-10 text-2xl font-bold">{title}</h2>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          {isAdmin ? text : "Peça ao administrador da sua empresa para regularizar a assinatura do Core."}
        </p>
        {isAdmin && (
          <div className="mt-1 flex flex-wrap gap-2.5">
            <Link to="/assinatura" onClick={onClose} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-[15px] font-bold text-primary-foreground">
              Pagar agora
            </Link>
            <Link to="/assinatura" onClick={onClose} className="inline-flex min-h-11 items-center rounded-xl border px-5 text-[15px] font-semibold">
              Ver minha assinatura
            </Link>
          </div>
        )}
        {isAdmin && <p className="text-xs text-muted-foreground">Pix, boleto ou cartão. O acesso volta na hora em que o pagamento é confirmado.</p>}
      </div>
    </div>
  );
}

export function PlanExpiredDialog({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const key = "core-plan-expired-seen:" + orgId;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(sessionStorage.getItem(key) !== "1");
    } catch {
      setOpen(true);
    }
  }, [key]);
  if (!open) return null;
  const close = () => {
    try {
      sessionStorage.setItem(key, "1");
    } catch {
      /* ignora */
    }
    setOpen(false);
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Seu plano venceu" className="fixed inset-0 z-[60] grid place-items-center bg-[#071A3D]/55 p-4">
      <Body
        title="Seu plano venceu"
        text="Você ainda pode ver tudo e exportar seus dados. Para voltar a criar e editar leads, tarefas e projetos, pague a fatura em aberto."
        isAdmin={isAdmin}
        onClose={close}
      />
    </div>
  );
}

export function PlanExpiredScreen({ title, text, isAdmin }: { title: string; text: string; isAdmin: boolean }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Body title={title} text={text} isAdmin={isAdmin} />
    </div>
  );
}
