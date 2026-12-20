import { Box, Button, Chip, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { useTranslation } from "react-i18next";

import { LanguageSwitcher } from "../../i18n/LanguageSwitcher";
import { demoEmail } from "../auth/demo-session";
import { BrandMark } from "../ledger/BrandMark";
import shotPanel from "./assets/FinanzasPersonales-s1.png";
import shotMovimientos from "./assets/FinanzasPersonales-s3.png";
import shotReportes from "./assets/FinanzasPersonales-s4.png";
import shotEscenarios from "./assets/FinanzasPersonales-s2.png";
import shotSalud from "./assets/FinanzasPersonales-s5.png";
import shotAhorro from "./assets/FinanzasPersonales-s6.png";
import { navigateToLogin } from "../reports/route";

/**
 * Public landing (landing-page T5, S5): the redesign replaces the old
 * 7-card feature grid with a demo-first narrative — a hero with a
 * panel mockup, alternating capability stories, a trust band and a
 * final CTA. It maps the artboard
 * `design/landing-redesign/04-narrativa-demo.html` onto the real
 * stack (React + MUI + i18next), reusing `BrandMark`,
 * `LanguageSwitcher`, the brand gradient and the theme.
 *
 * Honesty from S1 is intact: it never claims passkeys or banking
 * connections, and it honestly states there is NO bank connection.
 * Mockups show static demo figures labelled as such. The demo is only
 * advertised when the deployment configures `VITE_DEMO_EMAIL` — same
 * env gate the `LoginPage` uses for the demo entry. The primary CTA
 * routes to '#/login', the existing authentication entry.
 */
const BRAND_GRADIENT =
  "linear-gradient(135deg, #4c1d95 0%, #7c3aed 55%, #9333ea 100%)";

// The app theme sets shape.borderRadius: 12 as MUI's numeric multiplier,
// so unitless numbers explode (20 -> 240px). Mock radii are explicit px.
const RADIUS = "20px";
const RADIUS_SM = "12px";

/**
 * Real app screenshot (design/assets, S6/L12). The wrapper crops the
 * captured top bar — it still showed the previous brand — by anchoring
 * the cover fit to the bottom of the frame.
 */
function Shot({
  src,
  alt,
  aspect = "640 / 817",
}: {
  src: string;
  alt: string;
  aspect?: string;
}) {
  return (
    <Box
      sx={{
        borderRadius: RADIUS,
        overflow: "hidden",
        border: "1px solid",
        borderColor: "divider",
        boxShadow: "0 14px 34px -20px rgb(30 20 60 / 0.45)",
        aspectRatio: aspect,
        bgcolor: "background.paper",
      }}
    >
      <Box
        component="img"
        src={src}
        alt={alt}
        sx={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: "center bottom",
          display: "block",
        }}
      />
    </Box>
  );
}


interface TxRow {
  icon: string;
  name: string;
  sub: string;
  amt?: string;
  amtClass?: "in" | "out";
  chip?: string;
  chipClass?: "default" | "mint" | "pending";
}

/** Static transaction-list mockup (registration + offline stories). */
function TransactionListMock({ rows }: { rows: TxRow[] }) {
  return (
    <Box
      role="img"
      sx={{
        bgcolor: "background.paper",
        border: "1px solid",
        borderColor: "divider",
        borderRadius: RADIUS_SM,
      }}
    >
      {rows.map((row, i) => (
        <Box
          key={i}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            px: 1.5,
            py: 1.25,
            borderBottom: i < rows.length - 1 ? "1px solid" : "none",
            borderColor: "divider",
          }}
        >
          <Box
            sx={{
              width: 34,
              height: 34,
              borderRadius: "10px",
              display: "grid",
              placeItems: "center",
              fontSize: 15,
              bgcolor: (theme) => alpha(theme.palette.primary.main, 0.16),
            }}
            aria-hidden
          >
            {row.icon}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              noWrap
              title={row.name}
              sx={{ fontWeight: 650, fontSize: 14 }}
            >
              {row.name}
            </Typography>
            <Typography
              noWrap
              sx={{ fontSize: 12, color: "text.secondary" }}
            >
              {row.sub}
            </Typography>
          </Box>
          {row.amt ? (
            <Typography
              sx={{
                fontWeight: 750,
                fontSize: 14,
                fontVariantNumeric: "tabular-nums",
                color: row.amtClass === "in" ? "#0d7a4c" : "#b3261e",
              }}
            >
              {row.amt}
            </Typography>
          ) : row.chip ? (
            <Chip
              label={row.chip}
              size="small"
              sx={{
                fontWeight: "700",
                bgcolor:
                  row.chipClass === "mint"
                    ? "#e7f7ef"
                    : row.chipClass === "pending"
                      ? "#fff4d6"
                      : "#ede9fe",
                color:
                  row.chipClass === "mint"
                    ? "#0d7a4c"
                    : row.chipClass === "pending"
                      ? "#9a6200"
                      : "#4c1d95",
              }}
            />
          ) : null}
        </Box>
      ))}
    </Box>
  );
}


