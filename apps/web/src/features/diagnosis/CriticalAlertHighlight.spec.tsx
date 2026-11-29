// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import type { DiagnosisAlert } from "./model";
import {
  CriticalAlertHighlight,
  type CriticalAlertHighlightProps,
  defaultCriticalAlertHighlightCopy,
} from "./CriticalAlertHighlight";

/**
 * financial-diagnosis T14 (S9/S20) — the critical-alert highlight is a
 * compact escalation summary rendered near the top of the dashboard
 * when at least one critical alert exists: severity as text (never
 * color alone), the principal critical alert label/detail/amount, the
 * critical count when several exist, and a keyboard-accessible action
 * that delegates the scroll/focus escalation to the integration. With
 * no critical alert the component renders nothing — never an empty
 * banner. It is a summary, not a replacement: the complete alerts stay
 * in the detailed panel.
 */

function mockViewportWidth(width: number) {
  window.matchMedia = vi.fn().mockImplementation(
    (query: string): MediaQueryList => {
      const min = /\(min-width:\s*(\d+(?:\.\d+)?)px\)/.exec(query);
      const max = /\(max-width:\s*(\d+(?:\.\d+)?)px\)/.exec(query);
      const matches =
        query.includes("width") &&
        (min === null || width >= Number(min[1])) &&
        (max === null || width <= Number(max[1]));
      return {
        matches,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      };
    },
  );
}

function criticalAlert(
  id: string,
  label: string,
  amount: string | null,
): DiagnosisAlert {
  return {
    id,
    source: "anomaly",
    type: "spending_spike",
    severity: "critical",
    label,
    amount,
    date: "2026-11-12",
    transactionIds: ["trx-1"],
    evidence: null,
  };
}

function attentionAlert(): DiagnosisAlert {
  return {
    id: "anomaly-spending-spike-ocio-0",
    source: "anomaly",
    type: "spending_spike",
    severity: "attention",
    label: "Ocio supera el ritmo previsto",
    amount: "286.00",
    date: "2026-11-12",
    transactionIds: ["trx-1"],
    evidence: null,
  };
}

function highlightProps(
  overrides: Partial<CriticalAlertHighlightProps> = {},
): CriticalAlertHighlightProps {
  return {
    alerts: [criticalAlert("critical-1", "Gasto inusual en ocio", "-300.00")],
    currency: "PEN",
    locale: "es",
    onReview: () => {},
    ...overrides,
  };
}

function renderHighlight(
  overrides: Partial<CriticalAlertHighlightProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  return render(
    <ThemeModeProvider>
      <CriticalAlertHighlight {...highlightProps(overrides)} />
    </ThemeModeProvider>,
  );
}

function money(decimal: string): string {
  return new Intl.NumberFormat("es", {
    style: "currency",
    currency: "PEN",
  }).format(Number(decimal));
}

afterEach(cleanup);

describe("CriticalAlertHighlight visibility rule (T14, S20)", () => {
  it("renders nothing at all when no critical alert exists", () => {
    const { container } = renderHighlight({
      alerts: [attentionAlert()],
    });

    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders nothing with an empty alert list instead of an empty banner", () => {
    const { container } = renderHighlight({ alerts: [] });

    expect(container.firstChild).toBeNull();
  });
});

describe("CriticalAlertHighlight summary content (T14, S9/S20)", () => {
  it("renders the severity as visible text with the principal critical label, detail and amount", () => {
    renderHighlight();

    const banner = screen.getByRole("alert");
    expect(banner).toBeTruthy();
    // Severity is textual — never color alone.
    expect(banner.textContent).toContain("Crítica");
    expect(banner.textContent).toContain("Gasto inusual en ocio");
    expect(banner.textContent).toContain(money("-300.00"));
    // The detail sentence explains the alert, same voice as the panel.
    expect(banner.textContent).toMatch(/gasto inusualmente alto/i);
  });

  it("carries an accessible localized name on the alert landmark", () => {
    renderHighlight();

    expect(
      screen.getByRole("alert", { name: "Alerta crítica prioritaria" }),
    ).toBeTruthy();
  });

  it("uses the first critical alert in priority order as the principal one", () => {
    renderHighlight({
      alerts: [
        attentionAlert(),
        criticalAlert("critical-big", "Principal por impacto", "900.00"),
        criticalAlert("critical-small", "Secundaria menor", "25.00"),
      ],
    });

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Principal por impacto");
    // The secondary critical alert is summarized only through the count.
    expect(banner.textContent).not.toContain("Secundaria menor");
  });

  it("shows the localized critical count when several critical alerts exist", () => {
    renderHighlight({
      alerts: [
        criticalAlert("critical-1", "Principal por impacto", "900.00"),
        criticalAlert("critical-2", "Secundaria menor", "25.00"),
        criticalAlert("critical-3", "Tercera crítica", "10.00"),
      ],
    });

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("3 alertas críticas");
  });

  it("omits the count when exactly one critical alert exists", () => {
    renderHighlight();

    const banner = screen.getByRole("alert");
    expect(banner.textContent).not.toMatch(/alertas críticas/);
  });

  it("renders the summary without amount when the principal alert carries none", () => {
    renderHighlight({
      alerts: [criticalAlert("critical-no-amount", "Sin monto asociado", null)],
    });

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Sin monto asociado");
    expect(banner.textContent).not.toContain("Monto:");
  });
});

