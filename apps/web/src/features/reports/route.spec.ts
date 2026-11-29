// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  currentAppRoute,
  navigateToDiagnosis,
  navigateToMovements,
  navigateToPanel,
  navigateToReports,
  navigateToSavings,
  useAppRoute,
} from "./route";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

describe("hash route (reports-monthly T7, S7)", () => {
  it("resolves 'panel' for the empty and '#/' hashes", () => {
    window.location.hash = "";
    expect(currentAppRoute()).toBe("panel");
    window.location.hash = "#/";
    expect(currentAppRoute()).toBe("panel");
  });

  it("resolves 'movements' for '#/movimientos' and navigates both ways", () => {
    navigateToMovements();
    expect(window.location.hash).toBe("#/movimientos");
    expect(currentAppRoute()).toBe("movements");

    navigateToPanel();
    expect(currentAppRoute()).toBe("panel");
  });

  it("resolves 'reports' for '#/reports' and navigates both ways", () => {
    navigateToReports();
    expect(window.location.hash).toBe("#/reports");
    expect(currentAppRoute()).toBe("reports");

    navigateToPanel();
    expect(currentAppRoute()).toBe("panel");
  });

  // financial-diagnosis T1 (S12): the health dashboard lives at the
  // real '#/salud' hash route, consistent with the Spanish '#/ahorro'.
  it("resolves 'diagnosis' for '#/salud' and navigates both ways", () => {
    navigateToDiagnosis();
    expect(window.location.hash).toBe("#/salud");
    expect(currentAppRoute()).toBe("diagnosis");

    navigateToPanel();
    expect(currentAppRoute()).toBe("panel");
  });

  it("keeps the existing hashes resolving to their routes", () => {
    navigateToSavings();
    expect(currentAppRoute()).toBe("savings");
    navigateToReports();
    expect(currentAppRoute()).toBe("reports");
  });

  it("useAppRoute re-renders on hashchange", async () => {
    const { result } = renderHook(() => useAppRoute());
    expect(result.current).toBe("panel");

    await act(async () => {
      navigateToReports();
      // jsdom fires hashchange asynchronously.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current).toBe("reports");
  });
});
