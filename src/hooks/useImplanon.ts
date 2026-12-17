import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { syncPatientRegistry, type SharedPatientData } from "@/lib/patientRegistry";
import { validLocalDateKeyOrNull } from "@/lib/dateUtils";
import { emitBentoReaction } from "@/lib/bentoEvents";

const db = supabase as any;

export type ImplanonStatus = "pending" | "released" | "applied" | "removed";

export type ImplanonRecord = {
  id: string;
  patient_id: string;
  status: ImplanonStatus;
  released_at: string | null;
  applied_at: string | null;
  lot: string | null;
  lot_expiry: string | null;
  expected_removal_at: string | null;
  removed_at: string | null;
  removal_reason: string | null;
  professional: string | null;
  application_site: string | null;
  dum: string | null;
  health_unit_id: string | null;
  notes: string | null;
  last_action_source?: string | null;
  created_at: string;
  updated_at: string;
  patient?: {
    id: string;
    name: string;
    sus_card: string | null;
    cpf: string | null;
    phone: string | null;
    psf: string | null;
    acs: string | null;
    dob: string | null;
    address: string | null;
    neighborhood: string | null;
  } | null;
};

export type PublicUnitInfo = {
  id: string;
  name: string;
  address: string | null;
  slug: string;
};

export type UnitPatientSuggestion = {
  id: string;
  name: string;
  cpf: string | null;
  sus_card: string | null;
  phone: string | null;
  dob: string | null;
  psf: string | null;
};

const SELECT =
  "*, patient:patients(id,name,sus_card,cpf,phone,psf,acs,dob,address,neighborhood)";

function normalizeRecordDates(record: ImplanonRecord): ImplanonRecord {
  return {
    ...record,
    released_at: validLocalDateKeyOrNull(record.released_at),
    applied_at: validLocalDateKeyOrNull(record.applied_at),
    lot_expiry: validLocalDateKeyOrNull(record.lot_expiry),
    expected_removal_at: validLocalDateKeyOrNull(record.expected_removal_at),
    removed_at: validLocalDateKeyOrNull(record.removed_at),
    dum: validLocalDateKeyOrNull(record.dum),
    patient: record.patient
      ? { ...record.patient, dob: validLocalDateKeyOrNull(record.patient.dob) }
      : record.patient,
  };
}

