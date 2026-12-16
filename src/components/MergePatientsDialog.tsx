import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  Search,
  AlertTriangle,
  ArrowLeftRight,
  Trash2,
  X,
  CheckCircle2,
} from "lucide-react";
import type { Patient } from "@/hooks/useScheduling";
import { usePatients } from "@/hooks/usePatients";
import { useDebounce } from "@/hooks/use-debounce";
import { formatDateBR } from "@/hooks/useScheduling";
import { supabase } from "@/integrations/supabase/client";

interface MergePatientsDialogProps {
  open: boolean;
  onClose: () => void;
  primaryPatient: Patient | null;
  onMergeSuccess: () => void;
  mergePatients: (args: { masterId: string; duplicateId: string }) => Promise<any>;
}

function computeMergedPreview(master: Patient, duplicates: Patient[]): Patient {
  return duplicates.reduce<Patient>(
    (acc, dup) => ({
      ...acc,
      sus_card: acc.sus_card ?? dup.sus_card,
      cpf: acc.cpf ?? dup.cpf,
      phone: acc.phone ?? dup.phone,
      dob: acc.dob ?? dup.dob,
      psf: acc.psf ?? dup.psf,
      acs: acc.acs ?? dup.acs,
      observations:
        acc.observations && dup.observations && acc.observations !== dup.observations
          ? `${acc.observations}\n[Unificado] ${dup.observations}`
          : acc.observations ?? dup.observations,
    }),
    { ...master }
  );
}

