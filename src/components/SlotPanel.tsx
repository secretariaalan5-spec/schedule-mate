import { useState, useMemo, useEffect, memo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Trash2, UserPlus, Printer, Clock, Edit2, AlertCircle, RefreshCw } from "lucide-react";
import type { Appointment, Patient } from "@/hooks/useScheduling";
import { useIsMobile } from "@/hooks/use-mobile";
import { printAppointments } from "./PrintSlip";
import { cn } from "@/lib/utils";

interface Props {
  title: string;
  slots: number[];
  appointments: Appointment[];
  date: string;
  variant: string;
  defaultTime: string;
  vacancies: number;
  onAdd: (slot: number, date: string, patientId: string, reason: string, type: string, scheduleTime?: string) => Promise<boolean>;
  onRemove: (id: string) => void;
  onPatientsChanged: () => void;
  onRefresh?: () => void;
  onUpdateTime?: (id: string, time: string) => void;
  onUpdateAppointment?: (id: string, updates: { reason?: string; type?: string; schedule_time?: string; patient_id?: string }) => void;
  preselectedPatient?: Patient | null;
  onClearPreselectedPatient?: () => void;
  // Dialog is now managed externally (Dashboard) so it survives tab changes
  onOpenNewDialog: (slot: number, variant: string) => void;
  onOpenEditDialog: (appt: Appointment, variant: string) => void;
  isLoading?: boolean;
  isError?: boolean;
  isFiltered?: boolean;
  onClearFilters?: () => void;
}

