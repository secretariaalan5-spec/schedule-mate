import { supabase } from "@/integrations/supabase/client";
import type { Patient } from "@/hooks/useScheduling";

const db = supabase as any;

/**
 * Campos do cadastro único que qualquer módulo pode alimentar.
 * Regra: valor novo não-vazio sobrescreve; valor vazio nunca apaga o que já existe.
 */
export type SharedPatientData = Partial<{
  sus_card: string | null;
  cpf: string | null;
  dob: string | null;
  phone: string | null;
  psf: string | null;
  acs: string | null;
  address: string | null;
  neighborhood: string | null;
  city: string | null;
  health_unit_id: string | null;
  dum: string | null;
  is_pregnant: boolean | null;
  risk_classification: string | null;
  observations: string | null;
}>;

function clean(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  return value;
}

/** Normaliza nome removendo acentos, espaços extras e convertendo para maiúsculas. */
export function normalizePatientName(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

/** Extrai apenas dígitos (para comparar CPF e Cartão SUS com ou sem máscara). */
export function normalizeDigits(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\D/g, "");
}

export type DuplicateReason = "exact_sus" | "exact_cpf" | "exact_name_dob" | "exact_name";

export interface DuplicateMatch {
  patient: Patient;
  reason: DuplicateReason;
  isHardMatch: boolean;
}

/** Classifica candidatos retornados do banco em ordem de certeza. */
export function classifyDuplicateCandidates(
  input: {
    name?: string | null;
    sus_card?: string | null;
    cpf?: string | null;
    dob?: string | null;
    excludeId?: string;
  },
  candidates: Patient[]
): DuplicateMatch[] {
  const normName = normalizePatientName(input.name);
  const normSus = normalizeDigits(input.sus_card);
  const normCpf = normalizeDigits(input.cpf);
  const normDob = input.dob?.trim() || "";

  const matches: DuplicateMatch[] = [];

  for (const p of candidates) {
    if (input.excludeId && p.id === input.excludeId) continue;

    const pSus = normalizeDigits(p.sus_card);
    const pCpf = normalizeDigits(p.cpf);
    const pName = normalizePatientName(p.name);
    const pDob = p.dob?.trim() || "";

    if (normSus.length >= 11 && pSus && normSus === pSus) {
      matches.push({ patient: p, reason: "exact_sus", isHardMatch: true });
      continue;
    }

    if (normCpf.length === 11 && pCpf && normCpf === pCpf) {
      matches.push({ patient: p, reason: "exact_cpf", isHardMatch: true });
      continue;
    }

    if (normName && pName === normName) {
      if (normDob && pDob && normDob === pDob) {
        matches.push({ patient: p, reason: "exact_name_dob", isHardMatch: true });
      } else if (!normDob || !pDob || normDob !== pDob) {
        matches.push({ patient: p, reason: "exact_name", isHardMatch: false });
      }
    }
  }

  const priority: Record<DuplicateReason, number> = {
    exact_sus: 0,
    exact_cpf: 1,
    exact_name_dob: 2,
    exact_name: 3,
  };

  return matches.sort((a, b) => priority[a.reason] - priority[b.reason]);
}

/** Busca no banco possíveis cadastros duplicados para evitar novos registros repetidos. */
export async function findPotentialDuplicatePatients(input: {
  name?: string | null;
  sus_card?: string | null;
  cpf?: string | null;
  dob?: string | null;
  excludeId?: string;
}): Promise<DuplicateMatch[]> {
  const normName = normalizePatientName(input.name);
  const normSus = normalizeDigits(input.sus_card);
  const normCpf = normalizeDigits(input.cpf);

  const orParts: string[] = [];

  if (normSus.length >= 11) {
    const rawSus = input.sus_card!.trim().replace(/[,()"']/g, "");
    orParts.push(`sus_card.eq.${rawSus}`);
    orParts.push(`sus_card.ilike.%${normSus.slice(-6)}%`);
  }

  if (normCpf.length === 11) {
    const rawCpf = input.cpf!.trim().replace(/[,()"']/g, "");
    orParts.push(`cpf.eq.${rawCpf}`);
    orParts.push(`cpf.ilike.%${normCpf.slice(-4)}%`);
  }

  if (normName.length >= 3) {
    const tokens = normName.split(" ").filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      const first = tokens[0].replace(/[,()"'%]/g, "");
      const last = tokens[tokens.length - 1].replace(/[,()"'%]/g, "");
      if (first.length >= 2) {
        orParts.push(`name.ilike.%${first}%`);
      }
      if (last !== first && last.length >= 2) {
        orParts.push(`name.ilike.%${last}%`);
      }
    }
  }

  if (orParts.length === 0) return [];

  const { data, error } = await db
    .from("patients")
    .select("*")
    .or(orParts.join(","))
    .limit(50);

  if (error || !data) return [];

  return classifyDuplicateCandidates(input, data as Patient[]);
}

/**
 * Atualiza o cadastro único da paciente com dados coletados em qualquer módulo
 * (Agenda, Implanon, Empréstimos, ...), sem sobrescrever informação existente
 * com valores vazios e sem criar duplicidade.
 */
export async function syncPatientRegistry(
  patientId: string,
  data: SharedPatientData,
): Promise<void> {
  if (!patientId) return;

  const incoming: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(data)) {
    const value = clean(raw);
    if (value !== null) incoming[key] = value;
  }
  if (Object.keys(incoming).length === 0) return;

  const { data: current, error } = await db
    .from("patients")
    .select("*")
    .eq("id", patientId)
    .maybeSingle();
  if (error || !current) return;

  const updates: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming)) {
    const existing = clean((current as Record<string, unknown>)[key]);
    if (existing === null || existing !== value) updates[key] = value;
  }

  if (Object.keys(updates).length === 0) return;
  await db.from("patients").update(updates).eq("id", patientId);
}

/**
 * Garante que um fluxo inline (Agenda, Empréstimo, Implanon) nunca crie
 * um cadastro duplicado quando já existe paciente com mesmo SUS, CPF ou Nome+Nascimento.
 */
export async function resolveOrCreatePatient(payload: {
  name: string;
  sus_card?: string | null;
  cpf?: string | null;
  acs?: string | null;
  phone?: string | null;
  dob?: string | null;
  psf?: string | null;
}): Promise<{ patientId: string; reused: boolean; patientName: string }> {
  const matches = await findPotentialDuplicatePatients({
    name: payload.name,
    sus_card: payload.sus_card,
    cpf: payload.cpf,
    dob: payload.dob,
  });

  const hardMatch = matches.find((m) => m.isHardMatch);
  if (hardMatch) {
    await syncPatientRegistry(hardMatch.patient.id, {
      sus_card: payload.sus_card ?? null,
      cpf: payload.cpf ?? null,
      acs: payload.acs ?? null,
      phone: payload.phone ?? null,
      dob: payload.dob ?? null,
      psf: payload.psf ?? null,
    });
    return {
      patientId: hardMatch.patient.id,
      reused: true,
      patientName: hardMatch.patient.name,
    };
  }

  const { data, error } = await db
    .from("patients")
    .insert({
      name: payload.name.trim().toUpperCase(),
      sus_card: clean(payload.sus_card),
      cpf: clean(payload.cpf),
      acs: clean(payload.acs),
      phone: clean(payload.phone),
      dob: clean(payload.dob),
      psf: clean(payload.psf),
    })
    .select("id, name")
    .single();

  if (error) throw error;

  return {
    patientId: data.id,
    reused: false,
    patientName: data.name,
  };
}
