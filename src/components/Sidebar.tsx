import { useState, useEffect } from "react";
import { Calendar, Users, Building, HandCoins, LogOut, ChevronLeft, User, Syringe } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import InviteLink from "@/components/InviteLink";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  onSignOut: () => void;
}

const navItems = [
  { id: "agenda", label: "Agenda", icon: Calendar },
  { id: "pacientes", label: "Pacientes", icon: Users },
  { id: "unidades", label: "Unidades", icon: Building },
  { id: "implanon", label: "Implanon", icon: Syringe },
  { id: "emprestimos", label: "Empréstimos", icon: HandCoins },
];

export default function Sidebar({
  activeTab,
  onTabChange,
  onSignOut,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const { user } = useAuth();
  const [profileName, setProfileName] = useState("");

  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      const { data } = await supabase
        .from("team_members")
        .select("name, email")
        .eq("user_id", user.id)
        .maybeSingle();
      if (data) {
        setProfileName(data.name || data.email.split("@")[0]);
      }
    };
    fetchProfile();

    const fetchPending = async () => {
      const { count } = await supabase
        .from("team_members")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending");
      setPendingCount(count ?? 0);
    };
    fetchPending();
    const channelName = `sidebar_team_members_badge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on("postgres_changes", { event: "*", schema: "public", table: "team_members" }, fetchPending)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  return (
    <div
      className={cn(
        "hidden md:flex h-screen flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200 relative shrink-0 z-30",
        collapsed ? "w-[72px]" : "w-[236px]"
      )}
    >
      {/* Header / Logo */}
      <div className={cn(
        "px-4 py-5 flex items-center gap-3 border-b border-white/10 shrink-0",
        collapsed && "justify-center px-2"
      )}>
        <div className="w-9 h-9 rounded-lg bg-white p-1 flex items-center justify-center shrink-0">
          <img
            className="w-full h-full object-contain"
            src="/logo.png"
            alt="Logo Saúde da Mulher"
          />
        </div>
        {!collapsed && (
          <div className="leading-tight min-w-0">
            <h1 className="text-sm font-semibold text-white truncate">Saúde da Mulher</h1>
            <p className="text-[11px] text-white/70 truncate">Portal Clínico</p>
          </div>
        )}
      </div>

      {/* Main Menu */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto no-scrollbar">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onTabChange(item.id)}
              className={cn(
                "flex items-center w-full px-3.5 py-2.5 rounded-lg text-sm transition-colors",
                collapsed && "justify-center px-2",
                isActive
                  ? "bg-white/20 text-white font-semibold"
                  : "text-white/80 hover:bg-white/10 hover:text-white font-medium"
              )}
              title={collapsed ? item.label : undefined}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {!collapsed && <span className="ml-3 truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Footer Profile & Actions */}
      <div className="p-3 border-t border-white/10 mt-auto space-y-1 shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className={cn(
                "flex items-center gap-2.5 p-2 w-full text-left transition-colors rounded-lg hover:bg-white/10 relative",
                collapsed && "justify-center"
              )}
              title={collapsed ? "Perfil e Equipe" : undefined}
            >
              <div className="w-8 h-8 rounded-full bg-white/20 text-white flex items-center justify-center font-semibold text-xs shrink-0 relative">
                {profileName ? (
                  profileName.substring(0, 2).toUpperCase()
                ) : (
                  <User className="w-4 h-4" />
                )}
                {pendingCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-destructive rounded-full border-2 border-sidebar" />
                )}
              </div>
              {!collapsed && (
                <div className="leading-tight min-w-0 flex-1">
                  <h4 className="font-semibold text-xs text-white truncate" title={profileName || "Administradora"}>
                    {profileName || "Administradora"}
                  </h4>
                  <p className="text-[11px] text-white/70 flex items-center gap-1 truncate">
                    Equipe Clínica
                    {pendingCount > 0 && (
                      <span className="bg-destructive text-destructive-foreground text-[10px] px-1.5 rounded-full font-semibold">
                        +{pendingCount}
                      </span>
                    )}
                  </p>
                </div>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56" side="right" sideOffset={10}>
            <DropdownMenuLabel>Configurações & Perfil</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => setTeamOpen(true)} className="flex items-center justify-between font-medium">
              <span>Gerenciar Equipe</span>
              {pendingCount > 0 && (
                <span className="bg-destructive text-destructive-foreground text-[10px] font-semibold px-1.5 py-0.5 rounded-full">
                  {pendingCount}
                </span>
              )}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Logout Button */}
        <button
          onClick={onSignOut}
          className={cn(
            "flex items-center w-full px-3.5 py-2 rounded-lg transition-colors text-white/80 hover:bg-white/10 hover:text-white text-sm font-medium",
            collapsed && "justify-center px-2"
          )}
          title={collapsed ? "Sair" : undefined}
        >
          <LogOut className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span className="ml-3">Sair</span>}
        </button>
      </div>

      {/* Collapse Toggle */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="absolute -right-3 top-20 bg-card border border-border rounded-full p-1 shadow-sm text-foreground hover:bg-muted z-40"
        title={collapsed ? "Expandir menu" : "Recolher menu"}
      >
        <ChevronLeft className={cn("w-3.5 h-3.5 transition-transform", collapsed && "rotate-180")} />
      </button>

      {/* Team dialog */}
      <InviteLink
        open={teamOpen}
        onOpenChange={setTeamOpen}
      />
    </div>
  );
}