function SlotPanel({ title, slots, appointments, date, variant, defaultTime, vacancies, onAdd, onRemove, onPatientsChanged, onRefresh, onUpdateTime, onUpdateAppointment, preselectedPatient, onClearPreselectedPatient, onOpenNewDialog, onOpenEditDialog, isLoading = false, isError = false, isFiltered = false, onClearFilters }: Props) {
  const isMobile = useIsMobile();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingTimeId, setEditingTimeId] = useState<string | null>(null);
  const [editTimeValue, setEditTimeValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Appointment | null>(null);

  // Clear selection when changing date
  useEffect(() => {
    setSelectedIds(new Set());
    setEditingTimeId(null);
  }, [date]);

  const bySlot = useMemo(() => {
    const m = new Map<number, Appointment>();
    appointments.forEach(a => m.set(a.slot, a));
    return m;
  }, [appointments]);
  const getAppointment = (slot: number) => bySlot.get(slot);

  const occupied = slots.filter(s => getAppointment(s)).length;
  const printedCount = slots.filter(s => getAppointment(s)?.printed).length;
  const pendingCount = occupied - printedCount;
  const freeCount = vacancies - occupied;

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size > 0) {
      setSelectedIds(new Set());
      return;
    }
    const allIds = slots.map(s => getAppointment(s)?.id).filter(Boolean) as string[];
    setSelectedIds(new Set(allIds));
  };

  const selectPending = () => {
    const pendingIds = slots
      .map(s => getAppointment(s))
      .filter((a): a is Appointment => !!a && !a.printed)
      .map(a => a.id);
    setSelectedIds(new Set(pendingIds));
  };

  const visibleSlots = useMemo(() => {
    if (!isFiltered) return slots;
    return slots.filter(s => bySlot.has(s));
  }, [isFiltered, slots, bySlot]);

  const handlePrint = () => {
    const toPrint = appointments.filter(a => selectedIds.has(a.id));
    printAppointments(toPrint, () => {
      setSelectedIds(new Set());
      onRefresh?.();
    });
  };

  const startEditTime = (appt: Appointment) => {
    setEditingTimeId(appt.id);
    setEditTimeValue(appt.schedule_time || defaultTime);
  };

  const saveTime = () => {
    if (editingTimeId && editTimeValue && onUpdateTime) {
      onUpdateTime(editingTimeId, editTimeValue);
    }
    setEditingTimeId(null);
  };

  const handleTimeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      saveTime();
    } else if (e.key === "Escape") {
      setEditingTimeId(null);
    }
  };

  const handlePatientClick = (e: React.MouseEvent, appt: Appointment) => {
    const selection = window.getSelection()?.toString();
    if (selection && selection.trim().length > 0) return;
    onOpenEditDialog(appt, variant);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-transparent">
      {/* Shift Header — Compact iOS section header on mobile, structured card on desktop */}
      {isMobile ? (
        <div className="px-1 pb-2 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground truncate">
                {title}
              </h3>
              <div className="text-xs text-muted-foreground mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                {isFiltered ? (
                  <span>{occupied} {occupied === 1 ? "encontrada" : "encontradas"}</span>
                ) : (
                  <span className="font-medium text-foreground/80">
                    {freeCount} {freeCount === 1 ? "livre" : "livres"}
                  </span>
                )}
                {occupied > 0 && (
                  <>
                    <span className="text-slot-printed-accent font-medium">{printedCount} imp.</span>
                    <span className="text-slot-pending-accent font-medium">{pendingCount} pend.</span>
                  </>
                )}
              </div>
            </div>

            {occupied > 0 && !isLoading && (
              <div className="flex items-center gap-1.5 shrink-0">
                {pendingCount > 0 && selectedIds.size === 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 rounded-full text-xs font-medium text-slot-pending-accent border-slot-pending-border bg-card"
                    onClick={selectPending}
                  >
                    Pend. ({pendingCount})
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 rounded-full text-xs font-medium bg-card"
                  onClick={toggleSelectAll}
                >
                  {selectedIds.size > 0 ? "Cancelar" : "Selecionar"}
                </Button>
                {selectedIds.size > 0 && (
                  <Button
                    size="sm"
                    className="h-8 px-3 rounded-full text-xs font-medium gap-1"
                    onClick={handlePrint}
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    {selectedIds.size}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <Card className="px-4 py-3 border-border shadow-none flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0 mb-2.5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground truncate">{title}</h3>
            <div className="text-xs text-muted-foreground mt-0.5 tabular-nums flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {isFiltered ? (
                <span>{occupied} {occupied === 1 ? "consulta encontrada" : "consultas encontradas"}</span>
              ) : (
                <>
                  <span className="font-medium text-foreground/80">{occupied}/{vacancies} ocupadas</span>
                  <span>{freeCount} {freeCount === 1 ? "vaga livre" : "vagas livres"}</span>
                </>
              )}
              {occupied > 0 && (
                <>
                  <span className="text-slot-printed-accent font-medium">{printedCount} imp.</span>
                  <span className="text-slot-pending-accent font-medium">{pendingCount} pend.</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {pendingCount > 0 && selectedIds.size === 0 && !isLoading && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs font-medium text-slot-pending-accent border-slot-pending-border hover:bg-slot-pending-bg"
                onClick={selectPending}
                title="Selecionar apenas consultas não impressas"
              >
                Pendentes ({pendingCount})
              </Button>
            )}

            {occupied > 0 && !isLoading && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs font-medium"
                onClick={toggleSelectAll}
              >
                {selectedIds.size > 0 ? "Cancelar seleção" : "Selecionar tudo"}
              </Button>
            )}

            {selectedIds.size > 0 && (
              <Button
                size="sm"
                className="h-8 px-3 text-xs font-medium gap-1.5"
                onClick={handlePrint}
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Imprimir ({selectedIds.size})
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Slot List — iOS Grouped Inset List on mobile, cards on desktop */}
      <div className={cn("flex-1 overflow-y-auto no-scrollbar", isMobile ? "pb-20" : "pb-24 space-y-2")}>
        {isLoading ? (
          <div className="space-y-2" aria-busy="true" aria-label="Carregando consultas">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className={cn("w-full", isMobile ? "h-14 rounded-xl" : "h-[82px] rounded-lg")} />
            ))}
          </div>
        ) : isError ? (
          <Card className="p-6 border-border shadow-none text-center space-y-3 rounded-2xl sm:rounded-lg">
            <AlertCircle className="w-6 h-6 text-destructive mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Não foi possível carregar este turno</p>
              <p className="text-xs text-muted-foreground">Verifique sua conexão e tente novamente.</p>
            </div>
            {onRefresh && (
              <Button variant="outline" size="sm" onClick={onRefresh} className="gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </Button>
            )}
          </Card>
        ) : isFiltered && visibleSlots.length === 0 ? (
          <Card className="p-6 border-border shadow-none text-center space-y-2.5 rounded-2xl sm:rounded-lg">
            <p className="text-sm font-medium text-foreground">Nenhuma consulta encontrada neste turno</p>
            <p className="text-xs text-muted-foreground">Nenhum agendamento corresponde à busca ou aos filtros ativos.</p>
            {onClearFilters && (
              <Button variant="outline" size="sm" onClick={onClearFilters}>
                Limpar filtros
              </Button>
            )}
          </Card>
        ) : isMobile ? (
          <div className="rounded-2xl bg-card border border-border/80 overflow-hidden divide-y divide-border/70">
            {visibleSlots.map(slot => {
              const appt = getAppointment(slot);
              const slotNum = String(slot).padStart(2, "0");
              const isSelected = appt ? selectedIds.has(appt.id) : false;
              const isPrinted = appt?.printed || false;

              if (!appt) {
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onOpenNewDialog(slot, variant)}
                    className="w-full min-h-[50px] px-3.5 py-2.5 text-left flex items-center gap-3 active:bg-muted/70 focus-visible:outline-none focus-visible:bg-muted/60 transition-colors"
                  >
                    <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground/75 w-5 text-right shrink-0">
                      {slotNum}
                    </span>
                    <span className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className="text-[14px] font-medium text-foreground/80">Agendar</span>
                    <span className="text-xs text-muted-foreground/75">· Livre</span>
                  </button>
                );
              }

              return (
                <div
                  key={slot}
                  onClick={(e) => handlePatientClick(e, appt)}
                  className={cn(
                    "px-3.5 py-3 flex items-start gap-3 transition-colors active:opacity-90 cursor-pointer",
                    isPrinted ? "bg-slot-printed-bg/75" : "bg-slot-pending-bg/75",
                    isSelected && "ring-2 ring-inset ring-primary/50"
                  )}
                >
                  <div className="flex flex-col items-center gap-1.5 pt-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleSelect(appt.id)}
                      aria-label={`Selecionar vaga ${slotNum} — ${appt.patients?.name || "paciente"}`}
                    />
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {slotNum}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-[14px] font-semibold text-foreground leading-snug break-words">
                        {appt.patients?.name || "—"}
                      </h4>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[11px] font-medium px-2 py-0.5 bg-card/90 shrink-0",
                          isPrinted
                            ? "text-slot-printed-accent border-slot-printed-border"
                            : "text-slot-pending-accent border-slot-pending-border"
                        )}
                      >
                        {isPrinted ? "Impresso" : "Pendente"}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono text-foreground/85 flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3 opacity-65" aria-hidden="true" />
                        {appt.schedule_time || defaultTime}
                      </span>
                      {appt.patients?.psf && (
                        <span className="font-medium text-foreground/90">{appt.patients.psf}</span>
                      )}
                      {appt.patients?.sus_card && (
                        <span className="font-mono text-[11px]">SUS {appt.patients.sus_card}</span>
                      )}
                    </div>

                    {(appt.reason || appt.type === "RETORNO" || appt.patients?.is_pregnant || appt.patients?.risk_classification === "ALTO") && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {appt.reason && (
                          <span className="text-xs text-foreground/80 leading-snug">{appt.reason}</span>
                        )}
                        {appt.type === "RETORNO" && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5 font-medium bg-card/90 text-primary border-primary/30">
                            Retorno
                          </Badge>
                        )}
                        {appt.patients?.risk_classification === "ALTO" && (
                          <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-5 font-medium">
                            Alto risco
                          </Badge>
                        )}
                        {appt.patients?.is_pregnant && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5 font-medium text-slot-overdue-accent bg-card/90 border-slot-overdue-border">
                            Gestante
                          </Badge>
                        )}
                      </div>
                    )}

                    {/* Mobile touch action bar */}
                    <div className="flex items-center gap-2 pt-1" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onOpenEditDialog(appt, variant)}
                        className="h-8 px-2.5 rounded-lg bg-card/90 border border-border/70 text-xs font-medium text-foreground/85 flex items-center gap-1.5 active:bg-muted"
                      >
                        <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => printAppointments([appt], onRefresh || onPatientsChanged)}
                        className="h-8 px-2.5 rounded-lg bg-card/90 border border-border/70 text-xs font-medium text-foreground/85 flex items-center gap-1.5 active:bg-muted"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Imprimir
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(appt)}
                        aria-label={`Excluir agendamento de ${appt.patients?.name || "paciente"}`}
                        className="h-8 w-8 ml-auto rounded-lg bg-card/90 border border-border/70 text-destructive flex items-center justify-center active:bg-destructive/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
        visibleSlots.map(slot => {
          const appt = getAppointment(slot);
          const slotNum = String(slot).padStart(2, "0");
          const isSelected = appt ? selectedIds.has(appt.id) : false;
          const isPrinted = appt?.printed || false;

          return (
            <div key={slot}>
              {appt ? (
                <Card
                  className={cn(
                    "px-3.5 py-3 shadow-none flex items-start gap-3 transition-colors cursor-pointer group",
                    isPrinted
                      ? "bg-slot-printed-bg border-slot-printed-border hover:border-slot-printed-accent/60"
                      : "bg-slot-pending-bg border-slot-pending-border hover:border-slot-pending-accent/60",
                    isSelected && "ring-2 ring-primary/40 border-primary"
                  )}
                  onClick={(e) => handlePatientClick(e, appt)}
                >
                  {/* Left rail: checkbox + slot number stacked to maximize name width */}
                  <div className="flex flex-col items-center gap-1.5 pt-0.5 shrink-0" onClick={e => e.stopPropagation()}>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleSelect(appt.id)}
                      aria-label={`Selecionar vaga ${slotNum} — ${appt.patients?.name || "paciente"}`}
                    />
                    <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                      {slotNum}
                    </span>
                  </div>

                  {/* Main structured content */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    {/* Row 1: Full patient name + status badge & actions */}
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors leading-snug truncate">
                        {appt.patients?.name || "—"}
                      </h4>

                      <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                        <div className={cn(
                          "flex items-center gap-0.5 transition-opacity",
                          isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                        )}>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 sm:h-7 sm:w-7 text-muted-foreground hover:text-primary hover:bg-card/80"
                            onClick={() => onOpenEditDialog(appt, variant)}
                            title="Editar consulta"
                            aria-label={`Editar consulta de ${appt.patients?.name || "paciente"}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 sm:h-7 sm:w-7 text-muted-foreground hover:text-primary hover:bg-card/80"
                            onClick={() => printAppointments([appt], onRefresh || onPatientsChanged)}
                            title="Imprimir ficha"
                            aria-label={`Imprimir ficha de ${appt.patients?.name || "paciente"}`}
                          >
                            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive hover:bg-card/80"
                            onClick={() => setDeleteTarget(appt)}
                            title="Excluir agendamento"
                            aria-label={`Excluir agendamento de ${appt.patients?.name || "paciente"}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </div>

                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[11px] font-medium px-2 py-0.5 bg-card/90",
                            isPrinted
                              ? "text-slot-printed-accent border-slot-printed-border"
                              : "text-slot-pending-accent border-slot-pending-border"
                          )}
                        >
                          {isPrinted ? "Impresso" : "Pendente"}
                        </Badge>
                      </div>
                    </div>

                    {/* Row 2: Time + PSF + SUS card */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <div onClick={e => e.stopPropagation()}>
                        {editingTimeId === appt.id ? (
                          <Input
                            type="time"
                            value={editTimeValue}
                            onChange={e => setEditTimeValue(e.target.value)}
                            onBlur={saveTime}
                            onKeyDown={handleTimeKeyDown}
                            aria-label="Editar horário da consulta"
                            className="w-24 h-7 text-xs px-1.5 border-border bg-card focus:border-primary tabular-nums font-mono"
                            autoFocus
                          />
                        ) : (
                          <button
                            type="button"
                            className="font-mono text-xs text-foreground/85 hover:text-primary flex items-center gap-1 tabular-nums -ml-1 px-1 py-0.5 rounded hover:bg-card/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => startEditTime(appt)}
                            title="Alterar horário"
                            aria-label={`Alterar horário de ${appt.schedule_time || defaultTime}`}
                          >
                            <Clock className="w-3 h-3 opacity-65" aria-hidden="true" />
                            {appt.schedule_time || defaultTime}
                          </button>
                        )}
                      </div>

                      {appt.patients?.psf && (
                        <span className="font-medium text-foreground/90">
                          {appt.patients.psf}
                        </span>
                      )}

                      {appt.patients?.sus_card && (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          SUS {appt.patients.sus_card}
                        </span>
                      )}
                    </div>

                    {/* Row 3: Reason + clinical flags */}
                    {(appt.reason || appt.type === "RETORNO" || appt.patients?.is_pregnant || appt.patients?.risk_classification === "ALTO") && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {appt.reason && (
                          <span className="text-xs text-foreground/85 leading-snug mr-0.5">
                            {appt.reason}
                          </span>
                        )}
                        {appt.type === "RETORNO" && (
                          <Badge variant="outline" className="text-[11px] px-1.5 py-0 h-5 font-medium bg-card/90 text-primary border-primary/30">
                            Retorno
                          </Badge>
                        )}
                        {appt.patients?.risk_classification === "ALTO" && (
                          <Badge variant="destructive" className="text-[11px] px-1.5 py-0 h-5 font-medium">
                            Alto risco
                          </Badge>
                        )}
                        {appt.patients?.is_pregnant && (
                          <Badge variant="outline" className="text-[11px] px-1.5 py-0 h-5 font-medium text-slot-overdue-accent bg-card/90 border-slot-overdue-border">
                            Gestante
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              ) : (
                /* Free Slot Card */
                <button
                  type="button"
                  onClick={() => onOpenNewDialog(slot, variant)}
                  className="w-full min-h-[44px] sm:min-h-0 text-left bg-card rounded-lg border border-border px-3.5 py-2.5 flex items-center gap-3 text-muted-foreground hover:border-primary/40 hover:bg-primary/[0.02] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors group"
                >
                  <span className="font-mono text-xs tabular-nums text-muted-foreground/75 w-5 text-right shrink-0">
                    {slotNum}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground/75 group-hover:text-primary transition-colors">
                    <UserPlus className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary transition-colors" aria-hidden="true" />
                    <span>Agendar</span>
                  </span>
                  <span className="text-[11px] text-muted-foreground/70">· Vaga livre</span>
                </button>
              )}
            </div>
          );
        })
        )}
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(isOpen) => { if (!isOpen) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir vaga {deleteTarget ? String(deleteTarget.slot).padStart(2, "0") : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.patients?.name
                ? `O agendamento de ${deleteTarget.patients.name} será removido e a vaga ficará livre novamente.`
                : "A vaga ficará livre novamente para outra paciente."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) onRemove(deleteTarget.id);
                setDeleteTarget(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default memo(SlotPanel);
