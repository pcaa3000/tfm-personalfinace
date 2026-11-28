// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ThemeModeProvider } from "../../theme-mode";
import type { ExpenseCategoryView } from "../reports/api";
import type { DiagnosisAlert, DiagnosisDistribution } from "./model";
import {
  defaultExpenseDistributionCopy,
  DiagnosisAlertsSection,
  type DiagnosisAlertsSectionProps,
  ExpenseDistributionSection,
  type ExpenseDistributionSectionProps,
} from "./DistributionAlertsSection";

/**
 * financial-diagnosis T6/T11 (S8-S9, S15) — the distribution rail panel
 * renders horizontal bars as the primary visualization in every
 * viewport (T11 replaced the desktop donut: no donut/pie/ring semantics
 * remain), carrying exact category/%/amount data plus a visible total
 * summary, never fabricating bars when distribution data is empty or
 * insufficient; the alerts rail panel renders collapsible disclosure
 * items whose severity is textual and colored, with critical alerts
 * open by default and attention/opportunity closed, and an honest
 * empty state when the model produces no alerts.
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

function category(
  key: string,
  label: string,
  total: string,
  percentOfExpenses: number,
): ExpenseCategoryView {
  return {
    categoryId: `cat-${key}`,
    key,
    label,
    nature: "essential",
    total,
    percentOfExpenses,
    transactionCount: 3,
  };
}

function availableDistribution(): DiagnosisDistribution {
  return {
    availability: "available",
    totalExpenses: "6450.00",
    categories: [
      category("housing", "Vivienda", "2258.00", 35),
      category("food", "Alimentación", "1548.00", 24),
      category("transport", "Transporte", "839.00", 13),
      category("health", "Salud", "645.00", 10),
      category("leisure", "Ocio", "580.00", 9),
      category("other", "Otros", "580.00", 9),
    ],
  };
}

function emptyDistribution(): DiagnosisDistribution {
  return {
    availability: "empty",
    totalExpenses: "0.00",
    categories: [],
  };
}

function insufficientDistribution(): DiagnosisDistribution {
  return {
    availability: "insufficient",
    reason: "missing_expenses_by_category",
    totalExpenses: null,
    categories: [],
  };
}

function distributionProps(
  overrides: Partial<ExpenseDistributionSectionProps> = {},
): ExpenseDistributionSectionProps {
  return {
    distribution: availableDistribution(),
    currency: "PEN",
    locale: "es",
    ...overrides,
  };
}

function renderDistribution(
  overrides: Partial<ExpenseDistributionSectionProps> = {},
  viewportWidth = 1280,
) {
  mockViewportWidth(viewportWidth);
  return render(
    <ThemeModeProvider>
      <ExpenseDistributionSection {...distributionProps(overrides)} />
    </ThemeModeProvider>,
  );
}

function alertFixtures(): readonly DiagnosisAlert[] {
  return [
    {
      id: "indicator-net-flow-deficit",
      source: "indicator",
      type: "net_flow_deficit",
      severity: "critical",
      label: "Flujo neto",
      amount: "-300.00",
      date: null,
      transactionIds: [],
      evidence: null,
    },
    {
      id: "anomaly-spending-spike-ocio-0",
      source: "anomaly",
      type: "spending_spike",
      severity: "attention",
      label: "Ocio supera el ritmo previsto",
      amount: "286.00",
      date: "2026-11-12",
      transactionIds: ["trx-1"],
      evidence: null,
    },
    {
      id: "anomaly-subscription-price_increase-netflix-1",
      source: "anomaly",
      type: "subscription_price_increase",
      severity: "opportunity",
      label: "Suscripción sube de precio",
      amount: "45.90",
      date: "2026-11-03",
      transactionIds: ["trx-2"],
      evidence: null,
    },
  ];
}

function alertsProps(
  overrides: Partial<DiagnosisAlertsSectionProps> = {},
): DiagnosisAlertsSectionProps {
  return {
    alerts: alertFixtures(),
    currency: "PEN",
    locale: "es",
    ...overrides,
  };
}

function renderAlerts(overrides: Partial<DiagnosisAlertsSectionProps> = {}) {
  mockViewportWidth(1280);
  return render(
    <ThemeModeProvider>
      <DiagnosisAlertsSection {...alertsProps(overrides)} />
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

describe("ExpenseDistributionSection horizontal bars at desktop (T11, S8)", () => {
  it("renders the panel heading and artboard hint", () => {
    renderDistribution();

    expect(
      screen.getByRole("heading", { name: "Distribución del gasto" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/participación por categoría/i),
    ).toBeTruthy();
  });

  it("renders no donut, pie or progress-ring semantics at desktop", () => {
    const { container } = renderDistribution();

    // T11: the donut is gone in every viewport — no SVG chart, no image
    // role and no progress-ring semantics remain in the panel.
    expect(
      container.querySelector('[data-part="distribution-donut"]'),
    ).toBeNull();
    expect(
      container.querySelectorAll('[data-part="donut-slice"]'),
    ).toHaveLength(0);
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    // The donut legend rows are gone too: bars are the only visualization.
    expect(
      container.querySelector('[data-part="donut-legend-row"]'),
    ).toBeNull();
  });

  it("renders horizontal bars with exact category, percent and amount at desktop", () => {
    renderDistribution();

    const bars = screen.getByRole("list", {
      name: /barras horizontales/i,
    });
    expect(bars).toBeTruthy();
    const items = within(bars).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[0]!.textContent).toContain("Vivienda");
    expect(items[0]!.textContent).toContain("35%");
    expect(items[0]!.textContent).toContain(money("2258.00"));
    expect(items[1]!.textContent).toContain("Alimentación");
    expect(items[1]!.textContent).toContain("24%");
    expect(items[1]!.textContent).toContain(money("1548.00"));
    expect(items[3]!.textContent).toContain("Salud");
    expect(items[3]!.textContent).toContain("10%");
    expect(items[3]!.textContent).toContain(money("645.00"));
  });

  it("renders the total summary with the locale-formatted total at desktop", () => {
    const { container } = renderDistribution();

    const total = container.querySelector('[data-part="distribution-total"]');
    expect(total).toBeTruthy();
    expect(total?.textContent).toContain(money("6450.00"));
    expect(total?.textContent).toMatch(/gasto total/i);
  });

  it("sizes each horizontal bar track proportionally to the category percent", () => {
    const { container } = renderDistribution();

    const firstBar = container.querySelector(
      '[data-part="expense-bar-fill"][data-category-key="housing"]',
    );
    expect(firstBar?.getAttribute("style")).toContain("width: 35%");
  });
});

describe("ExpenseDistributionSection horizontal bars at mobile (T11, S8)", () => {
  it("renders the same horizontal bars and total summary without any donut", () => {
    const { container } = renderDistribution({}, 390);

    expect(
      container.querySelector('[data-part="distribution-donut"]'),
    ).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    const bars = screen.getByRole("list", {
      name: /barras horizontales/i,
    });
    expect(bars).toBeTruthy();
    const items = within(bars).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[0]!.textContent).toContain("Vivienda");
    expect(items[0]!.textContent).toContain("35%");
    expect(items[0]!.textContent).toContain(money("2258.00"));
    expect(items[3]!.textContent).toContain("Salud");
    expect(items[3]!.textContent).toContain("10%");
    expect(items[3]!.textContent).toContain(money("645.00"));
    // The total summary survives the compact viewport too.
    const total = container.querySelector('[data-part="distribution-total"]');
    expect(total?.textContent).toContain(money("6450.00"));
  });

  it("sizes each horizontal bar track proportionally to the category percent", () => {
    const { container } = renderDistribution({}, 390);

    const firstBar = container.querySelector(
      '[data-part="expense-bar-fill"][data-category-key="housing"]',
    );
    expect(firstBar?.getAttribute("style")).toContain("width: 35%");
  });
});

describe("ExpenseDistributionSection honest empty states (T11, S8, S15)", () => {
  it("renders an honest empty state without fabricating bars or a total", () => {
    const { container } = renderDistribution({
      distribution: emptyDistribution(),
    });

    expect(screen.getByText(/sin gastos registrados/i)).toBeTruthy();
    expect(container.querySelector('[data-part="distribution-bars"]')).toBeNull();
    expect(
      container.querySelector('[data-part="distribution-total"]'),
    ).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.queryByText(/vivienda/i)).toBeNull();
  });

  it("renders an honest insufficient state without fabricating bars or a total", () => {
    const { container } = renderDistribution({
      distribution: insufficientDistribution(),
    });

    expect(
      screen.getByText(/no se pudo calcular la distribución/i),
    ).toBeTruthy();
    expect(container.querySelector('[data-part="distribution-bars"]')).toBeNull();
    expect(
      container.querySelector('[data-part="distribution-total"]'),
    ).toBeNull();
  });

  it("renders the mobile empty state without bars either", () => {
    const { container } = renderDistribution(
      { distribution: emptyDistribution() },
      390,
    );

    expect(screen.getByText(/sin gastos registrados/i)).toBeTruthy();
    expect(container.querySelector('[data-part="distribution-bars"]')).toBeNull();
    expect(
      container.querySelector('[data-part="distribution-total"]'),
    ).toBeNull();
  });
});

describe("DiagnosisAlertsSection disclosure behavior (T6, S9)", () => {
  it("renders the panel heading and the exact artboard hint", () => {
    renderAlerts();

    expect(
      screen.getByRole("heading", { name: "Alertas que explican el score" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Cada alerta indica severidad con texto y color; despliega para ver el detalle",
      ),
    ).toBeTruthy();
  });

  it("renders every alert with its severity as visible text", () => {
    renderAlerts();

    expect(screen.getByText("Crítica")).toBeTruthy();
    expect(screen.getByText("Atención")).toBeTruthy();
    expect(screen.getByText("Oportunidad")).toBeTruthy();
    expect(screen.getByText("Ocio supera el ritmo previsto")).toBeTruthy();
  });

  it("binds the severity color semantically per alert item", () => {
    const { container } = renderAlerts();

    expect(
      container.querySelector('[data-severity="critical"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-severity="attention"]'),
    ).toBeTruthy();
    expect(
      container.querySelector('[data-severity="opportunity"]'),
    ).toBeTruthy();
  });

  it("opens the critical alert by default and keeps attention/opportunity closed", () => {
    renderAlerts();

    const critical = screen.getByRole("button", { name: /flujo neto/i });
    const attention = screen.getByRole("button", {
      name: /ocio supera el ritmo previsto/i,
    });
    const opportunity = screen.getByRole("button", {
      name: /suscripción sube de precio/i,
    });
    expect(critical.getAttribute("aria-expanded")).toBe("true");
    expect(attention.getAttribute("aria-expanded")).toBe("false");
    expect(opportunity.getAttribute("aria-expanded")).toBe("false");
  });

  it("expands a closed alert when its disclosure control is activated", () => {
    renderAlerts();

    const attention = screen.getByRole("button", {
      name: /ocio supera el ritmo previsto/i,
    });
    fireEvent.click(attention);
    expect(attention.getAttribute("aria-expanded")).toBe("true");
  });

  it("collapses the default-open critical alert when activated", () => {
    renderAlerts();

    const critical = screen.getByRole("button", { name: /flujo neto/i });
    fireEvent.click(critical);
    expect(critical.getAttribute("aria-expanded")).toBe("false");
  });

  it("renders detail content with locale-formatted amount and date", () => {
    renderAlerts();

    const attention = screen.getByRole("button", {
      name: /ocio supera el ritmo previsto/i,
    });
    fireEvent.click(attention);
    const detail = document.querySelector(
      '[data-part="alert-detail"][data-alert-id="anomaly-spending-spike-ocio-0"]',
    );
    expect(detail?.textContent).toContain(money("286.00"));
    expect(detail?.textContent).toMatch(/2026|noviembre|nov\./i);
  });

  it("renders an honest empty state when the model produces no alerts", () => {
    renderAlerts({ alerts: [] });

    expect(screen.getByText(/sin alertas/i)).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText("Crítica")).toBeNull();
  });
});

describe("indicator alert label localization (T10, S9)", () => {
  it("resolves indicator alert labels through copy by stable type key", () => {
    renderAlerts({
      copy: {
        indicatorLabels: { net_flow_deficit: "Custom net flow label" },
      },
    });

    expect(
      screen.getByRole("button", { name: /custom net flow label/i }),
    ).toBeTruthy();
    // The hardcoded model label no longer renders for the indicator alert.
    expect(screen.queryByRole("button", { name: /flujo neto/i })).toBeNull();
    // Backend anomaly labels render raw — never translated user data.
    expect(screen.getByText("Ocio supera el ritmo previsto")).toBeTruthy();
    expect(screen.getByText("Suscripción sube de precio")).toBeTruthy();
  });

  it("resolves the liquidity indicator label through copy by its stable type key", () => {
    const liquidityAlert: DiagnosisAlert = {
      id: "indicator-liquidity-low",
      source: "indicator",
      type: "liquidity_below_safe_floor",
      severity: "attention",
      label: "Liquidez",
      amount: null,
      date: null,
      transactionIds: [],
      evidence: null,
    };
    renderAlerts({
      alerts: [liquidityAlert],
      copy: {
        indicatorLabels: {
          liquidity_below_safe_floor: "Custom liquidity label",
        },
      },
    });

    expect(
      screen.getByRole("button", { name: /custom liquidity label/i }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /liquidez/i }),
    ).toBeNull();
  });

  it("keeps the exact default Spanish labels for the known indicator types", () => {
    const liquidityAlert: DiagnosisAlert = {
      id: "indicator-liquidity-low",
      source: "indicator",
      type: "liquidity_below_safe_floor",
      severity: "attention",
      label: "Liquidez",
      amount: null,
      date: null,
      transactionIds: [],
      evidence: null,
    };
    renderAlerts({ alerts: [...alertFixtures(), liquidityAlert] });

    expect(screen.getByRole("button", { name: /flujo neto/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /liquidez/i })).toBeTruthy();
  });

  it("falls back to the model label for indicator alerts of unknown future types", () => {
    const futureAlert: DiagnosisAlert = {
      id: "indicator-future-unknown",
      source: "indicator",
      type: "future_unknown_type",
      severity: "attention",
      label: "Etiqueta futura del modelo",
      amount: null,
      date: null,
      transactionIds: [],
      evidence: null,
    };
    renderAlerts({ alerts: [futureAlert] });

    expect(screen.getByText("Etiqueta futura del modelo")).toBeTruthy();
  });

  it("never translates backend anomaly labels even when the type collides with an indicator key", () => {
    const collidingAnomaly: DiagnosisAlert = {
      id: "anomaly-net-flow-collision",
      source: "anomaly",
      type: "net_flow_deficit",
      severity: "attention",
      label: "Café duplicado",
      amount: "25.00",
      date: "2026-11-03",
      transactionIds: ["trx-9"],
      evidence: null,
    };
    renderAlerts({
      alerts: [collidingAnomaly],
      copy: {
        indicatorLabels: { net_flow_deficit: "Custom net flow label" },
      },
    });

    expect(screen.getByText("Café duplicado")).toBeTruthy();
    expect(screen.queryByText(/custom net flow label/i)).toBeNull();
  });
});

describe("typed copy contract (T6, S8-S9)", () => {
  it("carries no dead donut copy keys in the distribution copy defaults while keeping bar and total copy", () => {
    // T11 cleanup: the donut was removed from every viewport, so its
    // copy keys must not survive in the contract; bar/total/empty/
    // insufficient copy stays exactly as before.
    expect("donutChartLabel" in defaultExpenseDistributionCopy).toBe(false);
    expect("legendAriaLabel" in defaultExpenseDistributionCopy).toBe(false);
    expect("donutDescription" in defaultExpenseDistributionCopy).toBe(false);
    expect(defaultExpenseDistributionCopy.barsAriaLabel).toBe(
      "Distribución del gasto en barras horizontales",
    );
    expect(defaultExpenseDistributionCopy.totalCaption).toBe("gasto total");
    expect(defaultExpenseDistributionCopy.emptyTitle).toBe(
      "Sin gastos registrados en el período.",
    );
    expect(defaultExpenseDistributionCopy.insufficientTitle).toBe(
      "No se pudo calcular la distribución del gasto.",
    );
  });

  it("allows the integration to override distribution copy centrally", () => {
    renderDistribution({
      copy: { title: "Custom distribution title" },
    });

    expect(
      screen.getByRole("heading", { name: "Custom distribution title" }),
    ).toBeTruthy();
  });

  it("allows the integration to override alert copy centrally", () => {
    renderAlerts({
      copy: {
        title: "Custom alerts title",
        severityLabels: { critical: "Critical override" },
      },
    });

    expect(
      screen.getByRole("heading", { name: "Custom alerts title" }),
    ).toBeTruthy();
    expect(screen.getByText("Critical override")).toBeTruthy();
  });
});

describe("evidence-rich alert detail (financial-diagnosis T15, S21/S22)", () => {
  function richDuplicateAlert(): DiagnosisAlert {
    return {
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
      },
    };
  }

  function richPriceIncreaseAlert(
    classification: "subscription" | "recurring_charge" | "recurring_category_spend",
  ): DiagnosisAlert {
    return {
      id: `anomaly-subscription_price_increase-x-${classification}`,
      source: "anomaly",
      type: "subscription_price_increase",
      severity: "attention",
      label: "Streamflix",
      amount: "45.90",
      date: "2026-11-03",
      transactionIds: ["tx-sub-latest"],
      evidence: {
        type: "subscription_price_increase",
        classification,
        categoryId: "cat-leisure",
        categoryLabel: "Ocio",
        baselineMedian: "30.00",
        latestAmount: "45.90",
        latestDate: "2026-11-03",
        deltaPercent: "53.00",
      },
    };
  }

  function richSpikeAlert(): DiagnosisAlert {
    return {
      id: "anomaly-spending_spike-restaurante-0",
      source: "anomaly",
      type: "spending_spike",
      severity: "attention",
      label: "Restaurante Norte",
      amount: "286.00",
      date: "2026-11-12",
      transactionIds: ["tx-spike"],
      evidence: {
        type: "spending_spike",
        categoryId: "cat-food",
        categoryLabel: "Alimentación",
        amount: "286.00",
        baselineMedian: "40.00",
        date: "2026-11-12",
      },
    };
  }

  function detailTextOf(alert: DiagnosisAlert): string {
    renderAlerts({ alerts: [alert] });
    const detail = document.querySelector(
      `[data-part="alert-detail"][data-alert-id="${alert.id}"]`,
    );
    return detail?.textContent ?? "";
  }

  it("shows the duplicate cluster occurrences, amount, merchant and first/last dates", () => {
    const text = detailTextOf(richDuplicateAlert());

    // Financially meaningful evidence: how many identical charges, of
    // what amount, where, and the cluster boundary dates.
    expect(text).toContain("3 cargos");
    expect(text).toContain(money("18.00"));
    expect(text).toContain("Taxi");
    expect(text).toMatch(/03\/11\/2026/);
    expect(text).toMatch(/06\/11\/2026/);
  });

  it("shows the duplicate cluster category when it differs from the merchant label", () => {
    const text = detailTextOf(richDuplicateAlert());

    expect(text).toMatch(/categoría: transporte/i);
  });

  it("presents subscription-classified increases cautiously as a possible subscription", () => {
    const text = detailTextOf(richPriceIncreaseAlert("subscription"));

    expect(text).toMatch(/posible suscripción/i);
    expect(text).toContain("Streamflix");
    expect(text).toContain(money("45.90"));
    expect(text).toContain(money("30.00"));
    expect(text).toContain("53%");
  });

  it("presents recurring_charge increases as a recurring charge, never a subscription", () => {
    const text = detailTextOf(richPriceIncreaseAlert("recurring_charge"));

    expect(text).toMatch(/cargo recurrente/i);
    expect(text).not.toMatch(/suscripción/i);
    expect(text).toContain("Streamflix");
    expect(text).toContain(money("45.90"));
    expect(text).toContain(money("30.00"));
    expect(text).toContain("53%");
  });

  it("presents recurring_category_spend increases as recurring category spend with the category, never a subscription", () => {
    const text = detailTextOf(
      richPriceIncreaseAlert("recurring_category_spend"),
    );

    expect(text).toMatch(/gasto recurrente/i);
    expect(text).not.toMatch(/suscripción/i);
    expect(text).toContain("Ocio");
    expect(text).toContain(money("45.90"));
    expect(text).toContain(money("30.00"));
  });

  it("shows the spike amount against the usual baseline with the category", () => {
    const text = detailTextOf(richSpikeAlert());

    expect(text).toContain(money("286.00"));
    expect(text).toContain("Restaurante Norte");
    expect(text).toContain(money("40.00"));
    expect(text).toMatch(/categoría: alimentación/i);
  });

  it("falls back to the generic honest sentence when the alert carries no evidence", () => {
    const bareAlert: DiagnosisAlert = {
      id: "anomaly-duplicate_charge-bare-0",
      source: "anomaly",
      type: "duplicate_charge",
      severity: "attention",
      label: "Cargo sin evidencia",
      amount: "25.00",
      date: "2026-11-03",
      transactionIds: ["trx-1"],
      evidence: null,
    };
    const text = detailTextOf(bareAlert);

    // No occurrences count, no category, no fabricated baseline.
    expect(text).not.toMatch(/\d+ cargos idénticos/);
    expect(text).not.toMatch(/categoría:/i);
    expect(text).toMatch(/cargos repetidos|duplicado/i);
    expect(text).toContain(money("25.00"));
  });

  it("omits the category fragment when the category matches the label or is absent", () => {
    const sameLabel = richDuplicateAlert();
    const withSameLabel: DiagnosisAlert = {
      ...sameLabel,
      label: "Transporte",
    };
    expect(detailTextOf(withSameLabel)).not.toMatch(/categoría:/i);

    const noCategory: DiagnosisAlert = {
      ...sameLabel,
      evidence: {
        type: "duplicate_charge",
        occurrences: 3,
        firstDate: "2026-11-03",
        lastDate: "2026-11-06",
        categoryId: null,
        categoryLabel: null,
      },
    };
    const text = detailTextOf(noCategory);
    expect(text).not.toMatch(/categoría:/i);
    // The rest of the cluster evidence still renders.
    expect(text).toContain("3 cargos");
  });
});
