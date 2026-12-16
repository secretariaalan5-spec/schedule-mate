import { useState, useEffect, useMemo, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  Printer,
  Edit2,
  ArrowLeftRight,
  Trash2,
  Copy,
  Check,
  Phone,
  Plus,
  Save,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { Patient } from "@/hooks/useScheduling";
import { formatDateBR } from "@/hooks/useScheduling";
import PatientTimeline from "@/components/PatientTimeline";
import { usePatientTimeline, type TimelineModule } from "@/hooks/usePatientTimeline";
import { useLoans } from "@/hooks/useLoans";
import { useImplanon } from "@/hooks/useImplanon";
import { useHealthUnits } from "@/hooks/useHealthUnits";
import { findPotentialDuplicatePatients } from "@/lib/patientRegistry";
import { parseValidLocalDate } from "@/lib/dateUtils";
import logo from "@/assets/logo.png";

function calcAge(dobStr: string | null | undefined): number | null {
  const birth = parseValidLocalDate(dobStr);
  if (!birth) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
}

function whatsappHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://api.whatsapp.com/send?phone=${withCountry}`;
}

export function getMissingFields(p: Patient): string[] {
  const missing: string[] = [];
  if (!p.sus_card?.trim()) missing.push("Cartão SUS");
  if (!p.cpf?.trim()) missing.push("CPF");
  if (!p.dob?.trim()) missing.push("Data de nascimento");
  if (!p.phone?.trim()) missing.push("Telefone");
  if (!p.psf?.trim()) missing.push("PSF / UBS");
  if (!p.acs?.trim()) missing.push("ACS");
  return missing;
}

const IMPLANON_STATUS_LABEL: Record<string, string> = {
  pending: "Aguardando",
  released: "Liberado",
  applied: "Aplicado",
  removed: "Retirado",
};

type QuickField = "sus_card" | "cpf" | "dob" | "phone" | "psf" | "acs";

interface Props {
  patient: Patient;
  onEdit: (p: Patient) => void;
  onMerge: (p: Patient) => void;
  onDelete: (p: Patient) => void;
  onQuickUpdate?: (id: string, updates: Partial<Patient>) => Promise<Patient | undefined>;
}

