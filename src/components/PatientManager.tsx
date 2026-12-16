import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  Plus,
  X,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import type { Patient, Appointment } from "@/hooks/useScheduling";
import { usePatients, type PatientsFilter } from "@/hooks/usePatients";
import { useDebounce } from "@/hooks/use-debounce";
import { useHealthUnits } from "@/hooks/useHealthUnits";
import MergePatientsDialog from "@/components/MergePatientsDialog";
import PatientRecordSheet from "@/components/PatientRecordSheet";
import { findPotentialDuplicatePatients, type DuplicateMatch } from "@/lib/patientRegistry";
import { parseValidLocalDate } from "@/lib/dateUtils";

function calcAge(dobStr: string | null | undefined): number | null {
  const birth = parseValidLocalDate(dobStr);
  if (!birth) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
}

interface Props {
  onGetHistory: (id: string) => Promise<Appointment[]>;
}

export default function PatientManager({ onGetHistory: _onGetHistory }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PatientsFilter>("all");
  const [psfFilter, setPsfFilter] = useState<string>("all");
  const debouncedSearch = useDebounce(search, 300);

  const {
    patients: filtered,
    stats,
    addPatient: onAdd,
    updatePatient: onUpdate,
    deletePatient: onDelete,
    mergePatients,
    isLoading,
    isError,
    refetch,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
  } = usePatients(debouncedSearch, filter, psfFilter);

  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [editPatient, setEditPatient] = useState<Patient | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [mergePrimaryPatient, setMergePrimaryPatient] = useState<Patient | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Patient | null>(null);

  const { data: healthUnits = [] } = useHealthUnits();
  const [form, setForm] = useState({
    name: "",
    sus_card: "",
    cpf: "",
    phone: "",
    dob: "",
    psf: "",
    acs: "",
    observations: "",
  });
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateMatch[]>([]);
  const [allowNameDuplicate, setAllowNameDuplicate] = useState(false);

  const formDialogOpen = newOpen || !!editPatient;
  const debouncedFormName = useDebounce(form.name, 300);
  const debouncedFormSus = useDebounce(form.sus_card, 300);
  const debouncedFormCpf = useDebounce(form.cpf, 300);

  useEffect(() => {
    if (!formDialogOpen) {
      setDuplicateMatches([]);
      setAllowNameDuplicate(false);
      return;
    }
    const hasEnoughInput =
      debouncedFormName.trim().length >= 3 ||
      debouncedFormSus.replace(/\D/g, "").length >= 11 ||
      debouncedFormCpf.replace(/\D/g, "").length === 11;

    if (!hasEnoughInput) {
      setDuplicateMatches([]);
      return;
    }

    let cancelled = false;
    findPotentialDuplicatePatients({
      name: debouncedFormName,
      sus_card: debouncedFormSus,
      cpf: debouncedFormCpf,
      dob: form.dob,
      excludeId: editPatient?.id,
    }).then((matches) => {
      if (!cancelled) {
        setDuplicateMatches(matches);
        setAllowNameDuplicate(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [formDialogOpen, debouncedFormName, debouncedFormSus, debouncedFormCpf, form.dob, editPatient?.id]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const totalFiltered = filtered.length;
  const hasActiveFilters = !!debouncedSearch || filter !== "all" || psfFilter !== "all";
  const clearFilters = () => {
    setSearch("");
    setFilter("all");
    setPsfFilter("all");
  };

  // Auto-select first patient on desktop
  useEffect(() => {
    if (isLoading || filtered.length === 0) return;
    if (!selectedPatient && typeof window !== "undefined" && window.innerWidth >= 1024) {
      setSelectedPatient(filtered[0]);
      return;
    }
    if (selectedPatient) {
      const updated = filtered.find((p) => p.id === selectedPatient.id);
      if (updated) setSelectedPatient(updated);
    }
  }, [filtered, isLoading, selectedPatient?.id]);

  // Infinite scroll
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, filtered.length]);

  const handleSelectPatient = (p: Patient) => {
    setSelectedPatient(p);
    if (window.innerWidth < 1024) {
      setMobileDetailOpen(true);
    }
  };

  const openNew = () => {
    setForm({
      name: "",
      sus_card: "",
      cpf: "",
      phone: "",
      dob: "",
      psf: psfFilter !== "all" ? psfFilter : "",
      acs: "",
      observations: "",
    });
    setNewOpen(true);
  };

  const openEdit = (p: Patient) => {
    setForm({
      name: p.name,
      sus_card: p.sus_card || "",
      cpf: p.cpf || "",
      phone: p.phone || "",
      dob: p.dob || "",
      psf: p.psf || "",
      acs: p.acs || "",
      observations: p.observations || "",
    });
    setEditPatient(p);
  };

  const hasHardDocDuplicate = duplicateMatches.some(
    (m) => m.reason === "exact_sus" || m.reason === "exact_cpf"
  );
  const hasSoftOrNameDuplicate = duplicateMatches.length > 0 && !hasHardDocDuplicate;

  const DUPLICATE_REASON_LABEL: Record<DuplicateMatch["reason"], string> = {
    exact_sus: "Mesmo Cartão SUS",
    exact_cpf: "Mesmo CPF",
    exact_name_dob: "Mesmo nome e data de nascimento",
    exact_name: "Nome já cadastrado",
  };

  const handleSave = async () => {
    if (!form.name.trim()) return;

    const freshMatches = await findPotentialDuplicatePatients({
      name: form.name,
      sus_card: form.sus_card,
      cpf: form.cpf,
      dob: form.dob,
      excludeId: editPatient?.id,
    });

    const docBlock = freshMatches.find((m) => m.reason === "exact_sus" || m.reason === "exact_cpf");
    if (docBlock) {
      setDuplicateMatches(freshMatches);
      toast.error(
        docBlock.reason === "exact_sus"
          ? `Já existe um cadastro com este Cartão SUS (${docBlock.patient.name}).`
          : `Já existe um cadastro com este CPF (${docBlock.patient.name}).`
      );
      return;
    }

    if (!editPatient && freshMatches.length > 0 && !allowNameDuplicate) {
      setDuplicateMatches(freshMatches);
      toast.warning("Possível cadastro duplicado encontrado. Verifique antes de continuar.");
      return;
    }

    const data = {
      name: form.name.trim().toUpperCase(),
      sus_card: form.sus_card.trim() || null,
      cpf: form.cpf.trim() || null,
      acs: form.acs.trim() || null,
      phone: form.phone.trim() || null,
      dob: form.dob || null,
      psf: form.psf || null,
      observations: form.observations.trim() || null,
      is_pregnant: editPatient?.is_pregnant ?? false,
      dum: editPatient?.dum ?? null,
      risk_classification: editPatient?.risk_classification ?? null,
      gestational_notes: editPatient?.gestational_notes ?? null,
    };
    if (editPatient) {
      const updated = await onUpdate({ id: editPatient.id, updates: data });
      if (selectedPatient?.id === editPatient.id && updated) {
        setSelectedPatient(updated);
      }
      setEditPatient(null);
    } else {
      const created = await onAdd(data);
      if (created) {
        setSelectedPatient(created);
      }
      setNewOpen(false);
    }
  };

  const handleQuickUpdate = async (id: string, updates: Partial<Patient>) => {
    const updated = await onUpdate({ id, updates });
    if (selectedPatient?.id === id && updated) {
      setSelectedPatient(updated);
    }
    return updated;
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (filtered.length === 0) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const currentIdx = selectedPatient
      ? filtered.findIndex((p) => p.id === selectedPatient.id)
      : -1;
    const nextIdx =
      e.key === "ArrowDown"
        ? Math.min(filtered.length - 1, currentIdx + 1)
        : Math.max(0, currentIdx - 1);
    const nextPatient = filtered[nextIdx];
    if (nextPatient) setSelectedPatient(nextPatient);
  };

  const filterOptions: { key: PatientsFilter; label: string; count?: number }[] = [
    { key: "all", label: "Todos os cadastros", count: stats.total },
    { key: "no_sus", label: "Sem Cartão SUS", count: stats.withoutSus },
    { key: "no_dob", label: "Sem nascimento", count: stats.withoutDob },
    { key: "no_psf", label: "Sem PSF / UBS", count: stats.withoutPsf },
    { key: "no_phone", label: "Sem telefone", count: stats.withoutPhone },
    { key: "no_cpf", label: "Sem CPF", count: stats.withoutCpf },
    { key: "incomplete", label: "Sem SUS, nasc. ou PSF", count: stats.incomplete },
  ];

  const renderFormDialog = () => (
    <DialogContent className="max-w-xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
      <DialogHeader className="px-6 py-4 bg-card border-b border-border shrink-0">
        <DialogTitle className="text-base font-semibold text-foreground">
          {editPatient ? "Editar paciente" : "Nova paciente"}
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground mt-0.5">
          {editPatient
            ? "As alterações atualizam o cadastro único em todos os módulos do sistema."
            : "Preencha os dados para criar o prontuário individual da paciente."}
        </DialogDescription>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto bg-sheet-desk p-5 space-y-4">
        {duplicateMatches.length > 0 && (
          <div
            className={cn(
              "rounded-lg border px-4 py-3 space-y-2.5",
              hasHardDocDuplicate
                ? "bg-destructive/10 border-destructive/30 text-destructive"
                : "bg-slot-pending-bg border-slot-pending-border text-slot-pending-accent"
            )}
          >
            <div className="flex items-start gap-2 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {hasHardDocDuplicate
                  ? "Documento já cadastrado no sistema (duplicidade bloqueada):"
                  : "Possível cadastro já existente:"}
              </span>
            </div>

            <div className="space-y-1.5">
              {duplicateMatches.slice(0, 3).map((m) => (
                <div
                  key={m.patient.id}
                  className="bg-sheet-paper border border-sheet-rule rounded-md px-3 py-2 flex items-center justify-between gap-2 text-foreground"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{m.patient.name}</p>
                    <p className="text-[11px] text-muted-foreground font-mono truncate">
                      {DUPLICATE_REASON_LABEL[m.reason]}
                      {m.patient.sus_card ? ` · SUS ${m.patient.sus_card}` : ""}
                      {m.patient.psf ? ` · ${m.patient.psf}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs shrink-0"
                    onClick={() => {
                      setSelectedPatient(m.patient);
                      setNewOpen(false);
                      setEditPatient(null);
                    }}
                  >
                    Abrir prontuário
                  </Button>
                </div>
              ))}
            </div>

            {!editPatient && hasSoftOrNameDuplicate && (
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant={allowNameDuplicate ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setAllowNameDuplicate((v) => !v)}
                >
                  {allowNameDuplicate
                    ? "Confirmado: é outra pessoa (homônimo)"
                    : "É outra pessoa, permitir cadastrar"}
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="bg-sheet-paper border border-sheet-rule rounded-lg divide-y divide-sheet-rule overflow-hidden">
          {/* Section 1: Identification */}
          <div className="p-4 sm:p-5 space-y-4">
            <h4 className="text-xs font-semibold text-foreground">Identificação</h4>
            <div className="space-y-1.5">
              <Label htmlFor="pt-name" className="text-xs font-medium text-muted-foreground">
                Nome completo <span className="text-destructive">*</span>
              </Label>
              <Input
                id="pt-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Nome completo da paciente"
                className="h-9 text-sm bg-card"
                autoFocus
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pt-sus" className="text-xs font-medium text-muted-foreground">
                  Cartão SUS
                </Label>
                <Input
                  id="pt-sus"
                  value={form.sus_card}
                  onChange={(e) => setForm((f) => ({ ...f, sus_card: e.target.value }))}
                  placeholder="Nº do cartão"
                  className="h-9 text-sm font-mono bg-card"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pt-cpf" className="text-xs font-medium text-muted-foreground">
                  CPF
                </Label>
                <Input
                  id="pt-cpf"
                  value={form.cpf}
                  onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))}
                  placeholder="000.000.000-00"
                  className="h-9 text-sm font-mono bg-card"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pt-dob" className="text-xs font-medium text-muted-foreground">
                  Data de nascimento
                </Label>
                <Input
                  id="pt-dob"
                  type="date"
                  value={form.dob}
                  onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))}
                  className="h-9 text-sm bg-card tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Contact & Health Unit */}
          <div className="p-4 sm:p-5 space-y-4">
            <h4 className="text-xs font-semibold text-foreground">Contato e vínculo</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pt-phone" className="text-xs font-medium text-muted-foreground">
                  Telefone / WhatsApp
                </Label>
                <Input
                  id="pt-phone"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="(88) 99999-9999"
                  className="h-9 text-sm font-mono bg-card"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground">
                  PSF / UBS
                </Label>
                <Select value={form.psf} onValueChange={(val) => setForm((f) => ({ ...f, psf: val }))}>
                  <SelectTrigger className="h-9 text-sm bg-card">
                    <SelectValue placeholder="Selecionar..." />
                  </SelectTrigger>
                  <SelectContent>
                    {healthUnits.map((u) => (
                      <SelectItem key={u.id} value={u.name}>{u.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pt-acs" className="text-xs font-medium text-muted-foreground">
                  ACS
                </Label>
                <Input
                  id="pt-acs"
                  value={form.acs}
                  onChange={(e) => setForm((f) => ({ ...f, acs: e.target.value }))}
                  placeholder="Nome do agente"
                  className="h-9 text-sm bg-card"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Observations */}
          <div className="p-4 sm:p-5 space-y-2">
            <Label htmlFor="pt-obs" className="text-xs font-semibold text-foreground">
              Observações clínicas ou administrativas
            </Label>
            <Textarea
              id="pt-obs"
              rows={3}
              value={form.observations}
              onChange={(e) => setForm((f) => ({ ...f, observations: e.target.value }))}
              placeholder="Informações relevantes sobre o acompanhamento da paciente..."
              className="text-sm bg-card resize-none"
            />
          </div>
        </div>
      </div>

      <div className="px-6 py-3.5 bg-card border-t border-border shrink-0 flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setNewOpen(false);
            setEditPatient(null);
          }}
        >
          Cancelar
        </Button>
        <Button
          size="sm"
          onClick={handleSave}
          disabled={
            !form.name.trim() ||
            hasHardDocDuplicate ||
            (!editPatient && hasSoftOrNameDuplicate && !allowNameDuplicate)
          }
        >
          {editPatient ? "Salvar alterações" : "Cadastrar paciente"}
        </Button>
      </div>
    </DialogContent>
  );

  return (
    <div className="flex flex-col lg:flex-row flex-1 h-full min-h-0 w-full max-w-full bg-card overflow-hidden">
      {/* LEFT PANE: Patient Directory */}
      <section className="w-full lg:w-[360px] xl:w-[390px] shrink-0 flex flex-col lg:border-r border-border min-w-0 min-h-0 h-full overflow-hidden bg-card">
        {/* Search + PSF filter + Completeness + Filter chips */}
        <div className="p-3.5 border-b border-border space-y-2.5 shrink-0 bg-card min-w-0 overflow-hidden">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
              <Input
                placeholder="Nome, SUS, CPF, telefone ou PSF..."
                aria-label="Buscar paciente"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 pr-9 h-10 text-sm bg-card"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-r-md"
                  aria-label="Limpar busca"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <Button onClick={openNew} size="sm" className="h-10 px-3.5 gap-1.5 shrink-0 font-medium">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Nova</span>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Select value={psfFilter} onValueChange={setPsfFilter}>
              <SelectTrigger aria-label="Filtrar por unidade PSF" className="h-9 text-xs bg-card min-w-0">
                <SelectValue placeholder="Todas as unidades" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as unidades</SelectItem>
                {healthUnits.map((u) => (
                  <SelectItem key={u.id} value={u.name}>{u.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={filter} onValueChange={(v) => setFilter(v as PatientsFilter)}>
              <SelectTrigger aria-label="Filtrar situação do cadastro" className="h-9 text-xs bg-card min-w-0">
                <SelectValue placeholder="Todos os cadastros" />
              </SelectTrigger>
              <SelectContent>
                {filterOptions.map((opt) => (
                  <SelectItem key={opt.key} value={opt.key}>
                    {opt.label}
                    {typeof opt.count === "number" ? ` (${opt.count.toLocaleString("pt-BR")})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {hasActiveFilters && !isLoading && (
            <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
              <span className="tabular-nums">
                {totalFiltered}{hasNextPage ? "+" : ""} {totalFiltered === 1 ? "paciente encontrada" : "pacientes encontradas"}
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="text-primary hover:underline font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </div>

        {/* Directory List */}
        <ScrollArea className="flex-1 min-h-0 w-full">
          {isLoading ? (
            <div className="p-3 space-y-2" aria-busy="true" aria-label="Carregando pacientes">
              {Array.from({ length: 9 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-md" />
              ))}
            </div>
          ) : isError ? (
            <div className="p-8 text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-destructive mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Não foi possível carregar os pacientes</p>
                <p className="text-xs text-muted-foreground">Verifique sua conexão e tente novamente.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetch()} className="gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-medium text-foreground">
                {hasActiveFilters ? "Nenhuma paciente encontrada" : "Nenhuma paciente cadastrada"}
              </p>
              <p className="text-xs text-muted-foreground">
                {hasActiveFilters
                  ? "Tente outro termo ou remova os filtros ativos."
                  : "Cadastre a primeira paciente para começar."}
              </p>
              {hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Limpar filtros
                </Button>
              ) : (
                <Button size="sm" onClick={openNew} className="gap-1.5">
                  <Plus className="w-4 h-4" />
                  Nova paciente
                </Button>
              )}
            </div>
          ) : (
            <div
              className="p-2 space-y-1 w-full min-w-0 overflow-hidden"
              role="listbox"
              aria-label="Lista de pacientes"
              onKeyDown={handleListKeyDown}
            >
              {filtered.map((p) => {
                const age = calcAge(p.dob);
                const isSelected = selectedPatient?.id === p.id;
                const hasPsf = Boolean(p.psf && p.psf.trim());
                const hasSus = Boolean(p.sus_card && p.sus_card.trim());
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectPatient(p)}
                    className={cn(
                      "w-full max-w-full min-w-0 overflow-hidden text-left px-3 py-2.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "bg-primary/10 ring-1 ring-inset ring-primary/25"
                        : "hover:bg-muted/70"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className={cn("flex-1 min-w-0 text-sm font-semibold truncate", isSelected ? "text-primary" : "text-foreground")}>
                        {p.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {p.is_pregnant && (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 h-4 font-medium text-slot-overdue-accent bg-slot-overdue-bg border-slot-overdue-border"
                          >
                            Gestante
                          </Badge>
                        )}
                        {p.risk_classification === "ALTO" && (
                          <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4 font-medium">
                            Alto risco
                          </Badge>
                        )}
                        {age !== null && (
                          <span className="text-xs tabular-nums text-muted-foreground">{age}a</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 mt-1.5 text-xs min-w-0">
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0 max-w-[140px] truncate",
                          hasPsf
                            ? "bg-muted text-foreground/85"
                            : "bg-muted/60 text-muted-foreground"
                        )}
                      >
                        {hasPsf ? p.psf : "Sem PSF"}
                      </span>
                      <span className="flex-1 min-w-0 font-mono text-xs text-muted-foreground truncate tabular-nums">
                        {hasSus ? `SUS ${p.sus_card}` : "Sem Cartão SUS"}
                      </span>
                    </div>
                  </button>
                );
              })}

              <div ref={sentinelRef} className="py-4 text-center text-xs text-muted-foreground">
                {isFetchingNextPage
                  ? "Carregando mais..."
                  : hasNextPage
                  ? "Role para carregar mais"
                  : "Fim da lista"}
              </div>
            </div>
          )}
        </ScrollArea>
      </section>

      {/* RIGHT PANE: A4 Clinical Record Sheet (Desktop) */}
      <section className="hidden lg:flex lg:flex-1 flex-col min-w-0 min-h-0 h-full overflow-hidden bg-sheet-desk">
        {selectedPatient ? (
          <PatientRecordSheet
            patient={selectedPatient}
            onEdit={openEdit}
            onMerge={setMergePrimaryPatient}
            onDelete={setDeleteCandidate}
            onQuickUpdate={handleQuickUpdate}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="bg-sheet-paper border border-sheet-rule rounded-lg p-6 max-w-sm w-full space-y-3 shadow-sm">
              <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center mx-auto text-primary">
                <FileText className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">Prontuário da paciente</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Selecione uma paciente na lista ao lado para abrir o prontuário A4 ou completar dados pendentes.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Mobile A4 Record Dialog */}
      <Dialog open={mobileDetailOpen && !!selectedPatient} onOpenChange={setMobileDetailOpen}>
        <DialogContent className="max-w-2xl h-[92dvh] p-0 overflow-hidden flex flex-col lg:hidden rounded-t-2xl sm:rounded-xl">
          {selectedPatient && (
            <PatientRecordSheet
              patient={selectedPatient}
              onEdit={openEdit}
              onMerge={setMergePrimaryPatient}
              onDelete={setDeleteCandidate}
              onQuickUpdate={handleQuickUpdate}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Create / Edit Dialog */}
      <Dialog
        open={newOpen || !!editPatient}
        onOpenChange={(open) => {
          if (!open) {
            setNewOpen(false);
            setEditPatient(null);
          }
        }}
      >
        {renderFormDialog()}
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteCandidate} onOpenChange={(o) => !o && setDeleteCandidate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir paciente?</AlertDialogTitle>
            <AlertDialogDescription>
              A paciente <strong>{deleteCandidate?.name}</strong> será removida permanentemente. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteCandidate) {
                  if (selectedPatient?.id === deleteCandidate.id) {
                    setSelectedPatient(null);
                    setMobileDetailOpen(false);
                  }
                  onDelete(deleteCandidate.id);
                }
                setDeleteCandidate(null);
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Merge Patients Dialog */}
      <MergePatientsDialog
        open={!!mergePrimaryPatient}
        onClose={() => setMergePrimaryPatient(null)}
        primaryPatient={mergePrimaryPatient}
        onMergeSuccess={() => {}}
        mergePatients={mergePatients}
      />
    </div>
  );
}
