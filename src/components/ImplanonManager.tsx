import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useImplanon, type ImplanonRecord, type ImplanonStatus } from "@/hooks/useImplanon";
import { useHealthUnits } from "@/hooks/useHealthUnits";
import {
  buildUnitImplanonPath,
  buildUnitImplanonUrl,
  calcPatientAge,
  daysUntilRemoval,
  formatImplanonValidity,
  getImplanonCardTone,
  IMPLANON_STATUS_LABEL,
  maskCpf,
  slugifyUnitName,
} from "@/lib/implanonUtils";
import {
  addYearsToLocalDateKey,
  formatValidLocalDate,
  toLocalDateKey,
} from "@/lib/dateUtils";
import { useDebounce } from "@/hooks/use-debounce";
import { printImplanonRecord, printImplanonReport } from "@/lib/printImplanon";
import { resolveOrCreatePatient } from "@/lib/patientRegistry";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileDown,
  Link2,
  MapPin,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Syringe,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";

const db = supabase as any;

function todayKey() {
  return toLocalDateKey(new Date()) ?? new Date().toISOString().slice(0, 10);
}

function whatsappLink(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://api.whatsapp.com/send?phone=${withCountry}`;
}

type PatientLite = {
  id: string;
  name: string;
  cpf: string | null;
  sus_card: string | null;
  phone: string | null;
  dob: string | null;
  psf: string | null;
  address: string | null;
  neighborhood: string | null;
};

type StatusFilterValue =
  | "all"
  | "pending"
  | "released"
  | "applied"
  | "expiring"
  | "overdue"
  | "removed";

const SEM_UNIDADE = "Sem unidade definida";