function PatientSummarySheet({
  patient,
  role,
  appointmentsCount,
  onSelect,
  onRemove,
  selected,
}: {
  patient: Patient;
  role: "master" | "duplicate" | "merged";
  appointmentsCount?: number | null;
  onSelect?: () => void;
  onRemove?: () => void;
  selected?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border bg-sheet-paper transition-colors overflow-hidden",
        role === "master"
          ? "border-primary/40 border-l-[3px] border-l-primary"
          : role === "merged"
          ? "border-slot-printed-border border-l-[3px] border-l-slot-printed-accent"
          : selected
          ? "border-primary/40"
          : "border-sheet-rule hover:border-primary/40"
      )}
    >
      <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-sheet-rule/80">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <p className="font-semibold text-sm text-foreground truncate">{patient.name}</p>
          {role === "master" && (
            <Badge className="bg-primary text-primary-foreground text-[10px] px-2 py-0 h-5 font-medium shrink-0">
              Principal
            </Badge>
          )}
          {role === "merged" && (
            <Badge
              variant="outline"
              className="bg-slot-printed-bg text-slot-printed-accent border-slot-printed-border text-[10px] px-2 py-0 h-5 font-medium shrink-0"
            >
              Resultado final
            </Badge>
          )}
          {selected && role === "duplicate" && (
            <Badge variant="outline" className="text-[10px] px-2 py-0 h-5 font-medium shrink-0">
              Será unificado
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onSelect && !selected && (
            <Button size="sm" variant="outline" className="h-7 text-xs px-2.5 font-medium" onClick={onSelect}>
              Selecionar
            </Button>
          )}
          {onRemove && (
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
              onClick={onRemove}
              title="Remover da seleção"
            >
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 divide-y sm:divide-y-0 divide-sheet-rule/60 text-xs">
        <div className="px-4 py-2.5 sm:border-r border-sheet-rule/60">
          <dt className="text-[11px] text-muted-foreground">Cartão SUS</dt>
          <dd className={cn("font-mono font-medium mt-0.5 truncate", patient.sus_card ? "text-foreground" : "text-muted-foreground")}>
            {patient.sus_card || "—"}
          </dd>
        </div>
        <div className="px-4 py-2.5 sm:border-r border-sheet-rule/60">
          <dt className="text-[11px] text-muted-foreground">Nascimento</dt>
          <dd className={cn("font-medium tabular-nums mt-0.5", patient.dob ? "text-foreground" : "text-muted-foreground")}>
            {patient.dob ? formatDateBR(patient.dob) : "—"}
          </dd>
        </div>
        <div className="px-4 py-2.5">
          <dt className="text-[11px] text-muted-foreground">PSF / UBS</dt>
          <dd className={cn("font-medium mt-0.5 truncate", patient.psf ? "text-foreground" : "text-muted-foreground")}>
            {patient.psf || "—"}
          </dd>
        </div>
        {(patient.cpf || patient.phone || appointmentsCount !== undefined) && (
          <>
            <div className="px-4 py-2.5 border-t border-sheet-rule/60 sm:border-r">
              <dt className="text-[11px] text-muted-foreground">CPF</dt>
              <dd className={cn("font-mono font-medium mt-0.5 truncate", patient.cpf ? "text-foreground" : "text-muted-foreground")}>
                {patient.cpf || "—"}
              </dd>
            </div>
            <div className="px-4 py-2.5 border-t border-sheet-rule/60 sm:border-r">
              <dt className="text-[11px] text-muted-foreground">Telefone</dt>
              <dd className={cn("font-mono font-medium mt-0.5 truncate", patient.phone ? "text-foreground" : "text-muted-foreground")}>
                {patient.phone || "—"}
              </dd>
            </div>
            <div className="px-4 py-2.5 border-t border-sheet-rule/60">
              <dt className="text-[11px] text-muted-foreground">Consultas</dt>
              <dd className="font-medium tabular-nums mt-0.5 text-foreground">
                {appointmentsCount === undefined
                  ? "—"
                  : appointmentsCount === null
                  ? "Verificando..."
                  : `${appointmentsCount} ${appointmentsCount === 1 ? "consulta" : "consultas"}`}
              </dd>
            </div>
          </>
        )}
      </dl>
    </div>
  );
}

export default function MergePatientsDialog({
  open,
  onClose,
  primaryPatient,
  onMergeSuccess,
  mergePatients,
}: MergePatientsDialogProps) {
  const [phase, setPhase] = useState<"select" | "confirm">("select");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const { patients: searchResults, isLoading: isSearching } = usePatients(debouncedSearch, "all");

  const [selectedDuplicates, setSelectedDuplicates] = useState<Patient[]>([]);
  const [duplicateApptsCounts, setDuplicateApptsCounts] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const filteredResults = searchResults.filter(
    (p) => p.id !== primaryPatient?.id && !selectedDuplicates.some((d) => d.id === p.id)
  );

  useEffect(() => {
    for (const dup of selectedDuplicates) {
      if (duplicateApptsCounts[dup.id] !== undefined) continue;
      supabase
        .from("appointments")
        .select("*", { count: "exact", head: true })
        .eq("patient_id", dup.id)
        .then(({ count, error }) => {
          if (!error) {
            setDuplicateApptsCounts((prev) => ({ ...prev, [dup.id]: count || 0 }));
          }
        });
    }
  }, [selectedDuplicates]);

  useEffect(() => {
    if (open) {
      setPhase("select");
      setSearch("");
      setSelectedDuplicates([]);
      setDuplicateApptsCounts({});
      setConfirmed(false);
    }
  }, [open, primaryPatient]);

  const handleSelect = (p: Patient) => {
    setSelectedDuplicates((prev) => [...prev, p]);
    setConfirmed(false);
    setSearch("");
  };

  const handleRemove = (id: string) => {
    setSelectedDuplicates((prev) => prev.filter((d) => d.id !== id));
    setDuplicateApptsCounts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setConfirmed(false);
  };

  const handleBack = () => {
    setConfirmed(false);
    setPhase("select");
  };

  const handleGoToConfirm = () => {
    if (selectedDuplicates.length === 0) return;
    setPhase("confirm");
  };

  const handleConfirm = async () => {
    if (!primaryPatient || selectedDuplicates.length === 0) return;
    setLoading(true);
    try {
      for (const dup of selectedDuplicates) {
        await mergePatients({ masterId: primaryPatient.id, duplicateId: dup.id });
      }
      onMergeSuccess();
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const mergedPreview =
    primaryPatient && selectedDuplicates.length > 0
      ? computeMergedPreview(primaryPatient, selectedDuplicates)
      : null;

  const totalTransferAppts = Object.values(duplicateApptsCounts).reduce<number>(
    (sum, c) => sum + (c ?? 0),
    0
  );
  const allCountsReady = selectedDuplicates.every((d) => duplicateApptsCounts[d.id] !== undefined);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !loading && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="px-6 py-4 bg-card border-b border-border shrink-0">
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ArrowLeftRight className="w-4 h-4 text-primary" />
              Unificar prontuários
            </DialogTitle>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Etapa {phase === "select" ? "1 de 2" : "2 de 2"}
            </span>
          </div>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            {phase === "select"
              ? "Os dados do cadastro principal prevalecem e campos vazios são preenchidos pelos cadastros duplicados."
              : "Confira como ficará o prontuário final antes de concluir a unificação."}
          </DialogDescription>
        </DialogHeader>

        {/* Body on calm desk surface */}
        {phase === "select" && (
          <div className="flex-1 overflow-y-auto bg-sheet-desk p-5 space-y-5">
            {/* Primary patient */}
            {primaryPatient && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Prontuário principal (será mantido)</p>
                <PatientSummarySheet patient={primaryPatient} role="master" />
              </div>
            )}

            {/* Selected duplicates */}
            {selectedDuplicates.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  Duplicados selecionados ({selectedDuplicates.length})
                </p>
                <div className="space-y-2">
                  {selectedDuplicates.map((dup) => (
                    <PatientSummarySheet
                      key={dup.id}
                      patient={dup}
                      role="duplicate"
                      selected
                      appointmentsCount={duplicateApptsCounts[dup.id] ?? null}
                      onRemove={() => handleRemove(dup.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Search duplicates */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-foreground">
                {selectedDuplicates.length === 0 ? "Buscar cadastro duplicado" : "Adicionar outro duplicado"}
              </p>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  autoFocus
                  placeholder="Digite nome, Cartão SUS, CPF ou telefone..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 pr-8 h-9 text-sm bg-sheet-paper"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label="Limpar busca"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!search.trim() ? (
                <div className="rounded-lg border border-sheet-rule bg-sheet-paper py-8 text-center text-xs text-muted-foreground">
                  Digite o nome ou Cartão SUS para localizar um cadastro duplicado.
                </div>
              ) : isSearching ? (
                <div className="space-y-2" aria-busy="true">
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              ) : filteredResults.length === 0 ? (
                <div className="rounded-lg border border-sheet-rule bg-sheet-paper py-8 text-center text-xs text-muted-foreground">
                  Nenhum outro cadastro encontrado para "{search}".
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredResults.map((p) => (
                    <PatientSummarySheet
                      key={p.id}
                      patient={p}
                      role="duplicate"
                      onSelect={() => handleSelect(p)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {phase === "confirm" && primaryPatient && selectedDuplicates.length > 0 && mergedPreview && (
          <div className="flex-1 overflow-y-auto bg-sheet-desk p-5 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                Prontuário unificado ({selectedDuplicates.length + 1} cadastros)
              </p>
              <PatientSummarySheet patient={mergedPreview} role="merged" />
            </div>

            <div className="rounded-lg border border-sheet-rule bg-sheet-paper divide-y divide-sheet-rule overflow-hidden">
              <div className="px-4 py-2.5 bg-muted/40 text-xs font-semibold text-foreground">
                Cadastros que serão removidos após transferir o histórico
              </div>
              {selectedDuplicates.map((dup) => (
                <div key={dup.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Trash2 className="w-3.5 h-3.5 text-destructive shrink-0" />
                    <span className="font-medium text-foreground truncate">{dup.name}</span>
                  </div>
                  <span className="text-muted-foreground tabular-nums shrink-0">
                    {(duplicateApptsCounts[dup.id] ?? 0) > 0
                      ? `${duplicateApptsCounts[dup.id]} consulta(s) transferida(s)`
                      : "Sem consultas"}
                  </span>
                </div>
              ))}
              {totalTransferAppts > 0 && (
                <div className="px-4 py-2.5 bg-slot-printed-bg text-slot-printed-accent text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Total de <strong>{totalTransferAppts}</strong> {totalTransferAppts === 1 ? "consulta será transferida" : "consultas serão transferidas"} para o prontuário principal.
                  </span>
                </div>
              )}
            </div>

            {/* Irreversible warning + Radix Checkbox */}
            <div className="rounded-lg border border-slot-pending-border bg-slot-pending-bg px-4 py-3 space-y-2.5">
              <div className="flex items-center gap-1.5 text-slot-pending-accent text-xs font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Esta ação não pode ser desfeita
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <Checkbox
                  checked={confirmed}
                  onCheckedChange={(v) => setConfirmed(v === true)}
                  disabled={loading}
                  className="mt-0.5 bg-card"
                />
                <span className="text-xs text-foreground/85 leading-snug">
                  Confirmo que desejo unificar {selectedDuplicates.length + 1} cadastros e estou ciente de que os duplicados serão excluídos permanentemente.
                </span>
              </label>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3.5 bg-card border-t border-border shrink-0 flex items-center justify-between gap-3">
          {phase === "select" ? (
            <>
              <Button variant="outline" size="sm" onClick={onClose} disabled={loading}>
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={handleGoToConfirm}
                disabled={selectedDuplicates.length === 0 || !allCountsReady}
                className="gap-1.5"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Revisar unificação{selectedDuplicates.length > 0 ? ` (${selectedDuplicates.length})` : ""}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={handleBack} disabled={loading}>
                Voltar
              </Button>
              <Button
                size="sm"
                onClick={handleConfirm}
                disabled={loading || !confirmed || !allCountsReady}
                className="gap-1.5"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                {loading
                  ? "Unificando..."
                  : `Confirmar unificação (${selectedDuplicates.length})`}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
