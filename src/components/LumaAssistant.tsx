import { useState, useRef, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LumaMascot, type LumaMood } from "@/components/LumaMascot";
import { ALL_BENTO_EXPRESSIONS, normalizeExpression } from "@/lib/bentoExpressions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Send, X, RotateCcw, CalendarDays, AlertCircle, Syringe } from "lucide-react";

interface ChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
}

interface LumaAssistantProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mood: LumaMood;
  onMoodChange: (mood: LumaMood) => void;
  selectedDate: string;
  activeTab: string;
  isMobile: boolean;
  side?: "left" | "right";
}

const CHAT_STORAGE_KEY = "bento_chat_messages_v1";

const WELCOME_MESSAGE: ChatItem = {
  id: "welcome",
  role: "assistant",
  content:
    "Oi! Eu sou o **Bento**, seu assistente do Saúde da Mulher. Posso checar a agenda do dia, buscar pacientes ou avisar sobre glicosímetros vencidos e alertas de Implanon.",
};

function loadSessionMessages(): ChatItem[] {
  try {
    const raw = sessionStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [WELCOME_MESSAGE];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .filter(
          (m): m is ChatItem =>
            m &&
            typeof m.id === "string" &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.content === "string",
        )
        .slice(-30);
    }
  } catch {
    // ignore storage errors
  }
  return [WELCOME_MESSAGE];
}

const QUICK_ACTIONS = [
  { label: "Agenda de hoje", prompt: "Como está a agenda hoje?", icon: CalendarDays },
  { label: "Vencidos", prompt: "Tem algum glicosímetro vencido?", icon: AlertCircle },
  { label: "Implanon", prompt: "Resumo dos alertas de Implanon", icon: Syringe },
];

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-1.5" />;
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    const rendered = parts.map((part, idx) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
    return (
      <p key={i} className="leading-relaxed">
        {rendered}
      </p>
    );
  });
}

