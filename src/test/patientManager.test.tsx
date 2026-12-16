import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PatientManager from "@/components/PatientManager";
import PatientRecordSheet, { getMissingFields } from "@/components/PatientRecordSheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Patient } from "@/hooks/useScheduling";

const mockSetFilterSpy = vi.fn();
const mockUpdatePatient = vi.fn();

const incompletePatient: Patient = {
  id: "12345678-aaaa-bbbb-cccc-1234567890ab",
  legacy_id: null,
  name: "ANTONIA GEOVANNA DE ARAUJO ALEXANDRINO DA CONCEICAO",
  sus_card: "051.135.213-10",
  cpf: null,
  dob: "1990-09-02",
  phone: null,
  psf: "BRASÍLIA",
  acs: null,
  observations: null,
  is_pregnant: true,
  dum: null,
  risk_classification: "ALTO",
  gestational_notes: null,
};

const completePatient: Patient = {
  id: "87654321-bbbb-cccc-dddd-1234567890ab",
  legacy_id: null,
  name: "MARIA CLARA PEREIRA DOS SANTOS",
  sus_card: "700987654321000",
  cpf: "12345678900",
  dob: "1990-08-20",
  phone: "88999112233",
  psf: "CENTRO",
  acs: "ANA",
  observations: null,
  is_pregnant: false,
  dum: null,
  risk_classification: null,
  gestational_notes: null,
};

vi.mock("@/hooks/usePatients", () => ({
  usePatients: (_search: string, filter: string) => {
    mockSetFilterSpy(filter);
    const list: Patient[] = [incompletePatient, completePatient];
    return {
      patients:
        filter === "no_phone"
          ? list.filter((p) => !p.phone)
          : list,
      stats: {
        total: 2,
        withSus: 2,
        withoutSus: 0,
        withoutCpf: 1,
        withoutDob: 0,
        withoutPhone: 1,
        withoutPsf: 0,
        incomplete: 0,
      },
      addPatient: vi.fn(),
      updatePatient: mockUpdatePatient,
      deletePatient: vi.fn(),
      mergePatients: vi.fn(),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
      isFetchingNextPage: false,
      hasNextPage: false,
      fetchNextPage: vi.fn(),
    };
  },
}));

vi.mock("@/hooks/usePatientTimeline", () => ({
  usePatientTimeline: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useLoans", () => ({
  useLoans: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useImplanon", () => ({
  useImplanon: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/useHealthUnits", () => ({
  useHealthUnits: () => ({
    data: [
      { id: "u1", name: "BRASÍLIA" },
      { id: "u2", name: "CENTRO" },
    ],
  }),
}));

vi.mock("@/lib/patientRegistry", async () => {
  const actual = await vi.importActual<typeof import("@/lib/patientRegistry")>(
    "@/lib/patientRegistry"
  );
  return {
    ...actual,
    findPotentialDuplicatePatients: vi.fn().mockResolvedValue([]),
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("PatientRecordSheet & PatientManager UX", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("accounts for all 6 registration fields (SUS, CPF, DOB, Phone, PSF, ACS)", () => {
    // incompletePatient has SUS, DOB, PSF filled, and CPF, Telefone, ACS empty -> exact 3 missing
    expect(getMissingFields(incompletePatient)).toEqual(["CPF", "Telefone", "ACS"]);
    expect(getMissingFields(completePatient)).toEqual([]);
  });

  it("applies [&>div]:!block on ScrollArea viewport to prevent Radix table overflow", () => {
    const { container } = render(
      <ScrollArea className="w-64 h-40">
        <div className="truncate">Texto muito longo para testar contenção</div>
      </ScrollArea>
    );
    const viewport = container.querySelector("[data-radix-scroll-area-viewport]");
    expect(viewport).not.toBeNull();
    expect(viewport?.className).toContain("[&>div]:!block");
  });

  it("allows inline quick-completion of all 6 fields from toolbar Completar (3)", async () => {
    const onQuickUpdate = vi.fn().mockResolvedValue({
      ...incompletePatient,
      cpf: "051.135.213-10",
      phone: "88988887777",
      acs: "MARIA",
    });

    renderWithQuery(
      <PatientRecordSheet
        patient={incompletePatient}
        onEdit={vi.fn()}
        onMerge={vi.fn()}
        onDelete={vi.fn()}
        onQuickUpdate={onQuickUpdate}
      />
    );

    const completarBtn = screen.getByRole("button", { name: /Completar \(3\)/i });
    expect(completarBtn).toHaveAttribute(
      "title",
      "Campos não informados: CPF, Telefone, ACS"
    );

    fireEvent.click(completarBtn);

    fireEvent.change(screen.getByPlaceholderText("000.000.000-00"), {
      target: { value: "051.135.213-10" },
    });
    fireEvent.change(screen.getByPlaceholderText("(88) 99999-9999"), {
      target: { value: "88988887777" },
    });
    fireEvent.change(screen.getByPlaceholderText("Nome do ACS"), {
      target: { value: "MARIA" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Salvar dados/i }));

    await waitFor(() => {
      expect(onQuickUpdate).toHaveBeenCalledWith(
        incompletePatient.id,
        expect.objectContaining({
          cpf: "051.135.213-10",
          phone: "88988887777",
          acs: "MARIA",
        })
      );
    });
  });

  it("keeps directory cards clean without noisy Falta: warnings on each patient row", () => {
    class MockIO {
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal("IntersectionObserver", MockIO);

    renderWithQuery(<PatientManager onGetHistory={vi.fn().mockResolvedValue([])} />);

    expect(screen.getAllByText(/ANTONIA GEOVANNA/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/MARIA CLARA PEREIRA/i)).toBeInTheDocument();
    // Directory cards must not display noisy "Falta:" text
    expect(screen.queryByText(/Falta:/i)).toBeNull();
    //Nor misleading "Cadastros completos: 1%"
    expect(screen.queryByText(/Cadastros completos:/i)).toBeNull();
  });
});
