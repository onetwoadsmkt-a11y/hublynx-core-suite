import { Building2, Check, ChevronDown, Shield } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function WorkspaceSwitcher() {
  const { organizations, activeOrganization, setActiveOrganization, isSuperAdmin } = useWorkspace();
  const navigate = useNavigate();

  // Conta da plataforma: Central Administrativa + assinantes em modo suporte.
  if (isSuperAdmin) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="min-w-0 gap-1.5 px-2 text-muted-foreground hover:text-foreground sm:gap-2 sm:px-3">
            {activeOrganization ? <Building2 className="h-4 w-4" /> : <Shield className="h-4 w-4" />}
            <span className="max-w-[24vw] truncate sm:max-w-[180px]">
              {activeOrganization ? `Suporte: ${activeOrganization.name}` : "Central Administrativa"}
            </span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[70vh] w-64 overflow-y-auto">
          <DropdownMenuItem
            className="gap-2"
            onClick={() => {
              setActiveOrganization("");
              void navigate({ to: "/admin" });
            }}
          >
            <Check className={`h-4 w-4 ${!activeOrganization ? "opacity-100" : "opacity-0"}`} />
            <span>Central Administrativa</span>
          </DropdownMenuItem>
          {organizations.length > 0 && <DropdownMenuSeparator />}
          {organizations.length > 0 && (
            <DropdownMenuLabel className="text-xs text-muted-foreground">Abrir assinante (modo suporte)</DropdownMenuLabel>
          )}
          {organizations.map((o) => (
            <DropdownMenuItem
              key={o.id}
              className="gap-2"
              onClick={() => {
                setActiveOrganization(o.id);
                void navigate({ to: "/dashboard" });
              }}
            >
              <Check className={`h-4 w-4 ${o.id === activeOrganization?.id ? "opacity-100" : "opacity-0"}`} />
              <span className="truncate">{o.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  // Discreto: só aparece quando o usuário participa de mais de uma empresa.
  if (organizations.length < 2 || !activeOrganization) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="min-w-0 gap-1.5 px-2 text-muted-foreground hover:text-foreground sm:gap-2 sm:px-3">
          <Building2 className="h-4 w-4" />
          <span className="max-w-[24vw] truncate sm:max-w-[160px]">{activeOrganization.name}</span>
          <ChevronDown className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-64 overflow-y-auto">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Minhas empresas</DropdownMenuLabel>
        {organizations.map((o) => (
          <DropdownMenuItem key={o.id} onClick={() => setActiveOrganization(o.id)} className="gap-2">
            <Check className={`h-4 w-4 ${o.id === activeOrganization.id ? "opacity-100" : "opacity-0"}`} />
            <span className="truncate">{o.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
