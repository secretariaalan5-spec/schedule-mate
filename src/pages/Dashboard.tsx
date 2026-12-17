import { useState, useMemo, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { useScheduling, formatDateFull } from "@/hooks/useScheduling";
import SlotPanel from "@/components/SlotPanel";
import AppointmentDialog from "@/components/AppointmentDialog";
import Sidebar from "@/components/Sidebar";
import HeaderMenu from "@/components/HeaderMenu";
const PatientManager = lazy(() => import("@/components/PatientManager"));
const HealthUnitsManager = lazy(() => import("@/components/HealthUnitsManager"));
const LoanManager = lazy(() => import("@/components/LoanManager"));
const ImplanonManager = lazy(() => import("@/components/ImplanonManager"));
import ErrorBoundary from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Calendar as CalendarUI } from "@/components/ui/calendar";
import InviteLink from "@/components/InviteLink";
import LumaAssistant from "@/components/LumaAssistant";
import BentoDraggableDock from "@/components/BentoDraggableDock";
import type { LumaMood } from "@/components/LumaMascot";
import { supabase } from "@/integrations/supabase/client";
import { 
  CalendarDays, 
  Users, 
  ChevronLeft,
  ChevronRight,
  Download, 
  Filter, 
  X, 
  Building, 
  HandCoins, 
  Sun, 
  Moon,
  Search,
  Bell,
  Mail,
  Plus,
  Menu,
  LogOut,
  User,
  UserPlus,
  Syringe
} from "lucide-react";
import type { Patient, Appointment } from "@/hooks/useScheduling";
import { useAppointmentDraft } from "@/hooks/useAppointmentDraft";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ptBR } from "date-fns/locale";
import { useIsMobile } from "@/hooks/use-mobile";

import { DEFAULT_SHIFTS, useShifts } from "@/hooks/useShifts";
import { exportDayExcel } from "@/lib/exportUtils";
import { useAuth } from "@/hooks/useAuth";
import { formatValidLocalDate, isValidDate, parseValidLocalDate, toLocalDateKey } from "@/lib/dateUtils";
import { emitBentoReaction, subscribeBentoReaction } from "@/lib/bentoEvents";

type Tab = "agenda" | "pacientes" | "unidades" | "implanon" | "emprestimos" | "menu";

