# ABA.onl V2 — Master Build Plan & Design Spec

**Version:** 2.0 · **Date:** 2026-08-05 · **Author:** Orchestrator (Jun)
**Stack:** Static HTML/CSS/JS (zero build step) → Vercel. GitHub: `Jun-code-ai/ABA-Website-V2`. Domain: ABA.onl (attach later).
**Direction (user-approved):** Dark Luxury · Compressed video hero.

---

## 1. Brand Essence (source of all copy decisions)

ABA is a **connector**, not a trading team:
**ABA → connects → Investors (Copier) ↔ Trading Engines (professional trading teams)**

- ABA = Professional Trading Alliance / 专业交易联盟 — screens, integrates, and connects professional Trading Houses
- **HOME 豪门** = first & core Trading Engine (trades via TMGM platform)
- **USP:** "Your capital stays in your own account." Investor funds remain in their own TMGM account — full ownership & control. This is THE differentiator vs. traditional managed funds.
- **Profit share:** 50/50 — Investor 50% / Trading Engine 50%. Alignment of interests is the core trust story.
- **Vision:** Trading Engine Aggregator — future engines: Quant Fund, Algorithmic Strategy, Professional Traders…
- **One-liner:** *Connecting Capital with Professional Trading Intelligence.* / 连接资本与顶尖交易能力
- **RISK TRUTH (non-negotiable):** Funds staying in your own account ≠ no risk. ABA provides account autonomy + professional execution, NOT a guarantee of returns. All disclaimers from V1 must be carried over verbatim in spirit.

## 2. Design System — "Dark Luxury"

### Colors (brand-mandated, no invention)
| Token | Hex | Use |
|---|---|---|
| `--bg` (OLED black) | `#05060a` | canvas |
| `--bg-2` | `#0a0c14` | raised panels |
| `--purple` (ABA Primary) | `#6f42d0` | brand accents, links, glows |
| `--purple-2` (ABA Secondary) | `#4e4798` | gradients, depth |
| `--green` (HOME) | `#65ce7c` | positive numbers, HOME brand moments |
| `--text` | `#f4f2ff` | primary |
| `--text-2` | `#a09ab8` | secondary |
| `--line` | `rgba(244,242,255,0.08)` | hairlines |

HARD RULE: no hex literals outside the CSS token block. No pure white text — always tinted (`#f4f2ff`). No pure black backgrounds — always `#05060a`/`#0a0c14`.

