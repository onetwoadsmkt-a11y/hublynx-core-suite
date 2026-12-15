import logoUrl from "@/assets/core-suite-logo.svg?url";
import logoDarkUrl from "@/assets/core-suite-logo-dark.svg?url";
import symbolUrl from "@/assets/core-suite-symbol.svg?url";
import { useWorkspace } from "@/hooks/useWorkspace";

/**
 * Logo do topo do menu. Se a empresa ativa tem logo própria (white label), ela
 * substitui a da Core Suite, contida em no máximo 100×50 px sem distorcer.
 * Sem logo cadastrada, mostra a da Core Suite.
 */
export function HublynxLogo({
  className = "",
  collapsed = false,
  onDark = false,
}: {
  className?: string;
  collapsed?: boolean;
  /** sobre fundo escuro fixo (ex.: painel da tela de login) */
  onDark?: boolean;
}) {
  const { activeOrganization, brand } = useWorkspace();
  const orgLogo = brand?.logoUrl ?? null;
  // logo para o tema escuro (Aparência): troca a logo quando o menu/topo ficam escuros
  const orgLogoDark = brand?.logoDarkUrl ?? null;

  if (orgLogo || orgLogoDark) {
    const size = collapsed
      ? { maxWidth: "34px", maxHeight: "34px", width: "auto", height: "auto" }
      : { maxWidth: "100px", maxHeight: "50px", width: "auto", height: "auto" };
    const alt = activeOrganization?.name ?? "Logo da empresa";
    const light = orgLogo ?? orgLogoDark!;
    return (
      <div className={`flex items-center ${className}`}>
        {onDark ? (
          <img src={orgLogoDark ?? light} alt={alt} className="object-contain" style={size} />
        ) : orgLogoDark ? (
          <>
            <img src={light} alt={alt} className="logo-on-light object-contain" style={size} />
            <img src={orgLogoDark} alt={alt} className="logo-on-dark object-contain" style={size} />
          </>
        ) : (
          <img src={light} alt={alt} className="object-contain" style={size} />
        )}
      </div>
    );
  }

  // Logo da Core Suite: quatro blocos + "CORE SUITE". No tema escuro, versão clara do texto.
  if (collapsed) {
    return (
      <div className={`flex items-center ${className}`}>
        <img src={symbolUrl} alt="Core Suite" className="h-[34px] w-[34px]" />
      </div>
    );
  }
  return (
    <div className={`flex items-center ${className}`}>
      {onDark ? (
        <img src={logoDarkUrl} alt="Core Suite" className="h-10 w-auto" />
      ) : (
        <>
          <img src={logoUrl} alt="Core Suite" className="logo-on-light h-10 w-auto" />
          <img src={logoDarkUrl} alt="Core Suite" className="logo-on-dark h-10 w-auto" />
        </>
      )}
    </div>
  );
}

/** Assinatura da plataforma, independente da marca da empresa no topo. */
export function CoreMenuSignature({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <footer className="flex shrink-0 items-center justify-center gap-2 border-t px-2 py-3">
      {collapsed ? (
        <img src={symbolUrl} alt="Core Suite CRM" className="size-5" />
      ) : (
        <>
          <span className="text-[11px] text-muted-foreground">Tecnologia</span>
          <img src={logoUrl} alt="Core Suite CRM" className="logo-on-light h-6 w-auto" />
          <img src={logoDarkUrl} alt="Core Suite CRM" className="logo-on-dark h-6 w-auto" />
        </>
      )}
    </footer>
  );
}