export function useImplanon(patientId?: string) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["implanon", patientId ?? "all"],
    queryFn: async () => {
      let q = db.from("implanon_records").select(SELECT).order("created_at", { ascending: false });
      if (patientId) q = q.eq("patient_id", patientId);
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? []) as ImplanonRecord[]).map(normalizeRecordDates);
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["implanon"] });
    qc.invalidateQueries({ queryKey: ["public-unit-implanon"] });
    qc.invalidateQueries({ queryKey: ["patient-timeline"] });
    qc.invalidateQueries({ queryKey: ["patients"] });
  };

  const create = useMutation({
    mutationFn: async (payload: Partial<ImplanonRecord> & { patient_id: string; registry?: SharedPatientData }) => {
      const { registry, patient, ...rest } = payload as any;
      const status: ImplanonStatus =
        (rest.status as ImplanonStatus | undefined) ??
        (rest.removed_at
          ? "removed"
          : rest.applied_at
            ? "applied"
            : rest.released_at
              ? "released"
              : "pending");
      const { data, error } = await db
        .from("implanon_records")
        .insert({ ...rest, status })
        .select(SELECT)
        .single();
      if (error) throw error;
      await syncPatientRegistry(payload.patient_id, {
        ...(registry ?? {}),
        dum: rest.dum ?? null,
      });
      return data as ImplanonRecord;
    },
    onSuccess: () => {
      toast.success("Registro de Implanon salvo");
      emitBentoReaction({ mood: "happy", message: "Implanon salvo!" });
      invalidate();
    },
    onError: (e: any) => {
      toast.error(e.message ?? "Erro ao salvar registro");
      emitBentoReaction({ mood: "alert", message: "Ops! Erro no Implanon." });
    },
  });

  const update = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<ImplanonRecord> }) => {
      const patch: Record<string, unknown> = { ...updates };
      if (!updates.status) {
        if (patch.removed_at) patch.status = "removed";
        else if (patch.applied_at) patch.status = "applied";
        else if (patch.released_at) patch.status = "released";
      }
      const { error } = await db.from("implanon_records").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Registro atualizado");
      emitBentoReaction({ mood: "wink", message: "Implanon atualizado!" });
      invalidate();
    },
    onError: (e: any) => {
      toast.error(e.message ?? "Erro ao atualizar");
      emitBentoReaction({ mood: "alert", message: "Ops! Erro no Implanon." });
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("implanon_records").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Registro excluído");
      emitBentoReaction({ mood: "pleading", message: "Registro excluído." });
      invalidate();
    },
    onError: (e: any) => {
      toast.error(e.message ?? "Erro ao excluir");
      emitBentoReaction({ mood: "alert", message: "Ops! Erro no Implanon." });
    },
  });

  const regenerateUnitToken = useMutation({
    mutationFn: async (unitId: string) => {
      const { data, error } = await db.rpc("regenerate_unit_implanon_token", {
        p_unit_id: unitId,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      toast.success("Novo link gerado (o link anterior foi desativado)");
      qc.invalidateQueries({ queryKey: ["health_units"] });
      qc.invalidateQueries({ queryKey: ["public-unit-implanon"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao gerar novo link"),
  });

  const toggleUnitLink = useMutation({
    mutationFn: async ({ unitId, enabled }: { unitId: string; enabled: boolean }) => {
      const { data, error } = await db.rpc("set_unit_implanon_link_enabled", {
        p_unit_id: unitId,
        p_enabled: enabled,
      });
      if (error) throw error;
      return data as boolean;
    },
    onSuccess: (enabled) => {
      toast.success(enabled ? "Link da unidade ativado" : "Link da unidade pausado");
      qc.invalidateQueries({ queryKey: ["health_units"] });
      qc.invalidateQueries({ queryKey: ["public-unit-implanon"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao alterar status do link"),
  });

  return { ...query, create, update, remove, regenerateUnitToken, toggleUnitLink };
}

export function usePublicUnitImplanon(unitSlug: string | undefined, unitToken: string | undefined) {
  const qc = useQueryClient();
  const slugKey = (unitSlug ?? "").trim().toLowerCase();
  const tokenKey = (unitToken ?? "").trim().toLowerCase();

  const query = useQuery({
    queryKey: ["public-unit-implanon", slugKey, tokenKey],
    enabled: Boolean(slugKey && tokenKey),
    queryFn: async () => {
      const { data, error } = await db.rpc("public_get_unit_implanon", {
        p_unit_slug: slugKey,
        p_unit_token: tokenKey,
      });
      if (error) throw error;
      if (!data) return null;
      const unit = data.unit as PublicUnitInfo;
      const records = ((data.records ?? []) as ImplanonRecord[]).map(normalizeRecordDates);
      return { unit, records };
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["public-unit-implanon", slugKey, tokenKey] });
    qc.invalidateQueries({ queryKey: ["implanon"] });
  };

  const createRequest = useMutation({
    mutationFn: async (payload: {
      patient_id?: string | null;
      name: string;
      cpf?: string | null;
      sus_card?: string | null;
      dob?: string | null;
      phone?: string | null;
      notes?: string | null;
      already_applied_at?: string | null;
      lot?: string | null;
      professional?: string | null;
      application_site?: string | null;
    }) => {
      const { data, error } = await db.rpc("public_create_unit_implanon", {
        p_unit_slug: slugKey,
        p_unit_token: tokenKey,
        p_patient_id: payload.patient_id ?? null,
        p_name: payload.name,
        p_cpf: payload.cpf ?? null,
        p_sus_card: payload.sus_card ?? null,
        p_dob: payload.dob || null,
        p_phone: payload.phone ?? null,
        p_notes: payload.notes ?? null,
        p_already_applied_at: payload.already_applied_at || null,
        p_lot: payload.lot ?? null,
        p_professional: payload.professional ?? null,
        p_application_site: payload.application_site ?? null,
      });
      if (error) throw error;
      return data as { record_id: string; patient_id: string; reused: boolean; status: string };
    },
    onSuccess: (res) => {
      toast.success(
        res?.status === "applied"
          ? "Implanon aplicado cadastrado para monitoramento"
          : "Solicitação enviada para a fila da unidade"
      );
      invalidate();
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao salvar cadastro"),
  });

  const updateRecord = useMutation({
    mutationFn: async (payload: {
      record_id: string;
      action: "apply" | "remove" | "edit_info";
      action_date?: string | null;
      notes?: string | null;
      phone?: string | null;
      cpf?: string | null;
      sus_card?: string | null;
      dob?: string | null;
      lot?: string | null;
      professional?: string | null;
      application_site?: string | null;
      removal_reason?: string | null;
    }) => {
      const { data, error } = await db.rpc("public_update_unit_implanon", {
        p_unit_slug: slugKey,
        p_unit_token: tokenKey,
        p_record_id: payload.record_id,
        p_action: payload.action,
        p_action_date: payload.action_date || null,
        p_notes: payload.notes ?? null,
        p_phone: payload.phone ?? null,
        p_cpf: payload.cpf ?? null,
        p_sus_card: payload.sus_card ?? null,
        p_dob: payload.dob || null,
        p_lot: payload.lot ?? null,
        p_professional: payload.professional ?? null,
        p_application_site: payload.application_site ?? null,
        p_removal_reason: payload.removal_reason ?? null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_, vars) => {
      const msg =
        vars.action === "apply"
          ? "Aplicação registrada (validade de 3 anos calculada)"
          : vars.action === "remove"
            ? "Retirada registrada"
            : "Dados atualizados";
      toast.success(msg);
      invalidate();
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao atualizar registro"),
  });

  return { ...query, createRequest, updateRecord };
}

export async function searchPublicUnitPatients(
  unitSlug: string,
  unitToken: string,
  searchQuery: string
): Promise<UnitPatientSuggestion[]> {
  if (!unitSlug || !unitToken || searchQuery.trim().length < 2) return [];
  const { data, error } = await db.rpc("public_search_unit_patients", {
    p_unit_slug: unitSlug.trim().toLowerCase(),
    p_unit_token: unitToken.trim().toLowerCase(),
    p_query: searchQuery.trim(),
  });
  if (error) throw error;
  return ((data ?? []) as UnitPatientSuggestion[]).map((p) => ({
    ...p,
    dob: validLocalDateKeyOrNull(p.dob),
  }));
}
