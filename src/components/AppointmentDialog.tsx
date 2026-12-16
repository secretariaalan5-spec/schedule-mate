import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, CalendarClock, CheckCircle2, History, UserPlus, X } from "lucide-react";
import type { Patient, Appointment } from "@/hooks/useScheduling";
import { formatDateBR } from "@/hooks/useScheduling";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { syncPatientRegistry, resolveOrCreatePatient, normalizePatientName } from "@/lib/patientRegistry";
import { usePatients } from "@/hooks/usePatients";
import { useDebounce } from "@/hooks/use-debounce";
import { useHealthUnits } from "@/hooks/useHealthUnits";
import { useAppointmentDraft } from "@/hooks/useAppointmentDraft";
import { parseValidLocalDate } from "@/lib/dateUtils";

interface Props {
  open: boolean;
  onClose: () => void;
  slot: number;
  date: string;
  variant: "morning" | "afternoon";
  defaultTime: string;
  title: string;
  onAdd: (slot: number, date: string, patientId: string, reason: string, type: string, scheduleTime?: string) => Promise<boolean>;
  onPatientsChanged: () => void;
  editAppointment?: Appointment | null;
  onUpdate?: (id: string, updates: { reason?: string; type?: string; schedule_time?: string; patient_id?: string; printed?: boolean }) => void;
  preselectedPatient?: Patient | null;
}

interface LastAppointmentInfo {
  id: string;
  date: string;
  schedule_time: string | null;
  type: string;
  reason: string | null;
  slot: number;
}

function formatRelativeDays(dateStr: string): string | null {
  const target = parseValidLocalDate(dateStr);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "hoje";
  if (diffDays === 1) return "ontem";
  if (diffDays > 1) return `há ${diffDays} dias`;
  if (diffDays === -1) return "amanhã";
  return `em ${Math.abs(diffDays)} dias`;
}

