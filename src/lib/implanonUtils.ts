import { parseValidLocalDate } from "@/lib/dateUtils";
import type { ImplanonRecord, ImplanonStatus } from "@/hooks/useImplanon";

export function slugifyUnitName(name: string | null | undefined): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildUnitImplanonPath(slugOrName: string, token?: string | null): string {
  const slug = slugifyUnitName(slugOrName);
  const cleanToken = String(token ?? "").trim();
  return cleanToken ? `/implanon/${slug}/${cleanToken}` : `/implanon/${slug}`;
}

export function buildUnitImplanonUrl(
  slugOrName: string,
  token?: string | null,
  origin?: string
): string {
  const base =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${base}${buildUnitImplanonPath(slugOrName, token)}`;
}

export function maskCpf(value: string | null | undefined): string {
  const d = String(value ?? "").replace(/\D/g, "").slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

export function calcPatientAge(dob: string | null | undefined): number | null {
  const birth = parseValidLocalDate(dob);
  if (!birth) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
}

export function daysUntilRemoval(dateStr: string | null | undefined): number | null {
  const target = parseValidLocalDate(dateStr);
  if (!target) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function formatImplanonValidity(
  dateStr: string | null | undefined
): { text: string; isExpired: boolean; isSoon: boolean; days: number } | null {
  const days = daysUntilRemoval(dateStr);
  if (days === null) return null;

  if (days < 0) {
    const absDays = Math.abs(days);
    if (absDays >= 365) {
      const years = Math.floor(absDays / 365);
      const months = Math.floor((absDays % 365) / 30);
      const yearStr = years > 1 ? `${years} anos` : `${years} ano`;
      const monthStr = months > 0 ? ` e ${months} ${months > 1 ? "meses" : "mês"}` : "";
      return {
        text: `Vencido há ${yearStr}${monthStr}`,
        isExpired: true,
        isSoon: false,
        days,
      };
    }
    if (absDays >= 30) {
      const months = Math.floor(absDays / 30);
      return {
        text: `Vencido há ${months} ${months > 1 ? "meses" : "mês"}`,
        isExpired: true,
        isSoon: false,
        days,
      };
    }
    return {
      text: `Vencido há ${absDays} ${absDays === 1 ? "dia" : "dias"}`,
      isExpired: true,
      isSoon: false,
      days,
    };
  }

  if (days === 0) {
    return { text: "Vence hoje", isExpired: false, isSoon: true, days: 0 };
  }

  if (days >= 365) {
    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    const yearStr = years > 1 ? `${years} anos` : `${years} ano`;
    const monthStr = months > 0 ? ` e ${months} ${months > 1 ? "meses" : "mês"}` : "";
    return {
      text: `Restam ${yearStr}${monthStr}`,
      isExpired: false,
      isSoon: false,
      days,
    };
  }

  if (days >= 30) {
    const months = Math.floor(days / 30);
    const remDays = days % 30;
    const dayStr = remDays > 0 ? ` e ${remDays}d` : "";
    return {
      text: `Restam ${months} ${months > 1 ? "meses" : "mês"}${dayStr}`,
      isExpired: false,
      isSoon: days <= 90,
      days,
    };
  }

  return {
    text: `Restam ${days} ${days === 1 ? "dia" : "dias"}`,
    isExpired: false,
    isSoon: true,
    days,
  };
}

export type ImplanonCardTone = "ok" | "pending" | "overdue" | "neutral";

export function getImplanonCardTone(record: Pick<ImplanonRecord, "status" | "expected_removal_at">): ImplanonCardTone {
  if (record.status === "removed") return "neutral";
  if (record.status === "pending" || record.status === "released") return "pending";
  const validity = formatImplanonValidity(record.expected_removal_at);
  if (validity?.isExpired) return "overdue";
  if (validity?.isSoon) return "pending";
  return "ok";
}

export const IMPLANON_STATUS_LABEL: Record<ImplanonStatus, string> = {
  pending: "Aguardando liberação",
  released: "Liberado para aplicar",
  applied: "Aplicado",
  removed: "Retirado",
};
