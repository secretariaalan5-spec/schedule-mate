import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { emitBentoReaction } from "@/lib/bentoEvents";

export interface HealthUnit {
  id: string;
  name: string;
  address: string | null;
  slug?: string | null;
  implanon_token?: string | null;
  implanon_link_enabled?: boolean;
  created_at?: string;
}

export function useHealthUnits() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let timer: number | undefined;
    const CHANNEL_NAME = `realtime-health-units_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["health_units"] });
        queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
      }, 250);
    };
    const channel = supabase
      .channel(CHANNEL_NAME)
      .on("postgres_changes", { event: "*", schema: "public", table: "health_units" }, refresh)
      .subscribe();

    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return useQuery<HealthUnit[]>({
    queryKey: ["health_units"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("health_units")
        .select("id, name, address, slug, implanon_token, implanon_link_enabled")
        .order("name");
      if (error) {
        console.error("Erro ao carregar unidades de saúde:", error);
        return [];
      }
      return (data as HealthUnit[]) ?? [];
    },
    staleTime: 1000 * 60 * 10, // 10 minutes — units change rarely
  });
}

export function useHealthUnitsPatientCounts() {
  return useQuery<Record<string, number>>({
    queryKey: ["health_units_patient_counts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("health_unit_patient_counts" as any)
        .select("name, patient_count");
      if (error) {
        console.error("Erro ao contar pacientes por PSF:", error);
        return {};
      }
      const counts: Record<string, number> = {};
      (data ?? []).forEach((row: any) => {
        if (row.name) {
          counts[row.name] = row.patient_count || 0;
        }
      });
      return counts;
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}

export function useHealthUnitsMutations() {
  const queryClient = useQueryClient();

  const addMutation = useMutation({
    mutationFn: async (newUnit: Omit<HealthUnit, "id">) => {
      const { data, error } = await supabase
        .from("health_units")
        .insert(newUnit)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Unidade de saúde adicionada");
      emitBentoReaction({ mood: "wink", message: "Unidade salva!" });
      queryClient.invalidateQueries({ queryKey: ["health_units"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error: any) => {
      toast.error("Erro ao adicionar unidade: " + error.message);
      emitBentoReaction({ mood: "alert", message: "Ops! Erro na unidade." });
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, name, address, previousName }: { id: string; name: string; address: string | null; previousName?: string }) => {
      const { data, error } = await supabase
        .from("health_units")
        .update({ name, address })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;

      if (previousName && previousName !== name) {
        await supabase
          .from("patients")
          .update({ psf: name })
          .eq("psf", previousName);
      }
      return data;
    },
    onSuccess: () => {
      toast.success("Unidade de saúde atualizada");
      emitBentoReaction({ mood: "wink", message: "Unidade salva!" });
      queryClient.invalidateQueries({ queryKey: ["health_units"] });
      // Invalidate patients count in case a unit was renamed (names are text field links)
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
    },
    onError: (error: any) => {
      toast.error("Erro ao atualizar unidade: " + error.message);
      emitBentoReaction({ mood: "alert", message: "Ops! Erro na unidade." });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("health_units")
        .delete()
        .eq("id", id);
      if (error) throw error;
      return true;
    },
    onSuccess: () => {
      toast.success("Unidade de saúde removida");
      emitBentoReaction({ mood: "pleading", message: "Unidade removida." });
      queryClient.invalidateQueries({ queryKey: ["health_units"] });
      queryClient.invalidateQueries({ queryKey: ["health_units_patient_counts"] });
    },
    onError: (error: any) => {
      toast.error("Erro ao remover unidade: " + error.message);
      emitBentoReaction({ mood: "alert", message: "Ops! Erro na unidade." });
    }
  });

  return {
    addHealthUnit: addMutation.mutateAsync,
    updateHealthUnit: updateMutation.mutateAsync,
    deleteHealthUnit: deleteMutation.mutateAsync,
    isAdding: addMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
