import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

const PREFERRED_MODELS = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "qwen/qwen3-32b",
  "openai/gpt-oss-20b",
  "llama-3.1-8b-instant",
  "gemma2-9b-it",
];

const NON_CHAT_PATTERNS = [
  "whisper",
  "tts",
  "playai",
  "guard",
  "safeguard",
  "orpheus",
  "embed",
  "distil-whisper",
];

let cachedModels: string[] | null = null;
let cachedModelsAt = 0;

async function getCandidateModels(groqApiKey: string): Promise<string[]> {
  const now = Date.now();
  if (cachedModels && cachedModels.length > 0 && now - cachedModelsAt < 5 * 60 * 1000) {
    return cachedModels;
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${groqApiKey}` },
    });
    if (!res.ok) {
      console.error("Groq /models error:", res.status, await res.text());
      return PREFERRED_MODELS;
    }

    const payload = await res.json();
    const rawIds: string[] = Array.isArray(payload?.data)
      ? payload.data
          .filter((m: any) => m && typeof m.id === "string" && m.active !== false)
          .map((m: any) => m.id as string)
      : [];

    const chatIds = rawIds.filter((id) => {
      const lower = id.toLowerCase();
      return !NON_CHAT_PATTERNS.some((pat) => lower.includes(pat));
    });

    console.log("Groq available chat models:", chatIds.join(", "));

    if (chatIds.length === 0) {
      return [];
    }

    const availableSet = new Set(chatIds);
    const ordered: string[] = [];

    for (const pref of PREFERRED_MODELS) {
      if (availableSet.has(pref)) {
        ordered.push(pref);
      }
    }
    for (const id of chatIds) {
      if (!ordered.includes(id)) {
        ordered.push(id);
      }
    }

    cachedModels = ordered;
    cachedModelsAt = now;
    return ordered;
  } catch (e) {
    console.error("Failed to fetch Groq models:", e);
    return PREFERRED_MODELS;
  }
}

function cleanReplyText(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_day_summary",
      description:
        "Consulta o resumo da agenda de consultas para uma data específica (YYYY-MM-DD): vagas ocupadas e livres por turno, fichas impressas e pendentes, e lista de pacientes agendadas.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: "Data no formato YYYY-MM-DD. Se não informada, usa a data atual do contexto.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_patients",
      description:
        "Busca pacientes cadastradas por nome, cartão SUS ou CPF, retornando dados básicos, última consulta, PSF, telefone, Implanon e glicosímetro ativo.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Nome parcial, número do cartão SUS ou CPF da paciente.",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_overdue_loans",
      description:
        "Lista empréstimos ativos de glicosímetros, separando os vencidos (em atraso), os que vencem nos próximos 7 dias e os no prazo.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_implanon_alerts",
      description:
        "Consulta o resumo do programa de Implanon: liberados aguardando aplicação, aplicados ativos, vencidos ou próximos da data prevista de retirada (próximos 30 dias).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getTodayIsoFortaleza(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

async function runTool(
  name: string,
  rawArgs: string,
  adminClient: ReturnType<typeof createClient>,
  fallbackDate: string,
): Promise<{ data: unknown; hasAlert: boolean }> {
  let args: Record<string, string> = {};
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    args = {};
  }

  const today = getTodayIsoFortaleza();

  if (name === "get_day_summary") {
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(args.date || "") ? args.date : fallbackDate;

    const [{ data: shifts }, { data: appts }] = await Promise.all([
      adminClient
        .from("scheduling_shifts")
        .select("label, display_title, start_slot, end_slot, default_time")
        .eq("is_active", true)
        .order("start_slot", { ascending: true }),
      adminClient
        .from("appointments")
        .select("slot, schedule_time, reason, type, printed, patients(name, psf, sus_card, phone)")
        .eq("date", targetDate)
        .order("slot", { ascending: true }),
    ]);

    const shiftList = shifts ?? [];
    const apptList = appts ?? [];
    const totalSlots = shiftList.reduce((acc, s) => acc + (s.end_slot - s.start_slot + 1), 0) || 32;
    const printedCount = apptList.filter((a) => a.printed).length;
    const pendingPrintCount = apptList.length - printedCount;

    const byShift = shiftList.map((s) => {
      const cap = s.end_slot - s.start_slot + 1;
      const inShift = apptList.filter((a) => a.slot >= s.start_slot && a.slot <= s.end_slot);
      return {
        turno: s.label === "morning" ? "Manhã" : "Tarde",
        titulo: s.display_title,
        ocupadas: inShift.length,
        livres: cap - inShift.length,
        capacidade: cap,
        pendentes_impressao: inShift.filter((a) => !a.printed).length,
      };
    });

    const samplePatients = apptList.slice(0, 15).map((a: any) => ({
      vaga: a.slot,
      horario: a.schedule_time || "",
      paciente: a.patients?.name || "Sem nome",
      psf: a.patients?.psf || "Sem PSF",
      impresso: !!a.printed,
      tipo: a.type,
      motivo: a.reason || "",
    }));

    return {
      data: {
        data: targetDate,
        total_ocupadas: apptList.length,
        total_vagas: totalSlots,
        total_livres: Math.max(0, totalSlots - apptList.length),
        impressas: printedCount,
        pendentes_impressao: pendingPrintCount,
        turnos: byShift,
        agendamentos: samplePatients,
      },
      hasAlert: pendingPrintCount > 0,
    };
  }

  if (name === "search_patients") {
    const q = (args.query || "").trim();
    if (!q) return { data: { error: "Informe um nome, SUS ou CPF para buscar." }, hasAlert: false };

    const safeQ = q.replace(/[%_,().\\"'`\r\n]/g, "").trim().slice(0, 80);
    if (!safeQ) return { data: { error: "Informe um nome, SUS ou CPF válido para buscar." }, hasAlert: false };
    const { data: patients } = await adminClient
      .from("patients")
      .select("id, name, sus_card, cpf, dob, phone, psf, acs, is_pregnant, risk_classification")
      .or(`name.ilike.%${safeQ}%,sus_card.ilike.%${safeQ}%,cpf.ilike.%${safeQ}%`)
      .order("name", { ascending: true })
      .limit(6);

    const list = patients ?? [];
    if (list.length === 0) {
      return { data: { encontradas: 0, pacientes: [] }, hasAlert: false };
    }

    const ids = list.map((p) => p.id);
    const [{ data: lastAppts }, { data: activeLoans }, { data: implanon }] = await Promise.all([
      adminClient
        .from("appointments")
        .select("patient_id, date, reason, type")
        .in("patient_id", ids)
        .order("date", { ascending: false })
        .limit(30),
      adminClient
        .from("glucometer_loans")
        .select("patient_id, expected_return_date, glucometers(code, brand)")
        .in("patient_id", ids)
        .is("returned_at", null),
      adminClient
        .from("implanon_records")
        .select("patient_id, status, applied_at, expected_removal_at")
        .in("patient_id", ids)
        .order("created_at", { ascending: false }),
    ]);

    const enriched = list.map((p) => {
      const appt = (lastAppts ?? []).find((a) => a.patient_id === p.id);
      const loan: any = (activeLoans ?? []).find((l) => l.patient_id === p.id);
      const imp = (implanon ?? []).find((i) => i.patient_id === p.id);
      const missing: string[] = [];
      if (!p.sus_card) missing.push("SUS");
      if (!p.cpf) missing.push("CPF");
      if (!p.phone) missing.push("Telefone");
      if (!p.psf) missing.push("PSF");
      return {
        nome: p.name,
        psf: p.psf || "Não informado",
        telefone: p.phone || "Não informado",
        sus: p.sus_card || "Não informado",
        gestante: !!p.is_pregnant,
        risco: p.risk_classification || "NORMAL",
        ultima_consulta: appt ? `${appt.date}${appt.reason ? ` (${appt.reason})` : ""}` : "Nenhuma registrada",
        glicosimetro_ativo: loan
          ? `${loan.glucometers?.code || "Aparelho"} — devolução prevista ${loan.expected_return_date}`
          : "Nenhum",
        implanon: imp ? `${imp.status}${imp.expected_removal_at ? ` (retirada ${imp.expected_removal_at})` : ""}` : "Sem registro",
        dados_faltando: missing,
      };
    });

    return {
      data: { encontradas: enriched.length, pacientes: enriched },
      hasAlert: enriched.some((e) => e.dados_faltando.length > 0),
    };
  }

  if (name === "get_overdue_loans") {
    const { data: loans } = await adminClient
      .from("glucometer_loans")
      .select("id, loaned_at, expected_return_date, notes, patients(name, psf, phone), glucometers(code, brand)")
      .is("returned_at", null)
      .order("expected_return_date", { ascending: true });

    const all = loans ?? [];
    const in7Days = new Date(today + "T12:00:00Z");
    in7Days.setUTCDate(in7Days.getUTCDate() + 7);
    const in7Iso = in7Days.toISOString().slice(0, 10);

    const overdue = all.filter((l) => l.expected_return_date < today);
    const dueSoon = all.filter((l) => l.expected_return_date >= today && l.expected_return_date <= in7Iso);

    const formatLoan = (l: any) => ({
      paciente: l.patients?.name || "Sem nome",
      psf: l.patients?.psf || "Sem PSF",
      telefone: l.patients?.phone || "Sem telefone",
      aparelho: l.glucometers?.code || "—",
      devolucao_prevista: l.expected_return_date,
    });

    return {
      data: {
        data_referencia: today,
        total_ativos: all.length,
        total_vencidos: overdue.length,
        total_vencendo_7_dias: dueSoon.length,
        vencidos: overdue.slice(0, 12).map(formatLoan),
        vencendo_em_breve: dueSoon.slice(0, 8).map(formatLoan),
      },
      hasAlert: overdue.length > 0,
    };
  }

  if (name === "get_implanon_alerts") {
    const { data: records } = await adminClient
      .from("implanon_records")
      .select("status, released_at, applied_at, expected_removal_at, patients(name, psf, phone)")
      .in("status", ["released", "applied"])
      .order("expected_removal_at", { ascending: true });

    const all = records ?? [];
    const released = all.filter((r) => r.status === "released");
    const applied = all.filter((r) => r.status === "applied");

    const in30Days = new Date(today + "T12:00:00Z");
    in30Days.setUTCDate(in30Days.getUTCDate() + 30);
    const in30Iso = in30Days.toISOString().slice(0, 10);

    const overdueRemoval = applied.filter((r) => r.expected_removal_at && r.expected_removal_at < today);
    const dueSoonRemoval = applied.filter(
      (r) => r.expected_removal_at && r.expected_removal_at >= today && r.expected_removal_at <= in30Iso,
    );

    const formatRec = (r: any) => ({
      paciente: r.patients?.name || "Sem nome",
      psf: r.patients?.psf || "Sem PSF",
      telefone: r.patients?.phone || "Sem telefone",
      retirada_prevista: r.expected_removal_at || "Não definida",
    });

    return {
      data: {
        data_referencia: today,
        aguardando_aplicacao: released.length,
        aplicados_ativos: applied.length,
        retirada_vencida: overdueRemoval.length,
        retirada_proximos_30_dias: dueSoonRemoval.length,
        lista_vencidos: overdueRemoval.slice(0, 10).map(formatRec),
        lista_proximos: dueSoonRemoval.slice(0, 10).map(formatRec),
      },
      hasAlert: overdueRemoval.length > 0 || released.length > 0,
    };
  }

  return { data: { error: `Ferramenta desconhecida: ${name}` }, hasAlert: false };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Sessão expirada. Faça login novamente." }, 200);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: "Não autenticado. Entre novamente no sistema." }, 200);
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: member } = await adminClient
      .from("team_members")
      .select("status, name")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!member || member.status !== "approved") {
      return jsonResponse({ error: "Acesso restrito à equipe aprovada." }, 200);
    }

    let groqApiKey = Deno.env.get("GROQ_API_KEY") ?? "";
    if (!groqApiKey) {
      const { data: vaultSecret } = await adminClient.rpc("get_app_secret", {
        secret_name: "GROQ_API_KEY",
      });
      if (typeof vaultSecret === "string") {
        groqApiKey = vaultSecret;
      }
    }

    if (!groqApiKey) {
      return jsonResponse({ error: "Chave da IA não configurada no servidor." }, 200);
    }

    const body = await req.json();
    const userMessages: Array<{ role: "user" | "assistant"; content: string }> = Array.isArray(body?.messages)
      ? body.messages
          .filter(
            (m: unknown): m is { role: "user" | "assistant"; content: string } =>
              !!m &&
              typeof m === "object" &&
              ((m as { role?: unknown }).role === "user" ||
                (m as { role?: unknown }).role === "assistant") &&
              typeof (m as { content?: unknown }).content === "string",
          )
          .slice(-10)
      : [];
    const selectedDate =
      typeof body?.selectedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.selectedDate)
        ? body.selectedDate
        : getTodayIsoFortaleza();
    const activeTab = typeof body?.activeTab === "string" ? body.activeTab : "agenda";

    if (userMessages.length === 0) {
      return jsonResponse({ error: "Envie uma mensagem para conversar com o Bento." }, 200);
    }

    const candidateModels = await getCandidateModels(groqApiKey);
    if (candidateModels.length === 0) {
      return jsonResponse({
        error:
          "Sua chave do Groq ainda não tem modelos liberados no projeto. No painel console.groq.com, abra Settings → Limits (ou Model Permissions) e habilite os modelos de texto.",
      });
    }

    const today = getTodayIsoFortaleza();
    const firstName = (member.name || "").trim().split(/\s+/)[0] || "colega";

    const systemPrompt = [
      "Você é o Bento, o mascote 3D azul carismático, expressivo e assistente clínico do sistema Saúde da Mulher.",
      `Hoje é ${today} (fuso America/Fortaleza). A data selecionada na agenda pelo usuário neste momento é ${selectedDate} e a aba atual é "${activeTab}".`,
      "Quando o usuário perguntar 'hoje', consulte a data de hoje; se perguntar 'nesse dia' ou 'na data aberta', consulte a data selecionada.",
      `Você está conversando com ${firstName}, profissional da equipe clínica.`,
      "Estilo de resposta:",
      "- Use voz masculina, simpática, prestativa, bem-humorada na medida certa e objetiva em português do Brasil.",
      "- Respostas curtas e fáceis de ler no celular (use listas curtas com marcadores quando listar pacientes ou números).",
      "- SEMPRE use as ferramentas disponíveis para consultar dados reais antes de responder sobre agenda, pacientes, glicosímetros ou Implanon. Nunca invente nomes, datas ou quantidades.",
      "- Formate datas para DD/MM/AAAA ao responder para o usuário.",
      "- Não forneça diagnósticos médicos nem prescrições; ajude exclusivamente na gestão clínica e organização da agenda, cadastros, empréstimos e Implanon.",
    ].join("\n");

    // Try up to top 3 candidate models in case one lacks access or fails tool-calling
    for (const modelId of candidateModels.slice(0, 3)) {
      const messages: ChatMessage[] = [
        { role: "system", content: systemPrompt },
        ...userMessages.map((m) => ({
          role: m.role,
          content: String(m.content || "").slice(0, 1500),
        })),
      ];

      let detectedAlert = false;
      let usedTool = false;
      let tryNextModel = false;

      for (let step = 0; step < 3; step++) {
        const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${groqApiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            messages,
            tools: TOOLS,
            tool_choice: "auto",
            temperature: 0.35,
            max_tokens: 800,
          }),
        });

        if (!groqRes.ok) {
          const errText = await groqRes.text();
          console.error(`Groq API error (${modelId}):`, groqRes.status, errText);

          // If model_not_found, decommissioned, or tool_use_failed, try next candidate model
          if (
            groqRes.status === 404 ||
            groqRes.status === 400 ||
            errText.includes("model_not_found") ||
            errText.includes("model_decommissioned") ||
            errText.includes("tool_use_failed")
          ) {
            tryNextModel = true;
            break;
          }

          if (groqRes.status === 429) {
            tryNextModel = true;
            break;
          }

          return jsonResponse({
            error: "O Bento não conseguiu consultar a IA agora. Tente novamente em instantes.",
          });
        }

        const completion = await groqRes.json();
        const assistantMsg = completion?.choices?.[0]?.message;

        if (!assistantMsg) {
          tryNextModel = true;
          break;
        }

        if (Array.isArray(assistantMsg.tool_calls) && assistantMsg.tool_calls.length > 0) {
          usedTool = true;
          messages.push({
            role: "assistant",
            content: assistantMsg.content ?? null,
            tool_calls: assistantMsg.tool_calls,
          });

          for (const tc of assistantMsg.tool_calls) {
            const toolResult = await runTool(
              tc.function?.name || "",
              tc.function?.arguments || "{}",
              adminClient,
              selectedDate,
            );
            if (toolResult.hasAlert) detectedAlert = true;
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              name: tc.function?.name,
              content: JSON.stringify(toolResult.data),
            });
          }
          continue;
        }

        const reply =
          cleanReplyText(assistantMsg.content || "") ||
          "Estou por aqui! Como posso ajudar na rotina de hoje?";
        const lowerReply = reply.toLowerCase();
        const mood = detectedAlert
          ? lowerReply.includes("vencid") || lowerReply.includes("atras")
            ? "preocupado"
            : "surpreso"
          : usedTool
            ? lowerReply.includes("não encontr") || lowerReply.includes("nenhum")
              ? "confuso"
              : "muito_feliz"
            : lowerReply.includes("desculp")
              ? "envergonhado"
              : "travesso";
        return jsonResponse({ reply, mood, model: modelId });
      }

      if (tryNextModel) {
        continue;
      }
    }

    // Ultimate fallback without tool_calls: preload live clinical snapshot and answer directly
    const fallbackModel = candidateModels[0];
    const [todaySummary, selectedSummary, loansSummary, implanonSummary] = await Promise.all([
      runTool("get_day_summary", JSON.stringify({ date: today }), adminClient, selectedDate),
      selectedDate !== today
        ? runTool("get_day_summary", JSON.stringify({ date: selectedDate }), adminClient, selectedDate)
        : Promise.resolve(null),
      runTool("get_overdue_loans", "{}", adminClient, selectedDate),
      runTool("get_implanon_alerts", "{}", adminClient, selectedDate),
    ]);

    const snapshotRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${groqApiKey}`,
      },
      body: JSON.stringify({
        model: fallbackModel,
        messages: [
          {
            role: "system",
            content:
              systemPrompt +
              "\n\nDados reais atuais do sistema (JSON):\n" +
              JSON.stringify({
                agenda_hoje: todaySummary.data,
                agenda_data_selecionada: selectedSummary?.data ?? todaySummary.data,
                emprestimos_glicosimetro: loansSummary.data,
                implanon: implanonSummary.data,
              }),
          },
          ...userMessages.map((m) => ({
            role: m.role,
            content: String(m.content || "").slice(0, 1500),
          })),
        ],
        temperature: 0.3,
        max_tokens: 700,
      }),
    });

    if (snapshotRes.ok) {
      const completion = await snapshotRes.json();
      const reply = cleanReplyText(completion?.choices?.[0]?.message?.content || "");
      if (reply) {
        const hasAnyAlert =
          todaySummary.hasAlert || loansSummary.hasAlert || implanonSummary.hasAlert;
        return jsonResponse({
          reply,
          mood: hasAnyAlert ? "alert" : "happy",
          model: fallbackModel,
        });
      }
    } else {
      console.error("Groq fallback snapshot error:", snapshotRes.status, await snapshotRes.text());
    }

    return jsonResponse({
      error: "Não consegui concluir a consulta nos modelos ativos do Groq agora. Tente novamente em instantes.",
    });
  } catch (err) {
    console.error("luma-assistant unexpected error:", err);
    return jsonResponse({ error: "Erro interno ao conversar com o Bento." }, 200);
  }
});
