import { describe, it, expect } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  getPasswordStrength,
  isValidEmail,
  translateAuthError,
} from "@/lib/authValidation";

describe("authValidation", () => {
  it("validates email addresses properly", () => {
    expect(isValidEmail("clinica@saude.gov.br")).toBe(true);
    expect(isValidEmail("  user.name+1@dominio.com  ")).toBe(true);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("invalido")).toBe(false);
    expect(isValidEmail("sem-dominio@")).toBe(false);
  });

  it("enforces minimum 6-character password length", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);

    const empty = getPasswordStrength("");
    expect(empty.level).toBe(0);
    expect(empty.meetsMinLength).toBe(false);
    expect(empty.missingChars).toBe(6);

    const short = getPasswordStrength("Ab1");
    expect(short.level).toBe(1);
    expect(short.label).toBe("Muito curta");
    expect(short.meetsMinLength).toBe(false);
    expect(short.missingChars).toBe(3);

    const five = getPasswordStrength("12345");
    expect(five.meetsMinLength).toBe(false);
    expect(five.missingChars).toBe(1);
  });

  it("grades weak, medium, and strong passwords accurately", () => {
    const weak = getPasswordStrength("123456");
    expect(weak.meetsMinLength).toBe(true);
    expect(weak.level).toBe(1);
    expect(weak.label).toBe("Fraca");

    const medium = getPasswordStrength("abc123");
    expect(medium.meetsMinLength).toBe(true);
    expect(medium.level).toBe(2);
    expect(medium.label).toBe("Média");

    const strong = getPasswordStrength("Saude2026");
    expect(strong.meetsMinLength).toBe(true);
    expect(strong.level).toBe(3);
    expect(strong.label).toBe("Forte");

    const strongSymbol = getPasswordStrength("saude@26");
    expect(strongSymbol.meetsMinLength).toBe(true);
    expect(strongSymbol.level).toBe(3);
    expect(strongSymbol.label).toBe("Forte");
  });

  it("translates Supabase auth errors to Portuguese", () => {
    expect(translateAuthError("Invalid login credentials")).toContain("incorretos");
    expect(translateAuthError("Password should be at least 6 characters")).toContain("6 caracteres");
    expect(translateAuthError("User already registered")).toContain("já possui cadastro");
    expect(translateAuthError("Some unknown supabase gateway error")).toContain("coordenação");
  });
});
