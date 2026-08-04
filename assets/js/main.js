/* ============================================================
   ABA.onl V2 — Main App
   i18n · Lenis smooth scroll · GSAP/ScrollTrigger motion ·
   horizontal ABA Flow pin · chart · lightbox · compound calculator
   All user-facing strings come from assets/i18n/*.json.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Utilities ---------- */
  const $ = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const isDesktop = () => window.innerWidth > 768;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Lenis smooth scroll ---------- */
  let lenis = null;

  function initLenis() {
    if (prefersReduced || typeof window.Lenis === 'undefined') return;
    if (!window.gsap) {
      // lenis 1.1.14 has no internal rAF driver (verified in the dist: no autoRaf);
      // without GSAP's ticker it would swallow wheel events and never scroll.
      // Fail open to native scroll.
      console.error('GSAP missing — smooth scroll disabled, native scroll active');
      return;
    }
    lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.6
    });
    if (window.ScrollTrigger) lenis.on('scroll', ScrollTrigger.update);
    if (window.gsap) {
      gsap.ticker.add((time) => lenis.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);
    }
  }

  function scrollToTarget(target, offset) {
    const el = typeof target === 'string' ? $(target) : target;
    if (!el) return;
    const off = offset == null ? -86 : offset;
    if (typeof target === 'string' && target.charAt(0) === '#') {
      // keep ?lang= (hreflang-targeted locale marker) — query goes BEFORE the hash:
      // '?lang=zh#faq' is correct URL grammar; '#faq?lang=zh' would bury the marker
      // inside the fragment
      try {
        const hash = target.includes('#') ? target.slice(target.indexOf('#')) : '';
        const path = target.split('#')[0];
        history.replaceState(null, '', path + window.location.search + hash);
      } catch (e) { console.error('history update failed', e); }
    }
    if (lenis) lenis.scrollTo(el, { offset: off, duration: 1.4 });
    else {
      const y = el.getBoundingClientRect().top + window.scrollY + off;
      window.scrollTo({ top: y, behavior: prefersReduced ? 'auto' : 'smooth' });
    }
  }

  /* ---------- i18n ---------- */
  const I18N = {
    langs: ['en', 'zh', 'ko', 'vi', 'th'],
    current: null,
    dict: null,
    t(key) {
      if (!this.dict) return key;
      const parts = key.split('.');
      let node = this.dict;
      for (const p of parts) {
        if (node == null) return key;
        node = (/^\d+$/.test(p) && Array.isArray(node)) ? node[parseInt(p, 10)] : node[p];
      }
      return typeof node === 'string' ? node : key;
    },
    interpolate(str, vars) {
      if (!str) return str;
      return str.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
    },
    getLang() {
      try {
        // ?lang= wins — the hreflang alternates point here; whitelist + persist
        const q = new URLSearchParams(window.location.search).get('lang');
        if (q && this.langs.includes(q)) {
          try { localStorage.setItem('aba-lang', q); } catch (e) { console.error('language persistence failed', e); }
          return q;
        }
        const saved = localStorage.getItem('aba-lang');
        if (saved && this.langs.includes(saved)) return saved;
        const nav = (navigator.language || 'en').toLowerCase().split('-')[0];
        if (nav === 'zh' || nav === 'zh-cn') return 'zh';
        if (this.langs.includes(nav)) return nav;
        return 'en';
      } catch (e) {
        console.error('language detection failed', e);
        return 'en';
      }
    },
    async setLang(lang) {
      if (!this.langs.includes(lang)) return;
      if (lang === this.current && this.dict) { this.render(); remountFlow(); return; }
      this.current = lang;
      try { localStorage.setItem('aba-lang', lang); } catch (e) { console.error('language persistence failed', e); }
      try {
        const res = await fetch('assets/i18n/' + lang + '.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        this.dict = await res.json();
      } catch (e) {
        console.error('i18n load failed for ' + lang, e);
        if (lang !== 'en') {
          try {
            const res2 = await fetch('assets/i18n/en.json');
            if (!res2.ok) throw new Error('HTTP ' + res2.status);
            this.dict = await res2.json();
            this.current = 'en';
          } catch (e2) {
            console.error('fallback en.json also failed — site renders with HTML defaults', e2);
            this.dict = null;
          }
        } else {
          this.dict = null;
        }
      }
      this.applyLocale();
      if (this.dict) document.title = this.t('meta.title');
      this.render();
      remountFlow();
      this.updateLangUI();
    },
    /* html lang/dir/fonts + per-locale social meta */
    applyLocale() {
      document.documentElement.lang = this.current === 'en' ? 'en' : this.current;
      document.documentElement.dataset.lang = this.current;
      document.documentElement.dir = (this.dict && this.dict.meta && this.dict.meta.dir) || 'ltr';
      this.ensureCjkFont(this.current);
      this.swapOgMeta();
    },
    swapOgMeta() {
      const m = this.dict && this.dict.meta;
      if (!m) return;
      const swap = (sel, v) => { const el = $(sel); if (el && v) el.setAttribute('content', v); };
      swap('meta[property="og:title"]', m.og_title);
      swap('meta[property="og:description"]', m.og_description);
      swap('meta[name="twitter:title"]', m.twitter_title);
      swap('meta[name="twitter:description"]', m.twitter_description);
    },
    /* CJK fonts load only when that locale is active (each once) */
    ensureCjkFont(lang) {
      const specs = {
        zh: 'family=Noto+Sans+SC:wght@400;500;700&family=Noto+Serif+SC:wght@600',
        ko: 'family=Noto+Sans+KR:wght@400;500;700',
        th: 'family=Noto+Sans+Thai:wght@400;500;700'
      };
      const spec = specs[lang];
      if (!spec) return;
      const id = 'cjk-font-' + lang;
      if (document.getElementById(id)) return;
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?' + spec + '&display=swap';
      document.head.appendChild(link);
    },
    render() {
      // dict-null (offline / both locale fetches failed): leave the static HTML
      // defaults untouched — t() would return raw key names and wall-paper the page
      if (!this.dict) return;
      $$('[data-i18n]').forEach((el) => {
        const key = el.dataset.i18n;
        let val = this.t(key);
        if (el.dataset.i18nVars) {
          try { val = this.interpolate(val, JSON.parse(el.dataset.i18nVars)); } catch (e) { console.error('i18n vars parse failed on ' + key, e); }
        }
        el.textContent = val;
      });
      $$('[data-i18n-html]').forEach((el) => { el.innerHTML = this.t(el.dataset.i18nHtml); });
      $$('[data-i18n-alt]').forEach((el) => { el.setAttribute('alt', this.t(el.dataset.i18nAlt)); });
      $$('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', this.t(el.dataset.i18nAria)); });
      const d = this.dict.meta && this.dict.meta.description;
      const mDesc = $('meta[name="description"]');
      if (d && mDesc) mDesc.setAttribute('content', d);
      // one failing section must not abort the rest of the chain
      const renders = [renderAlliancePoints, renderMarquee, renderFlow, renderSteps, renderPillars, rebuildChart, renderMonths, renderBadges, renderRegStrip, renderTestimonials, renderDownloads, renderFAQ, updateCalculator];
      renders.forEach((fn) => { try { fn(); } catch (e) { console.error('render failed: ' + fn.name, e); } });
    },
    updateLangUI() {
      $$('.lang-menu button').forEach((b) => {
        const active = b.dataset.lang === this.current;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      const lbl = $('.lang-btn .lang-label');
      if (lbl && this.dict) lbl.textContent = this.dict.meta.label;
      $$('.m-lang button').forEach((b) => b.classList.toggle('active', b.dataset.lang === this.current));
    }
  };

  /* ---------- Verified performance data (H1 2026, live trading) ---------- */
  const PERF_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun'];
  const PERF_VALUES = [175.21, 47.0, 6.74, 48.59, 44.01, 43.81];
  const perfMeta = (m) => I18N.dict.perf.months[m];

  /* ---------- Performance chart (SVG, token colors via CSS classes) ---------- */
  let chartBuilt = false;

  function rebuildChart() {
    const wrap = $('#perf-chart');
    if (!wrap || !I18N.dict) return;
    const W = 560, H = 340, padL = 46, padB = 42, padT = 26, padR = 12;
    const iw = W - padL - padR, ih = H - padT - padB;
    const maxV = 190;
    const n = PERF_MONTHS.length;
    const bw = Math.min(56, (iw / n) * 0.52);
    const step = iw / n;

    let labels = '';
    PERF_MONTHS.forEach((m, i) => {
      const cx = padL + step * i + step / 2;
      labels += '<text aria-hidden="true" x="' + cx + '" y="' + (H - padB + 22) + '" text-anchor="middle" class="bar-label">' + perfMeta(m).m + '</text>';
    });

    let grid = '';
    for (let g = 0; g <= 4; g++) {
      const gy = padT + ih - (ih * g) / 4;
      grid += '<line aria-hidden="true" class="grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '" stroke-width="1"/>';
    }

    let bars = '';
    PERF_MONTHS.forEach((m, i) => {
      const v = PERF_VALUES[i];
      const h = clamp((v / maxV) * ih, 4, ih);
      const cx = padL + step * i + step / 2;
      const x = cx - bw / 2, y = padT + ih - h;
      const best = m === 'jan' ? ' bar-best' : '';
      const barLabel = I18N.interpolate(I18N.t('perf.bar_alt'), { m: perfMeta(m).m, r: perfMeta(m).r });
      bars +=
        '<g class="bar-g" data-month="' + m + '" tabindex="0" role="button" aria-label="' + barLabel + '">' +
        '<rect class="bar-glow' + best + '" x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="7"/>' +
        '<rect class="bar-rect' + best + '" x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" rx="7"/>' +
        '<text class="bar-val" x="' + cx + '" y="' + (y - 10) + '" text-anchor="middle" data-count-val="' + v + '" data-prefix="+" data-suffix="%">' + perfMeta(m).r + '</text>' +
        '</g>';
    });

    wrap.innerHTML =
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">' +
      grid + bars + labels + '</svg>';

    if (!chartBuilt) {
      chartBuilt = true;
      if (window.gsap && window.ScrollTrigger && !prefersReduced) {
        const rects = $$('.bar-rect', wrap);
        const glows = $$('.bar-glow', wrap);
        const labelsEl = $$('.bar-label', wrap);
        gsap.set(rects, { scaleY: 0, transformOrigin: '50% 100%' });
        gsap.set(glows, { opacity: 0 });
        gsap.set(labelsEl, { opacity: 0 });
        gsap.to(rects, {
          scaleY: 1, duration: 1.1, ease: 'power3.out', stagger: 0.09,
          scrollTrigger: { trigger: wrap, start: 'top 82%', once: true }
        });
        gsap.to(glows, {
          opacity: 0.3, duration: 1.3, ease: 'power3.out', stagger: 0.09, delay: 0.25,
          scrollTrigger: { trigger: wrap, start: 'top 82%', once: true }
        });
        gsap.to(labelsEl, {
          opacity: 1, duration: 0.7, stagger: 0.09, delay: 0.5,
          scrollTrigger: { trigger: wrap, start: 'top 82%', once: true }
        });
        // count values up, then settle on the verified localized string
        const vals = $$('[data-count-val]', wrap);
        gsap.utils.toArray(vals).forEach((tv) => {
          const end = parseFloat(tv.dataset.countVal);
          const prefix = tv.dataset.prefix || '';
          const suffix = tv.dataset.suffix || '';
          const obj = { v: 0 };
          gsap.to(obj, {
            v: end, duration: 1.15, delay: 0.4, ease: 'power2.out',
            scrollTrigger: { trigger: wrap, start: 'top 82%', once: true },
            onUpdate: () => { tv.textContent = prefix + obj.v.toFixed(2) + suffix; },
            onComplete: () => { tv.textContent = perfMeta(tv.closest('.bar-g').dataset.month).r; }
          });
        });
      }
    }
  }

  /* ---------- Report lightbox (full PNG) ---------- */
  let modalOpener = null;
  function openReport(m) {
    const meta = perfMeta(m);
    if (!meta) return;
    const idx = String(PERF_MONTHS.indexOf(m) + 1).padStart(2, '0');
    const modal = $('#report-modal');
    if (!modal) return;
    $('#modal-img').src = 'assets/img/reports/report-' + idx + '.png';
    $('#modal-img').alt = I18N.interpolate(I18N.t('perf.report_alt'), { m: meta.m, r: meta.r });
    $('#modal-m').textContent = meta.m;
    $('#modal-r').textContent = meta.r;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (lenis) lenis.stop(); // wheel must not scroll the page behind the lightbox
    modalOpener = document.activeElement;
    if (window.gsap) {
      gsap.fromTo('#report-modal .modal-card', { opacity: 0, scale: 0.94, y: 16 }, { opacity: 1, scale: 1, y: 0, duration: 0.45, ease: 'power3.out' });
      gsap.fromTo('#report-modal .modal-backdrop', { opacity: 0 }, { opacity: 1, duration: 0.3 });
    }
    $('.modal-close', modal).focus();
  }

  function closeReport() {
    const modal = $('#report-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (lenis) lenis.start();
    if (modalOpener && typeof modalOpener.focus === 'function') { modalOpener.focus(); modalOpener = null; }
  }

  function initLightbox() {
    const modal = $('#report-modal');
    if (!modal) return;
    $$('[data-modal-close]').forEach((el) => el.addEventListener('click', closeReport));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('open')) closeReport();
      // minimal focus trap inside the modal
      if (e.key === 'Tab' && modal.classList.contains('open')) {
        const focusables = $$('button, [href], [tabindex]:not([tabindex="-1"])', modal).filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
      }
    });
  }

  /* ---------- Compound calculator ----------
     Official ABA × HOME published projection: the monthly profit share
     (50% to capital provider) starts at 10% of capital and grows 10% monthly:
     share(m) = 0.1 × cap × 1.1^(m-1). Verified cell-for-cell against the
     official H1 2026 table ($10k/$50k/$150k × 24 months). */
  const COMP_ROWS = [1, 3, 6, 9, 12, 15, 18, 21, 24];
  let compCap = 10000;
  let compMonths = 24;

  function compShare(cap, month) { return 0.1 * cap * Math.pow(1.1, month - 1); }
  function compCumulative(cap, month) { return cap * (Math.pow(1.1, month) - 1); }
  function fmtMoney(v) { return '$' + Math.round(v).toLocaleString('en-US'); }

  function buildCompoundTable() {
    const wrap = $('#compound-table');
    if (!wrap || !I18N.dict) return;
    const t = (k) => I18N.t(k);
    const rows = COMP_ROWS.map((m) => {
      const yr = m <= 12 ? t('compound.year1') : t('compound.year2');
      return '<tr>' +
        '<td class="yr">' + (m === 1 || m === 15 ? yr : '') + '</td>' +
        '<td>' + t('compound.m' + m) + '</td>' +
        '<td>' + fmtMoney(compShare(compCap, m)) + '</td>' +
        '<td>' + fmtMoney(compCumulative(compCap, m)) + '</td>' +
        '</tr>';
    }).join('');
    wrap.innerHTML =
      '<table class="comp-table">' +
      '<thead><tr>' +
      '<th>' + fmtMoney(compCap) + '</th>' +
      '<th>' + t('compound.month') + '</th>' +
      '<th>' + t('compound.share_monthly') + '</th>' +
      '<th>' + t('compound.share_cumulative') + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  /* quickTo requires a real target object — a function target is never read back
     (verified empirically on gsap 3.12.5: zero updates), so the number froze.
     Proxy object + onUpdate is the supported pattern. */
  let bigProxy = null;
  let setBig = null;
  function updateBigNumber() {
    const big = $('#cc-big');
    if (!big) return;
    const v = compShare(compCap, compMonths);
    if (window.gsap && !prefersReduced) {
      if (!bigProxy) bigProxy = { v: 0 };
      if (!setBig) setBig = gsap.quickTo(bigProxy, 'v', {
        duration: 0.55, ease: 'power2.out',
        onUpdate: () => { big.textContent = fmtMoney(bigProxy.v); }
      });
      setBig(v);
    } else {
      big.textContent = fmtMoney(v);
    }
  }

  function updateCalculator() {
    buildCompoundTable();
    const capOut = $('#cap-out'), monthOut = $('#month-out');
    if (capOut) capOut.textContent = fmtMoney(compCap);
    if (monthOut) monthOut.textContent = String(compMonths);
    const label = $('#cc-label');
    if (label && I18N.dict) {
      label.dataset.i18nVars = JSON.stringify({ m: String(compMonths) });
      label.textContent = I18N.interpolate(I18N.t('compound.big_label'), { m: String(compMonths) });
    }
    updateBigNumber();
  }

  function bindCalculator() {
    const capSlider = $('#cap-slider'), monthSlider = $('#month-slider');
    if (capSlider) capSlider.addEventListener('input', () => {
      compCap = parseInt(capSlider.value, 10);
      $$('.chip').forEach((c) => c.classList.toggle('active', parseInt(c.dataset.cap, 10) === compCap));
      updateCalculator();
    });
    if (monthSlider) monthSlider.addEventListener('input', () => {
      compMonths = parseInt(monthSlider.value, 10);
      updateCalculator();
    });
    $$('.chip').forEach((chip) => chip.addEventListener('click', () => {
      compCap = parseInt(chip.dataset.cap, 10);
      capSlider.value = String(compCap);
      $$('.chip').forEach((c) => c.classList.toggle('active', c === chip));
      updateCalculator();
    }));
  }

  /* ---------- Dynamic section renders (all from dict) ---------- */
  function renderAlliancePoints() {
    const wrap = $('#alliance-points');
    if (!wrap || !I18N.dict) return;
    wrap.innerHTML = I18N.dict.alliance.points.map((p, i) =>
      '<div class="ap-item">' +
      '<span class="ap-n">' + String(i + 1).padStart(2, '0') + '</span>' +
      '<span class="ap-t">' + p.t + '</span>' +
      '<p class="ap-d">' + p.d + '</p>' +
      '</div>'
    ).join('');
  }

  function renderMarquee() {
    const track = $('#marquee-track');
    if (!track || !I18N.dict) return;
    const regs = I18N.dict.why.regulators.map((r, i) =>
      '<div class="mq-item"><img src="assets/img/regulators/reg-' + (i + 1) + '.webp" alt="' + r.k + ' — ' + r.v + '" width="500" height="' + [291, 200, 335, 271][i] + '" loading="lazy" decoding="async"></div>'
    ).join('');
    const badges = I18N.dict.why.badges.map((b, i) =>
      '<div class="mq-item"><img src="assets/img/tmgm/tmgm-' + (i + 1) + '.webp" alt="' + b.t + '" width="900" height="846" loading="lazy" decoding="async"></div>'
    ).join('');
    track.innerHTML = regs + badges;
    track.innerHTML += track.innerHTML; // duplicate for the seamless -50% loop
  }

  function renderFlow() {
    const wrap = $('#flow-track');
    if (!wrap || !I18N.dict) return;
    wrap.innerHTML = I18N.dict.flow.nodes.map((n) =>
      '<article class="flow-node">' +
      '<span class="fn-tag">' + n.tag + '</span>' +
      '<div class="fn-n">' + n.n + '</div>' +
      '<h3 class="fn-t">' + n.t + '</h3>' +
      '<p class="fn-d">' + n.d + '</p>' +
      '</article>'
    ).join('');
  }

  function renderSteps() {
    const wrap = $('#steps');
    if (!wrap || !I18N.dict) return;
    wrap.innerHTML = I18N.dict.how.steps.map((s) =>
      '<div class="step">' +
      '<span class="step-n">' + s.n + '</span>' +
      '<span class="step-t">' + s.t + '</span>' +
      '<p class="step-d">' + s.d + '</p>' +
      '</div>'
    ).join('');
  }

  function renderPillars() {
    const wrap = $('#pillar-cards');
    if (!wrap || !I18N.dict) return;
    const dims = [[1000, 556], [1000, 665], [1000, 555], [1000, 558]];
    wrap.innerHTML = I18N.dict.how.pillars.map((p, i) =>
      '<article class="pillar-card" data-reveal>' +
      '<img src="assets/img/cards/card-' + (i + 1) + '.webp" alt="' + p.t + '" width="' + dims[i][0] + '" height="' + dims[i][1] + '" loading="lazy" decoding="async">' +
      '<div class="pillar-body"><div class="pillar-t">' + p.t + '</div><p class="pillar-d">' + p.d + '</p></div>' +
      '</article>'
    ).join('');
  }

  function renderMonths() {
    const grid = $('#month-grid');
    if (!grid || !I18N.dict) return;
    const dims = [1570, 1704, 1523, 1714, 1644, 1855];
    grid.innerHTML = PERF_MONTHS.map((m, i) => {
      const meta = perfMeta(m);
      return '<article class="month-card" data-month="' + m + '" tabindex="0" role="button">' +
        '<img src="assets/img/reports/report-' + String(i + 1).padStart(2, '0') + '.webp" alt="' + I18N.interpolate(I18N.t('perf.report_alt'), { m: meta.m, r: meta.r }) + '" width="1320" height="' + dims[i] + '" loading="lazy" decoding="async">' +
        '<div class="mc-body">' +
        '<div><div class="mc-m">' + meta.m + '</div><span class="mc-open">' + I18N.interpolate(I18N.t('perf.view_report'), { m: meta.m }) + '</span></div>' +
        '<div class="mc-r">' + meta.r + '</div>' +
        '</div></article>';
    }).join('');
  }

  function renderBadges() {
    const grid = $('#badge-grid');
    if (!grid || !I18N.dict) return;
    grid.innerHTML = I18N.dict.why.badges.map((b, i) =>
      '<article class="badge-card" data-reveal>' +
      '<img src="assets/img/tmgm/tmgm-' + (i + 1) + '.webp" alt="' + b.t + '" width="900" height="846" loading="lazy" decoding="async">' +
      '<div class="badge-t">' + b.t + '</div>' +
      '<p class="badge-d">' + b.d + '</p>' +
      '</article>'
    ).join('');
  }

  function renderRegStrip() {
    const strip = $('#reg-strip');
    if (!strip || !I18N.dict) return;
    const dims = [[500, 291], [500, 200], [500, 335], [500, 271]];
    strip.innerHTML = I18N.dict.why.regulators.map((r, i) =>
      '<div class="reg-item" data-reveal>' +
      '<img src="assets/img/regulators/reg-' + (i + 1) + '.webp" alt="' + r.k + ' — ' + r.v + '" width="' + dims[i][0] + '" height="' + dims[i][1] + '" loading="lazy" decoding="async">' +
      '<div><div class="reg-k">' + r.k + '</div><div class="reg-v">' + r.v + (r.t ? ' · ' + r.t : '') + '</div></div>' +
      '</div>'
    ).join('');
  }

  function renderTestimonials() {
    const grid = $('#testi-grid');
    if (!grid || !I18N.dict) return;
    const items = (I18N.dict.testimonials && I18N.dict.testimonials.items) || [];
    if (!items.length) {
      grid.innerHTML = '<div class="testi-card" style="grid-column: 1 / -1; text-align:center; padding: 3rem 2rem;"><p style="color:var(--text-2);">' + I18N.t('testimonials.coming') + '</p></div>';
      return;
    }
    const starStr = (n) => '★'.repeat(clamp(n || 5, 0, 5));
    grid.innerHTML = items.map((it) =>
      '<article class="testi-card" data-reveal>' +
      '<span class="stars" role="img" aria-label="' + I18N.interpolate(I18N.t('testimonials.stars'), { n: String(it.stars || 5) }) + '">' + starStr(it.stars) + '</span>' +
      '<p class="q">' + it.q + '</p>' +
      '<div class="who">' +
      '<span class="av" aria-hidden="true">' + String(it.name).charAt(0) + '</span>' +
      '<div><div class="nm">' + it.name + '</div><div class="rl">' + it.role + '</div></div>' +
      '</div></article>'
    ).join('');
  }

  function renderDownloads() {
    const grid = $('#dl-grid');
    if (!grid || !I18N.dict) return;
    const d = I18N.dict.downloads;
    const cards = [
      { k: 'zh', name: d.zh, desc: d.desc_zh, ok: true, href: 'https://drive.google.com/drive/folders/1Kdk0s1TwNU385gRhMeU1KtOjX2e4NcoF?usp=sharing' },
      { k: 'en', name: d.en, desc: d.desc_en, ok: false },
      { k: 'ko', name: d.ko, desc: d.desc_ko, ok: false },
      { k: 'vi', name: d.vi, desc: d.desc_vi, ok: false },
      { k: 'th', name: d.th, desc: d.desc_th, ok: false }
    ];
    grid.innerHTML = cards.map((c) =>
      '<div class="dl-card" data-reveal>' +
      '<div class="dl-lang">' + c.k.toUpperCase() + '</div>' +
      '<div class="dl-name">' + c.name + '</div>' +
      '<p class="dl-desc">' + c.desc + '</p>' +
      '<span class="dl-status ' + (c.ok ? 'ok' : 'soon') + '">' + (c.ok ? d.zh_soon : d.soon) + '</span>' +
      (c.ok
        ? '<a class="btn btn-ghost dl-go" href="' + c.href + '" target="_blank" rel="noopener noreferrer"><span>' + d.cta + '</span><span class="ico-circle"><svg viewBox="0 0 24 24" fill="none"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span></a>'
        : '<button class="btn btn-ghost disabled" disabled aria-disabled="true"><span>' + d.soon + '</span></button>' +
          '<p class="dl-why">' + d.soon_reason + '</p>')
      + '</div>'
    ).join('');
  }

  function renderFAQ() {
    const wrap = $('#faq-list');
    if (!wrap || !I18N.dict) return;
    wrap.innerHTML = I18N.dict.faq.items.map((it, i) =>
      '<div class="faq-item">' +
      '<button class="faq-q" aria-expanded="false" aria-controls="faq-a-' + i + '">' +
      '<span>' + it.q + '</span><span class="plus" aria-hidden="true"></span>' +
      '</button>' +
      '<div class="faq-a" id="faq-a-' + i + '" role="region"><div class="faq-a-inner"><p>' + it.a + '</p></div></div>' +
      '</div>'
    ).join('');
  }

  /* ---------- Nav ---------- */
  function initNav() {
    const nav = $('.nav');
    const onScroll = () => nav && nav.classList.toggle('scrolled', window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    $$('a[href^="#"]').forEach((a) => {
      if (a.closest('.nav-links, .mobile-menu')) return;
      const href = a.getAttribute('href');
      if (href && href.length > 1 && $(href)) {
        a.addEventListener('click', (e) => { e.preventDefault(); scrollToTarget(href); });
      }
    });
    $$('.nav-links a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      scrollToTarget(a.getAttribute('href'));
    }));

    // Language switcher (desktop pill) — aria-expanded + Escape + arrow-key navigation
    const langWrap = $('.lang-wrap');
    const langBtn = $('.lang-btn', langWrap);
    const langMenu = $('.lang-menu', langWrap);
    const setLangOpen = (open) => {
      langWrap.classList.toggle('open', open);
      langBtn.setAttribute('aria-expanded', String(open));
    };
    langBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setLangOpen(!langWrap.classList.contains('open'));
    });
    langBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { setLangOpen(false); langBtn.focus(); }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !langWrap.classList.contains('open')) {
        e.preventDefault();
        setLangOpen(true);
        const opts = $$('.lang-menu button');
        opts[e.key === 'ArrowDown' ? 0 : opts.length - 1].focus();
      }
    });
    langMenu.addEventListener('keydown', (e) => {
      const opts = $$('.lang-menu button');
      const idx = opts.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.stopPropagation(); setLangOpen(false); langBtn.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); opts[(idx + 1) % opts.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(idx - 1 + opts.length) % opts.length].focus(); }
    });
    // close when focus leaves the menu entirely (Tab out) — aria-expanded must not stay "true"
    langMenu.addEventListener('focusout', (e) => {
      if (!langMenu.contains(e.relatedTarget)) setLangOpen(false);
    });
    $$('.lang-menu button').forEach((b) => b.addEventListener('click', () => {
      I18N.setLang(b.dataset.lang);
      setLangOpen(false);
      langBtn.focus();
    }));
    document.addEventListener('click', () => setLangOpen(false));

    // Scroll lock (Lenis-aware)
    const setScrollLock = (locked) => {
      if (lenis) { locked ? lenis.stop() : lenis.start(); }
      document.body.style.overflow = locked && !lenis ? 'hidden' : '';
    };

    // Mobile drawer
    const burger = $('.nav-burger');
    burger.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      $('.mobile-menu').classList.toggle('open', open);
      burger.setAttribute('aria-expanded', String(open));
      setScrollLock(open);
    });
    $$('.mobile-menu a.m-link').forEach((a) => a.addEventListener('click', (e) => {
      e.preventDefault();
      closeMobile();
      const href = a.getAttribute('href');
      if (href && href.startsWith('#')) scrollToTarget(href);
    }));
    $$('.m-lang button').forEach((b) => b.addEventListener('click', () => I18N.setLang(b.dataset.lang)));

    function closeMobile() {
      nav.classList.remove('open');
      $('.mobile-menu').classList.remove('open');
      setScrollLock(false);
    }
  }

  /* ---------- Delegated interactions ---------- */
  function initDelegates() {
    const grid = $('#month-grid');
    if (grid) {
      grid.addEventListener('click', (e) => {
        const card = e.target.closest('.month-card');
        if (card) openReport(card.dataset.month);
      });
      grid.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const card = e.target.closest('.month-card');
        if (card) { e.preventDefault(); openReport(card.dataset.month); }
      });
    }
    const chart = $('#perf-chart');
    if (chart) {
      chart.addEventListener('click', (e) => {
        const bar = e.target.closest('.bar-g');
        if (bar) openReport(bar.dataset.month);
      });
      chart.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const bar = e.target.closest('.bar-g');
        if (bar) { e.preventDefault(); openReport(bar.dataset.month); }
      });
    }
    const faq = $('#faq-list');
    if (faq) faq.addEventListener('click', (e) => {
      const q = e.target.closest('.faq-q');
      if (!q) return;
      const item = q.closest('.faq-item');
      const willOpen = !item.classList.contains('open');
      $$('.faq-item', faq).forEach((i) => {
        i.classList.remove('open');
        $('.faq-q', i).setAttribute('aria-expanded', 'false');
      });
      if (willOpen) {
        item.classList.add('open');
        q.setAttribute('aria-expanded', 'true');
      }
    });
  }

  /* ---------- Back to top / cookie / scroll progress ---------- */
  function initBackTop() {
    const bt = $('.back-top');
    const onScroll = () => bt.classList.toggle('show', window.scrollY > 600);
    window.addEventListener('scroll', onScroll, { passive: true });
    bt.addEventListener('click', () => lenis ? lenis.scrollTo(0, { duration: 1.2 }) : window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' }));
  }

  function initCookie() {
    let prefs;
    try { prefs = localStorage.getItem('aba-cookie'); } catch (e) { console.error('cookie check failed', e); return; }
    if (prefs) return;
    const bar = $('.cookie-bar');
    if (!bar) return;
    const dismiss = () => bar.classList.remove('show');
    bar.classList.add('show');
    $('.c-accept').addEventListener('click', () => {
      try { localStorage.setItem('aba-cookie', '1'); } catch (e) { console.error('cookie persist failed', e); }
      dismiss();
    });
    $('.c-decline').addEventListener('click', () => {
      try { localStorage.setItem('aba-cookie', '0'); } catch (e) { console.error('cookie persist failed', e); }
      dismiss();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && bar.classList.contains('show')) dismiss();
    });
  }

  function initScrollProgress() {
    if (prefersReduced) return;
    const sp = $('.scroll-progress');
    if (sp && window.gsap && window.ScrollTrigger) {
      gsap.to(sp, { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } });
    }
  }

  /* ---------- Motion (GSAP + ScrollTrigger) ---------- */
  function initMotion() {
    if (!window.gsap || !window.ScrollTrigger) {
      console.error('GSAP failed to load — scroll motion disabled, content still rendered');
      return;
    }
    if (prefersReduced) return;

    /* Hero intro */
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    tl.from('#hero-video', { scale: 1.15, duration: 1.7, ease: 'power2.out' }, 0.15)
      .from('.stage-frame', { opacity: 0, y: 44, duration: 1.1 }, 0.25)
      .from('.hero-copy .eyebrow', { opacity: 0, y: 22, duration: 0.8 }, 0.3)
      .from('.hero-copy .h1', { opacity: 0, y: 34, duration: 0.95 }, 0.4)
      .from('.hero-sub', { opacity: 0, y: 24, duration: 0.8 }, 0.55)
      .from('.hero-ctas .btn', { opacity: 0, y: 20, duration: 0.7, stagger: 0.12 }, 0.65)
      .from('.hero-stats .hs', { opacity: 0, y: 22, duration: 0.7, stagger: 0.1 }, 0.85)
      .from('.stage-float, .stage-chip', { opacity: 0, scale: 0.9, duration: 0.9, stagger: 0.14 }, 0.75);

    /* Hero scroll-out (scrub) */
    gsap.to('#hero-stage', {
      scale: 0.9, y: 70, opacity: 0.3, ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom 25%', scrub: 1 }
    });
    gsap.to('.hero-copy', {
      y: -70, opacity: 0, ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom 30%', scrub: 1 }
    });

    /* Parallax orbs + hero floats (desktop only) */
    if (isDesktop()) {
      gsap.utils.toArray('.orb').forEach((orb) => {
        gsap.to(orb, {
          yPercent: () => -orb.offsetHeight * 0.22, ease: 'none',
          scrollTrigger: { trigger: orb.closest('.section') || orb, start: 'top bottom', end: 'bottom top', scrub: 1 }
        });
      });
      gsap.utils.toArray('.stage-float').forEach((el, i) => {
        gsap.to(el, {
          yPercent: i === 0 ? 18 : -14, ease: 'none',
          scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 1 }
        });
      });
      gsap.to('.sf-a', { y: -16, duration: 3.2, ease: 'sine.inOut', yoyo: true, repeat: -1 });
      gsap.to('.sf-b', { y: 14, duration: 3.8, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    }

    /* Section headers: clip-path reveal */
    const heads = $$('[data-head-reveal]');
    gsap.set(heads, { clipPath: 'inset(0 0 100% 0)', opacity: 0 });
    ScrollTrigger.batch(heads, {
      start: 'top 88%',
      onEnter: (batch) => gsap.to(batch, {
        clipPath: 'inset(0 0 0% 0)', opacity: 1, duration: 1.05, ease: 'power3.out', stagger: 0.15, overwrite: true
      })
    });

    /* Batch fade+rise reveals */
    const items = $$('[data-reveal]');
    gsap.set(items, { opacity: 0, y: 44 });
    ScrollTrigger.batch(items, {
      start: 'top 86%',
      onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.95, ease: 'power3.out', stagger: 0.12, overwrite: true })
    });

    /* Counters */
    $$('[data-count]').forEach((el) => {
      const end = parseFloat(el.dataset.count);
      const decimals = parseInt(el.dataset.decimals || '0', 10);
      const prefix = el.dataset.prefix || '';
      const suffix = el.dataset.suffix || '';
      const obj = { v: 0 };
      ScrollTrigger.create({
        trigger: el, start: 'top 88%', once: true,
        onEnter: () => gsap.to(obj, {
          v: end, duration: 1.7, ease: 'power2.out',
          onUpdate: () => { el.textContent = prefix + obj.v.toFixed(decimals) + suffix; }
        })
      });
    });

    /* ABA Flow horizontal pin (desktop only) */
    initFlowPin();

    /* Magnetic CTAs — desktop fine-pointer only */
    if (window.matchMedia('(pointer: fine)').matches && isDesktop()) {
      $$('[data-magnetic]').forEach((el) => {
        const xTo = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
        const yTo = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });
        el.addEventListener('mousemove', (e) => {
          const r = el.getBoundingClientRect();
          xTo((e.clientX - (r.left + r.width / 2)) * 0.18);
          yTo((e.clientY - (r.top + r.height / 2)) * 0.18);
        });
        el.addEventListener('mouseleave', () => { xTo(0); yTo(0); });
      });
    }
  }

  let flowKill = null;
  function initFlowPin() {
    const section = $('#flow');
    const track = $('#flow-track');
    if (!section || !track || !isDesktop() || prefersReduced || flowKill) return;
    const dist = () => Math.max(0, track.scrollWidth - window.innerWidth + 120);
    const scrollTween = gsap.to(track, {
      x: () => -dist(),
      ease: 'none', // required for containerAnimation mapping
      scrollTrigger: {
        trigger: section, start: 'top top', end: () => '+=' + dist(),
        pin: true, scrub: 1, invalidateOnRefresh: true
      }
    });
    const nested = [];
    gsap.utils.toArray('.flow-node', track).forEach((node) => {
      nested.push(gsap.fromTo(node, { opacity: 0.22 }, {
        opacity: 1, ease: 'none',
        scrollTrigger: {
          containerAnimation: scrollTween,
          trigger: node, start: 'left 78%', end: 'left 45%'
        }
      }));
    });
    flowKill = () => {
      if (scrollTween.scrollTrigger) scrollTween.scrollTrigger.kill();
      scrollTween.kill();
      nested.forEach((t) => { if (t.scrollTrigger) t.scrollTrigger.kill(); t.kill(); });
      gsap.set(track, { clearProps: 'x' });
      flowKill = null;
    };
  }

  /* Kill the horizontal pin when the viewport drops below desktop; rebuild on return */
  function handleFlowResize() {
    if (!window.gsap || !window.ScrollTrigger) return;
    if (isDesktop()) initFlowPin();
    else if (flowKill) flowKill();
  }

  /* Rebuild the pin after a language re-render — render() replaces #flow-track's
     children, so stale triggers would pin detached nodes and freeze the section.
     No scroll-restore is needed here: .flow-node panels have fixed widths
     (flex: 0 0 auto; width: min(520px, 62vw)) so track.scrollWidth — and therefore
     dist() and the pin spacer — is locale-invariant, and this whole sequence is
     synchronous (kill → re-init → refresh, one JS task, no paint in between).
     Net spacer delta = 0, so scrollY and the scrubbed x both land where they were.
     (The section's document position can still drift by the text-height delta of
     the section above it — tens of px, not viewports.) */
  function remountFlow() {
    if (!window.gsap || !window.ScrollTrigger) return;
    if (flowKill) flowKill();
    initFlowPin();
    ScrollTrigger.refresh();
  }

  /* ---------- Init ---------- */
  async function init() {
    document.documentElement.classList.add('js-ready');
    initLenis();
    initNav();
    initBackTop();
    initCookie();
    initLightbox();
    initDelegates();
    bindCalculator();

    await I18N.setLang(I18N.getLang());

    initMotion();
    initScrollProgress();

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(handleFlowResize, 200);
    });

    if (window.ScrollTrigger) {
      window.addEventListener('load', () => ScrollTrigger.refresh());
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
      setTimeout(() => ScrollTrigger.refresh(), 1200);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
