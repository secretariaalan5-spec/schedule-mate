import { syncPatientRegistry, resolveOrCreatePatient, normalizePatientName } from "@/lib/patientRegistry";
import { useMemo, useState, useEffect } from "react";
import { useGlucometers, useLoans, type Glucometer, type Loan } from "@/hooks/useLoans";
import { printLoanReceipt } from "@/lib/printLoan";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  HandCoins,
  Plus,
  Printer,
  CheckCircle2,
  Trash2,
  Clock,
  Search,
  History,
  HardDrive,
  Phone,
  MapPin,
  CalendarDays,
  RefreshCw,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useDebounce } from "@/hooks/use-debounce";
import { usePatients } from "@/hooks/usePatients";
import { useHealthUnits } from "@/hooks/useHealthUnits";
import type { Patient } from "@/hooks/useScheduling";
import { parseValidLocalDate, toLocalDateKey } from "@/lib/dateUtils";

type ActiveStatusFilter = "all" | "overdue" | "on_time";

function fmtBR(d?: string | null) {
  const parsed = parseValidLocalDate(d);
  if (!parsed) return "—";
  return `${String(parsed.getDate()).padStart(2, "0")}/${String(parsed.getMonth() + 1).padStart(2, "0")}/${parsed.getFullYear()}`;
}

