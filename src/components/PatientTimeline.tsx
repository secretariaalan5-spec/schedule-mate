import { cn } from "@/lib/utils";
import { formatValidLocalDate } from "@/lib/dateUtils";
import { usePatientTimeline, type TimelineEvent, type TimelineModule } from "@/hooks/usePatientTimeline";
import { Skeleton } from "@/components/ui/skeleton";

const MODULE_META: Record<TimelineModule, { label: string; tagClass: string }> = {
  agenda: {
    label: "Consulta",
    tagClass: "bg-primary/8 text-primary border-primary/20",
  },
  emprestimos: {
    label: "Empréstimo",
    tagClass: "bg-slot-pending-bg text-slot-pending-accent border-slot-pending-border",
  },
  implanon: {
    label: "Implanon",
    tagClass: "bg-slot-printed-bg text-slot-printed-accent border-slot-printed-border",
  },
};

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendente",
  released: "Liberado",
  applied: "Aplicado",
  removed: "Retirado",
  active: "Ativo",
  returned: "Devolvido",
  overdue: "Vencido",
  printed: "Impresso",
  NORMAL: "Normal",
  RETORNO: "Retorno",
};

function formatStatus(status: string | null): string | null {
  if (!status) return null;
  return STATUS_LABELS[status] ?? status;
}

interface Props {
  patientId?: string;
  moduleFilter?: "all" | TimelineModule;
  eventsOverride?: TimelineEvent[];
  isLoadingOverride?: boolean;
  className?: string;
}

export default function PatientTimeline({
  patientId,
  moduleFilter = "all",
  eventsOverride,
  isLoadingOverride,
  className,
}: Props) {
  const query = usePatientTimeline(eventsOverride ? undefined : patientId);
  const isLoading = isLoadingOverride ?? query.isLoading;
  const rawEvents = eventsOverride ?? query.data ?? [];

  const events =
    moduleFilter === "all"
      ? rawEvents
      : rawEvents.filter((ev) => ev.module === moduleFilter);

  if (!patientId && !eventsOverride) {
    return (
      <p className="text-sm text-muted-foreground py-8 text-center">
        Selecione uma paciente para ver o histórico clínico.
      </p>
    );
  }

  if (isLoading) {
    return (
      <div className={cn("space-y-2 py-3", className)} aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-11 w-full rounded" />
        ))}
      </div>
    );
  }

  if (events.length === 0) {
    const emptyText =
      moduleFilter === "agenda"
        ? "Nenhuma consulta registrada para esta paciente."
        : moduleFilter === "implanon"
        ? "Nenhum registro de Implanon para esta paciente."
        : moduleFilter === "emprestimos"
        ? "Nenhum empréstimo de glicosímetro para esta paciente."
        : "Nenhum atendimento registrado neste prontuário.";

    return (
      <p className="text-sm text-muted-foreground py-10 text-center">
        {emptyText}
      </p>
    );
  }

  return (
    <div className={cn("w-full", className)}>
      {/* Subtle ledger column header */}
      <div className="hidden sm:grid sm:grid-cols-[108px_92px_1fr_auto] gap-3 pb-2 border-b border-sheet-rule text-[11px] font-medium text-muted-foreground">
        <span>Data</span>
        <span>Serviço</span>
        <span>Descrição</span>
        <span className="text-right">Situação</span>
      </div>

      <div className="divide-y divide-sheet-rule/80">
        {events.map((ev) => {
          const mod = MODULE_META[ev.module] ?? MODULE_META.agenda;
          const statusLabel = formatStatus(ev.status);

          return (
            <div
              key={`${ev.module}-${ev.id}`}
              className="py-3 grid grid-cols-1 sm:grid-cols-[108px_92px_1fr_auto] gap-1.5 sm:gap-3 items-baseline"
            >
              {/* Date & Time */}
              <div className="flex sm:flex-col items-baseline gap-2 sm:gap-0">
                <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                  {formatValidLocalDate(ev.event_date, "dd/MM/yyyy")}
                </span>
                {ev.event_time && (
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {ev.event_time}
                  </span>
                )}
              </div>

              {/* Service */}
              <div>
                <span className={cn("inline-block text-[11px] font-medium px-2 py-0.5 rounded border", mod.tagClass)}>
                  {mod.label}
                </span>
              </div>

              {/* Description */}
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground leading-snug">
                  {ev.title}
                </p>
                {ev.detail && (
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                    {ev.detail}
                  </p>
                )}
              </div>

              {/* Status */}
              <div className="sm:text-right">
                {statusLabel && (
                  <span className="inline-block text-xs font-medium text-foreground/80">
                    {statusLabel}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
