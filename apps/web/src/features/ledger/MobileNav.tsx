import { ButtonBase, Fab, Paper, Typography, useMediaQuery } from "@mui/material";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { HealthIcon } from "../diagnosis/icons";
import {
  navigateToBudgets,
  navigateToDiagnosis,
  navigateToMovements,
  navigateToPanel,
  navigateToSavings,
} from "../reports/route";
import {
  ChartIcon,
  CoinIcon,
  HomeIcon,
  ListIcon,
  PlusIcon,
  WalletIcon,
} from "./icons";

interface Props {
  /**
   * Operational movements target. Historical prop name retained;
   * omitted it falls back to the shared '#/movimientos' helper
   * (panel-summary T1, S11).
   */
  onNavigateList?: () => void;
  /**
   * reports-monthly T7: optional — the FAB is only rendered when a
   * handler exists, so the reports page (no movement dialog) hides it.
   */
  onNewMovement?: () => void;
  /** reports-monthly T7: navigates to the '#/reports' route. */
  onNavigateReports?: () => void;
  /** savings-plan T5: navigates to '#/ahorro' (defaults to the shared
   * hash helper when omitted). */
  onNavigateSavings?: () => void;
  /** annual-budget T6: navigates to '#/presupuesto' (same
   * shared-hash-helper fallback as savings). */
  onNavigateBudgets?: () => void;
  /** financial-diagnosis T1 (S12): navigates to '#/salud' (same
   * shared-hash-helper fallback as savings). */
  onNavigateDiagnosis?: () => void;
  /** Nav item rendered as current; defaults to the ledger panel. */
  active?:
    | "panel"
    | "movements"
    | "reports"
    | "savings"
    | "budgets"
    | "diagnosis";
}

/**
 * Mobile chrome (S12-6): floating dark pill tabbar with the mint active
 * item + violet FAB that opens the movement dialog.
 */
export function MobileNav({
  onNavigateList,
  onNewMovement,
  onNavigateReports,
  onNavigateSavings,
  onNavigateBudgets,
  onNavigateDiagnosis,
  active = "panel",
}: Props) {
  const { t } = useTranslation();
  // ledger-ux-improvements T6 (S15): only narrow mobile widths need the
  // compact active-only label treatment; wider mobile/tablet layouts have
  // enough room to keep every destination labelled.
  const compactLabels = useMediaQuery("(max-width:480px)");

  // ledger-ux-improvements T7 (S17): the fixed circular '+' FAB overlaps the
  // amount/actions column of the content while scrolling. Confirmed UX rule
  // (L8/L12): hide while scrolling down beyond a small threshold, reappear
  // while scrolling up, and stay visible at the very top or bottom of the
  // list. Deliberately no timer-based reappearance — only scroll direction
  // or position bring it back. The Fab stays mounted but is visually and
  // accessibly hidden (visibility/opacity/pointer-events + aria-hidden).
  const [fabVisible, setFabVisible] = useState(true);

  useEffect(() => {
    if (!onNewMovement) return undefined;
    const THRESHOLD = 8;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      if (y <= 0 || y >= maxScroll - 2) {
        setFabVisible(true);
      } else if (y > lastY + THRESHOLD) {
        setFabVisible(false);
      } else if (y < lastY - THRESHOLD) {
        setFabVisible(true);
      }
      if (Math.abs(y - lastY) > THRESHOLD) {
        lastY = y;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [onNewMovement]);

  const item = (
    icon: React.ReactNode,
    label: string,
    current: boolean,
    onClick?: () => void,
  ) => (
    <ButtonBase
      key={label}
      onClick={onClick}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      sx={{
        // ledger-ux-improvements T6 (S15): with six destinations the text
        // labels overlap at narrow mobile widths, so the compact bar only
        // renders the visible label of the active destination and gives it
        // extra flex width; every button keeps its full accessible name
        // through aria-label.
        flex: compactLabels && current ? 1.6 : 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 0.4,
        minHeight: 50,
        borderRadius: "22px",
        color: current ? "#3dd68c" : "rgb(255 255 255 / 0.55)",
        bgcolor: current ? "rgb(61 214 140 / 0.12)" : "transparent",
        fontSize: 10.5,
        fontWeight: 650,
      }}
    >
      {icon}
      {!compactLabels || current ? (
        <Typography
          component="span"
          sx={{ fontSize: 10.5, fontWeight: 650, whiteSpace: "nowrap" }}
        >
          {label}
        </Typography>
      ) : null}
    </ButtonBase>
  );

  return (
    <>
      <Paper
        component="nav"
        aria-label={t("nav.mainNav")}
        elevation={8}
        sx={{
          position: "fixed",
          left: 14,
          right: 14,
          bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
          zIndex: 75,
          display: "flex",
          alignItems: "stretch",
          bgcolor: "#171221",
          border: "1px solid rgb(255 255 255 / 0.08)",
          borderRadius: "28px",
          p: 0.5,
        }}
      >
        {item(
          <HomeIcon sx={{ fontSize: 20 }} />,
          t("nav.panel"),
          active === "panel",
          active === "panel" ? undefined : navigateToPanel,
        )}
        {item(
          <ListIcon sx={{ fontSize: 20 }} />,
          t("nav.movements"),
          active === "movements",
          active === "movements"
            ? undefined
            : (onNavigateList ?? navigateToMovements),
        )}
        {item(
          <ChartIcon sx={{ fontSize: 20 }} />,
          t("nav.reports"),
          active === "reports",
          onNavigateReports,
        )}
        {item(
          <CoinIcon sx={{ fontSize: 20 }} />,
          t("nav.savings"),
          active === "savings",
          onNavigateSavings ?? navigateToSavings,
        )}
        {item(
          <WalletIcon sx={{ fontSize: 20 }} />,
          t("nav.budget"),
          active === "budgets",
          onNavigateBudgets ?? navigateToBudgets,
        )}
        {/* financial-diagnosis T1 (S12): fifth tab — the least
            disruptive option, since removing the redundant
            'Movimientos' twin would change existing navigation
            behaviour. 'Salud' is short enough for the compact pill. */}
        {item(
          <HealthIcon sx={{ fontSize: 20 }} />,
          t("nav.health"),
          active === "diagnosis",
          onNavigateDiagnosis ?? navigateToDiagnosis,
        )}
      </Paper>
      {onNewMovement ? <Fab
        aria-label={t("topbar.newMovement")}
        aria-hidden={fabVisible ? undefined : true}
        onClick={onNewMovement}
        style={{
          visibility: fabVisible ? "visible" : "hidden",
          opacity: fabVisible ? 1 : 0,
          transform: fabVisible ? "none" : "translateY(12px)",
          pointerEvents: fabVisible ? "auto" : "none",
          transition:
            "opacity 160ms ease, transform 160ms ease, visibility 160ms ease",
        }}
        sx={{
          position: "fixed",
          right: 18,
          bottom: "calc(58px + env(safe-area-inset-bottom, 0px) + 30px)",
          zIndex: 80,
          width: 58,
          height: 58,
          background:
            "linear-gradient(135deg, #4c1d95 0%, #7c3aed 55%, #9333ea 100%)",
          color: "#fff",
          boxShadow: "0 14px 30px -8px rgb(111 45 244 / 0.6)",
          "&:hover": { filter: "brightness(1.07)" },
        }}
      >
        <PlusIcon />
      </Fab> : null}
    </>
  );
}
