import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import HealthUnitsManager from "@/components/HealthUnitsManager";

const mockUnits = [
  { id: "u1", name: "CENTRO", address: "Rua Principal, 100" },
  { id: "u2", name: "SÃO PEDRO", address: null },
  { id: "u3", name: "BRASÍLIA", address: "Av. Central, 45" },
];

vi.mock("@/hooks/useHealthUnits", () => ({
  useHealthUnits: () => ({
    data: mockUnits,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useHealthUnitsPatientCounts: () => ({
    data: {
      CENTRO: 120,
      "SÃO PEDRO": 45,
      BRASÍLIA: 210,
    },
    isLoading: false,
  }),
  useHealthUnitsMutations: () => ({
    addHealthUnit: vi.fn(),
    updateHealthUnit: vi.fn(),
    deleteHealthUnit: vi.fn(),
    isAdding: false,
    isUpdating: false,
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => Promise.resolve({ count: 400, data: [], error: null }),
    }),
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("HealthUnitsManager list view", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders units in a structured list sorted alphabetically with addresses and counts", () => {
    renderWithQuery(<HealthUnitsManager />);

    const list = screen.getByRole("list", { name: /Lista de unidades de saúde/i });
    expect(list).toBeInTheDocument();

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);

    // Alphabetical default order: BRASÍLIA, CENTRO, SÃO PEDRO
    expect(items[0]).toHaveTextContent("BRASÍLIA");
    expect(items[1]).toHaveTextContent("CENTRO");
    expect(items[2]).toHaveTextContent("SÃO PEDRO");
    expect(items[2]).toHaveTextContent("Endereço não cadastrado");
  });

  it("filters the unit list by name or address", () => {
    renderWithQuery(<HealthUnitsManager />);

    const search = screen.getByPlaceholderText(/Buscar unidade por nome ou endereço/i);
    fireEvent.change(search, { target: { value: "Principal" } });

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("CENTRO");
  });
});
