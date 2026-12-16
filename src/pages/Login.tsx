import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import logo from "@/assets/logo.png";
import motherChildPhoto from "@/assets/login-mother-child.jpg";
import {
  MIN_PASSWORD_LENGTH,
  getPasswordStrength,
  isValidEmail,
  translateAuthError,
} from "@/lib/authValidation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
} from "lucide-react";

const REMEMBERED_EMAIL_KEY = "saude_mulher_remembered_email";

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "Bom dia";
  if (hour >= 12 && hour < 18) return "Boa tarde";
  return "Boa noite";
}

interface FieldErrors {
  name?: string;
  email?: string;
  password?: string;
}

export default function Login() {
  const [email, setEmail] = useState(() => {
    try {
      return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
    } catch {
      return "";
    }
  });
  const [rememberEmail, setRememberEmail] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pendingNotice, setPendingNotice] = useState(false);

  // Mobile bottom-sheet Flexbox expand & drag state
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const signupTabRef = useRef<HTMLButtonElement>(null);

  const [searchParams] = useSearchParams();
  const invitedBy = searchParams.get("invited_by") || "";
  const [tab, setTab] = useState<"login" | "signup">(
    searchParams.get("tab") === "signup" || Boolean(invitedBy) ? "signup" : "login"
  );

  const greeting = useMemo(() => getTimeGreeting(), []);
  const passwordStrength = useMemo(() => getPasswordStrength(password), [password]);

  const switchTab = (nextTab: "login" | "signup") => {
    if (loading || nextTab === tab) return;
    setTab(nextTab);
    setPassword("");
    setShowPassword(false);
    setCapsLockOn(false);
    setFormError(null);
    setFieldErrors({});
    if (nextTab === "signup") {
      setSheetExpanded(true);
    }
  };

  useEffect(() => {
    if (tab === "signup") {
      setSheetExpanded(true);
    }
  }, [tab]);

  useEffect(() => {
    if (!sheetExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSheetExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetExpanded]);

  const syncRememberedEmail = (currentEmail: string, shouldRemember: boolean) => {
    try {
      if (shouldRemember && currentEmail.trim()) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, currentEmail.trim());
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    } catch {
      // Ignore storage errors in private browsing
    }
  };

  const handlePasswordKeyEvent = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next = tab === "login" ? "signup" : "login";
      switchTab(next);
      (next === "login" ? loginTabRef : signupTabRef).current?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      switchTab("login");
      loginTabRef.current?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      switchTab("signup");
      signupTabRef.current?.focus();
    }
  };

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartY.current = e.clientY;
    setIsDragging(true);
    setDragOffset(0);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    const delta = e.clientY - dragStartY.current;
    // Directionally clamp drag so user never drags into empty space
    const clamped = sheetExpanded
      ? Math.max(0, Math.min(200, delta))
      : Math.max(-200, Math.min(0, delta));
    setDragOffset(clamped);
  };

  const handleSheetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    const delta = e.clientY - dragStartY.current;
    dragStartY.current = null;
    setIsDragging(false);
    setDragOffset(0);

    if (delta < -35) {
      setSheetExpanded(true);
    } else if (delta > 35) {
      setSheetExpanded(false);
    } else if (Math.abs(delta) < 6) {
      setSheetExpanded((prev) => !prev);
    }
  };

  const handleSheetPointerCancel = () => {
    dragStartY.current = null;
    setIsDragging(false);
    setDragOffset(0);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFormError(null);

    const trimmedEmail = email.trim();
    const errors: FieldErrors = {};

    if (!trimmedEmail) {
      errors.email = "Informe seu e-mail.";
    } else if (!isValidEmail(trimmedEmail)) {
      errors.email = "Informe um endereço de e-mail válido.";
    }
    if (!password) {
      errors.password = "Informe sua senha.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      if (errors.email) emailRef.current?.focus();
      else if (errors.password) passwordRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setPendingNotice(false);
    setLoading(true);

    try {
      syncRememberedEmail(trimmedEmail, rememberEmail);

      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        setFormError(translateAuthError(error.message));
      }
    } catch {
      setFormError("Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const errors: FieldErrors = {};

    if (!trimmedName) {
      errors.name = "Informe seu nome completo.";
    }
    if (!trimmedEmail) {
      errors.email = "Informe seu e-mail.";
    } else if (!isValidEmail(trimmedEmail)) {
      errors.email = "Informe um endereço de e-mail válido.";
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      if (errors.name) nameRef.current?.focus();
      else if (errors.email) emailRef.current?.focus();
      else if (errors.password) passwordRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: { emailRedirectTo: window.location.origin },
      });

      if (error) {
        setFormError(translateAuthError(error.message));
        return;
      }

      if (data.user) {
        const { error: insertError } = await supabase.from("team_members").insert({
          user_id: data.user.id,
          email: trimmedEmail,
          name: trimmedName,
          invited_by: invitedBy || null,
        });
        if (insertError) {
          console.error("Erro ao registrar solicitação na equipe:", insertError);
          setFormError(
            "Sua conta foi criada, mas não conseguimos enviar sua solicitação à fila de aprovação. Procure a coordenação."
          );
          return;
        }
      }

      setPassword("");
      setShowPassword(false);
      setPendingNotice(true);
      toast.success("Solicitação enviada! Aguarde a aprovação do administrador.");
      setTab("login");
    } catch {
      setFormError("Não foi possível concluir o cadastro agora. Tente novamente em instantes.");
    } finally {
      setLoading(false);
    }
  };

  const isShortPassword = password.length > 0 && !passwordStrength.meetsMinLength;

  return (
    <div className="relative h-[100dvh] w-full flex flex-col md:flex-row overflow-hidden bg-background">
      {/* 1. Foto Editorial (topo no mobile / coluna esquerda a partir de md: 768px) */}
      <section
        onClick={() => {
          if (sheetExpanded) setSheetExpanded(false);
        }}
        className="absolute inset-x-0 top-0 h-[62dvh] z-0 md:relative md:w-[46%] lg:w-[52%] md:h-full md:shrink-0 overflow-hidden bg-sidebar"
      >
        <img
          src={motherChildPhoto}
          alt="Mãe segurando criança em ambiente acolhedor"
          className="w-full h-full object-cover object-[50%_14%] md:object-[50%_25%]"
        />
      </section>

      {/* 2. Painel de Login Flexbox (Bottom Sheet no mobile / cartão com scroll seguro em md+/PC) */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-end md:justify-start md:items-center md:overflow-y-auto md:px-8 md:py-8 lg:px-12 lg:py-10 md:bg-background pointer-events-none md:pointer-events-auto">
        <main
          style={
            {
              "--sheet-h": `calc(${sheetExpanded ? 86 : 66}dvh - ${dragOffset}px)`,
            } as React.CSSProperties
          }
          className={cn(
            "pointer-events-auto w-full flex flex-col overflow-hidden",
            "h-[var(--sheet-h)] max-h-[94dvh] min-h-[44dvh]",
            "md:my-auto md:h-auto md:max-h-none md:min-h-0 md:max-w-[420px] md:overflow-visible",
            "bg-card rounded-t-[24px] md:rounded-2xl border-t md:border border-border shadow-sm",
            !isDragging && "transition-[height] duration-300 ease-out"
          )}
        >
          {/* Alça de arraste / clique no celular (alvo mínimo de 44px) */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={sheetExpanded}
            aria-label={sheetExpanded ? "Recolher painel de login" : "Expandir painel de login"}
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={handleSheetPointerUp}
            onPointerCancel={handleSheetPointerCancel}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSheetExpanded((prev) => !prev);
              }
            }}
            className="md:hidden min-h-[44px] flex items-center justify-center cursor-grab active:cursor-grabbing touch-none shrink-0 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-[24px]"
          >
            <span className="w-11 h-1.5 rounded-full bg-muted-foreground/35" />
          </div>

          {/* Conteúdo interno rolável (mobile) / cartão limpo (md+/desktop) */}
          <div className="login-motion-enter flex-1 md:flex-none w-full min-h-0 overflow-y-auto md:overflow-visible px-6 pt-0 pb-[max(2rem,env(safe-area-inset-bottom))] md:p-8 [-webkit-overflow-scrolling:touch] flex flex-col items-center">
            <div className="w-full max-w-[360px] flex flex-col items-center">
              {/* Logo + Saudação */}
              <div className="mb-4 flex flex-col items-center text-center">
                <div className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-card border border-border p-2 flex items-center justify-center">
                  <img
                    src={logo}
                    alt="Saúde da Mulher"
                    className="w-full h-full object-contain"
                  />
                </div>

                <p className="text-xs font-medium text-primary mt-2.5">
                  {greeting}
                </p>
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground mt-0.5 [overflow-wrap:break-word]">
                  Saúde da Mulher
                </h1>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Portal Clínico de Agendamento
                </p>
              </div>

              {invitedBy && tab === "signup" && (
                <div
                  role="status"
                  className="w-full mb-4 px-3.5 py-2.5 rounded-lg bg-slot-printed-bg border border-slot-printed-border text-xs text-slot-printed-accent font-medium text-center"
                >
                  Convite ativo: conclua sua solicitação para entrar na equipe.
                </div>
              )}

              {pendingNotice && tab === "login" && (
                <div
                  role="status"
                  className="w-full mb-4 px-3.5 py-2.5 rounded-lg bg-slot-printed-bg border border-slot-printed-border text-xs text-slot-printed-accent flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Solicitação enviada com sucesso. Assim que o administrador aprovar, você poderá entrar com seu e-mail e senha.
                  </span>
                </div>
              )}

              {/* Abas WAI-ARIA completas */}
              <div
                role="tablist"
                aria-label="Modo de acesso"
                className="w-full flex p-1 rounded-lg bg-muted border border-border mb-4"
              >
                <button
                  ref={loginTabRef}
                  id="tab-login"
                  type="button"
                  role="tab"
                  aria-selected={tab === "login"}
                  aria-controls="panel-login"
                  tabIndex={tab === "login" ? 0 : -1}
                  disabled={loading}
                  onClick={() => switchTab("login")}
                  onKeyDown={handleTabKeyDown}
                  className={cn(
                    "flex-1 h-10 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                    tab === "login"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Entrar
                </button>
                <button
                  ref={signupTabRef}
                  id="tab-signup"
                  type="button"
                  role="tab"
                  aria-selected={tab === "signup"}
                  aria-controls="panel-signup"
                  tabIndex={tab === "signup" ? 0 : -1}
                  disabled={loading}
                  onClick={() => switchTab("signup")}
                  onKeyDown={handleTabKeyDown}
                  className={cn(
                    "flex-1 h-10 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                    tab === "signup"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  Solicitar acesso
                </button>
              </div>

              {/* Formulários */}
              {tab === "login" ? (
                <form
                  id="panel-login"
                  role="tabpanel"
                  aria-labelledby="tab-login"
                  onSubmit={handleLogin}
                  noValidate
                  className="w-full flex flex-col gap-3.5"
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="login-email" className="text-[13px] font-medium text-foreground">
                      E-mail
                    </Label>
                    <div className="relative flex items-center">
                      <Mail
                        className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        ref={emailRef}
                        id="login-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={email}
                        onFocus={() => setSheetExpanded(true)}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
                          if (formError) setFormError(null);
                        }}
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                        className={cn(
                          "h-11 pl-10 rounded-lg text-sm",
                          fieldErrors.email && "border-destructive focus-visible:ring-destructive"
                        )}
                        placeholder="seu@email.com"
                      />
                    </div>
                    {fieldErrors.email && (
                      <p id="login-email-error" className="text-xs text-destructive">
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="login-password" className="text-[13px] font-medium text-foreground">
                        Senha
                      </Label>
                      {capsLockOn && (
                        <span role="status" className="text-xs font-medium text-slot-pending-accent">
                          Caps Lock ativado
                        </span>
                      )}
                    </div>
                    <div className="relative flex items-center">
                      <Lock
                        className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        ref={passwordRef}
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onFocus={() => setSheetExpanded(true)}
                        onBlur={() => setCapsLockOn(false)}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
                          if (formError) setFormError(null);
                        }}
                        onKeyDown={handlePasswordKeyEvent}
                        onKeyUp={handlePasswordKeyEvent}
                        aria-invalid={Boolean(fieldErrors.password)}
                        aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
                        className={cn(
                          "h-11 pl-10 pr-12 rounded-lg text-sm",
                          fieldErrors.password && "border-destructive focus-visible:ring-destructive"
                        )}
                        placeholder="Digite sua senha"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-pressed={showPassword}
                        aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                        className="absolute right-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-r-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p id="login-password-error" className="text-xs text-destructive">
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 min-h-[44px] md:min-h-0">
                    <Checkbox
                      id="remember-email"
                      checked={rememberEmail}
                      onCheckedChange={(checked) => {
                        const next = Boolean(checked);
                        setRememberEmail(next);
                        if (!next) syncRememberedEmail("", false);
                      }}
                    />
                    <Label
                      htmlFor="remember-email"
                      className="text-xs font-normal text-muted-foreground cursor-pointer select-none py-2 md:py-0"
                    >
                      Lembrar meu e-mail neste aparelho
                    </Label>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="px-3 py-2.5 rounded-lg bg-slot-overdue-bg border border-slot-overdue-border text-xs text-slot-overdue-accent flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-lg text-sm font-semibold"
                  >
                    {loading ? (
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin"
                        />
                        Autenticando...
                      </span>
                    ) : (
                      "Entrar"
                    )}
                  </Button>
                </form>
              ) : (
                <form
                  id="panel-signup"
                  role="tabpanel"
                  aria-labelledby="tab-signup"
                  onSubmit={handleSignup}
                  noValidate
                  className="w-full flex flex-col gap-3.5"
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="signup-name" className="text-[13px] font-medium text-foreground">
                      Nome completo
                    </Label>
                    <div className="relative flex items-center">
                      <User
                        className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        ref={nameRef}
                        id="signup-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onFocus={() => setSheetExpanded(true)}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (fieldErrors.name) setFieldErrors((f) => ({ ...f, name: undefined }));
                          if (formError) setFormError(null);
                        }}
                        aria-invalid={Boolean(fieldErrors.name)}
                        aria-describedby={fieldErrors.name ? "signup-name-error" : undefined}
                        className={cn(
                          "h-11 pl-10 rounded-lg text-sm",
                          fieldErrors.name && "border-destructive focus-visible:ring-destructive"
                        )}
                        placeholder="Seu nome completo"
                      />
                    </div>
                    {fieldErrors.name && (
                      <p id="signup-name-error" className="text-xs text-destructive">
                        {fieldErrors.name}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="signup-email" className="text-[13px] font-medium text-foreground">
                      E-mail
                    </Label>
                    <div className="relative flex items-center">
                      <Mail
                        className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        ref={emailRef}
                        id="signup-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={email}
                        onFocus={() => setSheetExpanded(true)}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (fieldErrors.email) setFieldErrors((f) => ({ ...f, email: undefined }));
                          if (formError) setFormError(null);
                        }}
                        aria-invalid={Boolean(fieldErrors.email)}
                        aria-describedby={fieldErrors.email ? "signup-email-error" : undefined}
                        className={cn(
                          "h-11 pl-10 rounded-lg text-sm",
                          fieldErrors.email && "border-destructive focus-visible:ring-destructive"
                        )}
                        placeholder="seu@email.com"
                      />
                    </div>
                    {fieldErrors.email && (
                      <p id="signup-email-error" className="text-xs text-destructive">
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="signup-password" className="text-[13px] font-medium text-foreground">
                        Senha (mínimo {MIN_PASSWORD_LENGTH} caracteres)
                      </Label>
                      {capsLockOn && (
                        <span role="status" className="text-xs font-medium text-slot-pending-accent">
                          Caps Lock ativado
                        </span>
                      )}
                    </div>
                    <div className="relative flex items-center">
                      <Lock
                        className="w-4 h-4 text-muted-foreground absolute left-3.5 pointer-events-none"
                        aria-hidden="true"
                      />
                      <Input
                        ref={passwordRef}
                        id="signup-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={password}
                        onFocus={() => setSheetExpanded(true)}
                        onBlur={() => setCapsLockOn(false)}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined }));
                          if (formError) setFormError(null);
                        }}
                        onKeyDown={handlePasswordKeyEvent}
                        onKeyUp={handlePasswordKeyEvent}
                        minLength={MIN_PASSWORD_LENGTH}
                        aria-invalid={isShortPassword || Boolean(fieldErrors.password)}
                        aria-describedby="signup-password-hint"
                        className={cn(
                          "h-11 pl-10 pr-12 rounded-lg text-sm",
                          (isShortPassword || fieldErrors.password) &&
                            "border-destructive focus-visible:ring-destructive"
                        )}
                        placeholder="Crie uma senha"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-pressed={showPassword}
                        aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                        className="absolute right-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-r-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {/* Barra de força e requisito de 6 dígitos usando tokens semânticos */}
                    <div id="signup-password-hint" className="flex flex-col gap-1.5 pt-1" aria-live="polite">
                      <div className="flex gap-1.5">
                        {[1, 2, 3].map((step) => {
                          const isActive = passwordStrength.level >= step;
                          const barColor = !isActive
                            ? "bg-border"
                            : !passwordStrength.meetsMinLength || passwordStrength.level === 1
                              ? "bg-destructive"
                              : passwordStrength.level === 2
                                ? "bg-slot-pending-accent"
                                : "bg-slot-printed-accent";
                          return (
                            <span
                              key={step}
                              className={cn(
                                "flex-1 h-1.5 rounded-full transition-colors duration-200",
                                barColor
                              )}
                            />
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-medium transition-colors",
                            password.length === 0
                              ? "text-muted-foreground"
                              : passwordStrength.meetsMinLength
                                ? "text-slot-printed-accent"
                                : "text-destructive"
                          )}
                        >
                          {passwordStrength.meetsMinLength && (
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          {password.length === 0
                            ? `Mínimo de ${MIN_PASSWORD_LENGTH} caracteres`
                            : passwordStrength.meetsMinLength
                              ? `Mínimo de ${MIN_PASSWORD_LENGTH} caracteres`
                              : `Falta${passwordStrength.missingChars === 1 ? "" : "m"} ${passwordStrength.missingChars} caractere${passwordStrength.missingChars === 1 ? "" : "s"}`}
                        </span>

                        {password.length > 0 && (
                          <span
                            className={cn(
                              "font-semibold",
                              !passwordStrength.meetsMinLength || passwordStrength.level === 1
                                ? "text-destructive"
                                : passwordStrength.level === 2
                                  ? "text-slot-pending-accent"
                                  : "text-slot-printed-accent"
                            )}
                          >
                            {passwordStrength.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Novos cadastros passam por aprovação do administrador antes do primeiro acesso.
                  </p>

                  {formError && (
                    <div
                      role="alert"
                      className="px-3 py-2.5 rounded-lg bg-slot-overdue-bg border border-slot-overdue-border text-xs text-slot-overdue-accent flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-lg text-sm font-semibold mt-1"
                  >
                    {loading ? (
                      <span className="inline-flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin"
                        />
                        Enviando solicitação...
                      </span>
                    ) : (
                      "Solicitar acesso"
                    )}
                  </Button>
                </form>
              )}

              <p className="mt-5 text-center text-xs text-muted-foreground">
                Acesso restrito à equipe clínica. Em caso de dúvida, procure a coordenação.
              </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
