import { useState, useMemo, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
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
  Search,
  Plus,
  Edit2,
  Trash2,
  MapPin,
  Users,
  Building,
  ChevronRight,
  X,
  AlertCircle,
  RefreshCw,
  ArrowUpDown,
} from "lucide-react";
import {
  useHealthUnits,
  useHealthUnitsPatientCounts,
  useHealthUnitsMutations,
  type HealthUnit,
} from "@/hooks/useHealthUnits";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Patient } from "@/hooks/useScheduling";
import { formatDateBR } from "@/hooks/useScheduling";
import { normalizePatientName } from "@/lib/patientRegistry";
import { toast } from "sonner";

type UnitSortMode = "name_asc" | "patients_desc" | "patients_asc";

export default function HealthUnitsManager() {
  const {
    data: units = [],
    isLoading: isLoadingUnits,
    isError: isUnitsError,
    refetch: refetchUnits,
  } = useHealthUnits();
  const { data: counts = {}, isLoading: isLoadingCounts } = useHealthUnitsPatientCounts();
  const {
    addHealthUnit,
    updateHealthUnit,
    deleteHealthUnit,
    isAdding,
    isUpdating,
  } = useHealthUnitsMutations();

  // Separate cache key from usePatients' ["patients-stats"] to avoid shape mismatch
  const { data: totalPatients = 0 } = useQuery({
    queryKey: ["patients-total-count"],
    queryFn: async () => {
      const { count } = await supabase
        .from("patients")
        .select("*", { count: "exact", head: true });
      return count || 0;
    },
    staleTime: 1000 * 60 * 30,
  });

  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<UnitSortMode>("name_asc");
  const [selectedUnit, setSelectedUnit] = useState<HealthUnit | null>(null);
  const [unitPatientsSearch, setUnitPatientsSearch] = useState("");

  const [editingUnit, setEditingUnit] = useState<HealthUnit | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<HealthUnit | null>(null);

  const [form, setForm] = useState({
    name: "",
    address: "",
  });

  const isLoading = isLoadingUnits || isLoadingCounts;

  const filteredUnits = useMemo(() => {
    const q = normalizePatientName(search);
    const list = !q
      ? [...units]
      : units.filter((u) => {
          const nameMatch = normalizePatientName(u.name).includes(q);
          const addrMatch = normalizePatientName(u.address).includes(q);
          return nameMatch || addrMatch;
        });

    if (sortMode === "patients_desc") {
      list.sort(
        (a, b) => (counts[b.name] || 0) - (counts[a.name] || 0) || a.name.localeCompare(b.name)
      );
    } else if (sortMode === "patients_asc") {
      list.sort(
        (a, b) => (counts[a.name] || 0) - (counts[b.name] || 0) || a.name.localeCompare(b.name)
      );
    } else {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }

    return list;
  }, [units, search, sortMode, counts]);

  const stats = useMemo(() => {
    let topUnit = "—";
    let maxPatients = 0;
    let totalLinked = 0;

    for (const u of units) {
      const c = counts[u.name] || 0;
      totalLinked += c;
      if (c > maxPatients) {
        maxPatients = c;
        topUnit = `${u.name} (${c})`;
      }
    }

    return {
      totalUnits: units.length,
      totalLinked,
      topUnit,
      maxPatients: maxPatients || 1,
    };
  }, [units, counts]);

  useEffect(() => {
    setUnitPatientsSearch("");
  }, [selectedUnit?.id]);

  // Keep selectedUnit synced if edited
  useEffect(() => {
    if (!selectedUnit) return;
    const updated = units.find((u) => u.id === selectedUnit.id);
    if (updated) setSelectedUnit(updated);
  }, [units, selectedUnit?.id]);

  const {
    data: unitPatients = [],
    isLoading: isLoadingUnitPatients,
    isError: isUnitPatientsError,
    refetch: refetchUnitPatients,
  } = useQuery<Patient[]>({
    queryKey: ["unit-patients", selectedUnit?.name],
    queryFn: async () => {
      if (!selectedUnit) return [];
      const { data, error } = await supabase
        .from("patients")
        .select("*")
        .eq("psf", selectedUnit.name)
        .order("name");
      if (error) throw error;
      return data as Patient[];
    },
    enabled: !!selectedUnit,
  });

  const filteredUnitPatients = useMemo(() => {
    const q = normalizePatientName(unitPatientsSearch);
    if (!q) return unitPatients;
    return unitPatients.filter(
      (p) =>
        normalizePatientName(p.name).includes(q) ||
        (p.sus_card && p.sus_card.includes(unitPatientsSearch.trim())) ||
        (p.cpf && p.cpf.includes(unitPatientsSearch.trim()))
    );
  }, [unitPatients, unitPatientsSearch]);

  const duplicateUnit = useMemo(() => {
    const norm = normalizePatientName(form.name);
    if (!norm) return null;
    return (
      units.find(
        (u) => u.id !== editingUnit?.id && normalizePatientName(u.name) === norm
      ) ?? null
    );
  }, [form.name, units, editingUnit?.id]);

  const openNew = () => {
    setForm({ name: "", address: "" });
    setNewOpen(true);
  };

  const openEdit = (u: HealthUnit, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setForm({
      name: u.name,
      address: u.address || "",
    });
    setEditingUnit(u);
  };

  const handleSave = async () => {
    const cleanName = form.name.trim().toUpperCase();
    if (!cleanName) return;

    if (duplicateUnit) {
      toast.error(`Já existe uma unidade cadastrada com o nome "${duplicateUnit.name}".`);
      return;
    }

    const data = {
      name: cleanName,
      address: form.address.trim() || null,
    };

    if (editingUnit) {
      const updated = await updateHealthUnit({
        id: editingUnit.id,
        previousName: editingUnit.name,
        ...data,
      });
      if (updated && selectedUnit?.id === editingUnit.id) {
        setSelectedUnit(updated as HealthUnit);
      }
      setEditingUnit(null);
    } else {
      await addHealthUnit(data);
      setNewOpen(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteCandidate) return;
    const id = deleteCandidate.id;
    await deleteHealthUnit(id);
    if (selectedUnit?.id === id) {
      setSelectedUnit(null);
    }
    setDeleteCandidate(null);
  };

  const candidatePatientCount = useMemo(() => {
    if (!deleteCandidate) return 0;
    return counts[deleteCandidate.name] || 0;
  }, [deleteCandidate, counts]);

  const renderFormDialog = () => (
    <DialogContent className="max-w-md max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
      <DialogHeader className="px-6 py-4 bg-card border-b border-border shrink-0">
        <DialogTitle className="text-base font-semibold text-foreground">
          {editingUnit ? "Editar unidade de saúde" : "Nova unidade de saúde"}
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground mt-0.5">
          {editingUnit
            ? "Ao renomear a unidade, todas as pacientes vinculadas são atualizadas automaticamente."
            : "Cadastre uma nova UBS ou PSF para vincular pacientes."}
        </DialogDescription>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto bg-sheet-desk p-5 space-y-3">
        {duplicateUnit && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive font-medium">
            Já existe uma unidade chamada <strong>{duplicateUnit.name}</strong>.
          </div>
        )}

        <div className="bg-sheet-paper border border-sheet-rule rounded-lg p-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="hu-name" className="text-xs font-medium text-muted-foreground">
              Nome da unidade (PSF / UBS) <span className="text-destructive">*</span>
            </Label>
            <Input
              id="hu-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Ex: PSF COQUEIROS"
              className="h-9 text-sm bg-card"
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hu-addr" className="text-xs font-medium text-muted-foreground">
              Endereço (opcional)
            </Label>
            <Input
              id="hu-addr"
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder="Ex: Rua Central, nº 123, Centro"
              className="h-9 text-sm bg-card"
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
            setEditingUnit(null);
          }}
        >
          Cancelar
        </Button>
        <Button
          size="sm"
          onClick={handleSave}
          disabled={!form.name.trim() || !!duplicateUnit || isAdding || isUpdating}
        >
          {editingUnit ? "Salvar alterações" : "Adicionar unidade"}
        </Button>
      </div>
    </DialogContent>
  );

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 w-full max-w-full bg-card overflow-hidden">
      {/* Top Header + Compact Summary Strip + Search & Sort */}
      <div className="p-4 sm:p-5 border-b border-border space-y-3.5 shrink-0 bg-card min-w-0">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Building className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              Unidades de Saúde
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              PSFs e UBSs cadastradas, endereços e vínculo de pacientes.
            </p>
          </div>
          <Button
            onClick={openNew}
            size="sm"
            className="w-full sm:w-auto h-9 px-3.5 gap-1.5 font-medium justify-center shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Nova unidade
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 border border-border rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-border bg-background overflow-hidden">
          <div className="px-4 py-2.5 flex items-center justify-between sm:block">
            <p className="text-xs text-muted-foreground">Unidades cadastradas</p>
            <p className="text-base sm:text-lg font-semibold tabular-nums text-foreground sm:mt-0.5">
              {stats.totalUnits}
            </p>
          </div>
          <div className="px-4 py-2.5 flex items-center justify-between sm:block">
            <p className="text-xs text-muted-foreground">Pacientes com PSF</p>
            <p className="text-base sm:text-lg font-semibold tabular-nums text-foreground sm:mt-0.5">
              {stats.totalLinked.toLocaleString("pt-BR")}
              <span className="text-xs font-normal text-muted-foreground ml-1.5">
                de {totalPatients.toLocaleString("pt-BR")}
              </span>
            </p>
          </div>
          <div className="px-4 py-2.5 flex items-center justify-between sm:block min-w-0">
            <p className="text-xs text-muted-foreground shrink-0">Maior cobertura</p>
            <p className="text-sm font-semibold text-foreground sm:mt-1 truncate ml-2 sm:ml-0">
              {stats.topUnit}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"
              aria-hidden="true"
            />
            <Input
              placeholder="Buscar unidade por nome ou endereço..."
              aria-label="Buscar unidade por nome ou endereço"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-9 h-9 text-sm bg-card"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-0 top-0 h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-r-md"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <Select
            value={sortMode}
            onValueChange={(v) => setSortMode(v as UnitSortMode)}
          >
            <SelectTrigger
              aria-label="Ordenar unidades"
              className="h-9 text-xs bg-card sm:w-[190px] shrink-0"
            >
              <div className="flex items-center gap-1.5 truncate">
                <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name_asc">Ordem alfabética (A–Z)</SelectItem>
              <SelectItem value="patients_desc">Mais pacientes</SelectItem>
              <SelectItem value="patients_asc">Menos pacientes</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Unified List View on Desk Backdrop */}
      <ScrollArea className="flex-1 min-h-0 w-full bg-sheet-desk">
        <div className="p-3 sm:p-5 pb-10">
          {isLoading ? (
            <div
              className="bg-sheet-paper border border-sheet-rule rounded-lg divide-y divide-sheet-rule overflow-hidden"
              aria-busy="true"
              aria-label="Carregando unidades"
            >
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="px-4 py-3.5 flex items-center justify-between gap-4">
                  <Skeleton className="h-5 w-44" />
                  <Skeleton className="h-4 w-52 hidden md:block" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
          ) : isUnitsError ? (
            <div className="bg-sheet-paper border border-sheet-rule rounded-lg py-12 text-center space-y-3">
              <AlertCircle className="w-6 h-6 text-destructive mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">
                Não foi possível carregar as unidades
              </p>
              <Button variant="outline" size="sm" onClick={() => refetchUnits()} className="gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : filteredUnits.length === 0 ? (
            <div className="bg-sheet-paper border border-sheet-rule rounded-lg py-12 text-center space-y-3">
              <p className="text-sm font-medium text-foreground">Nenhuma unidade encontrada</p>
              <p className="text-xs text-muted-foreground">
                {search ? "Tente outro termo de busca." : "Adicione a primeira unidade de saúde."}
              </p>
              {search ? (
                <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                  Limpar busca
                </Button>
              ) : (
                <Button size="sm" onClick={openNew} className="gap-1.5">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Nova unidade
                </Button>
              )}
            </div>
          ) : (
            <div className="bg-sheet-paper border border-sheet-rule rounded-lg overflow-hidden shadow-sm">
              {/* Desktop List Header */}
              <div className="hidden md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_190px_104px] gap-4 px-4 py-2.5 bg-muted/40 border-b border-sheet-rule text-[11px] font-medium text-muted-foreground">
                <span>Unidade (PSF / UBS)</span>
                <span>Endereço</span>
                <span>Pacientes vinculados</span>
                <span className="text-right">Ações</span>
              </div>

              <ul className="divide-y divide-sheet-rule" aria-label="Lista de unidades de saúde">
                {filteredUnits.map((u, idx) => {
                  const patientCount = counts[u.name] || 0;
                  const barPct = Math.round((patientCount / stats.maxPatients) * 100);
                  const rowNum = String(idx + 1).padStart(2, "0");

                  return (
                    <li
                      key={u.id}
                      className="flex items-center justify-between gap-2 px-3 sm:px-4 py-3 hover:bg-muted/40 transition-colors group"
                    >
                      {/* Primary Clickable Row Area (View linked patients) */}
                      <button
                        type="button"
                        onClick={() => setSelectedUnit(u)}
                        className="flex-1 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_190px] md:items-center md:gap-4"
                      >
                        {/* Unit Name + Index */}
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-xs tabular-nums text-muted-foreground/75 w-5 shrink-0">
                              {rowNum}
                            </span>
                            <span className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                              {u.name}
                            </span>
                          </div>
                          {/* Mobile patient count badge */}
                          <span className="md:hidden font-mono text-xs font-semibold tabular-nums text-foreground bg-muted px-2 py-0.5 rounded shrink-0">
                            {patientCount.toLocaleString("pt-BR")}
                          </span>
                        </div>

                        {/* Address */}
                        <div className="flex items-center gap-1.5 min-w-0 mt-1 md:mt-0 pl-7 md:pl-0">
                          <MapPin
                            className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0"
                            aria-hidden="true"
                          />
                          <span
                            className="text-xs text-muted-foreground truncate"
                            title={u.address || ""}
                          >
                            {u.address || "Endereço não cadastrado"}
                          </span>
                        </div>

                        {/* Desktop Patient Coverage Bar + Count */}
                        <div className="hidden md:flex items-center gap-2.5 min-w-0">
                          <Progress value={barPct} className="h-1.5 flex-1" />
                          <span className="font-mono text-xs font-semibold tabular-nums text-foreground w-10 text-right shrink-0">
                            {patientCount.toLocaleString("pt-BR")}
                          </span>
                        </div>
                      </button>

                      {/* Row Actions (Sibling buttons: valid HTML + clean keyboard tab order) */}
                      <div className="flex items-center gap-1 shrink-0 md:w-[96px] md:justify-end">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-primary"
                          onClick={(e) => openEdit(u, e)}
                          title={`Editar ${u.name}`}
                          aria-label={`Editar ${u.name}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleteCandidate(u)}
                          title={`Excluir ${u.name}`}
                          aria-label={`Excluir ${u.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="hidden sm:inline-flex h-8 w-8 text-muted-foreground/60 group-hover:text-primary"
                          onClick={() => setSelectedUnit(u)}
                          title={`Ver pacientes de ${u.name}`}
                          aria-label={`Ver pacientes de ${u.name}`}
                        >
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Dialog: Linked Patients of Selected Unit */}
      <Dialog
        open={!!selectedUnit}
        onOpenChange={(o) => {
          if (!o) {
            setSelectedUnit(null);
            setUnitPatientsSearch("");
          }
        }}
      >
        <DialogContent className="max-w-xl h-[82vh] p-0 gap-0 flex flex-col overflow-hidden">
          <DialogHeader className="px-6 py-4 bg-card border-b border-border shrink-0">
            <div className="flex items-start justify-between gap-3 pr-6">
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold text-foreground truncate">
                  {selectedUnit?.name}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {selectedUnit?.address || "Endereço não cadastrado"}
                  </span>
                </DialogDescription>
              </div>
              {selectedUnit && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 px-2.5 text-xs gap-1 shrink-0"
                  onClick={() => openEdit(selectedUnit)}
                >
                  <Edit2 className="w-3 h-3" aria-hidden="true" />
                  Editar
                </Button>
              )}
            </div>

            {!isLoadingUnitPatients && (
              <div className="pt-3 flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    placeholder="Buscar paciente nesta unidade..."
                    aria-label="Buscar paciente nesta unidade"
                    value={unitPatientsSearch}
                    onChange={(e) => setUnitPatientsSearch(e.target.value)}
                    className="pl-8 pr-8 h-9 text-xs bg-card"
                  />
                  {unitPatientsSearch && (
                    <button
                      type="button"
                      onClick={() => setUnitPatientsSearch("")}
                      className="absolute right-0 top-0 h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label="Limpar busca"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <Badge variant="outline" className="text-xs font-medium tabular-nums shrink-0 gap-1">
                  <Users className="w-3 h-3" aria-hidden="true" />
                  {filteredUnitPatients.length}
                </Badge>
              </div>
            )}
          </DialogHeader>

          <ScrollArea className="flex-1 min-h-0 bg-sheet-desk p-4">
            {isLoadingUnitPatients ? (
              <div className="space-y-2" aria-busy="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-md" />
                ))}
              </div>
            ) : isUnitPatientsError ? (
              <div className="py-10 text-center space-y-2.5">
                <AlertCircle className="w-5 h-5 text-destructive mx-auto" aria-hidden="true" />
                <p className="text-xs text-muted-foreground">
                  Não foi possível carregar as pacientes.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refetchUnitPatients()}
                  className="gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Tentar novamente
                </Button>
              </div>
            ) : filteredUnitPatients.length === 0 ? (
              <div className="bg-sheet-paper border border-sheet-rule rounded-lg py-10 px-4 text-center">
                <p className="text-sm font-medium text-foreground">
                  Nenhuma paciente encontrada
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {unitPatientsSearch
                    ? "Tente outro termo de busca."
                    : "Pacientes vinculadas a esta unidade aparecerão aqui."}
                </p>
              </div>
            ) : (
              <div className="bg-sheet-paper border border-sheet-rule rounded-lg divide-y divide-sheet-rule overflow-hidden">
                {filteredUnitPatients.map((p, idx) => (
                  <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {idx + 1}.
                        </span>
                        <span className="text-sm font-medium text-foreground truncate">
                          {p.name}
                        </span>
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
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                        <span className="font-mono">
                          {p.sus_card ? `SUS ${p.sus_card}` : "Sem SUS"}
                        </span>
                        {p.dob && (
                          <span className="tabular-nums">Nasc. {formatDateBR(p.dob)}</span>
                        )}
                        {p.phone && <span className="font-mono">{p.phone}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Unit Dialog */}
      <Dialog
        open={newOpen || !!editingUnit}
        onOpenChange={(open) => {
          if (!open) {
            setNewOpen(false);
            setEditingUnit(null);
          }
        }}
      >
        {renderFormDialog()}
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteCandidate} onOpenChange={(o) => !o && setDeleteCandidate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir unidade de saúde?</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <p>
                A unidade <strong>{deleteCandidate?.name}</strong> será removida permanentemente.
              </p>
              {candidatePatientCount > 0 && (
                <div className="bg-slot-pending-bg border border-slot-pending-border text-slot-pending-accent text-xs rounded-lg p-3 font-medium">
                  Atenção: há {candidatePatientCount} paciente(s) vinculada(s) a esta unidade. Elas não serão excluídas, mas ficarão sem PSF vinculado.
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteConfirm}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