export default function PatientRecordSheet({
  patient: p,
  onEdit,
  onMerge,
  onDelete,
  onQuickUpdate,
}: Props) {
  const [historyFilter, setHistoryFilter] = useState<"all" | TimelineModule>("all");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [quickEdit, setQuickEdit] = useState(false);
  const [savingQuick, setSavingQuick] = useState(false);
  const [focusField, setFocusField] = useState<QuickField | null>(null);
  const [draft, setDraft] = useState({
    sus_card: p.sus_card || "",
    cpf: p.cpf || "",
    dob: p.dob || "",
    phone: p.phone || "",
    psf: p.psf || "",
    acs: p.acs || "",
  });

  const sheetRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const timelineQ = usePatientTimeline(p.id);
  const loansQ = useLoans(p.id);
  const implanonQ = useImplanon(p.id);
  const { data: healthUnits = [] } = useHealthUnits();

  // Reset inline state & scroll position to top when switching patient
  useEffect(() => {
    setHistoryFilter("all");
    setQuickEdit(false);
    setFocusField(null);
    setDraft({
      sus_card: p.sus_card || "",
      cpf: p.cpf || "",
      dob: p.dob || "",
      phone: p.phone || "",
      psf: p.psf || "",
      acs: p.acs || "",
    });
    const viewport = scrollAreaRef.current?.querySelector(
      "[data-radix-scroll-area-viewport]"
    ) as HTMLElement | null;
    if (viewport) viewport.scrollTop = 0;
  }, [p.id, p.sus_card, p.cpf, p.dob, p.phone, p.psf, p.acs]);

  const handlePrint = useReactToPrint({
    contentRef: sheetRef,
    documentTitle: `Prontuario_${p.name.replace(/\s+/g, "_")}`,
  });

  const events = timelineQ.data ?? [];
  const counts = useMemo(() => {
    let agenda = 0;
    let implanon = 0;
    let emprestimos = 0;
    for (const ev of events) {
      if (ev.module === "agenda") agenda++;
      else if (ev.module === "implanon") implanon++;
      else if (ev.module === "emprestimos") emprestimos++;
    }
    return { all: events.length, agenda, implanon, emprestimos };
  }, [events]);

  const lastAppointment = useMemo(
    () => events.find((ev) => ev.module === "agenda") ?? null,
    [events]
  );

  const activeLoan = useMemo(
    () => (loansQ.data ?? []).find((l) => !l.returned_at) ?? null,
    [loansQ.data]
  );

  const activeLoanDiff = useMemo(() => {
    if (!activeLoan) return null;
    const target = parseValidLocalDate(activeLoan.expected_return_date);
    if (!target) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  }, [activeLoan]);

  const latestImplanon = (implanonQ.data ?? [])[0] ?? null;

  const age = calcAge(p.dob);
  const missing = getMissingFields(p);
  const shortRecordCode = p.id.slice(0, 8).toUpperCase();
  const emissionDate = format(new Date(), "dd/MM/yyyy");
  const emissionDateTime = format(new Date(), "dd/MM/yyyy 'às' HH:mm");

  const psfOptions = useMemo(() => {
    const names = healthUnits.map((u) => u.name);
    if (draft.psf && !names.some((n) => n.toUpperCase() === draft.psf.trim().toUpperCase())) {
      return [draft.psf, ...names];
    }
    return names;
  }, [healthUnits, draft.psf]);

  const resolvedDraftPsf = useMemo(() => {
    if (!draft.psf) return "";
    const exact = healthUnits.find((u) => u.name.toUpperCase() === draft.psf.trim().toUpperCase());
    return exact ? exact.name : draft.psf;
  }, [healthUnits, draft.psf]);

  const startQuickEdit = (field?: QuickField) => {
    if (!onQuickUpdate) {
      onEdit(p);
      return;
    }
    setDraft({
      sus_card: p.sus_card || "",
      cpf: p.cpf || "",
      dob: p.dob || "",
      phone: p.phone || "",
      psf: p.psf || "",
      acs: p.acs || "",
    });
    setFocusField(field ?? null);
    setQuickEdit(true);
  };

  const cancelQuickEdit = () => {
    setQuickEdit(false);
    setFocusField(null);
    setDraft({
      sus_card: p.sus_card || "",
      cpf: p.cpf || "",
      dob: p.dob || "",
      phone: p.phone || "",
      psf: p.psf || "",
      acs: p.acs || "",
    });
  };

  const saveQuickEdit = async () => {
    if (!onQuickUpdate || savingQuick) return;
    setSavingQuick(true);
    try {
      // Prevent duplicate SUS/CPF on quick inline completion
      const docMatches = await findPotentialDuplicatePatients({
        name: p.name,
        sus_card: draft.sus_card,
        cpf: draft.cpf,
        dob: draft.dob,
        excludeId: p.id,
      });
      const hardBlock = docMatches.find(
        (m) => m.reason === "exact_sus" || m.reason === "exact_cpf"
      );
      if (hardBlock) {
        toast.error(
          hardBlock.reason === "exact_sus"
            ? `Este Cartão SUS já pertence a ${hardBlock.patient.name}.`
            : `Este CPF já pertence a ${hardBlock.patient.name}.`
        );
        return;
      }

      const matchedUnit = healthUnits.find(
        (u) => u.name.toUpperCase() === draft.psf.trim().toUpperCase()
      );

      await onQuickUpdate(p.id, {
        sus_card: draft.sus_card.trim() || null,
        cpf: draft.cpf.trim() || null,
        dob: draft.dob || null,
        phone: draft.phone.trim() || null,
        psf: matchedUnit?.name || draft.psf.trim() || null,
        acs: draft.acs.trim() || null,
      });
      setQuickEdit(false);
      setFocusField(null);
    } finally {
      setSavingQuick(false);
    }
  };

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      toast.success(`${label} copiado`);
      setTimeout(() => setCopiedField(null), 1500);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const historyTabs: { key: "all" | TimelineModule; label: string; count: number }[] = [
    { key: "all", label: "Tudo", count: counts.all },
    { key: "agenda", label: "Consultas", count: counts.agenda },
    { key: "implanon", label: "Implanon", count: counts.implanon },
    { key: "emprestimos", label: "Empréstimos", count: counts.emprestimos },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0 w-full overflow-hidden">
      {/* Top Document Toolbar (outside the A4 sheet) */}
      <div className="min-h-12 px-4 py-2 bg-card border-b border-border flex items-center justify-between gap-2 min-w-0 overflow-hidden shrink-0">
        <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
          <span className="text-xs font-medium text-muted-foreground shrink-0 hidden sm:inline">
            Prontuário
          </span>
          <span className="text-xs text-border hidden sm:inline shrink-0">/</span>
          <span className="text-xs font-semibold text-foreground truncate min-w-0">{p.name}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {missing.length > 0 && !quickEdit && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs gap-1.5 font-medium text-primary border-primary/30 hover:bg-primary/5"
              onClick={() => startQuickEdit()}
              title={`Campos não informados: ${missing.join(", ")}`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Completar ({missing.length})</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs gap-1.5 font-medium"
            onClick={() => handlePrint()}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Imprimir A4</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs gap-1.5 font-medium"
            onClick={() => onEdit(p)}
          >
            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Editar</span>
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:text-primary"
            onClick={() => onMerge(p)}
            title="Unificar cadastro duplicado"
            aria-label="Unificar cadastro duplicado"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            onClick={() => onDelete(p)}
            title="Excluir paciente"
            aria-label="Excluir paciente"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Active Inline Save Bar */}
      {quickEdit && (
        <div className="px-4 py-2 bg-card border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs text-muted-foreground">
            {missing.length > 0 ? (
              <>
                Preenchimento rápido — faltam:{" "}
                <strong className="text-foreground">{missing.join(", ")}</strong>
              </>
            ) : (
              "Edição rápida dos dados cadastrais na folha."
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs gap-1"
              onClick={cancelQuickEdit}
              disabled={savingQuick}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Cancelar
            </Button>
            <Button
              size="sm"
              className="h-7 px-3 text-xs gap-1 font-medium"
              onClick={saveQuickEdit}
              disabled={savingQuick}
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {savingQuick ? "Salvando..." : "Salvar dados"}
            </Button>
          </div>
        </div>
      )}

      {/* Desk Backdrop + Centered A4 Paper Sheet */}
      <ScrollArea ref={scrollAreaRef} className="flex-1 min-h-0 w-full bg-sheet-desk">
        <div className="p-3 sm:p-5 xl:p-8 pb-[max(2rem,env(safe-area-inset-bottom))] w-full min-w-0">
          <article
            ref={sheetRef}
            className="a4-sheet mx-auto w-full max-w-[794px] min-w-0 overflow-hidden min-h-[1000px] bg-sheet-paper border border-sheet-rule rounded-lg shadow-sm flex flex-col px-4 py-6 sm:px-8 sm:py-8 xl:px-10 xl:py-10"
          >
            {/* 1. Institutional Letterhead */}
            <header className="flex items-start justify-between gap-4 pb-5 border-b border-sheet-rule">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={logo}
                  alt="Saúde da Mulher"
                  className="w-10 h-10 object-contain shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground leading-tight">
                    Saúde da Mulher
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Prontuário Clínico Individual
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <p className="font-mono text-xs font-medium text-foreground tabular-nums">
                  Nº {shortRecordCode}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums mt-0.5">
                  Emitido em {emissionDate}
                </p>
              </div>
            </header>

            {/* 2. Patient Identification + Inline Quick-Fix Grid */}
            <section className="pt-6 pb-5 border-b border-sheet-rule space-y-5 min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground leading-snug select-text [overflow-wrap:anywhere]">
                    {p.name}
                  </h1>
                  {p.is_pregnant && (
                    <Badge
                      variant="outline"
                      className="text-[11px] px-2 py-0 h-5 font-medium text-slot-overdue-accent bg-slot-overdue-bg border-slot-overdue-border"
                    >
                      Gestante
                    </Badge>
                  )}
                  {p.risk_classification === "ALTO" && (
                    <Badge variant="destructive" className="text-[11px] px-2 py-0 h-5 font-medium">
                      Alto risco
                    </Badge>
                  )}
                </div>
                {age !== null && (
                  <span className="text-sm font-medium text-muted-foreground tabular-nums shrink-0">
                    {age} anos
                  </span>
                )}
              </div>

              {/* Clean ruled clinical form grid */}
              <dl
                className="grid grid-cols-1 sm:grid-cols-2 border-t border-sheet-rule text-sm min-w-0"
                onKeyDown={(e) => {
                  if (!quickEdit) return;
                  if (e.key === "Escape") cancelQuickEdit();
                  if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
                    e.preventDefault();
                    saveQuickEdit();
                  }
                }}
              >
                {/* Cartão SUS */}
                <div className="py-3 sm:pr-5 sm:border-r border-b border-sheet-rule flex items-center justify-between gap-2 min-w-0 overflow-hidden">
                  <div className="min-w-0 flex-1">
                    <dt className="text-[11px] font-medium text-muted-foreground">Cartão SUS</dt>
                    {quickEdit ? (
                      <Input
                        value={draft.sus_card}
                        onChange={(e) => setDraft((d) => ({ ...d, sus_card: e.target.value }))}
                        placeholder="Nº do Cartão SUS"
                        autoFocus={focusField === "sus_card" || (!focusField && !p.sus_card)}
                        className="h-8 mt-1 font-mono text-xs bg-card"
                      />
                    ) : p.sus_card ? (
                      <dd className="font-mono text-sm font-medium mt-0.5 text-foreground select-text truncate">
                        {p.sus_card}
                      </dd>
                    ) : (
                      <dd className="mt-0.5">
                        <button
                          type="button"
                          onClick={() => startQuickEdit("sus_card")}
                          className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          Adicionar Cartão SUS
                        </button>
                        <span className="hidden print:inline text-sm text-muted-foreground">
                          Não informado
                        </span>
                      </dd>
                    )}
                  </div>
                  {!quickEdit && p.sus_card && (
                    <button
                      type="button"
                      onClick={() => handleCopy("Cartão SUS", p.sus_card!)}
                      className="print:hidden p-1.5 rounded text-muted-foreground hover:text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                      title="Copiar Cartão SUS"
                      aria-label="Copiar Cartão SUS"
                    >
                      {copiedField === "Cartão SUS" ? (
                        <Check className="w-3.5 h-3.5 text-slot-printed-accent" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>

                {/* CPF */}
                <div className="py-3 sm:pl-5 border-b border-sheet-rule flex items-center justify-between gap-2 min-w-0 overflow-hidden">
                  <div className="min-w-0 flex-1">
                    <dt className="text-[11px] font-medium text-muted-foreground">CPF</dt>
                    {quickEdit ? (
                      <Input
                        value={draft.cpf}
                        onChange={(e) => setDraft((d) => ({ ...d, cpf: e.target.value }))}
                        placeholder="000.000.000-00"
                        autoFocus={focusField === "cpf"}
                        className="h-8 mt-1 font-mono text-xs bg-card"
                      />
                    ) : p.cpf ? (
                      <dd className="font-mono text-sm font-medium mt-0.5 text-foreground select-text truncate">
                        {p.cpf}
                      </dd>
                    ) : (
                      <dd className="mt-0.5">
                        <button
                          type="button"
                          onClick={() => startQuickEdit("cpf")}
                          className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          Adicionar CPF
                        </button>
                        <span className="hidden print:inline text-sm text-muted-foreground">
                          Não informado
                        </span>
                      </dd>
                    )}
                  </div>
                  {!quickEdit && p.cpf && (
                    <button
                      type="button"
                      onClick={() => handleCopy("CPF", p.cpf!)}
                      className="print:hidden p-1.5 rounded text-muted-foreground hover:text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                      title="Copiar CPF"
                      aria-label="Copiar CPF"
                    >
                      {copiedField === "CPF" ? (
                        <Check className="w-3.5 h-3.5 text-slot-printed-accent" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>

                {/* Data de nascimento */}
                <div className="py-3 sm:pr-5 sm:border-r border-b border-sheet-rule min-w-0 overflow-hidden">
                  <dt className="text-[11px] font-medium text-muted-foreground">Data de nascimento</dt>
                  {quickEdit ? (
                    <Input
                      type="date"
                      value={draft.dob}
                      onChange={(e) => setDraft((d) => ({ ...d, dob: e.target.value }))}
                      autoFocus={focusField === "dob"}
                      className="h-8 mt-1 text-xs bg-card"
                    />
                  ) : p.dob ? (
                    <dd className="text-sm font-medium mt-0.5 tabular-nums text-foreground">
                      {formatDateBR(p.dob)}
                    </dd>
                  ) : (
                    <dd className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => startQuickEdit("dob")}
                        className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Adicionar nascimento
                      </button>
                      <span className="hidden print:inline text-sm text-muted-foreground">
                        Não informada
                      </span>
                    </dd>
                  )}
                </div>

                {/* Telefone / WhatsApp */}
                <div className="py-3 sm:pl-5 border-b border-sheet-rule min-w-0 overflow-hidden">
                  <dt className="text-[11px] font-medium text-muted-foreground">Telefone / WhatsApp</dt>
                  {quickEdit ? (
                    <Input
                      type="tel"
                      value={draft.phone}
                      onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                      placeholder="(88) 99999-9999"
                      autoFocus={focusField === "phone"}
                      className="h-8 mt-1 font-mono text-xs bg-card"
                    />
                  ) : p.phone ? (
                    <dd className="text-sm font-medium mt-0.5">
                      <a
                        href={whatsappHref(p.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-mono text-primary hover:underline print:text-foreground print:no-underline"
                      >
                        <Phone className="w-3.5 h-3.5 print:hidden" aria-hidden="true" />
                        {p.phone}
                      </a>
                    </dd>
                  ) : (
                    <dd className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => startQuickEdit("phone")}
                        className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Adicionar telefone
                      </button>
                      <span className="hidden print:inline text-sm text-muted-foreground">
                        Não informado
                      </span>
                    </dd>
                  )}
                </div>

                {/* Unidade de referência (PSF / UBS) */}
                <div className="py-3 sm:pr-5 sm:border-r border-b sm:border-b-0 border-sheet-rule min-w-0 overflow-hidden">
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    Unidade de referência (PSF / UBS)
                  </dt>
                  {quickEdit ? (
                    <Select
                      value={resolvedDraftPsf}
                      onValueChange={(val) => setDraft((d) => ({ ...d, psf: val }))}
                    >
                      <SelectTrigger className="h-8 mt-1 text-xs bg-card">
                        <SelectValue placeholder="Selecionar unidade..." />
                      </SelectTrigger>
                      <SelectContent
                        position="popper"
                        side="bottom"
                        align="start"
                        sideOffset={4}
                        collisionPadding={16}
                        className="max-h-56 w-[var(--radix-select-trigger-width)]"
                      >
                        {psfOptions.map((unitName) => (
                          <SelectItem key={unitName} value={unitName}>
                            {unitName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : p.psf ? (
                    <dd className="text-sm font-medium mt-0.5 text-foreground">{p.psf}</dd>
                  ) : (
                    <dd className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => startQuickEdit("psf")}
                        className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Selecionar PSF / UBS
                      </button>
                      <span className="hidden print:inline text-sm text-muted-foreground">
                        Não informado
                      </span>
                    </dd>
                  )}
                </div>

                {/* ACS */}
                <div className="py-3 sm:pl-5 min-w-0 overflow-hidden">
                  <dt className="text-[11px] font-medium text-muted-foreground">
                    Agente Comunitário de Saúde (ACS)
                  </dt>
                  {quickEdit ? (
                    <Input
                      value={draft.acs}
                      onChange={(e) => setDraft((d) => ({ ...d, acs: e.target.value }))}
                      placeholder="Nome do ACS"
                      autoFocus={focusField === "acs"}
                      className="h-8 mt-1 text-xs bg-card"
                    />
                  ) : p.acs ? (
                    <dd className="text-sm font-medium mt-0.5 text-foreground">{p.acs}</dd>
                  ) : (
                    <dd className="mt-0.5">
                      <button
                        type="button"
                        onClick={() => startQuickEdit("acs")}
                        className="print:hidden inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        Adicionar ACS
                      </button>
                      <span className="hidden print:inline text-sm text-muted-foreground">
                        Não informado
                      </span>
                    </dd>
                  )}
                </div>
              </dl>

              {p.observations && (
                <div className="pt-1">
                  <p className="text-[11px] font-medium text-muted-foreground mb-1">
                    Observações clínicas
                  </p>
                  <p className="text-sm text-foreground leading-relaxed">{p.observations}</p>
                </div>
              )}
            </section>

            {/* 3. Current Clinical Snapshot */}
            <section
              className={cn(
                "py-5 border-b border-sheet-rule",
                !lastAppointment && !latestImplanon && !activeLoan && "print:hidden"
              )}
            >
              <h2 className="text-xs font-semibold text-foreground mb-3">Situação clínica atual</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div
                  className={cn(
                    "rounded-md border border-sheet-rule/80 bg-muted/25 px-3 py-2.5 print:border-0 print:bg-transparent print:p-0",
                    !lastAppointment && "print:hidden"
                  )}
                >
                  <p className="text-[11px] text-muted-foreground">Última consulta</p>
                  <p className="text-sm font-semibold tabular-nums text-foreground mt-0.5">
                    {timelineQ.isLoading
                      ? "Carregando..."
                      : lastAppointment
                      ? formatDateBR(lastAppointment.event_date)
                      : "Sem consultas"}
                  </p>
                </div>

                <div
                  className={cn(
                    "rounded-md border border-sheet-rule/80 bg-muted/25 px-3 py-2.5 print:border-0 print:bg-transparent print:p-0",
                    !latestImplanon && "print:hidden"
                  )}
                >
                  <p className="text-[11px] text-muted-foreground">Implanon</p>
                  <p className="text-sm font-semibold text-foreground mt-0.5">
                    {implanonQ.isLoading
                      ? "Carregando..."
                      : latestImplanon
                      ? `${IMPLANON_STATUS_LABEL[latestImplanon.status] ?? latestImplanon.status}${
                          latestImplanon.status === "applied" && latestImplanon.expected_removal_at
                            ? ` (ret. ${formatDateBR(latestImplanon.expected_removal_at)})`
                            : ""
                        }`
                      : "Sem registro"}
                  </p>
                </div>

                <div
                  className={cn(
                    "rounded-md border border-sheet-rule/80 bg-muted/25 px-3 py-2.5 print:border-0 print:bg-transparent print:p-0",
                    !activeLoan && "print:hidden"
                  )}
                >
                  <p className="text-[11px] text-muted-foreground">Glicosímetro</p>
                  <p
                    className={cn(
                      "text-sm font-semibold mt-0.5",
                      activeLoanDiff !== null && activeLoanDiff < 0
                        ? "text-destructive"
                        : activeLoan
                        ? "text-slot-pending-accent"
                        : "text-foreground"
                    )}
                  >
                    {loansQ.isLoading
                      ? "Carregando..."
                      : activeLoan
                      ? activeLoanDiff !== null && activeLoanDiff < 0
                        ? `${activeLoan.glucometer?.code || "Ativo"} (vencido há ${Math.abs(activeLoanDiff)}d)`
                        : `${activeLoan.glucometer?.code || "Emprestado"} (dev. ${formatDateBR(activeLoan.expected_return_date)})`
                      : "Nenhum ativo"}
                  </p>
                </div>
              </div>
            </section>

            {/* 4. Chronological Attendance History */}
            <section className="pt-5 flex-1">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-4">
                <h2 className="text-xs font-semibold text-foreground">
                  Histórico de atendimentos ({counts.all})
                </h2>

                {/* Segmented filter pill (hidden in print) */}
                <div
                  className="print:hidden inline-flex items-center bg-muted p-0.5 rounded-lg self-start sm:self-auto max-w-full overflow-x-auto no-scrollbar"
                  role="tablist"
                  aria-label="Filtrar histórico de atendimentos"
                >
                  {historyTabs.map((t) => {
                    const active = historyFilter === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setHistoryFilter(t.key)}
                        className={cn(
                          "px-2.5 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {t.label}
                        <span className="ml-1 tabular-nums text-[11px] text-muted-foreground">
                          {t.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Screen view: interactive filtered timeline */}
              <div className="print:hidden">
                <PatientTimeline
                  patientId={p.id}
                  moduleFilter={historyFilter}
                  eventsOverride={events}
                  isLoadingOverride={timelineQ.isLoading}
                />
              </div>

              {/* Print view: prints ONLY sections that actually have records */}
              <div className="hidden print:block space-y-5">
                {counts.agenda === 0 &&
                (implanonQ.data ?? []).length === 0 &&
                (loansQ.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    Nenhum atendimento registrado neste prontuário.
                  </p>
                ) : (
                  <>
                    {counts.agenda > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold text-foreground pb-1.5 border-b border-sheet-rule mb-1">
                          Consultas ({counts.agenda})
                        </h3>
                        <PatientTimeline
                          patientId={p.id}
                          moduleFilter="agenda"
                          eventsOverride={events}
                          isLoadingOverride={false}
                        />
                      </div>
                    )}

                    {(implanonQ.data ?? []).length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold text-foreground pb-1.5 border-b border-sheet-rule mb-1">
                          Implanon ({(implanonQ.data ?? []).length})
                        </h3>
                        <div className="divide-y divide-sheet-rule/80">
                          {(implanonQ.data ?? []).map((rec) => (
                            <div
                              key={rec.id}
                              className="py-2.5 text-xs flex items-start justify-between gap-4"
                            >
                              <div className="space-y-0.5">
                                <p className="font-medium text-foreground">
                                  {IMPLANON_STATUS_LABEL[rec.status] ?? rec.status}
                                  {rec.applied_at ? ` — Aplicado em ${formatDateBR(rec.applied_at)}` : ""}
                                  {rec.released_at && !rec.applied_at
                                    ? ` — Liberado em ${formatDateBR(rec.released_at)}`
                                    : ""}
                                </p>
                                <p className="text-muted-foreground">
                                  {[
                                    rec.lot ? `Lote: ${rec.lot}` : null,
                                    rec.expected_removal_at
                                      ? `Retirada prevista: ${formatDateBR(rec.expected_removal_at)}`
                                      : null,
                                    rec.removed_at ? `Retirado em: ${formatDateBR(rec.removed_at)}` : null,
                                    rec.professional ? `Profissional: ${rec.professional}` : null,
                                    rec.notes ? rec.notes : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" | ") || "Sem detalhes adicionais"}
                                </p>
                              </div>
                              <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                                {formatDateBR(rec.applied_at || rec.released_at || rec.created_at.slice(0, 10))}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(loansQ.data ?? []).length > 0 && (
                      <div>
                        <h3 className="text-xs font-semibold text-foreground pb-1.5 border-b border-sheet-rule mb-1">
                          Empréstimos de glicosímetro ({(loansQ.data ?? []).length})
                        </h3>
                        <div className="divide-y divide-sheet-rule/80">
                          {(loansQ.data ?? []).map((loan) => (
                            <div
                              key={loan.id}
                              className="py-2.5 text-xs flex items-start justify-between gap-4"
                            >
                              <div className="space-y-0.5">
                                <p className="font-medium text-foreground">
                                  Aparelho{" "}
                                  <span className="font-mono">{loan.glucometer?.code || "—"}</span>
                                  {loan.glucometer?.brand ? ` (${loan.glucometer.brand})` : ""}
                                </p>
                                <p className="text-muted-foreground">
                                  Empréstimo: {formatDateBR(loan.loaned_at)} | Prev. devolução:{" "}
                                  {formatDateBR(loan.expected_return_date)}
                                  {loan.returned_at ? ` | Devolvido em: ${formatDateBR(loan.returned_at)}` : ""}
                                  {loan.notes ? ` | ${loan.notes}` : ""}
                                </p>
                              </div>
                              <span className="font-medium text-foreground/80 shrink-0">
                                {loan.returned_at ? "Devolvido" : "Ativo"}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>

            {/* 5. Document Footer */}
            <footer className="mt-10 pt-4 border-t border-sheet-rule flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>Saúde da Mulher — Prontuário Clínico</span>
              <span className="font-mono tabular-nums">Documento gerado em {emissionDateTime}</span>
            </footer>
          </article>
        </div>
      </ScrollArea>
    </div>
  );
}
