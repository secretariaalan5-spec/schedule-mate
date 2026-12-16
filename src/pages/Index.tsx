import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import Login from "./Login";
import Dashboard from "./Dashboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Clock, RefreshCw, ShieldX } from "lucide-react";
import { toast } from "sonner";
import logo from "@/assets/logo.png";

const Index = () => {
  const { user, loading, signOut } = useAuth();
  const [memberStatus, setMemberStatus] = useState<"loading" | "approved" | "pending" | "rejected" | "none">("loading");
  const [checking, setChecking] = useState(false);

  const checkMemberStatus = useCallback(async (userId: string, showFeedback = false) => {
    if (showFeedback) setChecking(true);
    try {
      const { data, error } = await supabase
        .from("team_members")
        .select("status")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        console.error("Erro ao verificar acesso:", error);
        setMemberStatus("pending");
        if (showFeedback) toast.error("Não foi possível verificar agora. Tente novamente.");
      } else if (!data) {
        setMemberStatus("none");
        if (showFeedback) toast.info("Solicitação ainda não encontrada na equipe.");
      } else if (data.status === "approved") {
        setMemberStatus("approved");
        if (showFeedback) toast.success("Acesso aprovado! Entrando no sistema...");
      } else if (data.status === "rejected") {
        setMemberStatus("rejected");
        if (showFeedback) toast.error("Seu acesso foi recusado pela coordenação.");
      } else {
        setMemberStatus("pending");
        if (showFeedback) toast.info("Seu acesso ainda aguarda aprovação do administrador.");
      }
    } finally {
      if (showFeedback) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setMemberStatus("loading");
      return;
    }
    checkMemberStatus(user.id, false);
  }, [user, checkMemberStatus]);

  if (loading || (user && memberStatus === "loading")) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary/25 border-t-primary" />
      </div>
    );
  }

  if (!user) return <Login />;

  if (memberStatus === "approved") return <Dashboard />;

  // Pending / rejected / none — show gate screen aligned with the clinical design system
  const isRejected = memberStatus === "rejected";
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md shadow-sm rounded-2xl border border-border bg-card">
        <CardHeader className="text-center pt-8 pb-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-card border border-border p-2 flex items-center justify-center mb-4">
            <img src={logo} alt="Saúde da Mulher" className="w-full h-full object-contain" />
          </div>
          <div className="mx-auto w-11 h-11 rounded-full bg-muted flex items-center justify-center mb-3">
            {isRejected ? (
              <ShieldX className="w-5 h-5 text-destructive" aria-hidden="true" />
            ) : (
              <Clock className="w-5 h-5 text-primary" aria-hidden="true" />
            )}
          </div>
          <CardTitle className="text-xl font-semibold tracking-tight">
            {isRejected ? "Acesso não autorizado" : "Aguardando aprovação"}
          </CardTitle>
          <CardDescription className="text-sm mt-1.5 leading-relaxed">
            {isRejected
              ? "Seu acesso ao sistema foi recusado. Procure a coordenação da unidade para mais informações."
              : "Sua solicitação foi registrada. Assim que o administrador aprovar seu acesso, você poderá entrar normalmente."}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-8 px-6 sm:px-8 space-y-3">
          <p className="text-xs text-muted-foreground text-center mb-4">
            Conectado como <span className="font-medium text-foreground">{user.email}</span>
          </p>
          {!isRejected && (
            <Button
              type="button"
              onClick={() => checkMemberStatus(user.id, true)}
              disabled={checking}
              className="w-full h-11 rounded-lg font-semibold"
            >
              <RefreshCw
                className={`w-4 h-4 mr-2 ${checking ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {checking ? "Verificando..." : "Verificar aprovação"}
            </Button>
          )}
          <Button
            type="button"
            onClick={() => signOut()}
            variant="outline"
            className="w-full h-11 rounded-lg"
          >
            Sair
          </Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default Index;
