import { useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  usePublicUnitImplanon,
  searchPublicUnitPatients,
  type ImplanonRecord,
  type UnitPatientSuggestion,
} from "@/hooks/useImplanon";
import {
  calcPatientAge,
  formatImplanonValidity,
  getImplanonCardTone,
  IMPLANON_STATUS_LABEL,
  maskCpf,
} from "@/lib/implanonUtils";
import {
  addYearsToLocalDateKey,
  formatValidLocalDate,
  toLocalDateKey,
} from "@/lib/dateUtils";
import { printImplanonRecord, printImplanonReport } from "@/lib/printImplanon";
import { useDebounce } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";
import logoImg from "@/assets/logo.png";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileDown,
  Lock,
  Pencil,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Syringe,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";

type TabFilter = "all" | "pending" | "released" | "applied" | "removed";

function todayKey() {
  return toLocalDateKey(new Date()) ?? new Date().toISOString().slice(0, 10);
}

function whatsappLink(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://api.whatsapp.com/send?phone=${withCountry}`;
}

export default function PublicUnitImplanon() {
  const { unitSlug, unitToken } = useParams<{
    unitSlug: string;
    unitToken?: string;
  }>();

  const hasToken = Boolean(unitSlug && unitToken && unitToken.trim().length >= 12);

  const {
    data,
    isLoading,
    isError,
    refetch,
    isFetching,
    createRequest,
    updateRecord,
  } = usePublicUnitImplanon(unitSlug, unitToken);

  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<TabFilter>("all");

  // Modal: Cadastrar paciente (fila ou já aplicado)
  const [openNew, setOpenNew] = useState(false);
  const [registerMode, setRegisterMode] = useState<"queue" | "already_applied">("queue");
  const [nameTerm, setNameTerm] = useState("");
  const [matchedPatient, setMatchedPatient] = useState<UnitPatientSuggestion | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [cpf, setCpf] = useState("");
  const [susCard, setSusCard] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [appliedDateNew, setAppliedDateNew] = useState(todayKey());
  const [lotNew, setLotNew] = useState("");
  const [professionalNew, setProfessionalNew] = useState("");
  const [siteNew, setSiteNew] = useState("");
  const [notes, setNotes] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Modal: Registrar aplicação (quando status = released)
  const [applyingRecord, setApplyingRecord] = useState<ImplanonRecord | null>(null);
  const [applyDate, setApplyDate] = useState(todayKey());
  const [applyLot, setApplyLot] = useState("");
  const [applySite, setApplySite] = useState("");
  const [applyProfessional, setApplyProfessional] = useState("");

  // Modal: Registrar retirada (quando status = applied)
  const [removingRecord, setRemovingRecord] = useState<ImplanonRecord | null>(null);
  const [removalDate, setRemovalDate] = useState(todayKey());
  const [removalReason, setRemovalReason] = useState("");

  // Modal: Editar informações
  const [editingRecord, setEditingRecord] = useState<ImplanonRecord | null>(null);
  const [editForm, setEditForm] = useState({
    cpf: "",
    sus_card: "",
    dob: "",
    phone: "",
    lot: "",
    professional: "",
    application_site: "",
    notes: "",
  });

  const debouncedName = useDebounce(nameTerm, 260);
  const { data: suggestions = [] } = useQuery({
    queryKey: ["public-unit-patient-search", unitSlug, unitToken, debouncedName],
    enabled: hasToken && debouncedName.trim().length >= 2 && !matchedPatient,
    queryFn: () => searchPublicUnitPatients(unitSlug!, unitToken!, debouncedName),
  });

  const unit = data?.unit ?? null;
  const records = data?.records ?? [];

  const counts = useMemo(() => {
    const pending = records.filter((r) => r.status === "pending").length;
    const released = records.filter((r) => r.status === "released").length;
    const applied = records.filter((r) => r.status === "applied").length;
    const removed = records.filter((r) => r.status === "removed").length;
    return { all: records.length, pending, released, applied, removed };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = search.replace(/\D/g, "");
    return records.filter((r) => {
      if (tab !== "all" && r.status !== tab) return false;
      if (!q) return true;
      const pat = r.patient;
      return (
        (pat?.name ?? "").toLowerCase().includes(q) ||
        (r.notes ?? "").toLowerCase().includes(q) ||
        (qDigits.length >= 2 && (pat?.cpf ?? "").replace(/\D/g, "").includes(qDigits)) ||
        (qDigits.length >= 2 && (pat?.sus_card ?? "").replace(/\D/g, "").includes(qDigits))
      );
    });
  }, [records, search, tab]);

  const resetNewForm = () => {
    setRegisterMode("queue");
    setMatchedPatient(null);
    setNameTerm("");
    setCpf("");
    setSusCard("");
    setDob("");
    setPhone("");
    setAppliedDateNew(todayKey());
    setLotNew("");
    setProfessionalNew("");
    setSiteNew("");
    setNotes("");
    setShowSuggestions(false);
  };

  const handleSelectSuggestion = (p: UnitPatientSuggestion) => {
    setMatchedPatient(p);
    setNameTerm(p.name);
    setCpf(maskCpf(p.cpf));
    setSusCard(p.sus_card ?? "");
    setDob(p.dob ?? "");
    setPhone(p.phone ?? "");
    setShowSuggestions(false);
  };

  const handleCreateSubmit = async () => {
    const cleanName = nameTerm.trim();
    if (!cleanName) {
      toast.error("Informe o nome da paciente");
      return;
    }
    if (registerMode === "already_applied" && !appliedDateNew) {
      toast.error("Informe a data em que o Implanon foi aplicado");
      return;
    }

    await createRequest.mutateAsync({
      patient_id: matchedPatient?.id ?? null,
      name: cleanName,
      cpf: cpf.replace(/\D/g, "") || null,
      sus_card: susCard.replace(/\D/g, "") || null,
      dob: dob || null,
      phone: phone.replace(/\D/g, "") || null,
      notes: notes.trim() || null,
      already_applied_at: registerMode === "already_applied" ? appliedDateNew : null,
      lot: registerMode === "already_applied" ? lotNew.trim() || null : null,
      professional: registerMode === "already_applied" ? professionalNew.trim() || null : null,
      application_site: registerMode === "already_applied" ? siteNew.trim() || null : null,
    });

    setOpenNew(false);
    resetNewForm();
  };

  const openApplyDialog = (r: ImplanonRecord) => {
    setApplyingRecord(r);
    setApplyDate(todayKey());
    setApplyLot(r.lot ?? "");
    setApplySite(r.application_site ?? "");
    setApplyProfessional(r.professional ?? "");
  };

  const handleApplySubmit = async () => {
    if (!applyingRecord) return;
    await updateRecord.mutateAsync({
      record_id: applyingRecord.id,
      action: "apply",
      action_date: applyDate || todayKey(),
      lot: applyLot.trim() || null,
      application_site: applySite.trim() || null,
      professional: applyProfessional.trim() || null,
    });
    setApplyingRecord(null);
  };

  const openEditDialog = (r: ImplanonRecord) => {
    setEditingRecord(r);
    setEditForm({
      cpf: maskCpf(r.patient?.cpf),
      sus_card: r.patient?.sus_card ?? "",
      dob: r.patient?.dob ?? "",
      phone: r.patient?.phone ?? "",
      lot: r.lot ?? "",
      professional: r.professional ?? "",
      application_site: r.application_site ?? "",
      notes: r.notes ?? "",
    });
  };

  const handleEditSubmit = async () => {
    if (!editingRecord) return;
    await updateRecord.mutateAsync({
      record_id: editingRecord.id,
      action: "edit_info",
      cpf: editForm.cpf.replace(/\D/g, "") || null,
      sus_card: editForm.sus_card.replace(/\D/g, "") || null,
      dob: editForm.dob || null,
      phone: editForm.phone.replace(/\D/g, "") || null,
      lot: editForm.lot.trim(),
      professional: editForm.professional.trim(),
      application_site: editForm.application_site.trim(),
      notes: editForm.notes.trim(),
    });
    setEditingRecord(null);
  };

  const handleRemoveConfirm = async () => {
    if (!removingRecord) return;
    await updateRecord.mutateAsync({
      record_id: removingRecord.id,
      action: "remove",
      action_date: removalDate || todayKey(),
      removal_reason: removalReason.trim() || null,
    });
    setRemovingRecord(null);
    setRemovalReason("");
  };

  // Invalid or missing secret token
  if (!hasToken) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-card border border-border rounded-xl p-6 text-center space-y-3">
          <Lock className="w-7 h-7 text-muted-foreground mx-auto" />
          <h1 className="text-base font-semibold text-foreground">
            Link de acesso incompleto
          </h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Para proteger os dados das pacientes, cada unidade acessa usando o link exclusivo enviado pela coordenação.
          </p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <header className="bg-card border-b border-border px-4 py-3.5">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Skeleton className="w-9 h-9 rounded-lg" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
            <Skeleton className="h-9 w-28 rounded-md" />
          </div>
        </header>
        <main className="flex-1 max-w-5xl w-full mx-auto p-4 space-y-3">
          <Skeleton className="h-10 w-full rounded-lg" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-32 w-full rounded-lg" />
            ))}
          </div>
        </main>
      </div>
    );
  }

  if (isError || !unit) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-card border border-border rounded-xl p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-destructive mx-auto" />
          <h1 className="text-base font-semibold text-foreground">
            {isError ? "Erro ao carregar dados" : "Link desativado ou inválido"}
          </h1>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {isError
              ? "Não foi possível consultar a lista de Implanon agora."
              : "Este link foi pausado, substituído ou está incorreto. Solicite o link atualizado à coordenação."}
          </p>
          {isError && (
            <Button variant="outline" size="sm" onClick={() => refetch()} className="gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" />
              Tentar novamente
            </Button>
          )}
        </div>
      </div>
    );
  }

  const tabs: { key: TabFilter; label: string; count: number }[] = [
    { key: "all", label: "Todas", count: counts.all },
    { key: "pending", label: "Na fila", count: counts.pending },
    { key: "released", label: "Prontas p/ aplicar", count: counts.released },
    { key: "applied", label: "Aplicadas", count: counts.applied },
    { key: "removed", label: "Retiradas", count: counts.removed },
  ];

  const hasFilters = search.trim() !== "" || tab !== "all";

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* ── Header limpo e direto ──────────────────────────────────── */}
      <header className="bg-card border-b border-border sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoImg}
              alt="Saúde da Mulher"
              className="w-8 h-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-foreground truncate leading-tight">
                {unit.name}
              </h1>
              <p className="text-xs text-muted-foreground truncate">
                Gestão de Implanon
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-9 w-9 text-muted-foreground"
              title="Atualizar"
            >
              <RefreshCw className={cn("w-4 h-4", isFetching && "animate-spin")} />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 px-2.5 text-xs gap-1.5"
              onClick={() =>
                printImplanonReport(filteredRecords, {
                  unit: unit.name,
                  status: tab,
                  search,
                })
              }
              title="Exportar lista em PDF"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setOpenNew(true)}
              className="h-9 px-3 text-xs gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Cadastrar
            </Button>
          </div>
        </div>
      </header>

      {/* ── Abas de situação + Busca inline ────────────────────────── */}
      <div className="bg-card border-b border-border">
        <div className="max-w-5xl mx-auto px-4 py-2.5 space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {tabs.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors shrink-0 border",
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      "ml-1.5 tabular-nums",
                      active ? "text-primary-foreground/85" : "text-muted-foreground"
                    )}
                  >
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar paciente por nome, CPF ou Cartão SUS..."
              className="pl-8 pr-8 h-9 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Lista de Pacientes (cards planos no padrão da Agenda) ──── */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 pb-10">
        {filteredRecords.length === 0 ? (
          <div className="bg-card border border-border rounded-lg py-12 px-4 text-center space-y-2">
            <Syringe className="w-7 h-7 text-muted-foreground/40 mx-auto" />
            <p className="text-sm font-medium text-foreground">
              {hasFilters
                ? "Nenhuma paciente encontrada"
                : "Nenhuma paciente cadastrada ainda"}
            </p>
            <p className="text-xs text-muted-foreground">
              {hasFilters
                ? "Tente limpar a busca ou mudar de aba."
                : "Toque em Cadastrar para incluir uma paciente na fila ou registrar um Implanon já aplicado."}
            </p>
            <div className="pt-1.5">
              {hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setTab("all");
                  }}
                >
                  Limpar filtros
                </Button>
              ) : (
                <Button size="sm" onClick={() => setOpenNew(true)} className="gap-1.5">
                  <Plus className="w-4 h-4" />
                  Cadastrar paciente
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRecords.map((r) => {
              const tone = getImplanonCardTone(r);
              const validity =
                r.status === "applied"
                  ? formatImplanonValidity(r.expected_removal_at)
                  : null;
              const age = calcPatientAge(r.patient?.dob);
              const phoneVal = r.patient?.phone ?? null;
              const cpfVal = r.patient?.cpf ? maskCpf(r.patient.cpf) : null;

              const cardClasses =
                tone === "overdue"
                  ? "bg-[hsl(var(--slot-overdue-bg))] border-[hsl(var(--slot-overdue-border))] border-l-[hsl(var(--slot-overdue-accent))]"
                  : tone === "pending"
                    ? "bg-slot-pending-bg border-slot-pending-border border-l-slot-pending-accent"
                    : tone === "ok"
                      ? "bg-slot-printed-bg border-slot-printed-border border-l-slot-printed-accent"
                      : "bg-card border-border border-l-muted-foreground/40";

              const badgeClasses =
                tone === "overdue"
                  ? "text-[hsl(var(--slot-overdue-accent))] border-[hsl(var(--slot-overdue-border))]"
                  : tone === "pending"
                    ? "text-slot-pending-accent border-slot-pending-border"
                    : tone === "ok"
                      ? "text-slot-printed-accent border-slot-printed-border"
                      : "text-muted-foreground border-border";

              return (
                <article
                  key={r.id}
                  className={cn(
                    "rounded-lg border border-l-[3px] p-3.5 flex flex-col justify-between gap-2.5",
                    cardClasses
                  )}
                >
                  <div className="space-y-1.5">
                    {/* Linha 1: Nome + Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-foreground leading-snug truncate">
                          {r.patient?.name ?? "Paciente"}
                        </h2>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                          {age !== null && <span className="tabular-nums">{age} anos</span>}
                          {cpfVal && <span className="font-mono text-[11px]">CPF {cpfVal}</span>}
                          {phoneVal && (
                            <a
                              href={whatsappLink(phoneVal)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-slot-printed-accent hover:underline font-medium tabular-nums"
                            >
                              <Phone className="w-3 h-3 shrink-0" />
                              {phoneVal}
                            </a>
                          )}
                        </div>
                      </div>

                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium bg-card/90 shrink-0",
                          badgeClasses
                        )}
                      >
                        {IMPLANON_STATUS_LABEL[r.status]}
                      </span>
                    </div>

                    {/* Linha 2: Informação clínica principal (plana, sem caixa interna) */}
                    <div className="text-xs text-foreground/85 pt-0.5 space-y-0.5">
                      {r.status === "pending" && (
                        <p className="inline-flex items-center gap-1.5 text-slot-pending-accent font-medium">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Aguardando liberação pela coordenação
                        </p>
                      )}

                      {r.status === "released" && (
                        <p className="inline-flex items-center gap-1.5 text-foreground font-medium tabular-nums">
                          <CalendarDays className="w-3.5 h-3.5 text-primary shrink-0" />
                          Liberado em {formatValidLocalDate(r.released_at, "dd/MM/yyyy")} — pronto para aplicar
                        </p>
                      )}

                      {r.status === "applied" && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                          <span>
                            Aplicado em{" "}
                            <strong className="font-medium">
                              {formatValidLocalDate(r.applied_at, "dd/MM/yyyy")}
                            </strong>
                          </span>
                          <span>
                            Validade{" "}
                            <strong
                              className={cn(
                                "font-semibold",
                                validity?.isExpired
                                  ? "text-[hsl(var(--slot-overdue-accent))]"
                                  : validity?.isSoon
                                    ? "text-slot-pending-accent"
                                    : "text-foreground"
                              )}
                            >
                              {formatValidLocalDate(r.expected_removal_at, "dd/MM/yyyy")}
                            </strong>
                          </span>
                          {validity && (
                            <span
                              className={cn(
                                "font-medium",
                                validity.isExpired
                                  ? "text-[hsl(var(--slot-overdue-accent))]"
                                  : validity.isSoon
                                    ? "text-slot-pending-accent"
                                    : "text-slot-printed-accent"
                              )}
                            >
                              ({validity.text})
                            </span>
                          )}
                        </div>
                      )}

                      {r.status === "removed" && (
                        <p className="text-muted-foreground tabular-nums">
                          Retirado em {formatValidLocalDate(r.removed_at, "dd/MM/yyyy")}
                          {r.removal_reason ? ` — ${r.removal_reason}` : ""}
                        </p>
                      )}

                      {(r.lot || r.professional || r.notes) && (
                        <p className="text-muted-foreground truncate">
                          {[
                            r.lot ? `Lote ${r.lot}` : null,
                            r.professional ? `Prof.: ${r.professional}` : null,
                            r.notes ? r.notes : null,
                          ]
                            .filter(Boolean)
                            .join(" — ")}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Linha 3: Ações diretas */}
                  <div className="flex items-center gap-1.5 pt-2 border-t border-black/5">
                    {r.status === "released" && (
                      <Button
                        size="sm"
                        onClick={() => openApplyDialog(r)}
                        className="flex-1 h-8 text-xs gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Registrar aplicação
                      </Button>
                    )}

                    {r.status === "applied" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRemovingRecord(r);
                          setRemovalDate(todayKey());
                          setRemovalReason(r.removal_reason ?? "");
                        }}
                        className="flex-1 h-8 text-xs bg-card/90 hover:bg-card"
                      >
                        Registrar retirada
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEditDialog(r)}
                      className={cn(
                        "h-8 text-xs gap-1 bg-card/90 hover:bg-card",
                        r.status !== "released" && r.status !== "applied" && "flex-1"
                      )}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Editar
                    </Button>

                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => printImplanonRecord(r)}
                      className="h-8 w-8 bg-card/90 hover:bg-card shrink-0 text-muted-foreground hover:text-primary"
                      title="Imprimir ficha"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* ── Modal: Cadastrar paciente ──────────────────────────────── */}
      <Dialog
        open={openNew}
        onOpenChange={(v) => {
          setOpenNew(v);
          if (!v) resetNewForm();
        }}
      >
        <DialogContent className="max-w-lg max-h-[92vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
          <DialogHeader className="px-5 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
            <DialogTitle className="text-base font-semibold">
              Cadastrar paciente — {unit.name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Inclua uma solicitação na fila ou registre uma paciente que já está com Implanon aplicado.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
            {/* Tipo de cadastro */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRegisterMode("queue")}
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-left text-xs transition-colors",
                  registerMode === "queue"
                    ? "bg-card border-primary text-foreground ring-1 ring-primary"
                    : "bg-card/70 border-border text-muted-foreground hover:bg-card"
                )}
              >
                <p className="font-semibold text-foreground">Solicitar novo</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Entra na fila para liberação
                </p>
              </button>
              <button
                type="button"
                onClick={() => setRegisterMode("already_applied")}
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-left text-xs transition-colors",
                  registerMode === "already_applied"
                    ? "bg-card border-primary text-foreground ring-1 ring-primary"
                    : "bg-card/70 border-border text-muted-foreground hover:bg-card"
                )}
              >
                <p className="font-semibold text-foreground">Já aplicado</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Monitorar validade de 3 anos
                </p>
              </button>
            </div>

            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              {/* Nome com autocomplete restrito à unidade */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">
                  Nome da paciente <span className="text-destructive">*</span>
                </Label>

                {matchedPatient ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slot-printed-border bg-slot-printed-bg px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck className="w-4 h-4 text-slot-printed-accent shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {matchedPatient.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          Cadastro encontrado em {unit.name}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setMatchedPatient(null);
                        setNameTerm("");
                        setTimeout(() => nameInputRef.current?.focus(), 40);
                      }}
                    >
                      Trocar
                    </Button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <Input
                      ref={nameInputRef}
                      className="pl-9"
                      placeholder="Digite o nome da paciente..."
                      value={nameTerm}
                      onChange={(e) => {
                        setNameTerm(e.target.value);
                        setShowSuggestions(true);
                      }}
                      onFocus={() => setShowSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
                      autoFocus
                    />

                    {showSuggestions && suggestions.length > 0 && (
                      <div className="absolute z-50 w-full mt-1 rounded-lg border border-border bg-card shadow-md divide-y divide-border overflow-hidden max-h-52 overflow-y-auto">
                        {suggestions.map((p) => {
                          const pAge = calcPatientAge(p.dob);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSelectSuggestion(p);
                              }}
                              className="w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors"
                            >
                              <p className="text-sm font-medium text-foreground truncate">
                                {p.name}
                              </p>
                              <p className="text-xs text-muted-foreground truncate tabular-nums">
                                {[
                                  p.cpf ? `CPF ${maskCpf(p.cpf)}` : null,
                                  pAge !== null ? `${pAge} anos` : null,
                                ]
                                  .filter(Boolean)
                                  .join(" — ") || "Cadastro na unidade"}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {nameTerm.trim().length >= 2 && suggestions.length === 0 && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <UserPlus className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span>Nova paciente — será vinculada automaticamente a {unit.name}.</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">CPF</Label>
                  <Input
                    placeholder="000.000.000-00"
                    value={cpf}
                    maxLength={14}
                    inputMode="numeric"
                    onChange={(e) => setCpf(maskCpf(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Cartão SUS</Label>
                  <Input
                    placeholder="Nº do cartão SUS"
                    value={susCard}
                    onChange={(e) => setSusCard(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Data de nascimento</Label>
                  <Input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="tabular-nums"
                  />
                  {calcPatientAge(dob) !== null && (
                    <p className="text-xs text-slot-printed-accent font-medium tabular-nums">
                      {calcPatientAge(dob)} anos
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Telefone / WhatsApp</Label>
                  <Input
                    placeholder="(88) 99999-9999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>

              {registerMode === "already_applied" && (
                <div className="pt-2 border-t border-border space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">
                        Data da aplicação <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        type="date"
                        max={todayKey()}
                        value={appliedDateNew}
                        onChange={(e) => setAppliedDateNew(e.target.value)}
                        className="tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Lote (opcional)</Label>
                      <Input
                        placeholder="Ex.: W012345"
                        value={lotNew}
                        onChange={(e) => setLotNew(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Profissional (opcional)</Label>
                      <Input
                        placeholder="Quem aplicou"
                        value={professionalNew}
                        onChange={(e) => setProfessionalNew(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Braço (opcional)</Label>
                      <Input
                        placeholder="Ex.: Braço esquerdo"
                        value={siteNew}
                        onChange={(e) => setSiteNew(e.target.value)}
                      />
                    </div>
                  </div>
                  {appliedDateNew && (
                    <p className="text-xs text-slot-printed-accent font-medium tabular-nums">
                      Validade prevista (3 anos):{" "}
                      {formatValidLocalDate(addYearsToLocalDateKey(appliedDateNew, 3), "dd/MM/yyyy")}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Indicação / observação</Label>
                <Input
                  placeholder="Ex.: planejamento familiar, pós-parto, vulnerabilidade..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 bg-sheet-paper border-t border-sheet-rule flex items-center justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={() => setOpenNew(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleCreateSubmit}
              disabled={createRequest.isPending || !nameTerm.trim()}
            >
              {createRequest.isPending
                ? "Salvando..."
                : registerMode === "already_applied"
                  ? "Cadastrar aplicado"
                  : "Enviar para fila"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Registrar Aplicação (status = released) ─────────── */}
      <Dialog open={!!applyingRecord} onOpenChange={(v) => !v && setApplyingRecord(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden bg-sheet-desk border-sheet-rule">
          <DialogHeader className="px-5 py-4 bg-sheet-paper border-b border-sheet-rule">
            <DialogTitle className="text-base font-semibold">
              Registrar aplicação
            </DialogTitle>
            <DialogDescription className="text-xs">
              {applyingRecord?.patient?.name} — a validade de 3 anos será calculada automaticamente.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 sm:p-5">
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Data da aplicação</Label>
                <Input
                  type="date"
                  value={applyDate}
                  onChange={(e) => setApplyDate(e.target.value)}
                  className="tabular-nums"
                />
                {applyDate && (
                  <p className="text-xs text-slot-printed-accent font-medium tabular-nums">
                    Validade até:{" "}
                    {formatValidLocalDate(addYearsToLocalDateKey(applyDate, 3), "dd/MM/yyyy")}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Lote (opcional)</Label>
                  <Input
                    value={applyLot}
                    placeholder="Ex.: W012345"
                    onChange={(e) => setApplyLot(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Braço (opcional)</Label>
                  <Input
                    value={applySite}
                    placeholder="Ex.: Esquerdo"
                    onChange={(e) => setApplySite(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Profissional (opcional)</Label>
                <Input
                  value={applyProfessional}
                  placeholder="Nome do profissional aplicador"
                  onChange={(e) => setApplyProfessional(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 bg-sheet-paper border-t border-sheet-rule flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setApplyingRecord(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleApplySubmit}
              disabled={updateRecord.isPending || !applyDate}
            >
              {updateRecord.isPending ? "Salvando..." : "Confirmar aplicação"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Editar dados ────────────────────────────────────── */}
      <Dialog open={!!editingRecord} onOpenChange={(v) => !v && setEditingRecord(null)}>
        <DialogContent className="max-w-md max-h-[90vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
          <DialogHeader className="px-5 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
            <DialogTitle className="text-base font-semibold">
              Editar dados — {editingRecord?.patient?.name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Atualize contato, documentos ou informações clínicas do atendimento.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">CPF</Label>
                  <Input
                    value={editForm.cpf}
                    maxLength={14}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, cpf: maskCpf(e.target.value) }))
                    }
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Cartão SUS</Label>
                  <Input
                    value={editForm.sus_card}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, sus_card: e.target.value }))
                    }
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Data de nascimento</Label>
                  <Input
                    type="date"
                    value={editForm.dob}
                    onChange={(e) => setEditForm((f) => ({ ...f, dob: e.target.value }))}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Telefone / WhatsApp</Label>
                  <Input
                    value={editForm.phone}
                    placeholder="(88) 99999-9999"
                    onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Lote</Label>
                  <Input
                    value={editForm.lot}
                    placeholder="Opcional"
                    onChange={(e) => setEditForm((f) => ({ ...f, lot: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Braço / local</Label>
                  <Input
                    value={editForm.application_site}
                    placeholder="Ex.: Esquerdo"
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, application_site: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Profissional</Label>
                <Input
                  value={editForm.professional}
                  placeholder="Opcional"
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, professional: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Indicação / observação</Label>
                <Input
                  value={editForm.notes}
                  placeholder="Observações clínicas"
                  onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 bg-sheet-paper border-t border-sheet-rule flex justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={() => setEditingRecord(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleEditSubmit}
              disabled={updateRecord.isPending}
            >
              {updateRecord.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Confirmação: Registrar Retirada ────────────────────────── */}
      <AlertDialog
        open={!!removingRecord}
        onOpenChange={(v) => !v && setRemovingRecord(null)}
      >
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Registrar retirada do Implanon</AlertDialogTitle>
            <AlertDialogDescription>
              Confirme a data de retirada de{" "}
              <strong className="text-foreground">{removingRecord?.patient?.name}</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground">Data da retirada</Label>
              <Input
                type="date"
                value={removalDate}
                onChange={(e) => setRemovalDate(e.target.value)}
                className="tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground">Motivo (opcional)</Label>
              <Input
                value={removalReason}
                placeholder="Ex.: término da validade de 3 anos, desejo de gestar..."
                onChange={(e) => setRemovalReason(e.target.value)}
              />
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleRemoveConfirm();
              }}
            >
              Confirmar retirada
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