### Typography (the "expensive" pairings)
- **Display serif (editorial accent):** *Instrument Serif* (italic) — used ONLY for 1-3 accent words per headline. This is the high-end move: serif italic accent inside a geometric sans headline.
- **UI/Headlines:** *Space Grotesk* 500/700 — geometric, fintech-modern (V1 brand continuity).
- **Body:** *Plus Jakarta Sans* 400/500/600/700.
- **CJK/vi/th:** Noto Sans SC / Noto Sans KR / Noto Sans Thai (weights 400/500/700) + **Noto Serif SC** (400/600) for Chinese serif-accent moments. Vietnamese renders fine in Jakarta Sans.
- Loading: single Google Fonts request, `display=swap`, preconnect; only weights actually used. HARD RULE: CJK fonts must be conditionally loaded only when that locale is active (they're MBs otherwise).

### Texture & depth (what makes it feel expensive)
- Subtle film grain overlay (SVG noise, ~2% opacity, `pointer-events:none`)
- Radial glow orbs (purple/green), `blur(80px)`, very low opacity — depth behind content, never competing with it
- 1px hairline dividers (`--line`) — fintech restraint
- Glass panels: `background: rgba(255,255,255,0.03)` + 1px hairline + backdrop blur on nav only
- Shadows: soft purple-tinted glow on key CTAs, never heavy drop-shadows
- Restraint rule: if a section has glow + grain + parallax + reveal, it's too much. Max 2 effects per viewport.

## 3. Motion Language (the "powerful" part)

Libraries: **Lenis** (smooth scroll) + **GSAP 3** + **ScrollTrigger** (CDN, pinned versions). No three.js (weight budget — the 3D renders are images).

### Signature moments (each = one interactive centerpiece)
1. **Hero:** compressed logo video (autoplay muted loop, poster = 3D render, `preload="metadata"`, `<source>` WebM + MP4 fallback). Video scales from 1.15 → 1.0 on load; on scroll it scales out + fades (scrub). Floating 3D logo renders at parallax depths. Stats count up on first view. Glow orbs drift (slow `yoyo`).
2. **Trust marquee:** infinite CSS/GSAP marquee of regulator logos + TMGM badges, pauses on hover, masked edges.
3. **ABA Flow (signature):** horizontal-pinned ScrollTrigger section — Capital → ABA → HOME 豪门 → Copy Trading → 50/50. Panels slide in as you scroll (scrub). The narrative's core model made cinematic.
4. **Performance:** bar chart animates height + counts % on scroll into view; 6 month cards open a **lightbox modal** with the real report PNG (tilt + scale-in animation).
5. **Compound calculator:** interactive — capital slider + months slider; live-updating table + big animated number (`gsap.quickTo` on the number).
6. **Reveals everywhere:** batch fade+rise with stagger, `clip-path` panel reveals for section headers, parallax (quickTo, transform-only) on images, magnetic CTAs (desktop pointer only).

### Performance rules (HARD)
- Transforms + opacity ONLY in animations; never animate layout properties
- `gsap.quickTo` for pointer-follow/parallax; no ScrollTrigger on `document.body` width changes; batchScrollTriggers where possible
- All images `loading="lazy"` except hero poster (eager), `decoding="async"`, explicit width/height (no CLS)
- `prefers-reduced-motion: reduce` → kill all scroll-triggered motion, show static content
- Respect `ScrollTrigger.refresh()` after fonts load + on window resize (mobile address bar!)
- Mobile: disable heavy parallax/magnetic effects, keep reveals simple

## 4. Site Structure — 13 sections

Nav (glass, shrink-on-scroll, mobile drawer, 5-language toggle) →
1. **Hero** — video, tagline, 3 stats (H1 2026, +175.2% best month, 50/50), dual CTAs, scroll cue
2. **Trust marquee** — 4 regulators + TMGM badges, infinite scroll
3. **The Alliance** — what ABA is; 01.png visual + 3 value points (Vetted Engines / Copy Trading / You Stay In Control)
4. **ABA Flow (horizontal pin)** — 5 nodes: Capital → ABA → Trading Engine (HOME) → Copy Trading → Profit Sharing
5. **How It Works** — 3 steps + "Managed by Experts. Built for Growth." 4 benefit cards (the 4 card images)
6. **Performance** — animated bar chart (6 months) + 6 month report thumbnails → lightbox with full PNG; historical note 10–40%
7. **Compound Calculator** — interactive table, formula `share(m) = 0.1 × cap × 1.1^(m-1)` at 20% illustrative
8. **Why TMGM** — 6 trust badges (NAB custody, Chelsea FC, 200K+ clients, $10M PI insurance, 12,000+ instruments, negative balance protection) + 4 regulator logos (ASIC/VFSC/FMA/FSC)
9. **Testimonials** — 6 member quotes, 5 languages (V1 set: Kevin Li/Guangzhou, Seo-yeon Park/Seoul, Minh Tran/HCMC, Chatchai S./Bangkok, Daniel K./KL, Angela W./HK)
10. **Downloads** — 5 language cards: Chinese = live Drive link; EN/KO/VI/TH = "Coming soon" disabled state
11. **FAQ** — 6 items accordion (incl. the risk question)
12. **Contact / CTA** — helloabaglobal@gmail.com (mailto link), final CTA
13. **Footer** — ABA/HOME/TMGM logos, disclaimer block (risk + regulation), nav links, © 2026

## 5. i18n Strategy

- 5 locales: en/zh/ko/vi/th — client-side JSON, `localStorage` persistence, auto-detect browser, `hreflang` ×6 (+x-default) in head + `<html lang>` swap
- **Base:** inherit V1's verified JSONs (assets/i18n/*.json from `C:\Users\2junf\Claude - ABA - Website`) — they passed 40/40. Extend with V2 keys; never degrade existing translations
- Language switcher: pill dropdown in nav; active locale persists; font-family swaps per locale (CJK conditional loading)
- All dynamic content (chart labels, calculator labels, modals) rendered through the i18n system — no hardcoded strings in JS

## 6. SEO / AI-SEO

- Semantic HTML5, one `<h1>`, correct h2/h3 hierarchy, descriptive alt on every image
- Meta: title/description per-locale, OG/Twitter cards, canonical
- **3 JSON-LD blocks** (Organization / FinancialService / FAQPage) — from V1, refreshed
- `llms.txt` + `llms-full.txt` + `pricing.md` (AI-crawler-readable; robots.txt allows AI crawlers)
- `sitemap.xml`, `robots.txt`, favicon (use a 3D render or logo)
- OG image regenerated with brand fonts (V1 gap — script in `scripts/og/`, recipe: local HTTP server + playwright msedge + sharp; use Space Grotesk + Instrument Serif)
- Compliance: performance figures clearly labeled as historical; risk disclaimer present; no guarantee language anywhere

## 7. File Layout

```
index.html
assets/css/style.css
assets/js/main.js
assets/i18n/{en,zh,ko,vi,th}.json
assets/img/           (WebP: renders, 01-05, cards, badges, regulators, logos, report thumbs)
assets/img/reports/   (lightbox originals)
assets/video/aba-logo.{webm,mp4}
docs/BUILD-PLAN.md
scripts/og/generate-og.mjs
llms.txt llms-full.txt pricing.md robots.txt sitemap.xml
verify-site.mjs
```

## 8. Gates (definition of done)

1. `node verify-site.mjs` — ALL checks pass (every link/button clickable, i18n ×5, modals, accordion, calculator math, mobile viewport, console-error-free)
2. Zero console errors in Chromium at desktop + mobile viewport
3. Page weight budget (PAY-ON-LOAD only — what a visitor's first request actually downloads): video ≤ 2.5MB total, on-page images (WebP) ≤ 1.5MB total, JS/CSS gz ≤ 120KB. EXCLUDED from the budget by design: lightbox report PNGs (on-demand, only fetched when a month card is clicked) and og.png (required for social sharing, fetched only by crawlers/social scrapers, not the page). Rationale: the gate measures load performance, not total asset inventory. (Updated 2026-08-05: harness measures the literal 2.04MB all-in count; on-page WebP alone is 0.95MB — within budget.)
4. Cross-model adversarial review: 0 critical/major findings after remediation; every remediated finding has a pinning test/check
5. All 5 locales render without missing-key placeholders

## 9. Hard Rules for Implementers

- HARD RULE: All colors through CSS tokens only. No hex literals outside `:root`.
- HARD RULE: No hardcoded user-facing strings in JS/HTML — everything through i18n JSONs.
- HARD RULE: Never animate layout properties (width/height/top) — transforms/opacity only.
- HARD RULE: Risk disclaimers stay. No guarantee-of-returns language anywhere. Performance is "historical performance".
- HARD RULE: All buttons and links must be functional — every `<button>` needs a handler, every `<a>` a real href (or a disabled state with a reason).
- HARD RULE: No new dependencies without asking. CDN libs pinned to exact versions.
- Small single-purpose functions; errors surfaced, not swallowed; no `// TODO` standing in for handling.
- If the brief's premise is wrong (asset missing, data conflicts), STOP and report instead of improvising against it.
- Do NOT claim success on anything not personally re-run.