describe("CriticalAlertHighlight review action (T14, S20)", () => {
  it("renders a keyboard-accessible button that delegates the review escalation", () => {
    const onReview = vi.fn();
    renderHighlight({ onReview });

    const cta = screen.getByRole("button", { name: "Revisar alertas" });
    // A native button: keyboard operable without extra wiring.
    expect(cta.tagName).toBe("BUTTON");
    fireEvent.click(cta);
    expect(onReview).toHaveBeenCalledTimes(1);
  });
});

describe("CriticalAlertHighlight compact mobile structure (T14, S11)", () => {
  it("renders the complete summary and action without horizontal overflow primitives at 390px", () => {
    const { container } = renderHighlight({}, 390);

    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Crítica");
    expect(banner.textContent).toContain("Gasto inusual en ocio");
    expect(screen.getByRole("button", { name: "Revisar alertas" })).toBeTruthy();
    // No fixed-width or horizontal-scroll primitives: the compact layout
    // must shrink inside the viewport instead of overflowing it.
    expect(container.querySelector("[style*='width']")).toBeNull();
    expect(banner.getAttribute("data-part")).toBe("critical-alert-highlight");
  });
});

describe("CriticalAlertHighlight copy contract (T14)", () => {
  it("pins the exact default Spanish copy", () => {
    expect(defaultCriticalAlertHighlightCopy.ariaLabel).toBe(
      "Alerta crítica prioritaria",
    );
    expect(defaultCriticalAlertHighlightCopy.ctaLabel).toBe("Revisar alertas");
    expect(defaultCriticalAlertHighlightCopy.severityLabel).toBe("Crítica");
    expect(defaultCriticalAlertHighlightCopy.multipleCountText(2)).toBe(
      "2 alertas críticas",
    );
  });

  it("honours integration copy overrides centrally", () => {
    renderHighlight({
      copy: {
        ctaLabel: "Custom review",
        ariaLabel: "Custom critical",
        severityLabel: "Critical override",
        multipleCountText: (count) => `${count} custom criticals`,
      },
      alerts: [
        criticalAlert("critical-1", "Principal", "900.00"),
        criticalAlert("critical-2", "Secundaria", "25.00"),
      ],
    });

    expect(
      screen.getByRole("alert", { name: "Custom critical" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Custom review" })).toBeTruthy();
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Critical override");
    expect(banner.textContent).toContain("2 custom criticals");
  });
});

describe("CriticalAlertHighlight rich evidence detail (financial-diagnosis T15, S21)", () => {
  it("consumes the duplicate cluster occurrences and dates in the principal detail without breaking the banner", () => {
    const clusterCritical: DiagnosisAlert = {
      id: "anomaly-duplicate_charge-taxi-0",
      source: "anomaly",
      type: "duplicate_charge",
      severity: "critical",
      label: "Taxi",
      amount: "18.00",
      date: "2026-11-03",
      transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
      evidence: {
        type: "duplicate_charge",
        occurrences: 3,
        firstDate: "2026-11-03",
        lastDate: "2026-11-06",
        categoryId: "cat-transport",
        categoryLabel: "Transporte",
        clusters: [
          {
            amount: "18.00",
            occurrences: 3,
            firstDate: "2026-11-03",
            lastDate: "2026-11-06",
            transactionIds: ["tx-dup-1", "tx-dup-2", "tx-dup-3"],
          },
        ],
      },
    };
    renderHighlight({ alerts: [clusterCritical] });

    const banner = screen.getByRole("alert");
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    expect(detail?.textContent).toContain("3 cargos");
    expect(detail?.textContent).toContain(money("18.00"));
    // Severity text, label and CTA survive the richer detail.
    expect(banner.textContent).toContain("Crítica");
    expect(banner.textContent).toContain("Taxi");
    expect(screen.getByRole("button", { name: "Revisar alertas" })).toBeTruthy();
  });
});

describe("CriticalAlertHighlight vehicle burden detail (financial-diagnosis T16, S20/S23)", () => {
  it("consumes the high vehicle installment evidence in the principal detail without breaking the banner", () => {
    const vehicleCritical: DiagnosisAlert = {
      id: "anomaly-vehicle_installment_income_ratio-debt-auto-1-0",
      source: "anomaly",
      type: "vehicle_installment_income_ratio",
      severity: "critical",
      label: "Crédito vehicular",
      amount: "950.00",
      date: "2026-11-30",
      transactionIds: [],
      evidence: {
        type: "vehicle_installment_income_ratio",
        debtId: "debt-auto-1",
        debtName: "Crédito vehicular",
        currency: "PEN",
        period: { from: "2025-12-01", to: "2026-11-30" },
        installment: "950.00",
        income: "60000.00",
        lookbackMonths: 12,
        ratioPercent: "22.00",
        attentionThresholdPercent: "15.00",
        highThresholdPercent: "20.00",
      },
    };
    renderHighlight({ alerts: [vehicleCritical] });

    const banner = screen.getByRole("alert");
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    // The same rich detail the panel renders: debt, installment, ratio.
    expect(detail?.textContent).toContain("Crédito vehicular");
    expect(detail?.textContent).toContain(money("950.00"));
    expect(detail?.textContent).toContain("22%");
    expect(detail?.textContent).toContain("20%");
    expect(banner.textContent).toContain("Crítica");
    expect(screen.getByRole("button", { name: "Revisar alertas" })).toBeTruthy();
  });
});

describe("CriticalAlertHighlight projected zero-balance detail (financial-diagnosis T17, S20/S24)", () => {
  it("consumes the critical zero-crossing evidence in the principal detail without breaking the banner", () => {
    const zeroCrossingCritical: DiagnosisAlert = {
      id: "indicator-projected-zero-balance",
      source: "indicator",
      type: "projected_zero_balance",
      severity: "critical",
      label: "Saldo proyectado hacia cero",
      amount: null,
      date: "2026-12-01",
      transactionIds: [],
      evidence: {
        type: "projected_zero_balance",
        band: "p50",
        date: "2026-12-01",
        daysAhead: 12,
      },
    };
    renderHighlight({ alerts: [zeroCrossingCritical] });

    const banner = screen.getByRole("alert");
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    expect(detail?.textContent).toContain("p50");
    expect(detail?.textContent).toMatch(/01\/12\/2026/);
    expect(detail?.textContent).toContain("12 días");
    expect(banner.textContent).toContain("Crítica");
    expect(screen.getByRole("button", { name: "Revisar alertas" })).toBeTruthy();
  });
});

describe("CriticalAlertHighlight consolidated duplicate detail (financial-diagnosis T19, S20/S26)", () => {
  function consolidatedCombiCritical(): DiagnosisAlert {
    return {
      id: "anomaly-duplicate_charge-combi-0",
      source: "anomaly",
      type: "duplicate_charge",
      severity: "critical",
      label: "Combi",
      amount: null,
      date: "2026-11-10",
      transactionIds: ["tx-c5-1", "tx-c5-2", "tx-c19-1", "tx-c19-2", "tx-c19-3"],
      evidence: {
        type: "duplicate_charge",
        occurrences: 5,
        firstDate: "2026-10-02",
        lastDate: "2026-11-10",
        categoryId: "cat-transport",
        categoryLabel: "Transporte",
        clusters: [
          {
            amount: "5.00",
            occurrences: 2,
            firstDate: "2026-10-02",
            lastDate: "2026-10-05",
            transactionIds: ["tx-c5-1", "tx-c5-2"],
          },
          {
            amount: "19.00",
            occurrences: 3,
            firstDate: "2026-11-01",
            lastDate: "2026-11-10",
            transactionIds: ["tx-c19-1", "tx-c19-2", "tx-c19-3"],
          },
        ],
      },
    };
  }

  it("shows one concept-level critical alert without repeating the concept or inventing an aggregate amount", () => {
    renderHighlight({ alerts: [consolidatedCombiCritical()] });

    const banners = screen.getAllByRole("alert");
    // Exactly one banner for the concept — no repeated combi entries.
    expect(banners).toHaveLength(1);
    const banner = banners[0]!;
    // Only one critical alert exists, so no multi-count text.
    expect(banner.textContent).not.toMatch(/alertas críticas/);
    const label = banner.querySelector("strong");
    expect(label?.textContent).toContain("Combi");
    const detail = banner.querySelector('[data-part="critical-alert-detail"]');
    // The consolidated detail names the pattern count and the cluster
    // breakdown — evidence preserved, never a fabricated total.
    expect(detail?.textContent).toMatch(/2 patrones/);
    expect(detail?.textContent).toContain(money("5.00"));
    expect(detail?.textContent).toContain(money("19.00"));
    expect(screen.getByRole("button", { name: "Revisar alertas" })).toBeTruthy();
  });
});
