import {
  Box,
  Chip,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { useMemo } from "react";

/**
 * Shared single-currency analysis scope control (panel-summary T7,
 * S15). It never consolidates and never mutates the workspace default:
 * it only notifies one selected ISO currency. The default `selector`
 * presentation preserves the diagnosis control exactly as extracted;
 * `analysis-scope` adds the panel rule: one currency is visible but
 * non-interactive, and the default currency is offered first.
 */
export interface CurrencyScopeControlProps {
  readonly currency: string;
  readonly currencies: readonly string[];
  readonly defaultCurrency?: string | undefined;
  readonly label: string;
  readonly onCurrencyChange: (currency: string) => void;
  /** Optional localized display names keyed by ISO code. */
  readonly currencyNames?: Readonly<Record<string, string>> | undefined;
  /** Optional localized marker shown next to the default menu option. */
  readonly defaultBadge?: string | undefined;
  /** `selector` preserves the extracted Salud behavior; `analysis-scope` is the Panel presentation. */
  readonly presentation?: "selector" | "analysis-scope" | undefined;
}

export function CurrencyScopeControl({
  currency,
  currencies,
  defaultCurrency,
  label,
  onCurrencyChange,
  currencyNames,
  defaultBadge,
  presentation = "selector",
}: CurrencyScopeControlProps) {
  const orderedCurrencies = useMemo(() => {
    const unique = [...new Set(currencies)];
    if (presentation !== "analysis-scope") return unique;
    return unique.sort((left, right) => {
      if (left === defaultCurrency) return -1;
      if (right === defaultCurrency) return 1;
      return left.localeCompare(right);
    });
  }, [currencies, defaultCurrency, presentation]);

  if (orderedCurrencies.length === 1 && presentation === "analysis-scope") {
    return (
      <Chip
        size="small"
        color="primary"
        variant="outlined"
        label={orderedCurrencies[0]}
        sx={{ fontWeight: 850 }}
      />
    );
  }

  if (orderedCurrencies.length >= 3) {
    return (
      <TextField
        select
        size="small"
        label={label}
        value={currency}
        onChange={(event) => onCurrencyChange(event.target.value)}
        sx={{ minWidth: presentation === "analysis-scope" ? 132 : 120 }}
      >
        {orderedCurrencies.map((code) => {
          const name = currencyNames?.[code];
          const isDefault = code === defaultCurrency;
          return (
            <MenuItem key={code} value={code}>
              <Box component="span">
                {code}
                {name ? ` — ${name}` : ""}
              </Box>
              {isDefault && defaultBadge ? (
                <Box
                  component="span"
                  color="text.secondary"
                  sx={{ ml: 0.75, fontSize: 11 }}
                >
                  ({defaultBadge})
                </Box>
              ) : null}
            </MenuItem>
          );
        })}
      </TextField>
    );
  }

  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={currency}
      aria-label={label}
      onChange={(_event, next: string | null) => {
        if (next !== null) onCurrencyChange(next);
      }}
    >
      {orderedCurrencies.map((code) => (
        <ToggleButton key={code} value={code} sx={{ px: 1.5, fontWeight: 800 }}>
          {code}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
