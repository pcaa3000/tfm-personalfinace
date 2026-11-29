import { Box, Button, Card, CardContent, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";

import { LanguageSwitcher } from "../../i18n/LanguageSwitcher";
import { demoEmail } from "../auth/demo-session";
import { BrandMark } from "../ledger/BrandMark";
import { navigateToLogin } from "../reports/route";

/**
 * Public landing (landing-page T2, S1–S2): an unauthenticated visitor
 * at '#/' sees an honest overview of what the app does today — ledger,
 * receipt OCR drafts, voice drafts, offline PWA sync, budgets, savings,
 * reports/insights/diagnosis and, only when the deployment configures
 * VITE_DEMO_EMAIL, the demo. The primary CTA routes to '#/login', the
 * existing authentication entry. It deliberately never claims passkeys,
 * banking connections or any capability that is not implemented.
 */
const FEATURE_KEYS = [
  "ledger",
  "receipt",
  "voice",
  "offline",
  "budgets",
  "savings",
  "reports",
] as const;

export function LandingPage() {
  const { t } = useTranslation();
  // demo-maria-session T8 (S1): the demo capability is advertised only
  // when the deployment configures a demo account — same env gate the
  // LoginPage uses for the demo entry.
  const demoAvailable = demoEmail() !== null;
  const features = demoAvailable
    ? [...FEATURE_KEYS, "demo" as const]
    : FEATURE_KEYS;

  return (
    <Box
      sx={{
        minHeight: "100vh",
        bgcolor: "background.default",
        px: { xs: 2, sm: 4 },
        py: 3,
      }}
    >
      <Box sx={{ maxWidth: 960, mx: "auto" }}>
        <Stack
          direction="row"
          sx={{ alignItems: "center", justifyContent: "space-between" }}
        >
          <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
            <BrandMark />
            <Typography sx={{ fontWeight: 750 }}>
              {t("app.brand")}
            </Typography>
          </Stack>
          <LanguageSwitcher />
        </Stack>

        <Box component="main" sx={{ textAlign: "center", mt: { xs: 8, sm: 12 } }}>
          <Typography
            component="h1"
            sx={{
              fontSize: { xs: 32, sm: 44 },
              fontWeight: 800,
              letterSpacing: "-0.02em",
              maxWidth: 640,
              mx: "auto",
            }}
          >
            {t("landing.title")}
          </Typography>
          <Typography
            color="text.secondary"
            sx={{ maxWidth: 560, mx: "auto", mt: 2, fontSize: { xs: 15, sm: 17 } }}
          >
            {t("landing.lede")}
          </Typography>
          <Button
            variant="contained"
            size="large"
            onClick={navigateToLogin}
            sx={{
              mt: 4,
              px: 4,
              textTransform: "none",
              fontWeight: 700,
              background:
                "linear-gradient(135deg, #4c1d95 0%, #7c3aed 55%, #9333ea 100%)",
              color: "#fff",
            }}
          >
            {t("landing.cta")}
          </Button>
        </Box>

        <Box sx={{ mt: { xs: 8, sm: 10 }, pb: 6 }}>
          <Typography
            component="h2"
            sx={{ fontSize: 20, fontWeight: 750, textAlign: "center", mb: 3 }}
          >
            {t("landing.featuresTitle")}
          </Typography>
          <Box
            sx={{
              display: "grid",
              gap: 2,
              gridTemplateColumns: {
                xs: "1fr",
                sm: "repeat(2, 1fr)",
                md: "repeat(3, 1fr)",
              },
            }}
          >
            {features.map((key) => (
              <Card key={key} sx={{ borderRadius: "16px" }}>
                <CardContent>
                  <Typography sx={{ fontWeight: 700, mb: 0.5 }}>
                    {t(`landing.features.${key}.title`)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {t(`landing.features.${key}.body`)}
                  </Typography>
                </CardContent>
              </Card>
            ))}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