/** One narrative capability section (text + static mockup). */
function Story({
  index,
  kicker,
  title,
  desc,
  items,
  mock,
  ariaLabel,
}: {
  index: number;
  kicker: string;
  title: string;
  desc: string;
  items: string[];
  mock: React.ReactNode;
  ariaLabel: string;
}) {
  return (
    <Box
      component="section"
      id={`story-${index}`}
      aria-labelledby={`story-${index}-title`}
      sx={{ py: { xs: 8, sm: 10 } }}
    >
      <Box
        sx={{
          display: "grid",
          alignItems: "center",
          gap: { xs: 3, sm: 4 },
          gridTemplateColumns: {
            xs: "1fr",
            md: "1fr 1fr",
          },
        }}
      >
        <Box sx={{ order: { md: index % 2 === 1 ? 2 : 1 } }}>
          <Typography
            sx={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "primary.main", mb: 1.5 }}
          >
            {kicker}
          </Typography>
          <Typography
            component="h2"
            id={`story-${index}-title`}
            sx={{ fontSize: { xs: 28, sm: 34 }, letterSpacing: "-0.02em", fontWeight: 800, lineHeight: 1.15 }}
          >
            {title}
          </Typography>
          <Typography sx={{ mt: 2, color: "text.secondary", fontSize: 16 }}>{desc}</Typography>
          <Box sx={{ mt: 2, listStyle: "none", display: "grid", gap: 1.25 }}>
            {items.map((item, i) => (
              <Box key={i} sx={{ display: "flex", gap: 2, fontSize: 14.5, alignItems: "flex-start" }}>
                <Box
                  sx={{
                    flex: "none",
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    bgcolor: "#ede9fe",
                    color: "#4c1d95",
                    fontWeight: 800,
                    fontSize: 12,
                    display: "grid",
                    placeItems: "center",
                    mt: 0.5,
                  }}
                  aria-hidden
                >
                  ✓
                </Box>
                <Box>{item}</Box>
              </Box>
            ))}
          </Box>
        </Box>
        <Box
          component="div"
          role="img"
          aria-label={ariaLabel}
          sx={{ order: { md: index % 2 === 1 ? 1 : 2 } }}
        >
          {mock}
        </Box>
      </Box>
    </Box>
  );
}

/**
 * Public landing redesign (T5, S5). Demo-first narrative mapping the
 * artboard 04-narrativa-demo onto React + MUI + i18next.
 */
