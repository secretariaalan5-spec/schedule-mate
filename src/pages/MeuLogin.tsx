import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import logo from "@/assets/logo.png";
import motherChildPhoto from "@/assets/login-mother-child.jpg";

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "Bom dia";
  if (hour >= 12 && hour < 18) return "Boa tarde";
  return "Boa noite";
}

export default function MeuLogin() {
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="relative h-[100dvh] w-full flex flex-col lg:flex-row overflow-hidden bg-background">
      {/* 1. Foto (altura calibrada em 62dvh no celular / coluna esquerda relativa no PC) */}
      <section className="absolute inset-x-0 top-0 h-[62dvh] z-0 lg:relative lg:w-[52%] lg:h-full lg:shrink-0 overflow-hidden bg-sidebar">
        <img
          src={motherChildPhoto}
          alt="Mãe segurando criança"
          className="w-full h-full object-cover object-[50%_14%] lg:object-[50%_25%]"
        />
      </section>

      {/* 2. Painel Flexbox (Bottom Sheet no celular / coluna direita no PC) */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-end lg:justify-center lg:items-center lg:p-12 lg:bg-background pointer-events-none lg:pointer-events-auto">
        <main
          className={cn(
            "pointer-events-auto w-full lg:max-w-[380px] flex flex-col overflow-hidden",
            sheetExpanded ? "h-[84dvh]" : "h-[60dvh]",
            "lg:h-auto bg-card lg:bg-transparent rounded-t-[28px] lg:rounded-none border-t border-border lg:border-0",
            "shadow-[0_-12px_36px_rgba(15,23,42,0.16)] lg:shadow-none",
            "transition-[height] duration-300 ease-out"
          )}
        >
        {/* Barrinha superior do Bottom Sheet (clique para subir/descer) */}
        <button
          type="button"
          aria-label={sheetExpanded ? "Recolher painel" : "Expandir painel"}
          onClick={() => setSheetExpanded((v) => !v)}
          className="lg:hidden pt-3 pb-1.5 flex items-center justify-center shrink-0"
        >
          <span className="w-11 h-1.5 rounded-full bg-border" />
        </button>

        {/* Conteúdo interno rolável com Flexbox */}
        <div className="login-motion-enter flex-1 lg:flex-none w-full min-h-0 overflow-y-auto px-6 pt-2 pb-8 lg:p-0 flex flex-col items-center">
          <div className="w-full max-w-[360px] flex flex-col items-center text-center">
            {/* Logo + Saudação */}
            <div className="w-14 h-14 lg:w-20 lg:h-20 rounded-2xl bg-card border border-border p-2 flex items-center justify-center shadow-sm">
              <img src={logo} alt="Saúde da Mulher" className="w-full h-full object-contain" />
            </div>

            <p className="text-xs font-medium text-primary mt-2.5">{getTimeGreeting()}</p>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground mt-0.5">
              Saúde da Mulher
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Portal Clínico de Agendamento
            </p>

            {/* Abas Entrar / Criar conta */}
            <div className="w-full flex p-1 rounded-lg bg-muted border border-border mt-4 mb-4">
              <button
                type="button"
                onClick={() => setTab("login")}
                className={cn(
                  "flex-1 h-9 rounded-md text-xs font-semibold transition-colors",
                  tab === "login"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("signup");
                  setSheetExpanded(true);
                }}
                className={cn(
                  "flex-1 h-9 rounded-md text-xs font-semibold transition-colors",
                  tab === "signup"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Criar conta
              </button>
            </div>

            {/* Formulário Flexbox */}
            <form
              noValidate
              onFocus={() => setSheetExpanded(true)}
              onSubmit={(e) => e.preventDefault()}
              className="w-full flex flex-col gap-3.5 text-left"
            >
              {tab === "signup" && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="meu-name" className="text-xs font-medium">
                    Nome completo
                  </Label>
                  <div className="relative flex items-center">
                    <User className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none" />
                    <Input
                      id="meu-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome completo"
                      className="h-11 pl-10 rounded-lg text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="meu-email" className="text-xs font-medium">
                  E-mail
                </Label>
                <div className="relative flex items-center">
                  <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none" />
                  <Input
                    id="meu-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seu@email.com"
                    className="h-11 pl-10 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="meu-password" className="text-xs font-medium">
                  {tab === "signup" ? "Senha (mínimo 6 caracteres)" : "Senha"}
                </Label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none" />
                  <Input
                    id="meu-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={tab === "signup" ? "Crie uma senha" : "Digite sua senha"}
                    className="h-11 pl-10 pr-10 rounded-lg text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    className="absolute right-2.5 p-1 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" className="w-full h-11 rounded-lg text-sm font-semibold mt-1">
                {tab === "login" ? "Entrar" : "Solicitar acesso"}
              </Button>
            </form>
          </div>
        </div>
        </main>
      </div>
    </div>
  );
}