function daysDiff(dateStr: string) {
  const target = parseValidLocalDate(dateStr);
  if (!target) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function totalLoanDays(startDateStr: string, endDateStr: string) {
  if (!startDateStr || !endDateStr) return 0;
  const start = parseValidLocalDate(startDateStr);
  const end = parseValidLocalDate(endDateStr);
  if (!start || !end) return 0;
  const diffTime = end.getTime() - start.getTime();
  return Math.max(0, Math.round(diffTime / (1000 * 60 * 60 * 24)));
}

function addDaysFromToday(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return toLocalDateKey(d) ?? "";
}

function whatsappLink(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const withCountry = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://api.whatsapp.com/send?phone=${withCountry}`;
}

function normalizeCode(code: string) {
  return code.trim().replace(/\s+/g, " ").toUpperCase();
}

export default function LoanManager() {
  const loansQ = useLoans();
  const glucQ = useGlucometers();
  const { data: healthUnits = [] } = useHealthUnits();

  // Dialog states
  const [openNew, setOpenNew] = useState(false);
  const [renewLoan, setRenewLoan] = useState<Loan | null>(null);
  const [returnLoan, setReturnLoan] = useState<Loan | null>(null);
  const [deleteLoan, setDeleteLoan] = useState<Loan | null>(null);
  const [deleteGluc, setDeleteGluc] = useState<Glucometer | null>(null);

  // Filters state
  const [activeTab, setActiveTab] = useState<string>("active");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPsf, setSelectedPsf] = useState("all");
  const [statusFilter, setStatusFilter] = useState<ActiveStatusFilter>("all");

  const loans = loansQ.data ?? [];
  const gluc = glucQ.data ?? [];

  const active = useMemo(() => loans.filter((l) => !l.returned_at), [loans]);
  const historyList = useMemo(() => loans.filter((l) => l.returned_at), [loans]);

  const available = useMemo(
    () => gluc.filter((g) => g.status === "available").length,
    [gluc]
  );
  const loanedCount = active.length;
  const overdue = useMemo(
    () =>
      active.filter((l) => {
        const diff = daysDiff(l.expected_return_date);
        return diff !== null && diff < 0;
      }),
    [active]
  );

  const hasFilters =
    searchQuery.trim() !== "" ||
    selectedPsf !== "all" ||
    (activeTab === "active" && statusFilter !== "all");

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedPsf("all");
    setStatusFilter("all");
  };

  // Filter Active Loans
  const filteredActive = useMemo(() => {
    const q = normalizePatientName(searchQuery);
    const rawQ = searchQuery.toUpperCase().trim();
    return active.filter((l) => {
      const patient = l.patient;
      const patientCpf = patient?.cpf || "";
      const matchesSearch =
        !rawQ ||
        normalizePatientName(patient?.name ?? "").includes(q) ||
        patientCpf.toUpperCase().includes(rawQ) ||
        (l.glucometer?.code ?? "").toUpperCase().includes(rawQ);
      const matchesPsf = selectedPsf === "all" || patient?.psf === selectedPsf;
      if (!matchesSearch || !matchesPsf) return false;

      if (statusFilter === "all") return true;
      const diff = daysDiff(l.expected_return_date);
      if (statusFilter === "overdue") return diff !== null && diff < 0;
      if (statusFilter === "on_time") return diff === null || diff >= 0;
      return true;
    });
  }, [active, searchQuery, selectedPsf, statusFilter]);

  // Filter History
  const filteredHistory = useMemo(() => {
    const q = normalizePatientName(searchQuery);
    const rawQ = searchQuery.toUpperCase().trim();
    return historyList.filter((l) => {
      const patient = l.patient;
      const patientCpf = patient?.cpf || "";
      const matchesSearch =
        !rawQ ||
        normalizePatientName(patient?.name ?? "").includes(q) ||
        patientCpf.toUpperCase().includes(rawQ) ||
        (l.glucometer?.code ?? "").toUpperCase().includes(rawQ);
      const matchesPsf = selectedPsf === "all" || patient?.psf === selectedPsf;
      return matchesSearch && matchesPsf;
    });
  }, [historyList, searchQuery, selectedPsf]);

  // Filter Glucometers
  const filteredGluc = useMemo(() => {
    const rawQ = searchQuery.toUpperCase().trim();
    return gluc.filter((g) => {
      if (!rawQ) return true;
      return (
        g.code.toUpperCase().includes(rawQ) ||
        (g.brand ?? "").toUpperCase().includes(rawQ) ||
        (g.notes ?? "").toUpperCase().includes(rawQ)
      );
    });
  }, [gluc, searchQuery]);

  const handleOverdueMetricClick = () => {
    setActiveTab("active");
    setStatusFilter((prev) => (prev === "overdue" ? "all" : "overdue"));
  };

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 overflow-hidden bg-background">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="bg-card border-b border-border px-4 md:px-6 py-4 space-y-3 shrink-0">
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Empréstimos de Glicosímetros
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
              <span>
                <strong className="font-semibold text-slot-printed-accent">{available}</strong>/{gluc.length} disponíveis
              </span>
              <span>
                <strong className="font-semibold text-foreground">{loanedCount}</strong> ativos
              </span>
              <button
                type="button"
                onClick={handleOverdueMetricClick}
                className={cn(
                  "hover:underline transition-colors",
                  overdue.length > 0 ? "text-[hsl(var(--slot-overdue-accent))] font-medium" : "text-muted-foreground"
                )}
              >
                <strong className="font-semibold">{overdue.length}</strong>{" "}
                {overdue.length === 1 ? "vencido" : "vencidos"}
                {activeTab === "active" && statusFilter === "overdue" && " (filtrado)"}
              </button>
            </p>
          </div>
          <Button onClick={() => setOpenNew(true)} size="sm" className="w-full sm:w-auto gap-1.5 justify-center">
            <Plus className="w-4 h-4" />
            Novo empréstimo
          </Button>
        </div>
      </div>

      {/* ── Tabs + Filter Toolbar ──────────────────────────────────── */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        <div className="bg-card border-b border-border px-4 md:px-6 py-2 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <TabsList className="bg-muted/70 border border-border/70 h-8 p-0.5 justify-start gap-0.5 flex shrink-0 whitespace-nowrap overflow-x-auto no-scrollbar rounded-lg">
              <TabsTrigger
                value="active"
                className="rounded-md data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm px-3 py-1 text-xs font-medium gap-1.5"
              >
                <HandCoins className="w-3.5 h-3.5" />
                Ativos
                <span className="text-[11px] tabular-nums opacity-75">{active.length}</span>
              </TabsTrigger>

              <TabsTrigger
                value="history"
                className="rounded-md data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm px-3 py-1 text-xs font-medium gap-1.5"
              >
                <History className="w-3.5 h-3.5" />
                Histórico
                <span className="text-[11px] tabular-nums opacity-75">{historyList.length}</span>
              </TabsTrigger>

              <TabsTrigger
                value="stock"
                className="rounded-md data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm px-3 py-1 text-xs font-medium gap-1.5"
              >
                <HardDrive className="w-3.5 h-3.5" />
                Estoque
                <span className="text-[11px] tabular-nums opacity-75">{gluc.length}</span>
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  className="pl-8 pr-8 h-8 text-xs bg-card border-border"
                  placeholder={
                    activeTab === "stock"
                      ? "Buscar código ou marca..."
                      : "Buscar paciente, CPF ou aparelho..."
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {activeTab !== "stock" && (
                <Select value={selectedPsf} onValueChange={setSelectedPsf}>
                  <SelectTrigger className="w-full sm:w-44 h-8 text-xs bg-card border-border">
                    <SelectValue placeholder="Unidade (PSF)" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as unidades</SelectItem>
                    {healthUnits.map((u) => (
                      <SelectItem key={u.id} value={u.name}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {activeTab === "active" && (
                <Select
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as ActiveStatusFilter)}
                >
                  <SelectTrigger className="w-full sm:w-36 h-8 text-xs bg-card border-border">
                    <SelectValue placeholder="Situação" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos</SelectItem>
                    <SelectItem value="on_time">No prazo</SelectItem>
                    <SelectItem value="overdue">Vencidos</SelectItem>
                  </SelectContent>
                </Select>
              )}

              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  Limpar
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* ── Tab 1: Active Loans — Agenda-style Horizontal Cards ────── */}
        <TabsContent value="active" className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 md:p-6 m-0">
          {loansQ.isLoading ? (
            <div className="space-y-2.5 max-w-5xl">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="rounded-lg border border-border bg-card px-4 py-3.5 space-y-2"
                >
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : filteredActive.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-4 rounded-xl border border-border bg-card text-center gap-2">
              <HandCoins className="w-8 h-8 text-muted-foreground/40" />
              <p className="text-sm font-medium text-foreground">
                {hasFilters
                  ? "Nenhum empréstimo corresponde aos filtros"
                  : "Nenhum empréstimo ativo no momento"}
              </p>
              <p className="text-xs text-muted-foreground">
                {hasFilters
                  ? "Ajuste a busca ou limpe os filtros selecionados."
                  : "Clique em Novo empréstimo para registrar a retirada de um glicosímetro."}
              </p>
              <div className="mt-2">
                {hasFilters ? (
                  <Button variant="outline" size="sm" onClick={clearFilters} className="text-xs">
                    Limpar filtros
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setOpenNew(true)} className="gap-1.5 text-xs">
                    <Plus className="w-3.5 h-3.5" /> Registrar empréstimo
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredActive.map((l) => {
                const diff = daysDiff(l.expected_return_date);
                const isOverdue = diff !== null && diff < 0;
                const isExpiringSoon = diff !== null && diff >= 0 && diff <= 7;
                const patient = l.patient;
                const phone = patient?.phone ?? null;
                const cpf = patient?.cpf ?? null;
                const acs = patient?.acs ?? null;

                let statusLabel = "No prazo";
                if (diff === null) {
                  statusLabel = "Data inválida";
                } else if (diff < 0) {
                  statusLabel = `Vencido há ${Math.abs(diff)} ${Math.abs(diff) === 1 ? "dia" : "dias"}`;
                } else if (diff === 0) {
                  statusLabel = "Vence hoje";
                } else if (diff === 1) {
                  statusLabel = "Vence amanhã";
                } else if (diff <= 7) {
                  statusLabel = `Vence em ${diff} dias`;
                } else {
                  statusLabel = `No prazo (${diff}d)`;
                }

                return (
                  <article
                    key={l.id}
                    className={cn(
                      "rounded-lg border border-l-[3px] p-4 shadow-none flex flex-col justify-between gap-3.5 transition-colors",
                      isOverdue
                        ? "bg-[hsl(var(--slot-overdue-bg))] border-[hsl(var(--slot-overdue-border))] border-l-[hsl(var(--slot-overdue-accent))] hover:border-[hsl(var(--slot-overdue-accent)/0.7)]"
                        : isExpiringSoon
                        ? "bg-slot-pending-bg border-slot-pending-border border-l-slot-pending-accent hover:border-slot-pending-accent/70"
                        : "bg-slot-printed-bg border-slot-printed-border border-l-slot-printed-accent hover:border-slot-printed-accent/70"
                    )}
                  >
                    <div className="space-y-3">
                      {/* Header: Patient name + status pill */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-foreground leading-snug truncate">
                            {patient?.name ?? "Paciente não identificada"}
                          </h3>
                          {patient?.psf && (
                            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">{patient.psf}</span>
                            </p>
                          )}
                        </div>

                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium bg-card/90 shrink-0 tabular-nums",
                            isOverdue
                              ? "text-[hsl(var(--slot-overdue-accent))] border-[hsl(var(--slot-overdue-border))]"
                              : isExpiringSoon
                              ? "text-slot-pending-accent border-slot-pending-border"
                              : "text-slot-printed-accent border-slot-printed-border"
                          )}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      {/* Contact & registry details */}
                      {(phone || cpf || acs) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {phone && (
                            <a
                              href={whatsappLink(phone)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-slot-printed-accent hover:underline font-medium tabular-nums"
                              title="Abrir conversa no WhatsApp"
                            >
                              <Phone className="w-3 h-3 shrink-0" />
                              {phone}
                            </a>
                          )}
                          {cpf && (
                            <span className="font-mono text-[11px]">
                              CPF {cpf}
                            </span>
                          )}
                          {acs && (
                            <span className="truncate">ACS: {acs}</span>
                          )}
                        </div>
                      )}

                      {/* Glucometer & Return Date block */}
                      <div
                        className={cn(
                          "rounded-md border bg-card/85 px-3 py-2.5 flex items-center justify-between gap-3",
                          isOverdue
                            ? "border-[hsl(var(--slot-overdue-border)/0.85)]"
                            : isExpiringSoon
                            ? "border-slot-pending-border/85"
                            : "border-slot-printed-border/80"
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] text-muted-foreground">Glicosímetro</p>
                          <p className="font-mono font-semibold text-sm text-primary truncate">
                            {l.glucometer?.code ?? "—"}
                          </p>
                          {l.glucometer?.brand && (
                            <p className="text-[11px] text-muted-foreground truncate">
                              {l.glucometer.brand}
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-[11px] text-muted-foreground">Devolução</p>
                          <p
                            className={cn(
                              "inline-flex items-center justify-end gap-1 text-xs font-semibold tabular-nums",
                              isOverdue
                                ? "text-[hsl(var(--slot-overdue-accent))]"
                                : isExpiringSoon
                                ? "text-slot-pending-accent"
                                : "text-foreground"
                            )}
                          >
                            <CalendarDays
                              className={cn(
                                "w-3.5 h-3.5",
                                isOverdue
                                  ? "text-[hsl(var(--slot-overdue-accent))]"
                                  : isExpiringSoon
                                  ? "text-slot-pending-accent"
                                  : "text-primary"
                              )}
                            />
                            {fmtBR(l.expected_return_date)}
                          </p>
                          {l.loaned_at && (
                            <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                              Saída {fmtBR(l.loaned_at)} ({totalLoanDays(l.loaned_at, l.expected_return_date)}d)
                            </p>
                          )}
                        </div>
                      </div>

                      {l.notes && (
                        <p className="text-xs text-muted-foreground border-l-2 border-foreground/20 pl-2.5 leading-relaxed">
                          {l.notes}
                        </p>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-black/5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-8 text-xs gap-1.5 bg-card/90 border-slot-printed-border text-slot-printed-accent hover:bg-card"
                        onClick={() => setReturnLoan(l)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Devolver
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 h-8 text-xs gap-1.5 bg-card/90 border-border text-foreground/80 hover:bg-card hover:text-primary"
                        onClick={() => setRenewLoan(l)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Renovar
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-8 w-8 bg-card/90 border-border text-muted-foreground hover:text-primary hover:bg-card shrink-0"
                        title="Reimprimir recibo"
                        onClick={() => printLoanReceipt(l)}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-8 w-8 bg-card/90 border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-card shrink-0"
                        title="Excluir empréstimo"
                        onClick={() => setDeleteLoan(l)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ── Tab 2: History — Clean Table ───────────────────────────── */}
        <TabsContent value="history" className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 md:p-6 m-0">
          {filteredHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-4 rounded-xl border border-sheet-rule bg-sheet-paper text-center gap-2">
              <History className="w-8 h-8 text-muted-foreground/40" />
              <p className="text-sm font-medium text-foreground">
                Nenhuma devolução registrada
              </p>
              <p className="text-xs text-muted-foreground">
                {hasFilters
                  ? "Nenhum registro encontrado para os filtros aplicados."
                  : "Os empréstimos devolvidos aparecerão listados aqui."}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-sheet-rule bg-sheet-paper overflow-hidden">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/80 hover:bg-muted/80 border-border">
                      <TableHead className="font-semibold text-xs text-foreground/80">Paciente</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Contato</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Glicosímetro</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Retirado em</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Devolvido em</TableHead>
                      <TableHead className="text-right w-24 font-semibold text-xs text-foreground/80">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredHistory.map((l) => {
                      const patient = l.patient;
                      const phone = patient?.phone ?? null;
                      return (
                        <TableRow key={l.id} className="border-sheet-rule/70 hover:bg-sheet-desk/40">
                          <TableCell>
                            <div className="font-medium text-sm text-foreground">
                              {patient?.name ?? "—"}
                            </div>
                            {patient?.psf && (
                              <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                                <MapPin className="w-3 h-3 shrink-0" />
                                {patient.psf}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            {phone ? (
                              <a
                                href={whatsappLink(phone)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-slot-printed-accent hover:underline text-xs font-medium tabular-nums"
                                title="Abrir conversa no WhatsApp"
                              >
                                <Phone className="w-3 h-3" />
                                {phone}
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="font-mono text-xs text-foreground bg-sheet-desk px-2 py-0.5 rounded border border-sheet-rule">
                              {l.glucometer?.code ?? "—"}
                            </span>
                            {l.glucometer?.brand && (
                              <span className="text-xs text-muted-foreground ml-2">
                                {l.glucometer.brand}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground tabular-nums">
                            {fmtBR(l.loaned_at)}
                          </TableCell>
                          <TableCell className="text-xs text-slot-printed-accent font-medium tabular-nums">
                            {fmtBR(l.returned_at)}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1 justify-end">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                title="Reimprimir recibo"
                                onClick={() => printLoanReceipt(l)}
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                title="Excluir registro"
                                onClick={() => setDeleteLoan(l)}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ── Tab 3: Glucometers Stock ───────────────────────────────── */}
        <TabsContent value="stock" className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 md:p-6 m-0">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-1">
              <AddGlucometerCard existingCodes={gluc.map((g) => g.code)} />
            </div>

            <div className="lg:col-span-2 rounded-xl border border-sheet-rule bg-sheet-paper overflow-hidden">
              <div className="px-4 py-3.5 border-b border-sheet-rule flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-sm text-foreground">Aparelhos no inventário</h3>
                  <p className="text-xs text-muted-foreground">
                    Status atual de todos os glicosímetros cadastrados
                  </p>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {filteredGluc.length} {filteredGluc.length === 1 ? "aparelho" : "aparelhos"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/80 hover:bg-muted/80 border-border">
                      <TableHead className="font-semibold text-xs text-foreground/80">Código</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Marca / Modelo</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Observações</TableHead>
                      <TableHead className="font-semibold text-xs text-foreground/80">Status</TableHead>
                      <TableHead className="w-14" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredGluc.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-10 text-sm">
                          Nenhum glicosímetro encontrado.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredGluc.map((g) => (
                        <TableRow key={g.id} className="border-sheet-rule/70 hover:bg-sheet-desk/40">
                          <TableCell className="font-mono font-semibold text-sm text-foreground">
                            {g.code}
                          </TableCell>
                          <TableCell className="text-xs text-foreground">
                            {g.brand ?? "—"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-[220px] truncate">
                            {g.notes ?? "—"}
                          </TableCell>
                          <TableCell>
                            {g.status === "available" ? (
                              <span className="inline-flex items-center rounded-md border border-slot-printed-border bg-slot-printed-bg px-2 py-0.5 text-[11px] font-medium text-slot-printed-accent">
                                Disponível
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                                Emprestado
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              disabled={g.status !== "available"}
                              title={
                                g.status !== "available"
                                  ? "Não é possível remover aparelho emprestado"
                                  : "Remover aparelho"
                              }
                              onClick={() => setDeleteGluc(g)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* ── New Loan Dialog ────────────────────────────────────────── */}
      <NewLoanDialog
        open={openNew}
        onOpenChange={setOpenNew}
        onCreated={(loan) => {
          setOpenNew(false);
          printLoanReceipt(loan);
        }}
      />

      {/* ── Renew Loan Dialog ──────────────────────────────────────── */}
      <RenewLoanModal
        loan={renewLoan}
        open={!!renewLoan}
        onOpenChange={(o) => {
          if (!o) setRenewLoan(null);
        }}
      />

      {/* ── Return Confirmation Dialog ─────────────────────────────── */}
      <AlertDialog open={!!returnLoan} onOpenChange={(o) => !o && setReturnLoan(null)}>
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Registrar devolução</AlertDialogTitle>
            <AlertDialogDescription>
              Confirma a devolução do glicosímetro{" "}
              <span className="font-mono font-semibold text-foreground">
                {returnLoan?.glucometer?.code}
              </span>{" "}
              por <span className="font-medium text-foreground">{returnLoan?.patient?.name}</span>?
              O aparelho voltará para o estoque disponível.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <ReturnConfirm loan={returnLoan} onDone={() => setReturnLoan(null)} />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Delete Loan Confirmation Dialog ────────────────────────── */}
      <AlertDialog open={!!deleteLoan} onOpenChange={(o) => !o && setDeleteLoan(null)}>
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir empréstimo</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Se o empréstimo estiver ativo, o glicosímetro{" "}
              <span className="font-mono font-semibold text-foreground">
                {deleteLoan?.glucometer?.code}
              </span>{" "}
              voltará para o estoque disponível.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <DeleteConfirm loan={deleteLoan} onDone={() => setDeleteLoan(null)} />
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Delete Glucometer Confirmation Dialog ──────────────────── */}
      <AlertDialog open={!!deleteGluc} onOpenChange={(o) => !o && setDeleteGluc(null)}>
        <AlertDialogContent className="bg-sheet-paper border-sheet-rule">
          <AlertDialogHeader>
            <AlertDialogTitle>Remover aparelho do estoque</AlertDialogTitle>
            <AlertDialogDescription>
              Confirma a remoção do glicosímetro{" "}
              <span className="font-mono font-semibold text-foreground">{deleteGluc?.code}</span>
              {deleteGluc?.brand ? ` (${deleteGluc.brand})` : ""}? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async (e) => {
                e.preventDefault();
                if (!deleteGluc) return;
                try {
                  await glucQ.remove.mutateAsync(deleteGluc.id);
                  setDeleteGluc(null);
                } catch {
                  // toast handled by mutation
                }
              }}
            >
              Remover aparelho
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── AddGlucometerCard ───────────────────────────────────────────────────────
function AddGlucometerCard({ existingCodes }: { existingCodes: string[] }) {
  const { add } = useGlucometers();
  const [code, setCode] = useState("");
  const [brand, setBrand] = useState("");
  const [notes, setNotes] = useState("");

  const submit = async () => {
    const cleaned = code.trim();
    if (!cleaned) {
      toast.error("Informe o código do aparelho");
      return;
    }
    const normalized = normalizeCode(cleaned);
    const duplicate = existingCodes.some((c) => normalizeCode(c) === normalized);
    if (duplicate) {
      toast.error(`Já existe um glicosímetro cadastrado com o código "${cleaned}"`);
      return;
    }
    await add.mutateAsync({ code: cleaned, brand, notes });
    setCode("");
    setBrand("");
    setNotes("");
  };

  return (
    <div className="rounded-xl border border-sheet-rule bg-sheet-paper overflow-hidden">
      <div className="px-4 py-3.5 border-b border-sheet-rule">
        <h3 className="text-sm font-semibold text-foreground">Novo aparelho</h3>
        <p className="text-xs text-muted-foreground">
          Registre um glicosímetro no inventário
        </p>
      </div>
      <div className="p-4 space-y-3.5">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-foreground">Código / identificação</Label>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Ex: GL-001"
            className="font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-foreground">Marca / modelo</Label>
          <Input
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="Ex: Accu-Chek"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-foreground">Observações</Label>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Doação do Estado"
          />
        </div>
        <Button className="w-full gap-1.5" onClick={submit} disabled={add.isPending}>
          <Plus className="w-4 h-4" />
          {add.isPending ? "Cadastrando..." : "Cadastrar glicosímetro"}
        </Button>
      </div>
    </div>
  );
}

// ─── NewLoanDialog ────────────────────────────────────────────────────────────
function NewLoanDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (l: Loan) => void;
}) {
  const { create } = useLoans();
  const glucQ = useGlucometers();
  const available = (glucQ.data ?? []).filter((g) => g.status === "available");
  const { data: healthUnits = [] } = useHealthUnits();

  const [name, setName] = useState("");
  const [susCard, setSusCard] = useState("");
  const [cpf, setCpf] = useState("");
  const [acs, setAcs] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("");
  const [psf, setPsf] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [showResults, setShowResults] = useState(false);

  const [glucId, setGlucId] = useState("");
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebounce(name, 250);
  const effectiveSearch = debouncedSearch.trim().length >= 2 ? debouncedSearch.trim() : "";
  const { patients: searchResults, isLoading: isSearching } = usePatients(effectiveSearch);

  const filtered = useMemo(() => {
    if (!effectiveSearch) return [];
    const q = effectiveSearch.toUpperCase();
    const score = (p: Patient) => {
      const n = (p.name || "").toUpperCase();
      if (n === q) return 0;
      if (n.startsWith(q)) return 1;
      if (n.includes(q)) return 2;
      return 3;
    };
    return [...searchResults]
      .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [searchResults, effectiveSearch]);

  const loanDurationDays = useMemo(() => {
    if (!expected) return null;
    const target = parseValidLocalDate(expected);
    if (!target) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - today.getTime();
    return Math.round(diffTime / (1000 * 60 * 60 * 24));
  }, [expected]);

  useEffect(() => {
    if (!open) {
      setName("");
      setSusCard("");
      setCpf("");
      setAcs("");
      setPhone("");
      setDob("");
      setPsf("");
      setSelectedPatient(null);
      setShowResults(false);
      setGlucId("");
      setExpected("");
      setNotes("");
      setSaving(false);
    } else if (!expected) {
      setExpected(addDaysFromToday(14));
    }
  }, [open]);

  const selectPatient = (p: Patient) => {
    setSelectedPatient(p);
    setName(p.name);
    setSusCard(p.sus_card || "");
    setCpf((p as any).cpf || "");
    setAcs((p as any).acs || "");
    setPhone((p as any).phone || "");
    setDob(p.dob || "");
    setPsf(p.psf || "");
    setShowResults(false);
  };

  const calcAge = (dobStr: string | null) => {
    const d = parseValidLocalDate(dobStr);
    if (!d) return null;
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
    return age;
  };

  const highlight = (text: string, q: string) => {
    if (!q) return text as any;
    const i = text.toUpperCase().indexOf(q.toUpperCase());
    if (i < 0) return text as any;
    return (
      <>
        {text.slice(0, i)}
        <mark className="bg-primary/15 text-primary rounded px-0.5">{text.slice(i, i + q.length)}</mark>
        {text.slice(i + q.length)}
      </>
    );
  };

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Informe o nome da paciente");
      return;
    }
    if (!glucId || !expected) {
      toast.error("Selecione o glicosímetro e a data de devolução");
      return;
    }
    setSaving(true);
    try {
      let patientId = selectedPatient?.id;
      if (!patientId || normalizePatientName(name) !== normalizePatientName(selectedPatient?.name)) {
        const resolved = await resolveOrCreatePatient({
          name,
          sus_card: susCard.trim() || null,
          cpf: cpf.trim() || null,
          acs: acs.trim() || null,
          phone: phone.trim() || null,
          dob: dob || null,
          psf: psf || null,
        });
        patientId = resolved.patientId;
        if (resolved.reused) {
          toast.info(`Cadastro existente vinculado: ${resolved.patientName}`);
        }
      } else {
        await syncPatientRegistry(patientId!, {
          sus_card: susCard,
          cpf,
          acs,
          phone,
          dob,
          psf,
        });
      }
      const loan = await create.mutateAsync({
        patient_id: patientId!,
        glucometer_id: glucId,
        expected_return_date: expected,
        notes: notes.trim() || null,
      });
      onCreated(loan);
    } catch {
      // errors already toasted by mutateAsync
    } finally {
      setSaving(false);
    }
  };

  const todayKey = toLocalDateKey(new Date()) ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] p-0 overflow-hidden bg-sheet-desk border-sheet-rule flex flex-col">
        <DialogHeader className="px-6 py-4 bg-sheet-paper border-b border-sheet-rule shrink-0">
          <DialogTitle className="text-base font-semibold">Novo empréstimo</DialogTitle>
          <DialogDescription className="text-xs">
            Busque a paciente pelo nome ou preencha os dados para cadastro automático ao salvar.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Patient section */}
          <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
            <div className="space-y-1.5 relative">
              <Label className="text-xs font-medium text-foreground">Nome da paciente</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  className="pl-9"
                  placeholder="Digite o nome para buscar ou cadastrar..."
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setShowResults(true);
                    if (!e.target.value) setSelectedPatient(null);
                  }}
                  onFocus={() => {
                    if (name) setShowResults(true);
                  }}
                  onBlur={() => setTimeout(() => setShowResults(false), 150)}
                />
              </div>
              {showResults && effectiveSearch && (
                <ScrollArea className="absolute z-50 top-full left-0 right-0 bg-sheet-paper border border-sheet-rule rounded-lg shadow-sm mt-1 max-h-56">
                  {isSearching ? (
                    <div className="px-3 py-4 text-xs text-center text-muted-foreground">
                      Buscando...
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-center text-muted-foreground">
                      Paciente não encontrada — preencha os dados abaixo para cadastrá-la.
                    </div>
                  ) : (
                    filtered.map((p) => {
                      const age = calcAge(p.dob);
                      return (
                        <div
                          key={p.id}
                          className="px-3 py-2 text-sm cursor-pointer hover:bg-sheet-desk transition-colors flex items-center justify-between border-b border-sheet-rule/50 last:border-b-0"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectPatient(p);
                          }}
                        >
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-foreground">
                                {highlight(p.name, effectiveSearch)}
                              </span>
                              {age !== null && (
                                <span className="text-[11px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded tabular-nums">
                                  {age}a
                                </span>
                              )}
                              {p.psf && (
                                <span className="text-xs text-muted-foreground">({p.psf})</span>
                              )}
                            </div>
                            {p.dob && (
                              <span className="text-xs text-muted-foreground tabular-nums mt-0.5">
                                Nasc: {fmtBR(p.dob)}
                              </span>
                            )}
                          </div>
                          {p.sus_card && (
                            <span className="text-xs text-muted-foreground font-mono shrink-0 ml-2">
                              {p.sus_card}
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </ScrollArea>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Cartão SUS</Label>
                <Input
                  placeholder="Nº do cartão SUS"
                  value={susCard}
                  onChange={(e) => setSusCard(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">CPF</Label>
                <Input
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => setCpf(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                  <Phone className="w-3 h-3 text-slot-printed-accent" aria-hidden="true" />
                  WhatsApp / telefone
                </Label>
                <Input
                  placeholder="(00) 00000-0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">ACS</Label>
                <Input
                  placeholder="Nome do ACS"
                  value={acs}
                  onChange={(e) => setAcs(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">Data de nascimento</Label>
                <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-foreground">PSF / UBS</Label>
                <Select value={psf} onValueChange={setPsf}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar unidade..." />
                  </SelectTrigger>
                  <SelectContent>
                    {healthUnits.map((u) => (
                      <SelectItem key={u.id} value={u.name}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Loan details section */}
          <div className="rounded-xl border border-sheet-rule bg-sheet-paper p-4 space-y-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground">
                Glicosímetro disponível ({available.length})
              </Label>
              <Select value={glucId} onValueChange={setGlucId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecionar glicosímetro" />
                </SelectTrigger>
                <SelectContent>
                  {available.length === 0 && (
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      Nenhum aparelho disponível
                    </div>
                  )}
                  {available.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.code}
                      {g.brand ? ` — ${g.brand}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-primary" />
                  Data prevista de devolução
                </Label>
                <div className="flex items-center gap-1">
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setExpected(addDaysFromToday(d))}
                      className={cn(
                        "px-2 py-0.5 rounded border text-[11px] font-medium tabular-nums transition-colors",
                        loanDurationDays === d
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-sheet-rule bg-sheet-desk/60 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
              </div>

              <Input
                type="date"
                min={todayKey}
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
              />

              {expected && loanDurationDays !== null && (
                <div
                  className={cn(
                    "px-3 py-2 rounded-lg border text-xs flex items-center gap-2 font-medium",
                    loanDurationDays > 0
                      ? "bg-slot-printed-bg border-slot-printed-border text-slot-printed-accent"
                      : loanDurationDays === 0
                      ? "bg-slot-pending-bg border-slot-pending-border text-slot-pending-accent"
                      : "bg-slot-overdue-bg border-slot-overdue-border text-slot-overdue-accent"
                  )}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">
                    {loanDurationDays > 0
                      ? `Devolução em ${fmtBR(expected)} (${loanDurationDays} ${loanDurationDays === 1 ? "dia" : "dias"})`
                      : loanDurationDays === 0
                      ? "Devolução prevista para hoje"
                      : `A data escolhida já passou (${Math.abs(loanDurationDays)} dias atrás)`}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground">Observações</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opcional"
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 bg-sheet-paper border-t border-sheet-rule flex items-center justify-end gap-2 shrink-0">
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={saving || create.isPending}>
            {saving || create.isPending ? "Salvando..." : "Registrar e imprimir recibo"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── RenewLoanModal ──────────────────────────────────────────────────────────
function RenewLoanModal({
  loan,
  open,
  onOpenChange,
}: {
  loan: Loan | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { renew } = useLoans();
  const [newDate, setNewDate] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (loan) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const currentExpected = parseValidLocalDate(loan.expected_return_date);
      const baseDate = currentExpected && currentExpected > today ? new Date(currentExpected) : today;
      baseDate.setDate(baseDate.getDate() + 14);
      setNewDate(toLocalDateKey(baseDate) ?? "");
    }
  }, [loan, open]);

  const durationDays = useMemo(() => {
    if (!newDate) return null;
    const target = parseValidLocalDate(newDate);
    if (!target) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - today.getTime();
    return Math.round(diffTime / (1000 * 60 * 60 * 24));
  }, [newDate]);

  const handleRenewSubmit = async () => {
    if (!loan || !newDate) return;
    setSaving(true);
    try {
      await renew.mutateAsync({
        id: loan.id,
        expected_return_date: newDate,
      });
      onOpenChange(false);
    } catch {
      // Toast handles errors
    } finally {
      setSaving(false);
    }
  };

  if (!loan) return null;
  const todayKey = toLocalDateKey(new Date()) ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0 overflow-hidden bg-sheet-desk border-sheet-rule">
        <DialogHeader className="px-6 py-4 bg-sheet-paper border-b border-sheet-rule">
          <DialogTitle className="text-base font-semibold">Renovar prazo de empréstimo</DialogTitle>
          <DialogDescription className="text-xs">
            Defina a nova data prevista para devolução do glicosímetro.
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 space-y-4">
          <div className="p-3.5 bg-sheet-paper rounded-xl border border-sheet-rule space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Paciente</span>
              <span className="font-medium text-foreground truncate">{loan.patient?.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Glicosímetro</span>
              <span className="font-mono font-semibold text-primary">{loan.glucometer?.code}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Prazo anterior</span>
              <span className="font-medium text-muted-foreground tabular-nums">
                {fmtBR(loan.expected_return_date)}
              </span>
            </div>
          </div>

          <div className="p-4 bg-sheet-paper rounded-xl border border-sheet-rule space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-primary" />
                Nova data de devolução
              </Label>
              <div className="flex items-center gap-1">
                {[7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setNewDate(addDaysFromToday(d))}
                    className={cn(
                      "px-2 py-0.5 rounded border text-[11px] font-medium tabular-nums transition-colors",
                      durationDays === d
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-sheet-rule bg-sheet-desk/60 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    +{d}d
                  </button>
                ))}
              </div>
            </div>

            <Input
              type="date"
              min={todayKey}
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
            />

            {newDate && durationDays !== null && (
              <div
                className={cn(
                  "px-3 py-2 rounded-lg border text-xs flex items-center gap-2 font-medium",
                  durationDays > 0
                    ? "bg-slot-printed-bg border-slot-printed-border text-slot-printed-accent"
                    : durationDays === 0
                    ? "bg-slot-pending-bg border-slot-pending-border text-slot-pending-accent"
                    : "bg-slot-overdue-bg border-slot-overdue-border text-slot-overdue-accent"
                )}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums">
                  {durationDays > 0
                    ? `Novo prazo até ${fmtBR(newDate)} (${durationDays} ${durationDays === 1 ? "dia" : "dias"} a partir de hoje)`
                    : durationDays === 0
                    ? "Prazo renovado para hoje"
                    : `A nova data já passou (${Math.abs(durationDays)} dias atrás)`}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 py-3.5 bg-sheet-paper border-t border-sheet-rule flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleRenewSubmit}
            disabled={saving || renew.isPending || !newDate}
            className="gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {saving || renew.isPending ? "Renovando..." : "Confirmar renovação"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── ReturnConfirm ────────────────────────────────────────────────────────────
function ReturnConfirm({ loan, onDone }: { loan: Loan | null; onDone: () => void }) {
  const { returnLoan } = useLoans();
  return (
    <AlertDialogAction
      onClick={async (e) => {
        e.preventDefault();
        if (!loan) return;
        await returnLoan.mutateAsync({ id: loan.id });
        onDone();
      }}
    >
      Confirmar devolução
    </AlertDialogAction>
  );
}

// ─── DeleteConfirm ────────────────────────────────────────────────────────────
function DeleteConfirm({ loan, onDone }: { loan: Loan | null; onDone: () => void }) {
  const { remove } = useLoans();
  return (
    <AlertDialogAction
      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
      onClick={async (e) => {
        e.preventDefault();
        if (!loan) return;
        await remove.mutateAsync(loan.id);
        onDone();
      }}
    >
      Excluir
    </AlertDialogAction>
  );
}