function groupByUnit(records: ImplanonRecord[]): Map<string, ImplanonRecord[]> {
  const map = new Map<string, ImplanonRecord[]>();
  for (const r of records) {
    const key = r.patient?.psf?.trim() || SEM_UNIDADE;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  return new Map(
    [...map.entries()].sort(([a], [b]) => {
      if (a === SEM_UNIDADE) return 1;
      if (b === SEM_UNIDADE) return -1;
      return a.localeCompare(b, "pt-BR");
    })
  );
}

export default function ImplanonManager() {
  const { data, isLoading, create, update, remove, regenerateUnitToken, toggleUnitLink } =
    useImplanon();
  const { data: healthUnits = [] } = useHealthUnits();

  // Dialogs & Filters
  const [openNew, setOpenNew] = useState(false);
  const [openLinks, setOpenLinks] = useState(false);
  const [unitLinksSearch, setUnitLinksSearch] = useState("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<{ id: string; name: string } | null>(null);

  const [search, setSearch] = useState("");
  const [filterUnit, setFilterUnit] = useState("all");
  const [filterStatus, setFilterStatus] = useState<StatusFilterValue>("all");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");

  const [applyDates, setApplyDates] = useState<Record<string, string>>({});
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<ImplanonRecord | null>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<ImplanonRecord | null>(null);

  // New record form state
  const [nameTerm, setNameTerm] = useState("");
  const [matchedPatient, setMatchedPatient] = useState<PatientLite | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [cpf, setCpf] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [psf, setPsf] = useState("");
  const [initialStatus, setInitialStatus] = useState<"pending" | "released" | "applied">("pending");
  const [releasedAt, setReleasedAt] = useState(todayKey());
  const [appliedAt, setAppliedAt] = useState("");
  const [indication, setIndication] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Autocomplete search (authenticated coordinator sees all patients)
  const debouncedName = useDebounce(nameTerm, 260);
  const { data: suggestions = [] } = useQuery({
    queryKey: ["implanon-name-search", debouncedName],
    enabled: debouncedName.trim().length >= 2 && !matchedPatient,
    queryFn: async () => {
      const safe = debouncedName.replace(/[,()"']/g, " ").trim();
      const { data: rows, error } = await db
        .from("patients")
        .select("id,name,cpf,sus_card,phone,dob,psf,address,neighborhood")
        .ilike("name", `%${safe}%`)
        .order("name")
        .limit(8);
      if (error) throw error;
      return (rows ?? []) as PatientLite[];
    },
  });

  const records = data ?? [];

  const unitByName = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; slug: string; token: string | null; enabled: boolean }
    >();
    for (const u of healthUnits) {
      const clean = u.name?.trim();
      if (clean) {
        map.set(clean.toUpperCase(), {
          id: u.id,
          name: clean,
          slug: u.slug || slugifyUnitName(clean),
          token: u.implanon_token ?? null,
          enabled: u.implanon_link_enabled !== false,
        });
      }
    }
    return map;
  }, [healthUnits]);

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    for (const u of healthUnits) if (u.name?.trim()) set.add(u.name.trim());
    for (const r of records) {
      const u = r.patient?.psf?.trim();
      if (u) set.add(u);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [records, healthUnits]);

  const indicators = useMemo(() => {
    const applied = records.filter((r) => r.status === "applied");
    const expiring = applied.filter((r) => {
      const d = daysUntilRemoval(r.expected_removal_at);
      return d !== null && d >= 0 && d <= 90;
    });
    const overdue = applied.filter((r) => {
      const d = daysUntilRemoval(r.expected_removal_at);
      return d !== null && d < 0;
    });
    return {
      pending: records.filter((r) => r.status === "pending").length,
      released: records.filter((r) => r.status === "released").length,
      applied: applied.length,
      removed: records.filter((r) => r.status === "removed").length,
      expiring: expiring.length,
      overdue: overdue.length,
    };
  }, [records]);

  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    const digits = search.replace(/\D/g, "");
    return records.filter((r) => {
      if (filterUnit !== "all") {
        const unit = r.patient?.psf?.trim() || SEM_UNIDADE;
        if (unit !== filterUnit) return false;
      }

      if (filterStatus === "expiring") {
        if (r.status !== "applied") return false;
        const d = daysUntilRemoval(r.expected_removal_at);
        if (d === null || d < 0 || d > 90) return false;
      } else if (filterStatus === "overdue") {
        if (r.status !== "applied") return false;
        const d = daysUntilRemoval(r.expected_removal_at);
        if (d === null || d >= 0) return false;
      } else if (filterStatus !== "all" && r.status !== filterStatus) {
        return false;
      }

      const ref = r.applied_at ?? r.released_at ?? (r.created_at ?? "").slice(0, 10);
      if (filterFrom && (!ref || ref < filterFrom)) return false;
      if (filterTo && (!ref || ref > filterTo)) return false;

      if (!t) return true;
      return (
        (r.patient?.name ?? "").toLowerCase().includes(t) ||
        (r.notes ?? "").toLowerCase().includes(t) ||
        (r.patient?.psf ?? "").toLowerCase().includes(t) ||
        (digits.length >= 2 && (r.patient?.cpf ?? "").replace(/\D/g, "").includes(digits))
      );
    });
  }, [records, search, filterUnit, filterStatus, filterFrom, filterTo]);

  const groupedFiltered = useMemo(() => groupByUnit(filtered), [filtered]);

  const hasFilters =
    filterUnit !== "all" ||
    filterStatus !== "all" ||
    search.trim() !== "" ||
    filterFrom !== "" ||
    filterTo !== "";

  const clearFilters = () => {
    setSearch("");
    setFilterUnit("all");
    setFilterStatus("all");
    setFilterFrom("");
    setFilterTo("");
  };

  const handleCopyUnitLink = async (
    slugOrName: string,
    token: string | null | undefined,
    unitLabel: string
  ) => {
    if (!token) {
      toast.error("Esta unidade ainda não possui código de acesso gerado");
      return;
    }
    const url = buildUnitImplanonUrl(slugOrName, token);
    const slug = slugifyUnitName(slugOrName);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      toast.success(`Link exclusivo de ${unitLabel} copiado`);
      window.setTimeout(() => {
        setCopiedSlug((curr) => (curr === slug ? null : curr));
      }, 2000);
    } catch {
      toast.error("Não foi possível copiar o link automaticamente");
    }
  };

  const selectPatient = (p: PatientLite) => {
    setMatchedPatient(p);
    setNameTerm(p.name);
    setCpf(maskCpf(p.cpf));
    setDob(p.dob ?? "");
    setPhone(p.phone ?? "");
    setPsf(p.psf ?? "");
    setShowDropdown(false);
  };

  const clearPatient = () => {
    setMatchedPatient(null);
    setNameTerm("");
    setCpf("");
    setDob("");
    setPhone("");
    setPsf("");
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const resetDialog = () => {
    setMatchedPatient(null);
    setNameTerm("");
    setCpf("");
    setDob("");
    setPhone("");
    setPsf("");
    setInitialStatus("pending");
    setReleasedAt(todayKey());
    setAppliedAt("");
    setIndication("");
  };

  const computedRemoval = useMemo(() => {
    const refDate = appliedAt || todayKey();
    return addYearsToLocalDateKey(refDate, 3);
  }, [appliedAt]);

  const toggleUnit = (unit: string) => {
    setCollapsedUnits((prev) => {
      const next = new Set(prev);
      if (next.has(unit)) next.delete(unit);
      else next.add(unit);
      return next;
    });
  };

  const openEdit = (r: ImplanonRecord) => {
    setEditing(r);
    setEditForm({
      name: r.patient?.name ?? "",
      cpf: maskCpf(r.patient?.cpf),
      dob: r.patient?.dob ?? "",
      psf: r.patient?.psf ?? "",
      phone: r.patient?.phone ?? "",
      status: r.status,
      released_at: r.released_at ?? "",
      applied_at: r.applied_at ?? "",
      expected_removal_at: r.expected_removal_at ?? "",
      removed_at: r.removed_at ?? "",
      lot: r.lot ?? "",
      professional: r.professional ?? "",
      application_site: r.application_site ?? "",
      notes: r.notes ?? "",
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const v = (k: string) => (editForm[k]?.trim() ? editForm[k].trim() : null);

    if (editing.patient_id) {
      const patientUpdates: Record<string, unknown> = {};
      if (editForm.name?.trim()) patientUpdates.name = editForm.name.trim();
      patientUpdates.cpf = editForm.cpf ? editForm.cpf.replace(/\D/g, "") || null : null;
      patientUpdates.dob = v("dob");
      patientUpdates.psf = v("psf");
      patientUpdates.phone = editForm.phone ? editForm.phone.replace(/\D/g, "") || null : null;
      await db.from("patients").update(patientUpdates).eq("id", editing.patient_id);
    }

    await update.mutateAsync({
      id: editing.id,
      updates: {
        status: (editForm.status as ImplanonStatus) || editing.status,
        released_at: v("released_at"),
        applied_at: v("applied_at"),
        expected_removal_at: v("expected_removal_at"),
        removed_at: v("removed_at"),
        lot: v("lot"),
        professional: v("professional"),
        application_site: v("application_site"),
        notes: v("notes"),
        health_unit_id:
          healthUnits.find((u) => u.name === editForm.psf)?.id ?? editing.health_unit_id,
      },
    });
    setEditing(null);
  };

  const submit = async () => {
    const nameClean = nameTerm.trim();
    if (!nameClean) {
      toast.error("Informe o nome da paciente");
      return;
    }

    setSaving(true);
    try {
      let patientId: string;

      if (matchedPatient) {
        patientId = matchedPatient.id;
        const updates: Record<string, unknown> = {};
        const cpfClean = cpf.replace(/\D/g, "") || null;
        if (cpfClean && cpfClean !== (matchedPatient.cpf ?? "").replace(/\D/g, "")) {
          updates.cpf = cpfClean;
        }
        if (dob && dob !== matchedPatient.dob) updates.dob = dob;
        if (phone && phone !== matchedPatient.phone) updates.phone = phone.replace(/\D/g, "");
        if (psf && psf !== matchedPatient.psf) updates.psf = psf.trim();
        if (Object.keys(updates).length) {
          const { error: upErr } = await db
            .from("patients")
            .update(updates)
            .eq("id", patientId);
          if (upErr) throw upErr;
        }
      } else {
        const cpfClean = cpf.replace(/\D/g, "") || null;
        const resolved = await resolveOrCreatePatient({
          name: nameClean,
          cpf: cpfClean,
          dob: dob || null,
          phone: phone.replace(/\D/g, "") || null,
          psf: psf.trim() || null,
        });
        patientId = resolved.patientId;
        if (resolved.reused) {
          toast.info(`Cadastro existente vinculado: ${resolved.patientName}`);
        }
      }

      await create.mutateAsync({
        patient_id: patientId,
        released_at:
          initialStatus === "released" || initialStatus === "applied"
            ? releasedAt || todayKey()
            : null,
        applied_at: initialStatus === "applied" ? appliedAt || todayKey() : null,
        expected_removal_at: initialStatus === "applied" ? computedRemoval : null,
        status: initialStatus,
        notes: indication.trim() || null,
        health_unit_id: healthUnits.find((u) => u.name === psf)?.id ?? null,
      } as any);

      setOpenNew(false);
      resetDialog();
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  };

  const filteredUnitsForLinks = useMemo(() => {
    const q = unitLinksSearch.trim().toLowerCase();
    if (!q) return healthUnits;
    return healthUnits.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        (u.slug ?? slugifyUnitName(u.name)).includes(q)
    );
  }, [healthUnits, unitLinksSearch]);

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 overflow-hidden bg-background">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <header className="bg-card border-b border-border px-4 md:px-6 py-4 space-y-2.5 shrink-0">
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Controle de Implanon
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
              <button
                type="button"
                aria-pressed={filterStatus === "pending"}
                onClick={() =>
                  setFilterStatus((s) => (s === "pending" ? "all" : "pending"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filterStatus === "pending" && "font-semibold text-slot-pending-accent underline"
                )}
              >
                <strong className="font-semibold text-slot-pending-accent">
                  {indicators.pending}
                </strong>{" "}
                aguardando liberação
              </button>
              <button
                type="button"
                aria-pressed={filterStatus === "released"}
                onClick={() =>
                  setFilterStatus((s) => (s === "released" ? "all" : "released"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filterStatus === "released" && "font-semibold text-primary underline"
                )}
              >
                <strong className="font-semibold text-primary">
                  {indicators.released}
                </strong>{" "}
                liberados
              </button>
              <button
                type="button"
                aria-pressed={filterStatus === "applied"}
                onClick={() =>
                  setFilterStatus((s) => (s === "applied" ? "all" : "applied"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filterStatus === "applied" && "font-semibold text-slot-printed-accent underline"
                )}
              >
                <strong className="font-semibold text-slot-printed-accent">
                  {indicators.applied}
                </strong>{" "}
                aplicados
              </button>
              <button
                type="button"
                aria-pressed={filterStatus === "expiring"}
                onClick={() =>
                  setFilterStatus((s) => (s === "expiring" ? "all" : "expiring"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filterStatus === "expiring" && "font-semibold text-slot-pending-accent underline"
                )}
              >
                <strong className="font-semibold text-slot-pending-accent">
                  {indicators.expiring}
                </strong>{" "}
                vencendo (≤90d)
              </button>
              <button
                type="button"
                aria-pressed={filterStatus === "overdue"}
                onClick={() =>
                  setFilterStatus((s) => (s === "overdue" ? "all" : "overdue"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  indicators.overdue > 0
                    ? "text-slot-overdue-accent"
                    : "text-muted-foreground",
                  filterStatus === "overdue" && "font-semibold underline"
                )}
              >
                <strong className="font-semibold">{indicators.overdue}</strong> vencidos
              </button>
              <button
                type="button"
                aria-pressed={filterStatus === "removed"}
                onClick={() =>
                  setFilterStatus((s) => (s === "removed" ? "all" : "removed"))
                }
                className={cn(
                  "hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filterStatus === "removed" && "font-semibold text-foreground underline"
                )}
              >
                <strong className="font-semibold text-foreground">
                  {indicators.removed}
                </strong>{" "}
                retirados
              </button>
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpenLinks(true)}
              className="gap-1.5 text-xs flex-1 sm:flex-initial justify-center"
            >
              <Link2 className="w-3.5 h-3.5 text-primary" />
              Links das unidades
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs flex-1 sm:flex-initial justify-center"
              onClick={() =>
                printImplanonReport(filtered, {
                  unit: filterUnit,
                  status: filterStatus,
                  search,
                })
              }
            >
              <FileDown className="w-3.5 h-3.5" />
              Exportar PDF
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setOpenNew(true)}
              className="gap-1.5 text-xs w-full sm:w-auto justify-center"
            >
              <Plus className="w-4 h-4" />
              Novo registro
            </Button>
          </div>
        </div>
      </header>

      {/* ── Unified Filter Toolbar ─────────────────────────────────── */}
      <div className="bg-card border-b border-border px-4 md:px-6 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" aria-hidden="true" />
              <Input
                className="pl-8 pr-8 h-9 sm:h-8 text-xs"
                placeholder="Buscar paciente, CPF ou indicação..."
                aria-label="Buscar paciente, CPF ou indicação"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Limpar busca"
                  className="absolute right-0 top-0 h-9 sm:h-8 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <Select value={filterUnit} onValueChange={setFilterUnit}>
              <SelectTrigger aria-label="Filtrar por unidade" className="w-full sm:w-44 h-9 sm:h-8 text-xs">
                <SelectValue placeholder="Todas as unidades" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as unidades</SelectItem>
                {unitOptions.map((u) => (
                  <SelectItem key={u} value={u}>
                    {u}
                  </SelectItem>
                ))}
                <SelectItem value={SEM_UNIDADE}>{SEM_UNIDADE}</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={filterStatus}
              onValueChange={(v) => setFilterStatus(v as StatusFilterValue)}
            >
              <SelectTrigger aria-label="Filtrar por situação" className="w-full sm:w-48 h-9 sm:h-8 text-xs">
                <SelectValue placeholder="Todas as situações" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as situações</SelectItem>
                <SelectItem value="pending">Aguardando liberação</SelectItem>
                <SelectItem value="released">Liberado para aplicar</SelectItem>
                <SelectItem value="applied">Aplicado ativo</SelectItem>
                <SelectItem value="expiring">Vencendo em até 90 dias</SelectItem>
                <SelectItem value="overdue">Validade vencida</SelectItem>
                <SelectItem value="removed">Retirado</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <Input
                type="date"
                aria-label="Data inicial"
                value={filterFrom}
                onChange={(e) => setFilterFrom(e.target.value)}
                className="h-9 sm:h-8 flex-1 sm:w-36 text-xs tabular-nums"
                title="Data inicial"
              />
              <span className="text-xs text-muted-foreground shrink-0">até</span>
              <Input
                type="date"
                aria-label="Data final"
                value={filterTo}
                onChange={(e) => setFilterTo(e.target.value)}
                className="h-9 sm:h-8 flex-1 sm:w-36 text-xs tabular-nums"
                title="Data final"
              />
            </div>

            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Limpar
              </Button>
            )}
          </div>

          <span className="text-xs text-muted-foreground tabular-nums shrink-0">
            {filtered.length} {filtered.length === 1 ? "registro" : "registros"}
          </span>
        </div>
      </div>

      {/* ── Content Area (Grouped by Health Unit) ──────────────────── */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 md:p-6 space-y-5 bg-sheet-desk">
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-44 w-full rounded-lg" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-card border border-border rounded-xl py-14 px-4 text-center space-y-2.5">
            <Syringe className="w-8 h-8 text-muted-foreground/40 mx-auto" />
            <p className="text-sm font-medium text-foreground">
              {hasFilters
                ? "Nenhum registro de Implanon encontrado para os filtros aplicados"
                : "Nenhum registro de Implanon cadastrado"}
            </p>
            <p className="text-xs text-muted-foreground">
              {hasFilters
                ? "Ajuste a busca ou limpe os filtros selecionados."
                : "Clique em Novo registro ou compartilhe os links das unidades com os gerentes."}
            </p>
            <div className="pt-1 flex items-center justify-center gap-2">
              {hasFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Limpar filtros
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={() => setOpenLinks(true)} className="gap-1.5">
                    <Link2 className="w-3.5 h-3.5" />
                    Links das unidades
                  </Button>
                  <Button size="sm" onClick={() => setOpenNew(true)} className="gap-1.5">
                    <Plus className="w-4 h-4" />
                    Novo registro
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {[...groupedFiltered.entries()].map(([unitLabel, unitRecords]) => {
              const isCollapsed = collapsedUnits.has(unitLabel);
              const isSemUnidade = unitLabel === SEM_UNIDADE;
              const matchedUnit = !isSemUnidade
                ? unitByName.get(unitLabel.toUpperCase())
                : undefined;
              const unitSlug = matchedUnit?.slug ?? null;
              const unitToken = matchedUnit?.token ?? null;
              const unitLinkEnabled = matchedUnit?.enabled ?? false;

              return (
                <section key={unitLabel} className="space-y-3">
                  {/* Unit Header Bar */}
                  <div className="bg-card border border-border rounded-lg px-3.5 py-2 flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() => toggleUnit(unitLabel)}
                      className="flex items-center gap-2 text-left min-w-0 flex-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                      )}
                      <Building2
                        className={cn(
                          "w-4 h-4 shrink-0",
                          isSemUnidade ? "text-muted-foreground" : "text-primary"
                        )}
                      />
                      <span className="text-sm font-semibold text-foreground truncate">
                        {unitLabel}
                      </span>
                      <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                        {unitRecords.length}
                      </span>
                    </button>

                    {unitSlug && unitToken && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!unitLinkEnabled && (
                          <span className="text-[11px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded">
                            Link pausado
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2.5 text-xs gap-1.5 text-muted-foreground hover:text-primary"
                          onClick={() => handleCopyUnitLink(unitSlug, unitToken, unitLabel)}
                          title="Copiar link exclusivo sem senha desta unidade"
                        >
                          {copiedSlug === unitSlug ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-slot-printed-accent" />
                              <span className="text-slot-printed-accent">Copiado</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Copiar link</span>
                            </>
                          )}
                        </Button>
                        <a
                          href={buildUnitImplanonPath(unitSlug, unitToken)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center h-8 w-8 rounded-md text-muted-foreground hover:text-primary hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          title="Abrir painel externo da unidade"
                          aria-label={`Abrir painel externo de ${unitLabel}`}
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>

                  {/* 3-Column Card Grid */}
                  {!isCollapsed && (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {unitRecords.map((r) => {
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
                            ? "bg-slot-overdue-bg border-slot-overdue-border"
                            : tone === "pending"
                              ? "bg-slot-pending-bg border-slot-pending-border"
                              : tone === "ok"
                                ? "bg-slot-printed-bg border-slot-printed-border"
                                : "bg-card border-border";

                        const badgeClasses =
                          tone === "overdue"
                            ? "text-slot-overdue-accent border-slot-overdue-border"
                            : tone === "pending"
                              ? "text-slot-pending-accent border-slot-pending-border"
                              : tone === "ok"
                                ? "text-slot-printed-accent border-slot-printed-border"
                                : "text-muted-foreground border-border";

                        return (
                          <article
                            key={r.id}
                            className={cn(
                              "rounded-lg border p-4 flex flex-col justify-between gap-3.5 transition-colors",
                              cardClasses
                            )}
                          >
                            <div className="space-y-3">
                              {/* Header: Name + Status Pill */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="text-sm font-semibold text-foreground leading-snug truncate">
                                    {r.patient?.name ?? "Paciente"}
                                  </h3>
                                  <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                                    {age !== null && <span>{age} anos</span>}
                                    {cpfVal && (
                                      <span className="font-mono text-[11px]">CPF {cpfVal}</span>
                                    )}
                                  </p>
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

                              {/* Contact & Address */}
                              {(phoneVal || r.patient?.address || r.patient?.neighborhood) && (
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  {phoneVal && (
                                    <a
                                      href={whatsappLink(phoneVal)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-slot-printed-accent hover:underline font-medium tabular-nums"
                                      title="Abrir conversa no WhatsApp"
                                    >
                                      <Phone className="w-3 h-3 shrink-0" />
                                      {phoneVal}
                                    </a>
                                  )}
                                  {(r.patient?.address || r.patient?.neighborhood) && (
                                    <span className="inline-flex items-center gap-1 truncate">
                                      <MapPin className="w-3 h-3 shrink-0" />
                                      {[r.patient.address, r.patient.neighborhood]
                                        .filter(Boolean)
                                        .join(", ")}
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Dates & Validity Inset */}
                              <div
                                className={cn(
                                  "rounded-md border bg-card/85 px-3 py-2.5 space-y-1 text-xs",
                                  tone === "overdue"
                                    ? "border-slot-overdue-border/85"
                                    : tone === "pending"
                                      ? "border-slot-pending-border/85"
                                      : tone === "ok"
                                        ? "border-slot-printed-border/80"
                                        : "border-border"
                                )}
                              >
                                {r.status === "pending" && (
                                  <div className="flex items-center gap-1.5 text-slot-pending-accent font-medium">
                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                    <span>Aguardando liberação do insumo</span>
                                  </div>
                                )}

                                {r.status === "released" && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-muted-foreground">Liberado em</span>
                                    <span className="font-semibold text-foreground tabular-nums">
                                      {formatValidLocalDate(r.released_at, "dd/MM/yyyy")}
                                    </span>
                                  </div>
                                )}

                                {r.status === "applied" && (
                                  <>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-muted-foreground">Aplicado em</span>
                                      <span className="font-medium text-foreground tabular-nums">
                                        {formatValidLocalDate(r.applied_at, "dd/MM/yyyy")}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-muted-foreground">Validade (3 anos)</span>
                                      <span
                                        className={cn(
                                          "font-semibold tabular-nums",
                                          validity?.isExpired
                                            ? "text-slot-overdue-accent"
                                            : validity?.isSoon
                                              ? "text-slot-pending-accent"
                                              : "text-foreground"
                                        )}
                                      >
                                        {formatValidLocalDate(r.expected_removal_at, "dd/MM/yyyy")}
                                      </span>
                                    </div>
                                    {validity && (
                                      <p
                                        className={cn(
                                          "text-[11px] font-medium pt-0.5 tabular-nums",
                                          validity.isExpired
                                            ? "text-slot-overdue-accent"
                                            : validity.isSoon
                                              ? "text-slot-pending-accent"
                                              : "text-slot-printed-accent"
                                        )}
                                      >
                                        {validity.text}
                                      </p>
                                    )}
                                  </>
                                )}

                                {r.status === "removed" && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-muted-foreground">Retirado em</span>
                                    <span className="font-medium text-foreground tabular-nums">
                                      {formatValidLocalDate(r.removed_at, "dd/MM/yyyy")}
                                    </span>
                                  </div>
                                )}

                                {(r.lot || r.professional) && (
                                  <p className="text-[11px] text-muted-foreground pt-0.5 truncate">
                                    {[r.lot ? `Lote ${r.lot}` : null, r.professional]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                )}

                                {r.last_action_source && (
                                  <p className="text-[11px] text-muted-foreground pt-0.5">
                                    Atualizado pela unidade: {r.last_action_source}
                                  </p>
                                )}
                              </div>

                              {r.notes && (
                                <p className="text-xs text-muted-foreground border-l-2 border-foreground/20 pl-2.5 leading-relaxed line-clamp-2">
                                  {r.notes}
                                </p>
                              )}
                            </div>

                            {/* Coordinator Actions */}
                            <div className="pt-2 border-t border-border/60 space-y-2">
                              {r.status === "released" && (
                                <div className="flex items-center gap-1.5">
                                  <Input
                                    type="date"
                                    className="h-8 text-xs flex-1 tabular-nums bg-card"
                                    value={applyDates[r.id] ?? todayKey()}
                                    onChange={(e) =>
                                      setApplyDates((p) => ({
                                        ...p,
                                        [r.id]: e.target.value,
                                      }))
                                    }
                                    title="Data de aplicação"
                                  />
                                  <Button
                                    size="sm"
                                    className="h-8 text-xs gap-1 shrink-0"
                                    onClick={() => {
                                      const appliedDate = applyDates[r.id] || todayKey();
                                      const expectedRemoval = addYearsToLocalDateKey(
                                        appliedDate,
                                        3
                                      );
                                      update.mutate({
                                        id: r.id,
                                        updates: {
                                          applied_at: appliedDate,
                                          expected_removal_at: expectedRemoval,
                                          status: "applied",
                                        },
                                      });
                                    }}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Aplicar
                                  </Button>
                                </div>
                              )}

                              <div className="flex items-center gap-1.5">
                                {r.status === "pending" && (
                                  <Button
                                    size="sm"
                                    className="flex-1 h-8 text-xs gap-1"
                                    onClick={() =>
                                      update.mutate({
                                        id: r.id,
                                        updates: {
                                          released_at: todayKey(),
                                          status: "released",
                                        },
                                      })
                                    }
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Liberar
                                  </Button>
                                )}

                                {r.status === "applied" && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="flex-1 h-8 text-xs bg-card/90 hover:bg-card"
                                    onClick={() =>
                                      update.mutate({
                                        id: r.id,
                                        updates: {
                                          removed_at: todayKey(),
                                          status: "removed",
                                        },
                                      })
                                    }
                                  >
                                    Registrar retirada
                                  </Button>
                                )}

                                <Button
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 bg-card/90 hover:bg-card text-muted-foreground hover:text-primary shrink-0"
                                  onClick={() => openEdit(r)}
                                  title="Editar registro"
                                  aria-label={`Editar registro de ${r.patient?.name ?? "paciente"}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 bg-card/90 hover:bg-card text-muted-foreground hover:text-primary shrink-0"
                                  onClick={() => printImplanonRecord(r)}
                                  title="Imprimir ficha"
                                  aria-label={`Imprimir ficha de ${r.patient?.name ?? "paciente"}`}
                                >
                                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="outline"
                                  className="h-8 w-8 bg-card/90 hover:bg-card text-muted-foreground hover:text-destructive hover:border-destructive/40 shrink-0"
                                  onClick={() => setDeleteTarget(r)}
                                  title="Excluir registro"
                                  aria-label={`Excluir registro de ${r.patient?.name ?? "paciente"}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </Button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Modal: Links das Unidades de Saúde ─────────────────────── */}
      <Dialog open={openLinks} onOpenChange={setOpenLinks}>
        <DialogContent className="max-w-xl max-h-[88vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
          <DialogHeader className="px-6 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
            <DialogTitle className="text-base font-semibold">
              Links de Implanon por Unidade de Saúde
            </DialogTitle>
            <DialogDescription className="text-xs">
              Envie o link correspondente para o gerente de cada unidade acompanhar a fila, cadastrar solicitações e registrar aplicações sem precisar de login.
            </DialogDescription>
          </DialogHeader>

          <div className="px-5 pt-4 shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={unitLinksSearch}
                onChange={(e) => setUnitLinksSearch(e.target.value)}
                placeholder="Filtrar unidade..."
                className="pl-8 pr-8 h-9 text-xs"
              />
              {unitLinksSearch && (
                <button
                  type="button"
                  onClick={() => setUnitLinksSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper divide-y divide-sheet-rule overflow-hidden">
              {filteredUnitsForLinks.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Nenhuma unidade encontrada.
                </p>
              ) : (
                filteredUnitsForLinks.map((u) => {
                  const slug = u.slug || slugifyUnitName(u.name);
                  const token = u.implanon_token ?? null;
                  const enabled = u.implanon_link_enabled !== false;
                  const path = buildUnitImplanonPath(slug, token);
                  const isCopied = copiedSlug === slug;
                  return (
                    <div
                      key={u.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-muted/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {u.name}
                          </p>
                          <span
                            className={cn(
                              "text-[10px] font-medium px-1.5 py-0.5 rounded border",
                              enabled
                                ? "bg-slot-printed-bg text-slot-printed-accent border-slot-printed-border"
                                : "bg-muted text-muted-foreground border-border"
                            )}
                          >
                            {enabled ? "Ativo" : "Pausado"}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
                          {path}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 flex-wrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs gap-1.5"
                          disabled={!token}
                          onClick={() => handleCopyUnitLink(slug, token, u.name)}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-slot-printed-accent" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copiar
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-primary"
                          disabled={!token || !enabled}
                          asChild={Boolean(token && enabled)}
                          title="Abrir painel em nova guia"
                        >
                          {token && enabled ? (
                            <a href={path} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                          disabled={toggleUnitLink.isPending}
                          onClick={() =>
                            toggleUnitLink.mutate({ unitId: u.id, enabled: !enabled })
                          }
                          title={enabled ? "Pausar link desta unidade" : "Reativar link desta unidade"}
                        >
                          {enabled ? (
                            <PauseCircle className="w-3.5 h-3.5" />
                          ) : (
                            <PlayCircle className="w-3.5 h-3.5 text-slot-printed-accent" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          disabled={regenerateUnitToken.isPending}
                          onClick={() => setRotateTarget({ id: u.id, name: u.name })}
                          title="Gerar novo link (invalidar link anterior)"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="px-6 py-3 bg-sheet-paper border-t border-sheet-rule flex justify-end shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpenLinks(false)}>
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Novo Registro (Coordenação) ─────────────────────── */}
      <Dialog
        open={openNew}
        onOpenChange={(v) => {
          setOpenNew(v);
          if (!v) resetDialog();
        }}
      >
        <DialogContent className="max-w-lg max-h-[90vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
          <DialogHeader className="px-6 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
            <DialogTitle className="text-base font-semibold">
              Novo registro de Implanon
            </DialogTitle>
            <DialogDescription className="text-xs">
              Selecione uma paciente cadastrada ou preencha os dados para cadastro automático.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              {/* Nome com autocomplete */}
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
                          Cadastro existente{matchedPatient.psf ? ` — ${matchedPatient.psf}` : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={clearPatient}
                    >
                      Trocar
                    </Button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <Input
                      ref={inputRef}
                      className="pl-9"
                      placeholder="Digite o nome da paciente..."
                      value={nameTerm}
                      onChange={(e) => {
                        setNameTerm(e.target.value);
                        setShowDropdown(true);
                      }}
                      onFocus={() => setShowDropdown(true)}
                      onBlur={() => setTimeout(() => setShowDropdown(false), 180)}
                      autoFocus
                    />

                    {showDropdown && suggestions.length > 0 && (
                      <div className="absolute z-50 w-full mt-1 rounded-lg border border-border bg-card shadow-md divide-y divide-border overflow-hidden max-h-56 overflow-y-auto">
                        {suggestions.map((p) => {
                          const age = calcPatientAge(p.dob);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                selectPatient(p);
                              }}
                              className="w-full text-left px-3 py-2.5 hover:bg-muted/60 transition-colors flex items-center gap-2"
                            >
                              <UserCheck className="w-4 h-4 text-slot-printed-accent shrink-0" />
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-foreground truncate">
                                  {p.name}
                                </p>
                                <p className="text-xs text-muted-foreground truncate tabular-nums">
                                  {[
                                    p.cpf ? `CPF ${maskCpf(p.cpf)}` : "Sem CPF",
                                    age !== null ? `${age} anos` : null,
                                    p.psf ?? null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {nameTerm.trim().length >= 2 && suggestions.length === 0 && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <UserPlus className="w-3.5 h-3.5 text-primary" />
                        <span>Nova paciente — será cadastrada ao salvar</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">CPF</Label>
                  <Input
                    placeholder="000.000.000-00"
                    value={cpf}
                    inputMode="numeric"
                    maxLength={14}
                    onChange={(e) => setCpf(maskCpf(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Data de nascimento</Label>
                  <Input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    className="tabular-nums"
                  />
                  {calcPatientAge(dob) !== null && (
                    <p className="text-xs font-medium text-slot-printed-accent tabular-nums">
                      {calcPatientAge(dob)} anos
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Telefone / WhatsApp</Label>
                  <Input
                    placeholder="(88) 99999-9999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Unidade (PSF / UBS)</Label>
                  <Select value={psf || "none"} onValueChange={(v) => setPsf(v === "none" ? "" : v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a unidade" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem unidade definida</SelectItem>
                      {healthUnits.map((u) => (
                        <SelectItem key={u.id} value={u.name}>
                          {u.name}
                        </SelectItem>
                      ))}
                      {psf && !healthUnits.some((u) => u.name === psf) && (
                        <SelectItem value={psf}>{psf}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Situação inicial</Label>
                <Select
                  value={initialStatus}
                  onValueChange={(v) =>
                    setInitialStatus(v as "pending" | "released" | "applied")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Aguardando liberação (fila da unidade)</SelectItem>
                    <SelectItem value="released">Já liberado</SelectItem>
                    <SelectItem value="applied">Já aplicado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {(initialStatus === "released" || initialStatus === "applied") && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">Data de liberação</Label>
                    <Input
                      type="date"
                      value={releasedAt}
                      onChange={(e) => setReleasedAt(e.target.value)}
                      className="tabular-nums"
                    />
                  </div>
                  {initialStatus === "applied" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-foreground">Data de aplicação</Label>
                      <Input
                        type="date"
                        value={appliedAt}
                        onChange={(e) => setAppliedAt(e.target.value)}
                        className="tabular-nums"
                      />
                    </div>
                  )}
                </div>
              )}

              {initialStatus === "applied" && computedRemoval && (
                <div className="rounded-lg border border-slot-printed-border bg-slot-printed-bg px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">Validade prevista (3 anos)</span>
                  <span className="font-semibold text-slot-printed-accent tabular-nums">
                    {formatValidLocalDate(computedRemoval, "dd/MM/yyyy")}
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Indicação / observação</Label>
                <Input
                  placeholder="Ex.: planejamento familiar, pós-parto, vulnerabilidade..."
                  value={indication}
                  onChange={(e) => setIndication(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="px-6 py-3.5 bg-sheet-paper border-t border-sheet-rule flex items-center justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={() => setOpenNew(false)}>
              Cancelar
            </Button>
            <Button onClick={submit} disabled={saving || !nameTerm.trim()}>
              {saving ? "Salvando..." : "Salvar registro"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Editar Registro ─────────────────────────────────── */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[88vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
          <DialogHeader className="px-6 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
            <DialogTitle className="text-base font-semibold">
              Editar registro — {editing?.patient?.name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Atualize dados cadastrais da paciente ou datas e situação do Implanon.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              <p className="text-xs font-semibold text-foreground">Dados da paciente</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-medium text-foreground">Nome completo</Label>
                  <Input
                    value={editForm.name ?? ""}
                    onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">CPF</Label>
                  <Input
                    value={editForm.cpf ?? ""}
                    maxLength={14}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, cpf: maskCpf(e.target.value) }))
                    }
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Data de nascimento</Label>
                  <Input
                    type="date"
                    value={editForm.dob ?? ""}
                    onChange={(e) => setEditForm((p) => ({ ...p, dob: e.target.value }))}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Telefone / WhatsApp</Label>
                  <Input
                    value={editForm.phone ?? ""}
                    onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Unidade (PSF / UBS)</Label>
                  <Select
                    value={editForm.psf || "none"}
                    onValueChange={(v) =>
                      setEditForm((p) => ({ ...p, psf: v === "none" ? "" : v }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a unidade" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem unidade definida</SelectItem>
                      {healthUnits.map((u) => (
                        <SelectItem key={u.id} value={u.name}>
                          {u.name}
                        </SelectItem>
                      ))}
                      {editForm.psf && !healthUnits.some((u) => u.name === editForm.psf) && (
                        <SelectItem value={editForm.psf}>{editForm.psf}</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
              <p className="text-xs font-semibold text-foreground">Situação e datas do Implanon</p>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Situação</Label>
                <Select
                  value={editForm.status ?? "pending"}
                  onValueChange={(v) => setEditForm((p) => ({ ...p, status: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Aguardando liberação</SelectItem>
                    <SelectItem value="released">Liberado para aplicar</SelectItem>
                    <SelectItem value="applied">Aplicado</SelectItem>
                    <SelectItem value="removed">Retirado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {[
                  { k: "released_at", l: "Data de liberação" },
                  { k: "applied_at", l: "Data de aplicação" },
                  { k: "expected_removal_at", l: "Validade (3 anos)" },
                  { k: "removed_at", l: "Data de retirada" },
                ].map((f) => (
                  <div key={f.k} className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground">{f.l}</Label>
                    <Input
                      type="date"
                      value={editForm[f.k] ?? ""}
                      className="tabular-nums"
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditForm((p) => {
                          const next = { ...p, [f.k]: val };
                          if (f.k === "applied_at" && val) {
                            next.expected_removal_at =
                              addYearsToLocalDateKey(val, 3) ?? "";
                          }
                          return next;
                        });
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Lote</Label>
                  <Input
                    value={editForm.lot ?? ""}
                    placeholder="Opcional"
                    onChange={(e) => setEditForm((p) => ({ ...p, lot: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground">Braço / local</Label>
                  <Input
                    value={editForm.application_site ?? ""}
                    placeholder="Opcional"
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, application_site: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Profissional aplicador</Label>
                <Input
                  value={editForm.professional ?? ""}
                  placeholder="Opcional"
                  onChange={(e) =>
                    setEditForm((p) => ({ ...p, professional: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Indicação / observação</Label>
                <Input
                  value={editForm.notes ?? ""}
                  placeholder="Ex.: planejamento familiar, pós-parto..."
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="px-6 py-3.5 bg-sheet-paper border-t border-sheet-rule flex items-center justify-between gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => editing && printImplanonRecord(editing)}
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir ficha
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button onClick={saveEdit} disabled={update.isPending}>
                {update.isPending ? "Salvando..." : "Salvar alterações"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Confirmação: Trocar Link Secreto da Unidade ────────────── */}
      <AlertDialog
        open={!!rotateTarget}
        onOpenChange={(v) => !v && setRotateTarget(null)}
      >
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Gerar novo link para {rotateTarget?.name}</AlertDialogTitle>
            <AlertDialogDescription>
              O link anterior deixará de funcionar imediatamente. Você precisará enviar o novo link para o gerente da unidade.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async (e) => {
                e.preventDefault();
                if (!rotateTarget) return;
                await regenerateUnitToken.mutateAsync(rotateTarget.id);
                setRotateTarget(null);
              }}
            >
              Gerar novo link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Confirmação: Excluir Registro ──────────────────────────── */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
      >
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir registro de Implanon</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir o registro de Implanon de{" "}
              <strong className="text-foreground">
                {deleteTarget?.patient?.name ?? "esta paciente"}
              </strong>
              ? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async (e) => {
                e.preventDefault();
                if (!deleteTarget) return;
                await remove.mutateAsync(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