export default function AppointmentDialog({ open, onClose, slot, date, variant, defaultTime, title, onAdd, onPatientsChanged, editAppointment, onUpdate, preselectedPatient }: Props) {
  const isEditing = !!editAppointment;
  const { saveDraft, loadDraft, clearDraft } = useAppointmentDraft();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 200);
  const effectiveSearch = debouncedSearch.trim().length >= 2 ? debouncedSearch.trim() : "";
  const { patients: searchResults, isLoading: isSearching } = usePatients(effectiveSearch);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(preselectedPatient || null);
  const [name, setName] = useState(preselectedPatient?.name || "");
  const [susCard, setSusCard] = useState(preselectedPatient?.sus_card || "");
  const [dob, setDob] = useState(preselectedPatient?.dob || "");
  const [psf, setPsf] = useState(preselectedPatient?.psf || "");
  const [reason, setReason] = useState("");
  const [type, setType] = useState("NORMAL");
  const [scheduleTime, setScheduleTime] = useState(defaultTime);
  const [loading, setLoading] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [activeSearchField, setActiveSearchField] = useState<"name" | "susCard" | "dob" | null>(null);
  const [patientMonthAppointments, setPatientMonthAppointments] = useState<Appointment[]>([]);
  const [lastAppointment, setLastAppointment] = useState<LastAppointmentInfo | null>(null);
  const [loadingLastAppointment, setLoadingLastAppointment] = useState(false);
  const [lastDateByPatientId, setLastDateByPatientId] = useState<Record<string, string>>({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [monthPatientIds, setMonthPatientIds] = useState<Set<string>>(new Set());
  const nameInputRef = useRef<HTMLInputElement>(null);
  const lastLookupRef = useRef(0);
  const { data: healthUnits = [] } = useHealthUnits();

  // When a patient is selected, check for existing appointments this month and latest appointment overall
  const checkPatientHistory = useCallback(async (patientId: string) => {
    const requestId = ++lastLookupRef.current;
    setLoadingLastAppointment(true);

    const queries: Promise<void>[] = [];

    if (parseValidLocalDate(date)) {
      const monthStart = date.substring(0, 7) + "-01";
      const month = parseInt(date.substring(5, 7));
      const year = parseInt(date.substring(0, 4));
      const lastDay = new Date(year, month, 0).getDate();
      const monthEnd = date.substring(0, 7) + "-" + String(lastDay).padStart(2, "0");

      queries.push(
        Promise.resolve(
          supabase
            .from("appointments")
            .select("*, patients(*)")
            .eq("patient_id", patientId)
            .gte("date", monthStart)
            .lte("date", monthEnd)
            .order("date")
        ).then(({ data }) => {
          if (requestId !== lastLookupRef.current) return;
          setPatientMonthAppointments((data as any) || []);
        })
      );
    }

    queries.push(
      Promise.resolve(
        supabase
          .from("appointments")
          .select("id, date, schedule_time, type, reason, slot")
          .eq("patient_id", patientId)
          .order("date", { ascending: false })
          .limit(5)
      ).then(({ data }) => {
        if (requestId !== lastLookupRef.current) return;
        const list = ((data as LastAppointmentInfo[]) || []).filter(
          (a) => !editAppointment || a.id !== editAppointment.id
        );
        setLastAppointment(list[0] ?? null);
      })
    );

    await Promise.all(queries);
    if (requestId === lastLookupRef.current) {
      setLoadingLastAppointment(false);
    }
  }, [date, editAppointment]);

  // ----- Draft persistence: restore on open (new appointments only) -----
  useEffect(() => {
    if (!open || isEditing) return;
    const draft = loadDraft(slot, date, variant);
    if (!draft) return;
    // Only restore if there is meaningful content
    if (!draft.name && !draft.susCard && !draft.reason) return;
    setName(draft.name);
    setSusCard(draft.susCard);
    setDob(draft.dob);
    setPsf(draft.psf);
    setReason(draft.reason);
    setType(draft.type);
    setScheduleTime(draft.scheduleTime);
    setSelectedPatient(draft.selectedPatient);
    if (draft.name) setSearch(draft.name);
    if (draft.selectedPatient) checkPatientHistory(draft.selectedPatient.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ----- Draft persistence: save on every field change (new appointments only) -----
  useEffect(() => {
    if (!open || isEditing) return;
    saveDraft({ slot, date, variant, name, susCard, dob, psf, reason, type, scheduleTime, selectedPatientId: selectedPatient?.id ?? null, selectedPatient });
  }, [open, isEditing, slot, date, variant, name, susCard, dob, psf, reason, type, scheduleTime, selectedPatient, saveDraft]);

  // Load patient_ids already booked this month — used to flag duplicates inside dropdown
  useEffect(() => {
    if (!open) return;
    if (!parseValidLocalDate(date)) return;
    const monthStart = date.substring(0, 7) + "-01";
    const month = parseInt(date.substring(5, 7));
    const year = parseInt(date.substring(0, 4));
    const lastDay = new Date(year, month, 0).getDate();
    const monthEnd = date.substring(0, 7) + "-" + String(lastDay).padStart(2, "0");
    supabase
      .from("appointments")
      .select("patient_id")
      .gte("date", monthStart)
      .lte("date", monthEnd)
      .then(({ data }) => {
        setMonthPatientIds(new Set((data ?? []).map((d: any) => d.patient_id)));
      });
  }, [open, date]);

  // Check history if a patient is preselected
  useEffect(() => {
    if (preselectedPatient && open) {
      checkPatientHistory(preselectedPatient.id);
    }
  }, [preselectedPatient, open, checkPatientHistory]);

  // Pre-fill when editing
  useEffect(() => {
    if (editAppointment) {
      const pt = editAppointment.patients;
      if (pt) {
        setSelectedPatient(pt);
        setSearch(pt.name);
        setName(pt.name);
        setSusCard(pt.sus_card || "");
        setDob(pt.dob || "");
        setPsf(pt.psf || "");
        checkPatientHistory(pt.id);
      }
      setReason(editAppointment.reason || "");
      setType(editAppointment.type || "NORMAL");
      setScheduleTime(editAppointment.schedule_time || defaultTime);
    }
  }, [editAppointment, defaultTime, checkPatientHistory]);

  const variantLabel = title;

  // Sort: exact > starts-with > contains
  const filtered = useMemo(() => {
    if (!effectiveSearch || isEditing) return [];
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
      .slice(0, 15);
  }, [searchResults, effectiveSearch, isEditing]);

  useEffect(() => { setActiveIndex(0); }, [filtered]);

  // Load latest appointment date for visible dropdown patients
  useEffect(() => {
    if (!open || filtered.length === 0) return;
    let cancelled = false;
    const ids = filtered.map((p) => p.id);
    supabase
      .from("appointments")
      .select("patient_id, date")
      .in("patient_id", ids)
      .order("date", { ascending: false })
      .then(({ data }) => {
        if (cancelled || !data) return;
        const map: Record<string, string> = {};
        for (const row of data as { patient_id: string; date: string }[]) {
          if (!map[row.patient_id]) {
            map[row.patient_id] = row.date;
          }
        }
        setLastDateByPatientId((prev) => ({ ...prev, ...map }));
      });
    return () => {
      cancelled = true;
    };
  }, [open, filtered]);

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
        <mark className="bg-primary/20 text-primary rounded px-0.5">{text.slice(i, i + q.length)}</mark>
        {text.slice(i + q.length)}
      </>
    );
  };

  const selectPatient = (p: Patient) => {
    setSelectedPatient(p);
    setName(p.name);
    setSusCard(p.sus_card || "");
    setDob(p.dob || "");
    setPsf(p.psf || "");
    setSearch(p.name);
    setShowResults(false);
    setActiveSearchField(null);
    checkPatientHistory(p.id);
  };

  const clearSelectedPatient = () => {
    setSelectedPatient(null);
    setName("");
    setSusCard("");
    setDob("");
    setPsf("");
    setSearch("");
    setPatientMonthAppointments([]);
    setLastAppointment(null);
    setShowResults(false);
    setActiveSearchField(null);
    setTimeout(() => nameInputRef.current?.focus(), 0);
  };

  const renderSearchResults = (field: "name" | "susCard" | "dob") => {
    // Once a patient is already linked, completing SUS/DOB edits their record instead of searching for a new patient
    if (selectedPatient && field !== "name") return null;
    if (!showResults || activeSearchField !== field || !effectiveSearch) return null;

    return (
      <ScrollArea className="absolute z-50 top-full left-0 right-0 bg-background border rounded-md shadow-lg mt-1 max-h-64">
        {isSearching ? (
          <div className="px-3 py-4 text-sm text-center text-muted-foreground">Buscando...</div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-4 text-sm text-center text-muted-foreground">
            Nenhuma paciente encontrada. Ao salvar, um novo cadastro será criado.
          </div>
        ) : (
          filtered.map((p, idx) => {
            const age = calcAge(p.dob);
            const hasMonth = monthPatientIds.has(p.id);
            const isActive = idx === activeIndex;
            return (
              <div
                key={p.id}
                className={`px-3 py-2 text-sm cursor-pointer transition-colors flex items-center justify-between ${isActive ? "bg-primary/15" : "hover:bg-primary/10"}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectPatient(p);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
              >
                <div className="flex flex-col">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium">{highlight(p.name, effectiveSearch)}</span>
                    {age !== null && (
                      <span className="text-[10px] font-semibold bg-muted text-muted-foreground px-1.5 py-0.5 rounded">{age}a</span>
                    )}
                    {p.psf && <span className="text-xs text-muted-foreground">({p.psf})</span>}
                    {hasMonth && (
                      <span className="text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <CalendarClock className="w-2.5 h-2.5" /> já no mês
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    {p.dob && (
                      <span className="text-xs text-muted-foreground">
                        Nasc: {formatDateBR(p.dob)}
                      </span>
                    )}
                    {lastDateByPatientId[p.id] && (
                      <span className="text-[11px] font-medium text-primary/90 tabular-nums">
                        Última: {formatDateBR(lastDateByPatientId[p.id])}
                      </span>
                    )}
                  </div>
                </div>
                {p.sus_card && (
                  <span className="text-xs text-muted-foreground font-mono">{p.sus_card}</span>
                )}
              </div>
            );
          })
        )}
      </ScrollArea>
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showResults || filtered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(i => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(i => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      selectPatient(filtered[activeIndex]);
    } else if (e.key === "Escape") {
      setShowResults(false);
    }
  };

  const psfOptions = useMemo(() => {
    const names = healthUnits.map((u) => u.name);
    if (psf && !names.some((n) => n.toUpperCase() === psf.trim().toUpperCase())) {
      return [psf, ...names];
    }
    return names;
  }, [healthUnits, psf]);

  const resolvedPsfValue = useMemo(() => {
    if (!psf) return "";
    const exact = healthUnits.find((u) => u.name.toUpperCase() === psf.trim().toUpperCase());
    return exact ? exact.name : psf;
  }, [healthUnits, psf]);

  const originalEditPsf = (editAppointment?.patients?.psf || "").trim().toUpperCase();
  const hasPsfChangedInEdit =
    isEditing &&
    Boolean(resolvedPsfValue.trim()) &&
    resolvedPsfValue.trim().toUpperCase() !== originalEditPsf;

  const handleSave = async () => {
    if (!name.trim()) return;
    setLoading(true);

    const matchedUnit = healthUnits.find(
      (u) => u.name.toUpperCase() === psf.trim().toUpperCase()
    );
    const normalizedPsf = matchedUnit?.name || psf.trim() || null;

    if (isEditing && onUpdate) {
      const editPatientId = editAppointment?.patient_id || selectedPatient?.id;
      const psfChanged =
        Boolean(normalizedPsf) &&
        normalizedPsf!.trim().toUpperCase() !== originalEditPsf;

      if (editPatientId && normalizedPsf) {
        await syncPatientRegistry(editPatientId, {
          psf: normalizedPsf,
          health_unit_id: matchedUnit?.id ?? null,
        });
      }
      const updates: {
        reason?: string | null;
        type?: string;
        schedule_time?: string;
        printed?: boolean;
      } = {
        reason: reason || null,
        type,
        schedule_time: scheduleTime,
      };
      if (psfChanged && editAppointment?.printed) {
        updates.printed = false;
      }
      await onUpdate(editAppointment!.id, updates as any);
      if (psfChanged && editAppointment?.printed) {
        toast.info("Posto alterado — vaga marcada como Pendente (amarelo) para reimpressão.");
      }
      onPatientsChanged();
      setLoading(false);
      clearDraft();
      onClose();
      return;
    }

    let patientId = selectedPatient?.id;

    if (!patientId || normalizePatientName(name) !== normalizePatientName(selectedPatient?.name)) {
      try {
        const resolved = await resolveOrCreatePatient({
          name,
          sus_card: susCard || null,
          dob: dob || null,
          psf: normalizedPsf,
        });
        patientId = resolved.patientId;
        if (matchedUnit?.id) {
          await syncPatientRegistry(patientId, {
            psf: normalizedPsf,
            health_unit_id: matchedUnit.id,
          });
        }
        if (resolved.reused) {
          toast.info(`Cadastro existente vinculado: ${resolved.patientName}`);
        }
        onPatientsChanged();
      } catch (err: any) {
        toast.error("Erro ao cadastrar paciente: " + (err?.message || "tente novamente"));
        setLoading(false);
        return;
      }
    } else {
      // Cadastro único: alimenta a ficha da paciente (incluindo novo PSF/UBS) sem apagar dados existentes
      await syncPatientRegistry(patientId!, {
        sus_card: susCard,
        dob: dob,
        psf: normalizedPsf,
        health_unit_id: matchedUnit?.id ?? null,
      });
      onPatientsChanged();
    }

    const ok = await onAdd(slot, date, patientId!, reason, type, scheduleTime);
    setLoading(false);
    if (ok) {
      clearDraft();
      onClose();
    }
  };

  const handleClose = useCallback(() => {
    // Keep the draft so the user can return and continue from where they left off.
    // The draft is only cleared on successful save or explicit new dialog open.
    onClose();
  }, [onClose]);

  // Filter out current appointment from month list
  const existingAppointments = patientMonthAppointments.filter(
    a => !editAppointment || a.id !== editAppointment.id
  );

  // Detect if user is completing/updating fields on an already-linked patient
  const isCompletingSelectedPatient = Boolean(
    selectedPatient &&
    !isEditing &&
    (
      susCard.trim() !== (selectedPatient.sus_card || "").trim() ||
      dob.trim() !== (selectedPatient.dob || "").trim() ||
      resolvedPsfValue.trim().toUpperCase() !== (selectedPatient.psf || "").trim().toUpperCase()
    )
  );

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="w-[95vw] sm:w-full sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "Editar" : "Vaga"} {String(slot).padStart(2, "0")} — {variantLabel}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {/* Duplicate warning */}
          {existingAppointments.length > 0 && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 flex-shrink-0" />
              <div className="text-sm">
                <p className="font-medium text-destructive">Paciente já possui consulta(s) neste mês:</p>
                <div className="mt-1 space-y-0.5">
                  {existingAppointments.map(a => (
                    <p key={a.id} className="text-xs text-muted-foreground">
                      {formatDateBR(a.date)} — Vaga {String(a.slot).padStart(2, "0")} — {a.schedule_time} — {a.type}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Last appointment summary for selected patient */}
          {selectedPatient && (
            <div className="bg-muted/60 border border-border rounded-lg px-3 py-2.5 flex items-start gap-2.5">
              <History className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="text-xs leading-relaxed min-w-0">
                {loadingLastAppointment ? (
                  <p className="text-muted-foreground">Consultando última data de atendimento...</p>
                ) : lastAppointment ? (
                  <>
                    <p className="font-medium text-foreground">
                      Última consulta:{" "}
                      <span className="font-semibold text-primary tabular-nums">
                        {formatDateBR(lastAppointment.date)}
                      </span>
                      {formatRelativeDays(lastAppointment.date) && (
                        <span className="text-muted-foreground font-normal">
                          {" "}({formatRelativeDays(lastAppointment.date)})
                        </span>
                      )}
                    </p>
                    <p className="text-muted-foreground truncate">
                      {lastAppointment.type === "RETORNO" ? "Retorno" : "Normal"}
                      {lastAppointment.schedule_time ? ` · ${lastAppointment.schedule_time}` : ""}
                      {lastAppointment.reason ? ` · ${lastAppointment.reason}` : ""}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    Nenhuma consulta anterior registrada para esta paciente.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5 relative">
            <div className="flex items-center justify-between gap-2">
              <Label>Nome do Paciente</Label>
              {!isEditing && selectedPatient && (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3" />
                    Cadastro vinculado
                  </span>
                  <button
                    type="button"
                    onClick={clearSelectedPatient}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X className="w-3 h-3" />
                    Trocar
                  </button>
                </div>
              )}
              {!isEditing && !selectedPatient && name.trim().length >= 2 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  <UserPlus className="w-3 h-3" />
                  Novo cadastro
                </span>
              )}
            </div>
            <Input
              ref={nameInputRef}
              placeholder="Pesquisar por nome, cartão SUS, nascimento ou PSF..."
              value={name}
              onChange={e => {
                const val = e.target.value;
                setName(val);
                setSearch(val);
                setActiveSearchField("name");
                setShowResults(true);
                if (!val || (selectedPatient && normalizePatientName(val) !== normalizePatientName(selectedPatient.name))) {
                  setSelectedPatient(null);
                  setPatientMonthAppointments([]);
                  setLastAppointment(null);
                }
              }}
              onFocus={() => {
                if (name && !selectedPatient) {
                  setSearch(name);
                  setActiveSearchField("name");
                  setShowResults(true);
                }
              }}
              onBlur={() => {
                setShowResults(false);
                setActiveSearchField(null);
              }}
              onKeyDown={handleKeyDown}
              disabled={isEditing}
            />
            {renderSearchResults("name")}
            {isCompletingSelectedPatient && (
              <p className="text-[11px] text-emerald-700">
                Os dados preenchidos abaixo serão salvos na ficha já existente desta paciente (sem criar duplicidade).
              </p>
            )}
          </div>

          {!isEditing && (
            <div className="contents">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 relative">
                  <Label>Cartão SUS</Label>
                  <Input
                    placeholder="Nº do cartão"
                    value={susCard}
                    onChange={e => {
                      const val = e.target.value;
                      setSusCard(val);
                      if (!selectedPatient) {
                        setSearch(val);
                        setActiveSearchField("susCard");
                        setShowResults(true);
                      }
                    }}
                    onFocus={() => {
                      if (susCard && !selectedPatient) {
                        setSearch(susCard);
                        setActiveSearchField("susCard");
                        setShowResults(true);
                      }
                    }}
                    onBlur={() => {
                      setShowResults(false);
                      setActiveSearchField(null);
                    }}
                  />
                  {renderSearchResults("susCard")}
                </div>
                <div className="space-y-1.5 relative">
                  <Label>Data de Nascimento</Label>
                  <Input
                    type="date"
                    value={dob}
                    onChange={e => {
                      const val = e.target.value;
                      setDob(val);
                      if (!selectedPatient) {
                        setSearch(val);
                        setActiveSearchField("dob");
                        setShowResults(true);
                      }
                    }}
                    onFocus={() => {
                      if (dob && !selectedPatient) {
                        setSearch(dob);
                        setActiveSearchField("dob");
                        setShowResults(true);
                      }
                    }}
                    onBlur={() => {
                      setShowResults(false);
                      setActiveSearchField(null);
                    }}
                  />
                  {renderSearchResults("dob")}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>PSF / UBS</Label>
            <Select value={resolvedPsfValue} onValueChange={setPsf}>
              <SelectTrigger>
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
            {hasPsfChangedInEdit && editAppointment?.printed && (
              <p className="text-[11px] font-medium text-slot-pending-accent">
                Ao salvar com o novo posto, esta vaga voltará para Pendente (amarelo) para reimpressão.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Horário da Consulta</Label>
              <Input type="time" value={scheduleTime} onChange={e => setScheduleTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Motivo / Observação</Label>
              <Input placeholder="Motivo da consulta" value={reason} onChange={e => setReason(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant={type === "NORMAL" ? "default" : "outline"}
              onClick={() => setType("NORMAL")}
              className="w-full"
            >
              Normal
            </Button>
            <Button
              type="button"
              variant={type === "RETORNO" ? "default" : "outline"}
              onClick={() => setType("RETORNO")}
              className="w-full"
            >
              Retorno
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" onClick={handleClose}>Cancelar</Button>
            <Button onClick={handleSave} disabled={!name.trim() || loading}>
              {loading ? "Salvando..." : isEditing ? "Atualizar" : "Salvar"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
