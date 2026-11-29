import { SvgIcon, type SvgIconProps } from "@mui/material";

/**
 * financial-diagnosis T1 (S12): heart/pulse mark for the "Salud" nav
 * item — the shared ledger icon set has no health glyph and lives
 * outside this task's edit surface, so the diagnosis feature owns its
 * own icon in the same hand-drawn 24px stroke style.
 */
export function HealthIcon(props: SvgIconProps) {
  return (
    <SvgIcon viewBox="0 0 24 24" {...props}>
      <path
        d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.2 3.4 5 6.7 5c2 0 3.6 1.1 4.3 2.7h2c.7-1.6 2.3-2.7 4.3-2.7 3.3 0 5.2 3.2 4 6.3-1.8 4.6-9.3 9.2-9.3 9.2z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 12h3l1.5-2.5 2 4 1.5-2.5h7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </SvgIcon>
  );
}
