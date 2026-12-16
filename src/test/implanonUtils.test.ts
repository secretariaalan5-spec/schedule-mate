import { describe, expect, it } from "vitest";
import {
  buildUnitImplanonPath,
  buildUnitImplanonUrl,
  getImplanonCardTone,
  maskCpf,
  slugifyUnitName,
} from "@/lib/implanonUtils";

describe("implanonUtils", () => {
  it("slugifies Brazilian health unit names consistently with Postgres RPC", () => {
    expect(slugifyUnitName("SÃO PEDRO")).toBe("sao-pedro");
    expect(slugifyUnitName("CAFUNDÓ")).toBe("cafundo");
    expect(slugifyUnitName("  AP II  ")).toBe("ap-ii");
    expect(slugifyUnitName("BRASÍLIA")).toBe("brasilia");
  });

  it("builds public unit Implanon path and full URL with secret token", () => {
    expect(buildUnitImplanonPath("SÃO PEDRO", "a1b2c3d4e5f6")).toBe(
      "/implanon/sao-pedro/a1b2c3d4e5f6"
    );
    expect(
      buildUnitImplanonUrl("COQUEIROS", "9f8e7d6c5b4a", "https://saude.camocim.gov.br")
    ).toBe("https://saude.camocim.gov.br/implanon/coqueiros/9f8e7d6c5b4a");
  });

  it("masks CPF digits cleanly", () => {
    expect(maskCpf("12345678901")).toBe("123.456.789-01");
  });

  it("assigns semantic card tones matching Agenda rules", () => {
    expect(
      getImplanonCardTone({ status: "pending", expected_removal_at: null })
    ).toBe("pending");
    expect(
      getImplanonCardTone({ status: "released", expected_removal_at: null })
    ).toBe("pending");
    expect(
      getImplanonCardTone({ status: "removed", expected_removal_at: "2020-01-01" })
    ).toBe("neutral");
    expect(
      getImplanonCardTone({ status: "applied", expected_removal_at: "2020-01-01" })
    ).toBe("overdue");
    expect(
      getImplanonCardTone({ status: "applied", expected_removal_at: "2035-01-01" })
    ).toBe("ok");
  });
});