export default function LumaAssistant({
  open,
  onOpenChange,
  mood,
  onMoodChange,
  selectedDate,
  activeTab,
  isMobile,
  side = "right",
}: LumaAssistantProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [isTalkingAnim, setIsTalkingAnim] = useState(false);
  const talkTimerRef = useRef<number | null>(null);

  const [messages, setMessages] = useState<ChatItem[]>(() => loadSessionMessages());

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore storage quota errors
    }
  }, [messages]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (talkTimerRef.current) window.clearTimeout(talkTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  useEffect(() => {
    if (open && !isMobile) {
      const t = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(t);
    }
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const triggerTalkingThenMood = (finalMood: LumaMood) => {
    if (talkTimerRef.current) window.clearTimeout(talkTimerRef.current);
    setIsTalkingAnim(true);
    talkTimerRef.current = window.setTimeout(() => {
      setIsTalkingAnim(false);
      onMoodChange(finalMood);
    }, 2200);
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const userMsg: ChatItem = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);
    setIsTalkingAnim(false);
    onMoodChange("thinking");

    try {
      const payloadMessages = nextHistory
        .filter((m) => m.id !== "welcome")
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      const { data, error } = await supabase.functions.invoke("luma-assistant", {
        body: {
          messages: payloadMessages,
          selectedDate,
          activeTab,
        },
      });

      if (error) {
        let serverError = "";
        try {
          const errBody = await (error as unknown as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.();
          if (errBody?.error) serverError = String(errBody.error);
        } catch {
          // ignore parse error
        }
        throw new Error(serverError || "Não consegui conectar com o Bento agora.");
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      const replyText =
        typeof data?.reply === "string" && data.reply.trim()
          ? data.reply.trim()
          : "Prontinho! Se precisar de mais alguma consulta, é só me chamar.";

      const allowedMoods: LumaMood[] = [
        ...ALL_BENTO_EXPRESSIONS,
        "alert",
        "happy",
        "calm",
        "pleading",
        "wink",
        "thinking",
      ];
      const nextMood: LumaMood = allowedMoods.includes(data?.mood) ? data.mood : "feliz";

      onMoodChange(nextMood);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: replyText,
        },
      ]);
      triggerTalkingThenMood(nextMood);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Não consegui responder agora. Tente novamente em instantes.";
      onMoodChange("alert");
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: `Eita, tive um contratempo: ${msg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setIsTalkingAnim(false);
    onMoodChange("pleading");
    try {
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content: "Conversa limpa! O que vamos olhar agora?",
      },
    ]);
  };

  if (!open) return null;

  const displayedMood: LumaMood = loading ? "concentrado" : mood;
  const normExpr = normalizeExpression(displayedMood);
  const isAlertExpr =
    normExpr === "preocupado" || normExpr === "assustado" || normExpr === "surpreso";

  const statusText = loading
    ? "Consultando dados em tempo real..."
    : isTalkingAnim
      ? "Respondendo..."
      : isAlertExpr
        ? "Itens que pedem atenção"
        : normExpr === "feliz" || normExpr === "muito_feliz" || normExpr === "orgulhoso"
          ? "Tudo verificado"
          : "Assistente clínico · Online";

  const chatContent = (
    <div className="flex flex-col h-full min-h-0">
      {/* 3D Interactive Stage Header */}
      <div className="relative px-4 pt-3 pb-2.5 border-b border-border shrink-0 bg-card text-foreground overflow-hidden">
        {/* Top controls */}
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={handleReset}
            className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            title="Limpar conversa"
            aria-label="Limpar conversa com o Bento"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            title="Fechar"
            aria-label="Fechar assistente Bento"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Real 3D WebGL Character Stage */}
        <div className="flex items-center gap-3 -mt-2">
          <LumaMascot
            mood={displayedMood}
            secondaryMood={loading ? "curioso" : null}
            isTalking={isTalkingAnim}
            size="stage"
            mode="3d"
            interactive
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <h2 className="text-base font-semibold text-foreground leading-tight">Bento</h2>
              <p className="text-xs text-muted-foreground leading-snug mt-0.5 flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "w-1.5 h-1.5 rounded-full shrink-0",
                    loading
                      ? "bg-amber-500 animate-pulse"
                      : isAlertExpr
                        ? "bg-amber-500"
                        : "bg-emerald-500",
                  )}
                />
                <span className="truncate">{statusText}</span>
              </p>
            </div>

            {/* Useful 1-tap clinical shortcut chips */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atalhos rápidos do Bento">
              {QUICK_ACTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={loading}
                    onClick={() => sendMessage(item.prompt)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-muted/70 text-foreground/85 border border-border hover:border-primary/40 hover:bg-primary/5 hover:text-primary active:scale-95 disabled:opacity-50 transition-all"
                  >
                    <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3 bg-background/70 [-webkit-overflow-scrolling:touch]"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "flex items-end gap-2",
              m.role === "user" ? "justify-end" : "justify-start",
            )}
          >
            {m.role === "assistant" && (
              <div className="shrink-0 mb-0.5">
                <LumaMascot mood={displayedMood} size="xs" mode="mini" />
              </div>
            )}
            <div
              className={cn(
                "max-w-[84%] rounded-2xl px-3.5 py-2.5 text-[13px] space-y-1",
                m.role === "user"
                  ? "bg-primary text-primary-foreground rounded-br-md"
                  : "bg-card border border-border/80 text-foreground rounded-bl-md shadow-xs",
              )}
            >
              {m.role === "user" ? (
                <p className="leading-relaxed whitespace-pre-wrap">{m.content}</p>
              ) : (
                renderFormattedText(m.content)
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-end gap-2 justify-start">
            <div className="shrink-0 mb-0.5">
              <LumaMascot mood="thinking" size="xs" mode="mini" />
            </div>
            <div className="rounded-2xl rounded-bl-md px-3.5 py-2.5 bg-card border border-border/80 text-xs text-muted-foreground flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-bounce [animation-delay:0ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-bounce [animation-delay:300ms]" />
            </div>
          </div>
        )}

      </div>

      {/* Input composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="px-3 py-2.5 border-t border-border bg-card flex items-center gap-2 shrink-0"
        style={
          isMobile
            ? { paddingBottom: "max(0.65rem, env(safe-area-inset-bottom, 0px))" }
            : undefined
        }
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pergunte para o Bento..."
          aria-label="Mensagem para o Bento"
          disabled={loading}
          className="flex-1 h-10 px-3.5 rounded-full bg-muted/70 border border-border/70 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
        />
        <Button
          type="submit"
          size="icon"
          disabled={loading || !input.trim()}
          aria-label="Enviar mensagem"
          className="h-10 w-10 rounded-full shrink-0"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );

  return isMobile ? (
    <div className="fixed inset-0 z-[60] flex flex-col justify-end">
      <div
        className="absolute inset-0 bg-foreground/30 backdrop-blur-[2px]"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Assistente Bento"
        className="relative z-10 w-full h-[84dvh] max-h-[88dvh] rounded-t-3xl bg-card border-t border-border shadow-2xl overflow-hidden flex flex-col"
      >
        {chatContent}
      </section>
    </div>
  ) : (
    /* Anchored to match Bento's current snapped side */
    <section
      role="dialog"
      aria-label="Assistente Bento"
      className={cn(
        "fixed bottom-4 z-50 w-[392px] h-[580px] max-h-[85vh] rounded-2xl bg-card border border-border shadow-2xl overflow-hidden flex flex-col",
        side === "left" ? "left-[84px] lg:left-[248px]" : "right-4",
      )}
    >
      {chatContent}
    </section>
  );
}