export default function Dashboard() {
  const sched = useScheduling();
  const { user, signOut } = useAuth();

  // Team management
  const [teamOpen, setTeamOpen] = useState(false);
  const [pendingTeamCount, setPendingTeamCount] = useState(0);
  const [profileName, setProfileName] = useState("");

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      const { data } = await supabase
        .from("team_members")
        .select("name, email")
        .eq("user_id", user.id)
        .maybeSingle();
      if (data) setProfileName(data.name || data.email.split("@")[0]);
    };
    fetchProfile();
    const fetchPending = async () => {
      const { count } = await supabase
        .from("team_members")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending");
      setPendingTeamCount(count ?? 0);
    };
    fetchPending();
    const channelName = `dashboard_team_badge_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on("postgres_changes", { event: "*", schema: "public", table: "team_members" }, fetchPending)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);
  const { data: shifts = DEFAULT_SHIFTS } = useShifts();
  const [tab, setTab] = useState<Tab>("agenda");
  const [mobileShowSlots, setMobileShowSlots] = useState(false);
  const isMobile = useIsMobile();
  const [preselectedPatient, setPreselectedPatient] = useState<Patient | null>(null);

  // Active shift for mobile view
  const [mobileShift, setMobileShift] = useState<"morning" | "afternoon">("morning");

  // Bento 3D draggable floating assistant state
  const [lumaOpen, setLumaOpen] = useState(false);
  const [lumaMood, setLumaMood] = useState<LumaMood>("timido");
  const [bentoSecondaryMood, setBentoSecondaryMood] = useState<LumaMood | null>(null);
  const [bentoBubble, setBentoBubble] = useState<string | null>(null);
  const [bentoSide, setBentoSide] = useState<"left" | "right">("right");
  const reactionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeBentoReaction((event) => {
      if (reactionTimerRef.current) {
        window.clearTimeout(reactionTimerRef.current);
      }
      setLumaMood(event.mood);
      setBentoSecondaryMood(event.secondaryMood ?? null);
      setBentoBubble(event.message ?? null);
      reactionTimerRef.current = window.setTimeout(() => {
        setBentoBubble(null);
        setBentoSecondaryMood(null);
        setLumaMood("calm");
        reactionTimerRef.current = null;
      }, event.durationMs ?? 3200);
    });
    return () => {
      unsubscribe();
      if (reactionTimerRef.current) {
        window.clearTimeout(reactionTimerRef.current);
      }
    };
  }, []);

  // ---- Persistent dialog state (survives tab switches within the app) ----
  const { hasDraft, clearDraft } = useAppointmentDraft();
  const DIALOG_KEY = "appt_dialog_state_v1";

  type DialogState = {
    slot: number;
    variant: "morning" | "afternoon";
    editAppointment: Appointment | null;
    dialogResetKey: number;
  } | null;

  const loadDialogState = useCallback((): DialogState => {
    try {
      const raw = sessionStorage.getItem(DIALOG_KEY);
      if (!raw) return null;
      const s: DialogState = JSON.parse(raw);
      if (!s) return null;
      // Only restore new-appointment dialogs that have a live draft
      if (!s.editAppointment && !hasDraft(s.slot, sched.selectedDate, s.variant)) {
        sessionStorage.removeItem(DIALOG_KEY);
        return null;
      }
      return s;
    } catch { return null; }
  }, [hasDraft, sched.selectedDate]);

  const [dialogState, setDialogState] = useState<DialogState>(() => loadDialogState());

  const openNewDialog = useCallback((slot: number, variant: string) => {
    const state: DialogState = {
      slot,
      variant: variant as "morning" | "afternoon",
      editAppointment: null,
      dialogResetKey: Date.now(),
    };
    sessionStorage.setItem(DIALOG_KEY, JSON.stringify(state));
    setDialogState(state);
    emitBentoReaction({
      mood: "concentrado",
      secondaryMood: "curioso",
      message: "Acompanhando agendamento...",
      durationMs: 2600,
    });
  }, []);

  const openEditDialog = useCallback((appt: Appointment, variant: string) => {
    const state: DialogState = {
      slot: appt.slot,
      variant: variant as "morning" | "afternoon",
      editAppointment: appt,
      dialogResetKey: Date.now(),
    };
    sessionStorage.setItem(DIALOG_KEY, JSON.stringify(state));
    setDialogState(state);
    emitBentoReaction({
      mood: "concentrado",
      secondaryMood: "pensativo",
      message: "Revisando agendamento...",
      durationMs: 2600,
    });
  }, []);

  const closeDialog = useCallback(() => {
    sessionStorage.removeItem(DIALOG_KEY);
    setDialogState(null);
    setPreselectedPatient(null);
  }, []);

  // Find which shift corresponds to the current dialog variant
  const dialogShift = useMemo(() => {
    if (!dialogState) return null;
    return shifts.find(s => s.label === dialogState.variant) ?? null;
  }, [dialogState, shifts]);

  const queryClient = useQueryClient();

  // Agenda filters
  const [agendaSearch, setAgendaSearch] = useState("");
  const [filterPsf, setFilterPsf] = useState<string>("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [filterPrinted, setFilterPrinted] = useState<string>("all");

  // Reset filters when date changes
  useEffect(() => {
    setAgendaSearch("");
    setFilterPsf("all");
    setFilterType("all");
    setFilterPrinted("all");
  }, [sched.selectedDate]);

  const todayKey = toLocalDateKey(new Date()) ?? "";
  const isToday = sched.selectedDate === todayKey;

  const shiftSelectedDay = (deltaDays: number) => {
    const d = parseValidLocalDate(sched.selectedDate);
    if (!d) return;
    d.setDate(d.getDate() + deltaDays);
    const key = toLocalDateKey(d);
    if (key) sched.setSelectedDate(key);
  };

  const handleToday = () => {
    if (todayKey) sched.setSelectedDate(todayKey);
  };

  // Mobile horizontal scroll date picker memo
  const mobileDays = useMemo(() => {
    const baseDate = parseValidLocalDate(sched.selectedDate);
    if (!baseDate) return [];
    
    const dayOfWeek = baseDate.getDay();
    const startOfWeek = new Date(baseDate);
    startOfWeek.setDate(baseDate.getDate() - dayOfWeek);
    
    const labels = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      const dateStr = toLocalDateKey(d);
      if (!dateStr) return null;
      
      return {
        dateStr,
        dayNum: d.getDate(),
        dayLabel: labels[i],
        isOccupied: (sched.appointmentCounts[dateStr] ?? 0) > 0
      };
    }).filter((d): d is NonNullable<typeof d> => !!d);
  }, [sched.selectedDate, sched.appointmentCounts]);

  const currentMonthLabel = useMemo(() => {
    return formatValidLocalDate(sched.selectedDate, "MMMM yyyy", "", { locale: ptBR });
  }, [sched.selectedDate]);

  const handlePrevWeek = () => {
    const d = parseValidLocalDate(sched.selectedDate);
    if (!d) return;
    d.setDate(d.getDate() - 7);
    const key = toLocalDateKey(d);
    if (key) sched.setSelectedDate(key);
  };

  const handleNextWeek = () => {
    const d = parseValidLocalDate(sched.selectedDate);
    if (!d) return;
    d.setDate(d.getDate() + 7);
    const key = toLocalDateKey(d);
    if (key) sched.setSelectedDate(key);
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["patients"] });
    queryClient.invalidateQueries({ queryKey: ["patients-stats"] });
    queryClient.invalidateQueries({ queryKey: ["health_units"] });
    queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    if (sched.selectedDate) sched.fetchAppointments();
  };

  const calendarDate = useMemo(() => parseValidLocalDate(sched.selectedDate) ?? undefined, [sched.selectedDate]);

  const handleCalendarSelect = (date: Date | undefined) => {
    if (!isValidDate(date)) return;
    const dateStr = toLocalDateKey(date);
    if (dateStr) sched.setSelectedDate(dateStr);
  };

  // Occupancy metrics
  const occupancyModifiers = useMemo(() => {
    const total = shifts.reduce((acc, s) => acc + (s.end_slot - s.start_slot + 1), 0) || 32;
    const low: Date[] = [];
    const medium: Date[] = [];
    const high: Date[] = [];
    const full: Date[] = [];
    Object.entries(sched.appointmentCounts).forEach(([d, count]) => {
      const date = parseValidLocalDate(d);
      if (!date) return;
      const ratio = count / total;
      if (count >= total) full.push(date);
      else if (ratio >= 0.8) high.push(date);
      else if (ratio >= 0.5) medium.push(date);
      else low.push(date);
    });
    return { low, medium, high, full };
  }, [sched.appointmentCounts, shifts]);

  const totalOccupied = sched.appointments.length;

  const { totalSlots, morningOccupied, afternoonOccupied, morningTotal, afternoonTotal } = useMemo(() => {
    const morningShift = shifts.find(s => s.label === "morning");
    const afternoonShift = shifts.find(s => s.label === "afternoon");

    const mTotal = morningShift ? (morningShift.end_slot - morningShift.start_slot + 1) : 16;
    const aTotal = afternoonShift ? (afternoonShift.end_slot - afternoonShift.start_slot + 1) : 16;
    const total = mTotal + aTotal;

    const mOcc = morningShift
      ? sched.appointments.filter(a => a.slot >= morningShift.start_slot && a.slot <= morningShift.end_slot).length
      : 0;
    const aOcc = afternoonShift
      ? sched.appointments.filter(a => a.slot >= afternoonShift.start_slot && a.slot <= afternoonShift.end_slot).length
      : 0;

    return {
      totalSlots: total,
      morningOccupied: mOcc,
      afternoonOccupied: aOcc,
      morningTotal: mTotal,
      afternoonTotal: aTotal
    };
  }, [shifts, sched.appointments]);

  // Distinct PSFs options
  const psfOptions = useMemo(() => {
    const set = new Set<string>();
    sched.appointments.forEach(a => {
      if (a.patients?.psf) set.add(a.patients.psf);
    });
    return Array.from(set).sort();
  }, [sched.appointments]);

  // Apply filters
  const filteredAppointments = useMemo(() => {
    const q = agendaSearch.trim().toLowerCase();
    return sched.appointments.filter(a => {
      if (filterPsf !== "all" && a.patients?.psf !== filterPsf) return false;
      if (filterType !== "all" && a.type !== filterType) return false;
      if (filterPrinted === "printed" && !a.printed) return false;
      if (filterPrinted === "not_printed" && a.printed) return false;
      if (q) {
        const nameMatch = (a.patients?.name || "").toLowerCase().includes(q);
        const susMatch = (a.patients?.sus_card || "").toLowerCase().includes(q);
        const psfMatch = (a.patients?.psf || "").toLowerCase().includes(q);
        const reasonMatch = (a.reason || "").toLowerCase().includes(q);
        if (!nameMatch && !susMatch && !psfMatch && !reasonMatch) return false;
      }
      return true;
    });
  }, [sched.appointments, agendaSearch, filterPsf, filterType, filterPrinted]);

  const hasActiveFilters = agendaSearch.trim().length > 0 || filterPsf !== "all" || filterType !== "all" || filterPrinted !== "all";
  const clearFilters = () => {
    setAgendaSearch("");
    setFilterPsf("all");
    setFilterType("all");
    setFilterPrinted("all");
  };

  const handleExport = () => {
    exportDayExcel(sched.selectedDate, sched.appointments, shifts);
    toast.success("Excel exportado com sucesso", {
      description: "O arquivo foi baixado para sua pasta de Downloads.",
    });
    emitBentoReaction({ mood: "orgulhoso", message: "Planilha baixada!" });
  };

  // Contextual reaction when operator switches tabs (skipping initial mount)
  const prevTabRef = useRef<Tab>(tab);
  useEffect(() => {
    if (prevTabRef.current === tab) return;
    prevTabRef.current = tab;
    const tabReactions: Partial<Record<Tab, { mood: LumaMood; secondaryMood?: LumaMood; message: string }>> = {
      agenda: { mood: "feliz", message: "De volta à Agenda" },
      pacientes: { mood: "curioso", message: "Abrindo Pacientes" },
      unidades: { mood: "orgulhoso", message: "Unidades de Saúde" },
      implanon: { mood: "curioso", secondaryMood: "concentrado", message: "Área do Implanon" },
      emprestimos: { mood: "pensativo", message: "Conferindo Empréstimos" },
    };
    const cfg = tabReactions[tab];
    if (cfg) {
      emitBentoReaction({ mood: cfg.mood, secondaryMood: cfg.secondaryMood, message: cfg.message, durationMs: 2200 });
    }
  }, [tab]);

  // Typing in agenda search makes Bento focus & look curious
  const wasSearchingRef = useRef(false);
  useEffect(() => {
    if (lumaOpen || bentoBubble) return;
    const isSearching = agendaSearch.trim().length > 0;
    if (isSearching && !wasSearchingRef.current) {
      wasSearchingRef.current = true;
      setLumaMood("concentrado");
      setBentoSecondaryMood("curioso");
    } else if (!isSearching && wasSearchingRef.current) {
      wasSearchingRef.current = false;
      setBentoSecondaryMood(null);
      setLumaMood("calm");
    }
  }, [agendaSearch, lumaOpen, bentoBubble]);

  // Alert reaction when the operator opens a 100% full day
  const lastFullDateNotifiedRef = useRef<string | null>(null);
  useEffect(() => {
    if (sched.loading || !sched.selectedDate) return;
    if (lastFullDateNotifiedRef.current === sched.selectedDate) return;
    if (totalSlots > 0 && totalOccupied >= totalSlots) {
      lastFullDateNotifiedRef.current = sched.selectedDate;
      emitBentoReaction({ mood: "surpreso", message: "Dia lotado!", durationMs: 3200 });
    } else {
      lastFullDateNotifiedRef.current = sched.selectedDate;
    }
  }, [sched.loading, sched.selectedDate, totalOccupied, totalSlots]);

  const getHeaderTitle = () => {
    switch (tab) {
      case "agenda":
        return sched.selectedDate ? formatDateFull(sched.selectedDate) : "Selecione uma data";
      case "pacientes":
        return "Pacientes";
      case "unidades":
        return "Unidades";
      case "emprestimos":
        return "Empréstimos";
      case "implanon":
        return "Implanon";
      default:
        return "Agenda";
    }
  };

  return (
    <>
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      {!isMobile && (
        <Sidebar
          activeTab={tab}
          onTabChange={(t) => setTab(t as Tab)}
          onSignOut={signOut}
        />
      )}
      
      {/* Main Content Area */}
      <main className="flex-1 flex flex-col overflow-hidden relative">
        
        {/* Mobile Top App Bar — Safe-area aware native iOS/Android header */}
        {isMobile && (
          <header
            className="w-full bg-card/95 backdrop-blur-md border-b border-border/80 shrink-0 z-30"
            style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
          >
            <div className="h-12 flex justify-between items-center px-4 gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/logo.png"
                  width={26}
                  height={26}
                  loading="lazy"
                  decoding="async"
                  className="w-6 h-6 object-contain shrink-0"
                  alt="Logo Saúde da Mulher"
                />
                <div className="min-w-0">
                  <h1 className="text-[16px] font-semibold tracking-tight text-foreground truncate leading-tight">
                    {tab === "agenda"
                      ? "Agenda"
                      : tab === "pacientes"
                        ? "Pacientes"
                        : tab === "unidades"
                          ? "Unidades"
                          : tab === "implanon"
                            ? "Implanon"
                            : tab === "emprestimos"
                              ? "Empréstimos"
                              : "Menu"}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {tab === "agenda" && !isToday && (
                  <button
                    type="button"
                    onClick={handleToday}
                    className="h-8 px-2.5 rounded-full text-xs font-semibold text-primary bg-primary/10 active:bg-primary/20 transition-colors"
                  >
                    Hoje
                  </button>
                )}
                {tab === "agenda" && (
                  <button
                    type="button"
                    onClick={handleExport}
                    aria-label="Exportar agenda do dia em Excel"
                    title="Exportar Excel"
                    className="h-9 w-9 rounded-full flex items-center justify-center text-foreground/80 active:bg-muted transition-colors"
                  >
                    <Download className="w-[18px] h-[18px]" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </header>
        )}

        {/* Desktop Header */}
        {!isMobile && (
          tab === "agenda" ? (
            <header className="h-16 w-full flex justify-between items-center gap-3 px-6 bg-card border-b border-border sticky top-0 z-40 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex items-center border border-border rounded-md bg-card shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-7 rounded-none rounded-l-md"
                    onClick={() => shiftSelectedDay(-1)}
                    title="Dia anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2.5 text-xs font-medium rounded-none border-x border-border"
                    onClick={handleToday}
                    disabled={isToday}
                  >
                    Hoje
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-7 rounded-none rounded-r-md"
                    onClick={() => shiftSelectedDay(1)}
                    title="Próximo dia"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
                <h2 className="text-base lg:text-lg font-semibold text-foreground leading-tight truncate">
                  {sched.selectedDate ? formatDateFull(sched.selectedDate) : "Selecione uma data"}
                </h2>
              </div>
              
              <div className="flex items-center gap-2 shrink-0">
                {!!sched.selectedDate && (
                  <>
                    <div className="relative w-44 xl:w-52">
                      <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        value={agendaSearch}
                        onChange={(e) => setAgendaSearch(e.target.value)}
                        placeholder="Buscar no dia..."
                        className="h-8 pl-8 pr-7 text-xs bg-card"
                      />
                      {agendaSearch && (
                        <button
                          type="button"
                          onClick={() => setAgendaSearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label="Limpar busca"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center bg-muted/60 rounded-lg p-0.5 border border-border">
                      <Select value={filterPsf} onValueChange={setFilterPsf}>
                        <SelectTrigger
                          aria-label="Filtrar por PSF"
                          className="h-7 text-xs w-[118px] border-0 bg-transparent shadow-none font-medium text-foreground focus:ring-0 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SelectValue placeholder="Todos PSF" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos PSF</SelectItem>
                          {psfOptions.map((p) => (
                            <SelectItem key={p} value={p}>{p}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <div className="h-4 w-px bg-border" />

                      <Select value={filterType} onValueChange={setFilterType}>
                        <SelectTrigger
                          aria-label="Filtrar por tipo de consulta"
                          className="h-7 text-xs w-[110px] border-0 bg-transparent shadow-none font-medium text-foreground focus:ring-0 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SelectValue placeholder="Todos tipos" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos tipos</SelectItem>
                          <SelectItem value="NORMAL">Normal</SelectItem>
                          <SelectItem value="RETORNO">Retorno</SelectItem>
                        </SelectContent>
                      </Select>

                      <div className="h-4 w-px bg-border" />

                      <Select value={filterPrinted} onValueChange={setFilterPrinted}>
                        <SelectTrigger
                          aria-label="Filtrar por status de impressão"
                          className="h-7 text-xs w-[112px] border-0 bg-transparent shadow-none font-medium text-foreground focus:ring-0 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SelectValue placeholder="Todos status" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos status</SelectItem>
                          <SelectItem value="printed">Impressos</SelectItem>
                          <SelectItem value="not_printed">Pendentes</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {hasActiveFilters && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearFilters}
                        className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                        title="Limpar filtros"
                      >
                        <X className="w-3.5 h-3.5" />
                        Limpar
                      </Button>
                    )}
                  </>
                )}

                <Button
                  size="sm"
                  onClick={handleExport}
                  className="gap-2 font-medium shrink-0"
                >
                  <Download className="w-4 h-4" />
                  Exportar Dados
                </Button>
              </div>
            </header>
          ) : (
            <header className="flex justify-between items-center h-16 w-full px-6 border-b border-border bg-card sticky top-0 z-40 shrink-0">
              <h2 className="text-lg font-semibold text-foreground">
                {getHeaderTitle()}
              </h2>
              
              <div className="flex items-center gap-3">
              </div>
            </header>
          )
        )}

        {/* Agenda tab */}
        {tab === "agenda" && (
          isMobile ? (
            /* MOBILE AGENDA VIEW — Native calendar strip + grouped slots */
            <div className="flex-1 min-h-0 flex flex-col w-full max-w-full overflow-hidden bg-background">
              {/* Fixed Native Week Strip (grid-cols-7, never clips Saturday) */}
              <div className="bg-card border-b border-border/80 px-3 pt-2 pb-2.5 shrink-0">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[13px] capitalize font-semibold text-foreground tracking-tight">
                    {currentMonthLabel}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="text-xs font-medium text-muted-foreground tabular-nums mr-1">
                      {totalOccupied}/{totalSlots || 32} vagas
                    </span>
                    <button
                      type="button"
                      onClick={handlePrevWeek}
                      className="h-8 w-8 flex items-center justify-center rounded-full text-foreground/80 active:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Semana anterior"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextWeek}
                      className="h-8 w-8 flex items-center justify-center rounded-full text-foreground/80 active:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Próxima semana"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 w-full">
                  {mobileDays.map((day) => {
                    const isSelected = day.dateStr === sched.selectedDate;
                    const isDayToday = day.dateStr === todayKey;
                    return (
                      <button
                        type="button"
                        key={day.dateStr}
                        aria-pressed={isSelected}
                        aria-label={`${day.dayLabel}, dia ${day.dayNum}`}
                        onClick={() => sched.setSelectedDate(day.dateStr)}
                        className={cn(
                          "flex flex-col items-center justify-center h-[52px] rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isSelected
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : isDayToday
                              ? "bg-primary/10 text-primary"
                              : "text-foreground active:bg-muted"
                        )}
                      >
                        <span
                          className={cn(
                            "text-[10px] font-semibold tracking-wide leading-none",
                            isSelected
                              ? "text-primary-foreground/85"
                              : isDayToday
                                ? "text-primary"
                                : "text-muted-foreground"
                          )}
                        >
                          {day.dayLabel}
                        </span>
                        <span className="text-[15px] font-semibold tabular-nums leading-tight mt-1">
                          {day.dayNum}
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "w-1 h-1 rounded-full mt-0.5 transition-opacity",
                            day.isOccupied
                              ? isSelected
                                ? "bg-primary-foreground/90 opacity-100"
                                : "bg-slot-printed-accent opacity-100"
                              : "opacity-0"
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Agenda Body */}
              <div
                className="flex-1 min-h-0 overflow-y-auto w-full max-w-full overflow-x-hidden px-3 pt-3 space-y-3 [-webkit-overflow-scrolling:touch]"
                style={{ paddingBottom: "calc(5.25rem + env(safe-area-inset-bottom, 0px))" }}
              >
                {/* Segmented Control (iOS-style) + subtle occupancy progress */}
                <div className="space-y-2">
                  <div
                    role="tablist"
                    aria-label="Selecionar turno"
                    className="grid grid-cols-2 bg-muted/90 p-1 rounded-xl"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mobileShift === "morning"}
                      onClick={() => setMobileShift("morning")}
                      className={cn(
                        "h-9 rounded-[9px] font-semibold text-[13px] flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        mobileShift === "morning"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground"
                      )}
                    >
                      <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Manhã</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-70">
                        {morningOccupied}/{morningTotal}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mobileShift === "afternoon"}
                      onClick={() => setMobileShift("afternoon")}
                      className={cn(
                        "h-9 rounded-[9px] font-semibold text-[13px] flex items-center justify-center gap-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        mobileShift === "afternoon"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground"
                      )}
                    >
                      <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tarde</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-70">
                        {afternoonOccupied}/{afternoonTotal}
                      </span>
                    </button>
                  </div>

                  {/* Compact iOS-style search bar */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <Input
                      value={agendaSearch}
                      onChange={(e) => setAgendaSearch(e.target.value)}
                      placeholder="Buscar paciente no dia..."
                      aria-label="Buscar paciente no dia"
                      className="h-10 pl-9 pr-9 rounded-xl bg-card border-border/80 text-sm shadow-none"
                    />
                    {agendaSearch && (
                      <button
                        type="button"
                        onClick={() => setAgendaSearch("")}
                        className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-muted-foreground active:text-foreground"
                        aria-label="Limpar busca"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Turn Content List */}
                {shifts.filter(s => s.label === mobileShift).map(shift => (
                  <div key={shift.id} className="bg-transparent">
                    <SlotPanel
                      title={shift.display_title}
                      slots={Array.from({ length: shift.end_slot - shift.start_slot + 1 }, (_, i) => i + shift.start_slot)}
                      appointments={filteredAppointments}
                      date={sched.selectedDate}
                      variant={shift.label as any}
                      defaultTime={shift.default_time}
                      vacancies={shift.end_slot - shift.start_slot + 1}
                      onAdd={sched.addAppointment}
                      onRemove={sched.removeAppointment}
                      onPatientsChanged={handleRefresh}
                      onRefresh={() => sched.fetchAppointments()}
                      onUpdateTime={sched.updateAppointmentTime}
                      onUpdateAppointment={sched.updateAppointment}
                      onOpenNewDialog={openNewDialog}
                      onOpenEditDialog={openEditDialog}
                      isLoading={sched.loading}
                      isError={sched.isError}
                      isFiltered={hasActiveFilters}
                      onClearFilters={clearFilters}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* DESKTOP AGENDA VIEW — Side by Side */
            <div className="flex flex-1 overflow-hidden p-4 gap-4 bg-background">
              {/* LEFT: Calendar + Resumo */}
              <section className="flex-shrink-0 flex flex-col gap-4 overflow-y-auto no-scrollbar" style={{ width: "280px" }}>
                
                {/* CALENDAR CARD */}
                <Card className="border-border shadow-none">
                  <CardContent className="p-4">
                    <ErrorBoundary>
                      <CalendarUI
                        mode="single"
                        selected={calendarDate}
                        onSelect={handleCalendarSelect}
                        locale={ptBR}
                        modifiers={{
                          occLow: occupancyModifiers.low,
                          occMedium: occupancyModifiers.medium,
                          occHigh: occupancyModifiers.high,
                          occFull: occupancyModifiers.full,
                        }}
                        modifiersClassNames={{
                          occLow: "occLow",
                          occMedium: "occMedium",
                          occHigh: "occHigh",
                          occFull: "occFull",
                        }}
                        className="w-full p-0"
                      />
                    </ErrorBoundary>

                    {/* Legend */}
                    <div className="mt-4 pt-3 border-t border-border flex flex-wrap gap-2 justify-between">
                      {[
                        { color: "bg-slot-printed-accent", label: "Baixa" },
                        { color: "bg-slot-pending-accent", label: "Média" },
                        { color: "bg-slot-overdue-accent", label: "Alta" },
                        { color: "bg-primary", label: "Lotado" },
                      ].map(({ color, label }) => (
                        <div key={label} className="flex items-center gap-1.5">
                          <span aria-hidden="true" className={cn("w-2 h-2 rounded-full", color)} />
                          <span className="text-xs text-muted-foreground">{label}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* OCCUPATION SUMMARY CARD */}
                <Card className="border-border shadow-none">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-xs font-semibold text-foreground">Resumo do dia</h3>
                      <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                        {Math.round((totalOccupied / (totalSlots || 32)) * 100)}%
                      </span>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-2xl font-bold tabular-nums text-foreground">{totalOccupied}</span>
                        <span className="text-xs text-muted-foreground">de {totalSlots || 32} vagas ocupadas</span>
                      </div>
                      <Progress
                        value={Math.min(100, Math.round((totalOccupied / (totalSlots || 32)) * 100))}
                        className="h-1.5"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border text-xs">
                      <div>
                        <span className="text-muted-foreground block">Manhã</span>
                        <span className="font-semibold tabular-nums text-foreground">{morningOccupied}/{morningTotal}</span>
                        <span className="text-[11px] text-muted-foreground ml-1">({morningTotal - morningOccupied} livres)</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block">Tarde</span>
                        <span className="font-semibold tabular-nums text-foreground">{afternoonOccupied}/{afternoonTotal}</span>
                        <span className="text-[11px] text-muted-foreground ml-1">({afternoonTotal - afternoonOccupied} livres)</span>
                      </div>
                    </div>
                    {totalOccupied > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border text-xs tabular-nums">
                        <span className="text-slot-printed-accent font-medium">
                          {sched.appointments.filter((a) => a.printed).length} impressas
                        </span>
                        <span className="text-slot-pending-accent font-medium">
                          {sched.appointments.filter((a) => !a.printed).length} pendentes
                        </span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </section>

              {/* RIGHT: Slot panels side-by-side */}
              <section className="flex-1 flex flex-col overflow-hidden gap-4">
                <div className="flex-1 flex overflow-hidden gap-4 xl:gap-5">
                  {shifts.map(shift => (
                    <article key={shift.id} className="flex-1 flex flex-col bg-transparent overflow-hidden">
                    <SlotPanel
                        title={shift.display_title}
                        slots={Array.from({ length: shift.end_slot - shift.start_slot + 1 }, (_, i) => i + shift.start_slot)}
                        appointments={filteredAppointments}
                        date={sched.selectedDate}
                        variant={shift.label as any}
                        defaultTime={shift.default_time}
                        vacancies={shift.end_slot - shift.start_slot + 1}
                        onAdd={sched.addAppointment}
                        onRemove={sched.removeAppointment}
                        onPatientsChanged={handleRefresh}
                        onRefresh={() => sched.fetchAppointments()}
                        onUpdateTime={sched.updateAppointmentTime}
                        onUpdateAppointment={sched.updateAppointment}
                        onOpenNewDialog={openNewDialog}
                        onOpenEditDialog={openEditDialog}
                        isLoading={sched.loading}
                        isError={sched.isError}
                        isFiltered={hasActiveFilters}
                        onClearFilters={clearFilters}
                      />
                    </article>
                  ))}
                </div>
              </section>
            </div>
          )
        )}

        {/* Patients tab */}
        {tab === "pacientes" && (
          <div className="flex-1 min-h-0 overflow-hidden p-0 md:p-5 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-5 flex flex-col">
            <div className="flex-1 min-h-0 w-full bg-card rounded-none md:rounded-xl border-0 md:border border-border md:shadow-sm overflow-hidden flex flex-col">
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>}>
                <PatientManager onGetHistory={sched.getPatientHistory} />
              </Suspense>
            </div>
          </div>
        )}

        {/* Health Units tab */}
        {tab === "unidades" && (
          <div className="flex-1 min-h-0 overflow-hidden p-0 md:p-5 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-5 flex flex-col">
            <div className="flex-1 min-h-0 w-full bg-card rounded-none md:rounded-xl border-0 md:border border-border md:shadow-sm overflow-hidden flex flex-col">
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>}>
                <HealthUnitsManager />
              </Suspense>
            </div>
          </div>
        )}

        {/* Implanon tab */}
        {tab === "implanon" && (
          <div className="flex-1 min-h-0 overflow-hidden p-0 md:p-5 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-5 flex flex-col">
            <div className="flex-1 min-h-0 w-full bg-card rounded-none md:rounded-xl border-0 md:border border-border md:shadow-sm overflow-hidden flex flex-col">
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>}>
                <ImplanonManager />
              </Suspense>
            </div>
          </div>
        )}

        {/* Loans tab */}
        {tab === "emprestimos" && (
          <div className="flex-1 min-h-0 overflow-hidden p-0 md:p-5 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-5 flex flex-col">
            <div className="flex-1 min-h-0 w-full bg-card rounded-none md:rounded-xl border-0 md:border border-border md:shadow-sm overflow-hidden flex flex-col">
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>}>
                <LoanManager />
              </Suspense>
            </div>
          </div>
        )}

        {/* MOBILE MENU TAB */}
        {tab === "menu" && isMobile && (
          <div
            className="flex-1 overflow-auto p-4 space-y-4 bg-background [-webkit-overflow-scrolling:touch]"
            style={{ paddingBottom: "calc(5.25rem + env(safe-area-inset-bottom, 0px))" }}
          >
            {/* User Profile Card */}
            <div className="bg-card rounded-xl border border-border p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-semibold text-sm shrink-0">
                {profileName ? profileName.substring(0, 2).toUpperCase() : <User className="w-5 h-5" />}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-sm text-foreground truncate">{profileName || "Administradora"}</h3>
                <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                <span className="inline-block text-[11px] font-medium px-2 py-0.5 bg-slot-printed-bg text-slot-printed-accent border border-slot-printed-border rounded-md mt-1">
                  Equipe Portal Clínico
                </span>
              </div>
            </div>

            {/* Team & Access Management Section */}
            <div>
              <p className="text-xs font-medium text-muted-foreground px-1 mb-2">Equipe e acessos</p>
              <div className="bg-card rounded-xl border border-border overflow-hidden divide-y divide-border">
                <button
                  type="button"
                  onClick={() => setTeamOpen(true)}
                  className="w-full text-left p-3.5 hover:bg-muted/50 active:bg-muted transition-colors flex items-center justify-between font-medium text-sm text-foreground"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </div>
                    <span>Gerenciar equipe e convites</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {pendingTeamCount > 0 ? (
                      <span className="bg-destructive text-destructive-foreground text-[11px] font-medium px-2 py-0.5 rounded-full tabular-nums">
                        {pendingTeamCount} pendente{pendingTeamCount > 1 ? "s" : ""}
                      </span>
                    ) : (
                      <ChevronLeft className="w-4 h-4 rotate-180 text-muted-foreground" />
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTab("unidades")}
                  className="w-full text-left p-3.5 hover:bg-muted/50 active:bg-muted transition-colors flex items-center justify-between font-medium text-sm text-foreground"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-slot-printed-bg text-slot-printed-accent flex items-center justify-center">
                      <Building className="w-4 h-4" />
                    </div>
                    <span>Unidades de Saúde (PSF/UBS)</span>
                  </div>
                  <ChevronLeft className="w-4 h-4 rotate-180 text-muted-foreground" />
                </button>
              </div>
            </div>

            {/* Clinical Services Section */}
            <div>
              <p className="text-xs font-medium text-muted-foreground px-1 mb-2">Serviços clínicos</p>
              <div className="bg-card rounded-xl border border-border overflow-hidden divide-y divide-border">
                <button
                  type="button"
                  onClick={() => setTab("emprestimos")}
                  className="w-full text-left p-3.5 hover:bg-muted/50 active:bg-muted transition-colors flex items-center justify-between font-medium text-sm text-foreground"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-slot-pending-bg text-slot-pending-accent flex items-center justify-center">
                      <HandCoins className="w-4 h-4" />
                    </div>
                    <span>Controle de empréstimos</span>
                  </div>
                  <ChevronLeft className="w-4 h-4 rotate-180 text-muted-foreground" />
                </button>

                <button
                  type="button"
                  onClick={() => setTab("implanon")}
                  className="w-full text-left p-3.5 hover:bg-muted/50 active:bg-muted transition-colors flex items-center justify-between font-medium text-sm text-foreground"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-slot-printed-bg text-slot-printed-accent flex items-center justify-center">
                      <Syringe className="w-4 h-4" />
                    </div>
                    <span>Implanon</span>
                  </div>
                  <ChevronLeft className="w-4 h-4 rotate-180 text-muted-foreground" />
                </button>
              </div>
            </div>

            {/* Logout Button */}
            <div className="pt-2">
              <button
                type="button"
                onClick={signOut}
                className="w-full p-3.5 rounded-xl bg-card border border-destructive/30 text-destructive hover:bg-destructive/5 transition-colors flex items-center justify-center gap-2 font-medium text-sm"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair da conta</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* InviteLink dialog - available from menu tab */}
      <InviteLink open={teamOpen} onOpenChange={setTeamOpen} />

      {/* Mobile Bottom Navigation Bar — Native iOS/Android Tab Bar */}
      {isMobile && (
        <nav
          aria-label="Navegação principal"
          className="fixed bottom-0 left-0 right-0 z-50 bg-card/95 backdrop-blur-lg border-t border-border/80"
          style={{ paddingBottom: "max(0.4rem, env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="grid grid-cols-4 items-center px-2 pt-1.5">
            <button
              type="button"
              onClick={() => setTab("agenda")}
              aria-current={tab === "agenda" ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center min-h-[46px] rounded-xl transition-colors active:scale-95",
                tab === "agenda" ? "text-primary" : "text-muted-foreground"
              )}
            >
              <CalendarDays className="w-[22px] h-[22px]" strokeWidth={tab === "agenda" ? 2.25 : 1.75} aria-hidden="true" />
              <span className={cn("text-[10px] leading-none mt-1", tab === "agenda" ? "font-semibold" : "font-medium")}>
                Agenda
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab("pacientes")}
              aria-current={tab === "pacientes" ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center min-h-[46px] rounded-xl transition-colors active:scale-95",
                tab === "pacientes" ? "text-primary" : "text-muted-foreground"
              )}
            >
              <Users className="w-[22px] h-[22px]" strokeWidth={tab === "pacientes" ? 2.25 : 1.75} aria-hidden="true" />
              <span className={cn("text-[10px] leading-none mt-1", tab === "pacientes" ? "font-semibold" : "font-medium")}>
                Pacientes
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab("unidades")}
              aria-current={tab === "unidades" ? "page" : undefined}
              className={cn(
                "flex flex-col items-center justify-center min-h-[46px] rounded-xl transition-colors active:scale-95",
                tab === "unidades" ? "text-primary" : "text-muted-foreground"
              )}
            >
              <Building className="w-[22px] h-[22px]" strokeWidth={tab === "unidades" ? 2.25 : 1.75} aria-hidden="true" />
              <span className={cn("text-[10px] leading-none mt-1", tab === "unidades" ? "font-semibold" : "font-medium")}>
                Unidades
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab("menu")}
              aria-current={tab === "menu" || tab === "implanon" || tab === "emprestimos" ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center min-h-[46px] rounded-xl transition-colors active:scale-95",
                tab === "menu" || tab === "implanon" || tab === "emprestimos" ? "text-primary" : "text-muted-foreground"
              )}
            >
              <div className="relative">
                <Menu className="w-[22px] h-[22px]" strokeWidth={tab === "menu" || tab === "implanon" || tab === "emprestimos" ? 2.25 : 1.75} aria-hidden="true" />
                {pendingTeamCount > 0 && (
                  <span
                    aria-label={`${pendingTeamCount} solicitações pendentes`}
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-destructive ring-2 ring-card"
                  />
                )}
              </div>
              <span className={cn("text-[10px] leading-none mt-1", tab === "menu" || tab === "implanon" || tab === "emprestimos" ? "font-semibold" : "font-medium")}>
                Menu
              </span>
            </button>
          </div>
        </nav>
      )}
    </div>

      {/* AppointmentDialog lives OUTSIDE the tab conditional so it never unmounts
          when the user switches to Pacientes/Unidades tabs */}
      {dialogState && dialogShift && (
        <AppointmentDialog
          key={dialogState.dialogResetKey}
          open={true}
          onClose={closeDialog}
          slot={dialogState.slot}
          date={sched.selectedDate}
          variant={dialogState.variant}
          defaultTime={dialogShift.default_time}
          title={dialogShift.display_title}
          onAdd={sched.addAppointment}
          onPatientsChanged={handleRefresh}
          editAppointment={dialogState.editAppointment}
          onUpdate={sched.updateAppointment}
          preselectedPatient={preselectedPatient}
        />
      )}

      {/* Draggable Floating Bento 3D (AssistiveTouch / Mercado Pago style) */}
      {!lumaOpen && (
        <BentoDraggableDock
          mood={lumaMood}
          secondaryMood={bentoSecondaryMood}
          bubble={bentoBubble}
          isMobile={isMobile}
          onOpen={() => setLumaOpen(true)}
          onSideChange={setBentoSide}
        />
      )}

      {/* Bento 3D AI Companion Chat */}
      <LumaAssistant
        open={lumaOpen}
        onOpenChange={setLumaOpen}
        mood={lumaMood}
        onMoodChange={setLumaMood}
        selectedDate={sched.selectedDate}
        activeTab={tab}
        isMobile={isMobile}
        side={bentoSide}
      />
    </>
  );
}
