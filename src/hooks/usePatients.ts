import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Patient } from "./useScheduling";
import { toast } from "sonner";
import { validLocalDateKeyOrNull } from "@/lib/dateUtils";
import { emitBentoReaction } from "@/lib/bentoEvents";

const PAGE_SIZE = 50;

export type PatientsFilter =
  | "all"
  | "incomplete"
  | "no_sus"
  | "no_cpf"
  | "no_dob"
  | "no_phone"
  | "no_psf";

export function usePatients(search: string, filter: PatientsFilter = "all", psfFilter: string = "all") {
  const queryClient = useQueryClient();

  // Cursor-based pagination via range(). Loads PAGE_SIZE rows at a time.
  const patientsQuery = useInfiniteQuery({
    queryKey: ["patients", search, filter, psfFilter],
    initialPageParam: 0,
    queryFn: async ({ pageParam = 0 }) => {
      const from = (pageParam as number) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      let query = supabase
        .from("patients")
        .select("*")
        .order("name")
        .range(from, to);

      if (psfFilter && psfFilter !== "all") {
        query = query.eq("psf", psfFilter);
      }

      if (filter === "incomplete") {
        query = query.or("sus_card.is.null,sus_card.eq.,dob.is.null,psf.is.null,psf.eq.");
      } else if (filter === "no_sus") {
        query = query.or("sus_card.is.null,sus_card.eq.");
      } else if (filter === "no_cpf") {
        query = query.or("cpf.is.null,cpf.eq.");
      } else if (filter === "no_dob") {
        query = query.is("dob", null);
      } else if (filter === "no_phone") {
        query = query.or("phone.is.null,phone.eq.");
      } else if (filter === "no_psf") {
        query = query.or("psf.is.null,psf.eq.");
      }

      if (search) {
        // Sanitize: PostgREST .or() breaks on commas, parentheses, quotes
        const safe = search.replace(/[,()"']/g, " ").trim();
        if (safe) {
          const orParts = [
            `name.ilike.%${safe}%`,
            `sus_card.ilike.%${safe}%`,
            `cpf.ilike.%${safe}%`,
            `phone.ilike.%${safe}%`,
            `psf.ilike.%${safe}%`,
            `acs.ilike.%${safe}%`
          ];

          // Try to match Brazilian date DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
          const brDateMatch = safe.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
          if (brDateMatch) {
            const day = brDateMatch[1].padStart(2, "0");
            const month = brDateMatch[2].padStart(2, "0");
            let year = brDateMatch[3];
            if (year.length === 2) {
              const currentYear = new Date().getFullYear() % 100;
              const yearNum = parseInt(year, 10);
              year = yearNum > currentYear ? `19${year}` : `20${year}`;
            }
            orParts.push(`dob.eq.${year}-${month}-${day}`);
          }

          // Try to match DDMMYYYY or DDMMYY (digits only, length 6 or 8)
          const digitsMatch = safe.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/);
          if (digitsMatch && !brDateMatch) {
            const day = digitsMatch[1];
            const month = digitsMatch[2];
            let year = digitsMatch[3];
            if (year.length === 2) {
              const currentYear = new Date().getFullYear() % 100;
              const yearNum = parseInt(year, 10);
              year = yearNum > currentYear ? `19${year}` : `20${year}`;
            }
            const d = parseInt(day, 10);
            const m = parseInt(month, 10);
            if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
              orParts.push(`dob.eq.${year}-${month}-${day}`);
            }
          }

          // Try to match ISO date YYYY-MM-DD
          const isoDateMatch = safe.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
          if (isoDateMatch) {
            const year = isoDateMatch[1];
            const month = isoDateMatch[2].padStart(2, "0");
            const day = isoDateMatch[3].padStart(2, "0");
            orParts.push(`dob.eq.${year}-${month}-${day}`);
          }

          query = query.or(orParts.join(","));
        }
      }

      const { data, error } = await query;
      if (error) {
        console.error("Erro ao carregar pacientes:", error);
        toast.error("Não foi possível carregar pacientes");
        throw error;
      }
      return (data as Patient[]).map((patient) => ({
        ...patient,
        dob: validLocalDateKeyOrNull(patient.dob),
      }));
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === PAGE_SIZE ? allPages.length : undefined,
    staleTime: 1000 * 60 * 5,
  });

  const patients: Patient[] =
    patientsQuery.data?.pages.flat() ?? [];

  const totalStatsQuery = useQuery({
    queryKey: ["patients-stats"],
    queryFn: async () => {
      const [totalRes, noSusRes, noCpfRes, dobRes, phoneRes, psfRes, incompleteRes] = await Promise.all([
        supabase.from("patients").select("*", { count: "exact", head: true }),
        supabase.from("patients").select("*", { count: "exact", head: true }).or("sus_card.is.null,sus_card.eq."),
        supabase.from("patients").select("*", { count: "exact", head: true }).or("cpf.is.null,cpf.eq."),
        supabase.from("patients").select("*", { count: "exact", head: true }).is("dob", null),
        supabase.from("patients").select("*", { count: "exact", head: true }).or("phone.is.null,phone.eq."),
        supabase.from("patients").select("*", { count: "exact", head: true }).or("psf.is.null,psf.eq."),
        supabase
          .from("patients")
          .select("*", { count: "exact", head: true })
          .or("sus_card.is.null,sus_card.eq.,dob.is.null,psf.is.null,psf.eq."),
      ]);
      const total = totalRes.count || 0;
      const withoutSus = noSusRes.count || 0;
      return {
        total,
        withSus: Math.max(0, total - withoutSus),
        withoutSus,
        withoutCpf: noCpfRes.count || 0,
        withoutDob: dobRes.count || 0,
        withoutPhone: phoneRes.count || 0,
        withoutPsf: psfRes.count || 0,
        incomplete: incompleteRes.count || 0,
      };
    },
    staleTime: 1000 * 60 * 30, // 30 min
  });

  // Realtime subscription for patients
  useEffect(() => {
    let timer: number | undefined;
    const CHANNEL_NAME = `realtime-patients_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["patients"] });
        queryClient.invalidateQueries({ queryKey: ["patients-stats"] });
        queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
        queryClient.invalidateQueries({ queryKey: ["unit-patients"] });
      }, 250);
    };
    const channel = supabase
      .channel(CHANNEL_NAME)
      .on("postgres_changes", { event: "*", schema: "public", table: "patients" }, refresh)
      .subscribe();

    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const addPatientMutation = useMutation({
    mutationFn: async (patient: Omit<Patient, "id" | "legacy_id">) => {
      const { data, error } = await supabase.from("patients").insert(patient).select().single();
      if (error) throw error;
      return data as Patient;
    },
    onSuccess: () => {
      toast.success("Paciente cadastrada");
      emitBentoReaction({ mood: "muito_feliz", message: "Paciente cadastrada!" });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["patients-stats"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error) => {
      toast.error("Erro: " + error.message);
      emitBentoReaction({ mood: "preocupado", message: "Ops! Verifique o cadastro." });
    }
  });

  const updatePatientMutation = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Patient> }) => {
      const { data, error } = await supabase.from("patients").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return data as Patient;
    },
    onSuccess: () => {
      toast.success("Paciente atualizada");
      emitBentoReaction({ mood: "orgulhoso", message: "Prontuário atualizado!" });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error) => {
      toast.error("Erro: " + error.message);
      emitBentoReaction({ mood: "preocupado", message: "Ops! Verifique o cadastro." });
    }
  });

  const deletePatientMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("patients").delete().eq("id", id);
      if (error) throw error;
      return true;
    },
    onSuccess: () => {
      toast.success("Paciente removida");
      emitBentoReaction({ mood: "triste", message: "Cadastro removido." });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["patients-stats"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error) => {
      toast.error("Erro: " + error.message);
      emitBentoReaction({ mood: "preocupado", message: "Ops! Verifique o cadastro." });
    }
  });

  const mergePatientsMutation = useMutation({
    mutationFn: async ({ masterId, duplicateId }: { masterId: string; duplicateId: string }) => {
      const { data, error } = await supabase.rpc("merge_patients", {
        master_id: masterId,
        duplicate_id: duplicateId,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Cadastros unificados com sucesso!");
      emitBentoReaction({ mood: "muito_feliz", message: "Prontuários unificados!" });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["patients-stats"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error) => {
      toast.error("Erro ao unificar: " + error.message);
      emitBentoReaction({ mood: "preocupado", message: "Ops! Verifique o cadastro." });
    }
  });

  return {
    patients,
    isLoading: patientsQuery.isLoading,
    isError: patientsQuery.isError,
    refetch: patientsQuery.refetch,
    isFetchingNextPage: patientsQuery.isFetchingNextPage,
    hasNextPage: !!patientsQuery.hasNextPage,
    fetchNextPage: patientsQuery.fetchNextPage,
    stats: totalStatsQuery.data || {
      total: 0,
      withSus: 0,
      withoutSus: 0,
      withoutCpf: 0,
      withoutDob: 0,
      withoutPhone: 0,
      withoutPsf: 0,
      incomplete: 0,
    },
    addPatient: addPatientMutation.mutateAsync,
    updatePatient: updatePatientMutation.mutateAsync,
    deletePatient: deletePatientMutation.mutateAsync,
    mergePatients: mergePatientsMutation.mutateAsync,
  };
}