export function LandingPage() {
  const { t } = useTranslation();
  // demo-maria-session T8 (S1): the demo is advertised only when the
  // deployment configures a demo account — same env gate the LoginPage
  // uses for the demo entry.
  const demoAvailable = demoEmail() !== null;

  const skipLabel = t("landing.v2.skipLink");
  const navEnter = t("landing.v2.navEnterApp");
  const heroEyebrow = demoAvailable
    ? t("landing.v2.heroEyebrowDemo")
    : t("landing.v2.heroEyebrow");
  const heroTitle = t("landing.v2.heroTitle");
  const heroTitleEm = t("landing.v2.heroTitleEm");
  const heroLede = t("landing.v2.heroLede");
  const heroCta = demoAvailable
    ? t("landing.v2.heroCtaDemo")
    : t("landing.v2.heroCta");
  const heroSecondary = t("landing.v2.heroSecondary");
  const heroNote = demoAvailable
    ? t("landing.v2.heroNoteDemo")
    : t("landing.v2.heroNote");
  const story1 = {
    kicker: t("landing.v2.story1Kicker"),
    title: t("landing.v2.story1Title"),
    desc: t("landing.v2.story1Desc"),
    items: [
      t("landing.v2.story1Item1"),
      t("landing.v2.story1Item2"),
      t("landing.v2.story1Item3"),
    ],
    aria: t("landing.v2.story1Aria"),
  };
  const story2 = {
    kicker: t("landing.v2.story2Kicker"),
    title: t("landing.v2.story2Title"),
    desc: t("landing.v2.story2Desc"),
    items: [
      t("landing.v2.story2Item1"),
      t("landing.v2.story2Item2"),
      t("landing.v2.story2Item3"),
    ],
    aria: t("landing.v2.story2Aria"),
  };
  const storyAho = {
    kicker: t("landing.v2.storyAhoKicker"),
    title: t("landing.v2.storyAhoTitle"),
    desc: t("landing.v2.storyAhoDesc"),
    items: [
      t("landing.v2.storyAhoItem1"),
      t("landing.v2.storyAhoItem2"),
      t("landing.v2.storyAhoItem3"),
    ],
    aria: t("landing.v2.storyAhoAria"),
  };
  const story3 = {
    kicker: t("landing.v2.story3Kicker"),
    title: t("landing.v2.story3Title"),
    desc: t("landing.v2.story3Desc"),
    items: [
      t("landing.v2.story3Item1"),
      t("landing.v2.story3Item2"),
      t("landing.v2.story3Item3"),
    ],
    aria: t("landing.v2.story3Aria"),
  };
  const storyEsc = {
    kicker: t("landing.v2.storyEscKicker"),
    title: t("landing.v2.storyEscTitle"),
    desc: t("landing.v2.storyEscDesc"),
    items: [
      t("landing.v2.storyEscItem1"),
      t("landing.v2.storyEscItem2"),
      t("landing.v2.storyEscItem3"),
    ],
    aria: t("landing.v2.storyEscAria"),
  };
  const story4 = {
    kicker: t("landing.v2.story4Kicker"),
    title: t("landing.v2.story4Title"),
    desc: t("landing.v2.story4Desc"),
    items: [
      t("landing.v2.story4Item1"),
      t("landing.v2.story4Item2"),
    ],
    aria: t("landing.v2.story4Aria"),
  };
  const trustTitle = t("landing.v2.trustTitle");
  const trustItems = [
    {
      icon: "🔒",
      title: t("landing.v2.trustNoBank"),
      body: t("landing.v2.trustNoBankBody"),
    },
    {
      icon: "🚫",
      title: t("landing.v2.trustNoAds"),
      body: t("landing.v2.trustNoAdsBody"),
    },
    {
      icon: "🌐",
      title: t("landing.v2.trustLanguage"),
      body: t("landing.v2.trustLanguageBody"),
    },
  ];
  const finalTitle = t("landing.v2.finalTitle");
  const finalBody = demoAvailable
    ? t("landing.v2.finalBodyDemo")
    : t("landing.v2.finalBody");
  const finalCta = demoAvailable
    ? t("landing.v2.finalCtaDemo")
    : t("landing.v2.finalCta");

  return (
    <Box
      sx={{
        minHeight: "100vh",
        bgcolor: "background.default",
        color: "text.primary",
        px: { xs: 2, sm: 4 },
        py: 3,
      }}
    >
      <Box sx={{ maxWidth: 1120, mx: "auto" }}>
        {/* skip link */}
        <Box
          component="a"
          href="#landing-content"
          sx={{
            position: "absolute",
            left: "-9999px",
            top: 12,
            zIndex: 99,
            px: 2,
            py: 1,
            borderRadius: "8px",
            background: BRAND_GRADIENT,
            color: "#fff",
            fontWeight: 700,
            "&:focus": { left: 12 },
          }}
        >
          {skipLabel}
        </Box>

        {/* sticky header */}
        <Box
          component="header"
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 20,
            bgcolor: (theme) => alpha(theme.palette.background.paper, 0.92),
            backdropFilter: "blur(8px)",
            borderBottom: "1px solid",
            borderColor: "divider",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              height: { xs: 60, sm: 64 },
              px: { xs: 2, sm: 0 },
            }}
          >
            <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
              <BrandMark />
              <Typography sx={{ fontWeight: 750 }}>{t("app.brand")}</Typography>
            </Stack>
            <Stack
              direction="row"
              spacing={2}
              sx={{ alignItems: "center" }}
            >
              <LanguageSwitcher />
              <Button
                variant="contained"
                size="small"
                onClick={navigateToLogin}
                sx={{
                  textTransform: "none",
                  fontWeight: 700,
                  background: BRAND_GRADIENT,
                  color: "#fff",
                  "&:hover": { filter: "brightness(1.08)" },
                }}
              >
                {navEnter}
              </Button>
            </Stack>
          </Box>
        </Box>

        <Box component="main" id="landing-content">
          {/* hero */}
          <Box
            component="section"
            aria-labelledby="hero-title"
            sx={{
              py: { xs: 8, sm: 12 },
              display: "grid",
              alignItems: "center",
              gap: { xs: 4, sm: 6 },
              gridTemplateColumns: {
                xs: "1fr",
                md: "1.05fr 0.95fr",
              },
            }}
          >
            <Box>
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 1,
                  bgcolor: "#ede9fe",
                  color: "#4c1d95",
                  fontSize: 13,
                  fontWeight: 700,
                  px: 2,
                  py: 0.75,
                  borderRadius: 999,
                  mb: 3,
                }}
              >
                {heroEyebrow}
              </Box>
              <Typography
                component="h1"
                id="hero-title"
                sx={{
                  fontSize: { xs: 36, sm: 52 },
                  lineHeight: 1.08,
                  letterSpacing: "-0.025em",
                  fontWeight: 800,
                }}
              >
                {heroTitle}{" "}
                <Box
                  component="em"
                  sx={{
                    fontStyle: "normal",
                    background: BRAND_GRADIENT,
                    WebkitBackgroundClip: "text",
                    BackgroundClip: "text",
                    color: "transparent",
                  }}
                >
                  {heroTitleEm}
                </Box>
              </Typography>
              <Typography
                sx={{ mt: 2, color: "text.secondary", fontSize: 18, maxWidth: "46ch" }}
              >
                {heroLede}
              </Typography>
              <Stack
                direction="row"
                spacing={2}
                sx={{ mt: 3.5, flexWrap: "wrap", alignItems: "center" }}
              >
                <Button
                  variant="contained"
                  size="large"
                  onClick={navigateToLogin}
                  sx={{
                    px: 4,
                    textTransform: "none",
                    fontWeight: 700,
                    background: BRAND_GRADIENT,
                    color: "#fff",
                  }}
                >
                  {heroCta}
                </Button>
                <Button
                  variant="outlined"
                  size="large"
                  href="#story-0"
                  sx={{
                    px: 3.5,
                    textTransform: "none",
                    fontWeight: 700,
                    color: "primary.main",
                    borderColor: "primary.main",
                  }}
                >
                  {heroSecondary}
                </Button>
              </Stack>
              <Typography
                sx={{ mt: 2, color: "text.secondary", fontSize: 13.5 }}
              >
                {heroNote}
              </Typography>
            </Box>
            <Box>
              <Shot
                src={shotPanel}
                alt={t("landing.v2.shotAltPanel")}
              />
            </Box>
          </Box>

          {/* capability stories */}
          <Box
            component="section"
            id="landing-capabilities"
            aria-labelledby="capabilities-title"
            sx={{ py: { xs: 4, sm: 6 } }}
          >
            <Typography
              component="h2"
              id="capabilities-title"
              sx={{
                position: "absolute",
                width: "1px",
                height: "1px",
                overflow: "hidden",
                clip: "rect(0 0 0 0)",
                whiteSpace: "nowrap",
              }}
            >
              {t("landing.v2.capabilitiesTitle")}
            </Typography>
            <Story
              index={0}
              kicker={story1.kicker}
              title={story1.title}
              desc={story1.desc}
              items={story1.items}
              ariaLabel={story1.aria}
              mock={
                <Shot
                  src={shotMovimientos}
                  alt={t("landing.v2.shotAltMovimientos")}
                  aspect="640 / 798"
                />
              }
            />
            <Story
              index={1}
              kicker={story2.kicker}
              title={story2.title}
              desc={story2.desc}
              items={story2.items}
              ariaLabel={story2.aria}
              mock={
                <Shot
                  src={shotReportes}
                  alt={t("landing.v2.shotAltReportes")}
                  aspect="640 / 798"
                />
              }
            />
            <Story
              index={2}
              kicker={storyAho.kicker}
              title={storyAho.title}
              desc={storyAho.desc}
              items={storyAho.items}
              ariaLabel={storyAho.aria}
              mock={
                <Shot
                  src={shotAhorro}
                  alt={t("landing.v2.shotAltAhorro")}
                  aspect="640 / 798"
                />
              }
            />
            <Story
              index={3}
              kicker={story3.kicker}
              title={story3.title}
              desc={story3.desc}
              items={story3.items}
              ariaLabel={story3.aria}
              mock={
                <Shot
                  src={shotSalud}
                  alt={t("landing.v2.shotAltSalud")}
                  aspect="640 / 798"
                />
              }
            />
            <Story
              index={4}
              kicker={storyEsc.kicker}
              title={storyEsc.title}
              desc={storyEsc.desc}
              items={storyEsc.items}
              ariaLabel={storyEsc.aria}
              mock={
                <Shot
                  src={shotEscenarios}
                  alt={t("landing.v2.shotAltEscenarios")}
                />
              }
            />
            <Story
              index={5}
              kicker={story4.kicker}
              title={story4.title}
              desc={story4.desc}
              items={story4.items}
              ariaLabel={story4.aria}
              mock={
                <TransactionListMock
                  rows={[
                    {
                      icon: "📡",
                      name: "Sin conexión",
                      sub: "3 movimientos manuales encolados localmente",
                      chip: "Pendiente",
                      chipClass: "pending",
                    },
                    {
                      icon: "🚌",
                      name: "Colectivo",
                      sub: "Registrado sin señal",
                      amt: "−S/ 2.50",
                      amtClass: "out",
                    },
                    {
                      icon: "☕",
                      name: "Café",
                      sub: "Registrado sin señal",
                      amt: "−S/ 8.00",
                      amtClass: "out",
                    },
                  ]}
                />
              }
            />
          </Box>

          {/* trust band */}
          <Box
            component="section"
            id="landing-trust"
            aria-labelledby="trust-title"
            sx={{ my: 6 }}
          >
            <Box
              sx={{
                bgcolor: "#1b1533",
                color: "#fff",
                borderRadius: RADIUS,
                p: { xs: 4, sm: 5 },
                display: "grid",
                gap: { xs: 3, md: 4 },
                gridTemplateColumns: {
                  xs: "1fr",
                  md: "repeat(3, 1fr)",
                },
              }}
            >
              <Typography
                component="h2"
                id="trust-title"
                sx={{
                  gridColumn: "1 / -1",
                  fontSize: 26,
                  fontWeight: 800,
                }}
              >
                {trustTitle}
              </Typography>
              {trustItems.map((item, i) => (
                <Box key={i}>
                  <Typography
                    sx={{ fontSize: 22, mb: 1.5 }}
                    aria-hidden
                  >
                    {item.icon}
                  </Typography>
                  <Typography
                    component="h3"
                    sx={{ fontSize: 16, fontWeight: 700, mb: 1 }}
                  >
                    {item.title}
                  </Typography>
                  <Typography sx={{ fontSize: 14, color: "#c9c4dd" }}>
                    {item.body}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>

          {/* final CTA */}
          <Box
            component="section"
            id="landing-cta"
            aria-labelledby="final-title"
            sx={{ my: { xs: 8, sm: 11 } }}
          >
            <Box
              sx={{
                background: BRAND_GRADIENT,
                borderRadius: RADIUS,
                p: { xs: 5, sm: 6 },
                textAlign: "center",
                color: "#fff",
              }}
            >
              <Typography
                component="h2"
                id="final-title"
                sx={{ fontSize: { xs: 30, sm: 36 }, fontWeight: 800, letterSpacing: "-0.02em" }}
              >
                {finalTitle}
              </Typography>
              <Typography
                sx={{ mt: 2, color: "#e6defc", fontSize: 17, maxWidth: "46ch", mx: "auto" }}
              >
                {finalBody}
              </Typography>
              <Button
                variant="contained"
                size="large"
                onClick={navigateToLogin}
                sx={{
                  mt: 3.5,
                  px: 5,
                  textTransform: "none",
                  fontWeight: 700,
                  bgcolor: "#fff",
                  color: "#4c1d95",
                  "&:hover": { bgcolor: "#f3f0ff" },
                }}
              >
                {finalCta}
              </Button>
            </Box>
          </Box>

          {/* footer */}
          <Box
            component="footer"
            sx={{ py: 4, textAlign: "center", fontSize: 13.5, color: "text.secondary" }}
          >
            {t("landing.v2.footer")}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
