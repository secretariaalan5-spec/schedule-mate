export const MIN_PASSWORD_LENGTH = 6;

export interface PasswordStrength {
  level: 0 | 1 | 2 | 3;
  label: string;
  meetsMinLength: boolean;
  missingChars: number;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function getPasswordStrength(pw: string): PasswordStrength {
  if (!pw) {
    return {
      level: 0,
      label: "",
      meetsMinLength: false,
      missingChars: MIN_PASSWORD_LENGTH,
    };
  }

  const meetsMinLength = pw.length >= MIN_PASSWORD_LENGTH;
  const missingChars = Math.max(0, MIN_PASSWORD_LENGTH - pw.length);

  if (!meetsMinLength) {
    return {
      level: 1,
      label: "Muito curta",
      meetsMinLength: false,
      missingChars,
    };
  }

  const hasLower = /[a-z]/.test(pw);
  const hasUpper = /[A-Z]/.test(pw);
  const hasDigit = /\d/.test(pw);
  const hasSymbol = /[^A-Za-z0-9]/.test(pw);

  const classesCount = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

  // Strong: 8+ chars with 3+ character classes, or 12+ chars with 2+ classes
  if ((pw.length >= 8 && classesCount >= 3) || (pw.length >= 12 && classesCount >= 2)) {
    return {
      level: 3,
      label: "Forte",
      meetsMinLength: true,
      missingChars: 0,
    };
  }

  // Medium: 6+ chars with 2+ character classes, or 10+ chars single class
  if (classesCount >= 2 || pw.length >= 10) {
    return {
      level: 2,
      label: "Média",
      meetsMinLength: true,
      missingChars: 0,
    };
  }

  // Weak: 6-9 chars with only a single character class (e.g. "123456" or "abcdef")
  return {
    level: 1,
    label: "Fraca",
    meetsMinLength: true,
    missingChars: 0,
  };
}

export function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) {
    return "E-mail ou senha incorretos. Verifique os dados e tente novamente.";
  }
  if (m.includes("email not confirmed")) {
    return "Confirme o link enviado ao seu e-mail antes de entrar.";
  }
  if (m.includes("user already registered") || m.includes("already been registered")) {
    return "Este e-mail já possui cadastro. Tente entrar na aba Entrar.";
  }
  if (m.includes("password should be at least")) {
    return `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (m.includes("rate limit") || m.includes("too many requests")) {
    return "Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.";
  }
  if (m.includes("invalid email") || m.includes("unable to validate email")) {
    return "Informe um endereço de e-mail válido.";
  }
  if (m.includes("network") || m.includes("failed to fetch")) {
    return "Sem conexão com o servidor. Verifique sua internet e tente novamente.";
  }
  console.warn("Erro de autenticação não mapeado:", message);
  return "Não foi possível concluir a autenticação. Tente novamente ou procure a coordenação.";
}
