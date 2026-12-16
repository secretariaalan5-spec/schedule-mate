import { describe, it, expect } from "vitest";
import {
  normalizePatientName,
  normalizeDigits,
  classifyDuplicateCandidates,
} from "@/lib/patientRegistry";
import type { Patient } from "@/hooks/useScheduling";

const makePatient = (overrides: Partial<Patient>): Patient => ({
  id: "p1",
  legacy_id: null,
  name: "MARIA DA SILVA",
  sus_card: null,
  cpf: null,
  acs: null,
  phone: null,
  dob: null,
  psf: null,
  observations: null,
  ...overrides,
});

describe("patientRegistry duplicate detection", () => {
  it("normalizes accents, spacing, and case in names", () => {
    expect(normalizePatientName("  María   José  da Silva ")).toBe("MARIA JOSE DA SILVA");
  });

  it("extracts digits from masked SUS/CPF", () => {
    expect(normalizeDigits("033.343.453-60")).toBe("03334345360");
    expect(normalizeDigits(null)).toBe("");
  });

  it("flags exact SUS card match as hard match regardless of formatting", () => {
    const existing = makePatient({ id: "p-sus", name: "MARIA A", sus_card: "700.1234.5678.9012" });
    const matches = classifyDuplicateCandidates(
      { name: "OUTRO NOME", sus_card: "700123456789012" },
      [existing]
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].reason).toBe("exact_sus");
    expect(matches[0].isHardMatch).toBe(true);
  });

  it("flags exact CPF match as hard match regardless of mask", () => {
    const existing = makePatient({ id: "p-cpf", name: "ANA LIMA", cpf: "12345678901" });
    const matches = classifyDuplicateCandidates(
      { name: "ANA LIMA", cpf: "123.456.789-01" },
      [existing]
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].reason).toBe("exact_cpf");
    expect(matches[0].isHardMatch).toBe(true);
  });

  it("flags normalized name + matching DOB as hard match", () => {
    const existing = makePatient({ id: "p-dob", name: "MARIA JOSÉ", dob: "1990-05-10" });
    const matches = classifyDuplicateCandidates(
      { name: "maria jose", dob: "1990-05-10" },
      [existing]
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].reason).toBe("exact_name_dob");
    expect(matches[0].isHardMatch).toBe(true);
  });

  it("flags same name without matching DOB as soft warning and excludes own id on edit", () => {
    const existing = makePatient({ id: "p-self", name: "JOSEFA SOUZA", dob: "1985-01-01" });
    const soft = classifyDuplicateCandidates(
      { name: "Josefa  Souza", dob: "1992-01-01" },
      [existing]
    );
    expect(soft).toHaveLength(1);
    expect(soft[0].reason).toBe("exact_name");
    expect(soft[0].isHardMatch).toBe(false);

    const selfExcluded = classifyDuplicateCandidates(
      { name: "Josefa Souza", excludeId: "p-self" },
      [existing]
    );
    expect(selfExcluded).toHaveLength(0);
  });
});
