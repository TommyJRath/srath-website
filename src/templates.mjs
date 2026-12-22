// Reusable page layout and components. Every function returns an HTML string.
// All values coming from content files must pass through esc().

import { esc } from './markdown.mjs';

const NAV = [
  { href: '/apps/', label: 'Apps' },
  { href: '/contact/', label: 'Contact' },
];

export const icons = {
  arrow: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  external: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  mail: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  shield: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8.4 8 9 4.6-.6 8-4.5 8-9V6l-8-3Z"/></svg>',
  play: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5v15a.8.8 0 0 0 1.2.7l12.4-7.5a.8.8 0 0 0 0-1.4L7.2 3.8A.8.8 0 0 0 6 4.5Z"/></svg>',
  back: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  code: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5"/></svg>',
  linkedin: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a2 2 0 0 1 4 0v4M12 10v7"/></svg>',
  doc: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
};

// eslint-disable-next-line no-unused-vars
// The logo: "[S]rath" as typed in a terminal (DejaVu Sans Mono Bold, outlined), an amber S in grey brackets, then "rath" and a block cursor.
const logoMark = () => `<svg class="logo-mark" viewBox="422 -1556 2855 1826" aria-hidden="true"><path fill="#a39b8b" d="M422 -1556H930V-1366H688V80H930V270H422ZM3277 -1556V270H2769V80H3011V-1366H2769V-1556Z"/><path fill="#e8a33d" d="M1743 -655Q1520 -740 1441.0 -833.5Q1362 -927 1362 -1085Q1362 -1288 1492.0 -1404.0Q1622 -1520 1849 -1520Q1952 -1520 2055.0 -1496.5Q2158 -1473 2259 -1427V-1139Q2164 -1206 2066.0 -1241.0Q1968 -1276 1872 -1276Q1765 -1276 1708.0 -1233.0Q1651 -1190 1651 -1110Q1651 -1048 1692.5 -1007.5Q1734 -967 1866 -918L1993 -870Q2173 -804 2258.0 -695.0Q2343 -586 2343 -420Q2343 -194 2209.5 -82.5Q2076 29 1806 29Q1695 29 1583.5 2.5Q1472 -24 1368 -76V-381Q1486 -297 1596.5 -256.0Q1707 -215 1815 -215Q1924 -215 1984.0 -264.5Q2044 -314 2044 -403Q2044 -470 2004.0 -520.5Q1964 -571 1888 -600Z"/></svg>`;
const logoName = () => `<svg class="brand-name" viewBox="291 -1556 5553 1826" aria-hidden="true"><path fill="currentColor" d="M1151 -811Q1103 -855 1038.5 -877.0Q974 -899 897 -899Q804 -899 734.5 -866.5Q665 -834 627 -772Q603 -734 593.5 -680.0Q584 -626 584 -516V0H291V-1120H584V-946Q627 -1042 716.0 -1094.5Q805 -1147 924 -1147Q984 -1147 1041.5 -1132.5Q1099 -1118 1151 -1090ZM1933 -526Q1769 -526 1704.0 -484.0Q1639 -442 1639 -340Q1639 -264 1684.0 -219.0Q1729 -174 1806 -174Q1922 -174 1986.0 -261.5Q2050 -349 2050 -506V-526ZM2341 -639V0H2050V-125Q1997 -51 1914.0 -11.0Q1831 29 1731 29Q1540 29 1433.5 -72.0Q1327 -173 1327 -354Q1327 -550 1454.0 -643.5Q1581 -737 1847 -737H2050V-786Q2050 -857 1998.5 -893.5Q1947 -930 1847 -930Q1742 -930 1643.5 -903.5Q1545 -877 1438 -819V-1069Q1535 -1109 1635.0 -1128.0Q1735 -1147 1847 -1147Q2120 -1147 2230.5 -1036.0Q2341 -925 2341 -639ZM3156 -1438V-1120H3539V-895H3156V-365Q3156 -290 3192.5 -257.5Q3229 -225 3314 -225H3539V0H3293Q3041 0 2952.0 -80.5Q2863 -161 2863 -379V-895H2577V-1120H2863V-1438ZM4770 -727V0H4479V-682Q4479 -803 4444.5 -855.0Q4410 -907 4332 -907Q4252 -907 4207.0 -836.5Q4162 -766 4162 -641V0H3871V-1556H4162V-952Q4193 -1045 4268.0 -1096.0Q4343 -1147 4449 -1147Q4608 -1147 4689.0 -1041.5Q4770 -936 4770 -727Z"/><rect class="logo-cursor" x="5080" y="-1520" width="764" height="1520" fill="#e8a33d"/></svg>`;

export function layout({ site, assets, hasAbout = false, hasPartners = false, hasGames = false, hasTools = false, hasDesign = false, path, title, description, body, head = '', ogImage = '', noindex = false, jsonLd = null, lang = 'en' }) {
  const nav = [
    NAV[0],
    hasGames && { href: '/games/', label: 'Games' },
    hasTools && { href: '/tools/', label: 'Tools' },
    hasDesign && { href: '/design/', label: 'Design' },
    hasPartners && { href: '/partners/', label: 'Partners' },
    // Hidden from the top menu on phones, where it doesn't fit. About and Privacy are always in the footer.
    hasAbout && { href: '/about/', label: 'About', wideOnly: true },
    ...NAV.slice(1),
  ].filter(Boolean);
  const fullTitle = path === '/' ? `${site.name} — ${site.tagline}` : `${title} · ${site.name}`;
  const canonical = `${site.url}${path}`;
  const year = new Date().getUTCFullYear();

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta name="theme-color" content="#1b1916">
<meta name="color-scheme" content="dark">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(site.url)}${esc(ogImage || '/og-image.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="${assets.css}">
${head ? `${head}\n` : ''}<script src="${assets.js}" defer></script>
${assets.duck ? `<link rel="stylesheet" href="${assets.duck.css}">\n<script src="${assets.duck.js}" data-relay="${esc(assets.duck.relay)}" defer></script>\n` : ''}${site.goatcounter ? `<script data-goatcounter="https://${esc(site.goatcounter)}.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>\n` : ''}${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>\n` : ''}</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="container header-inner">
    <a class="brand" href="/" aria-label="${esc(site.name)} — home">${logoMark()}${logoName()}</a>
    <nav aria-label="Main">
      <ul class="nav-list">
        ${nav.map((n) => `<li${n.wideOnly ? ' class="nav-wide-only"' : ''}><a href="${n.href}"${path.startsWith(n.href) ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('\n        ')}
      </ul>
    </nav>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
  <div class="container footer-inner">
    <div class="footer-brand">
      <a class="brand" href="/" aria-label="${esc(site.name)} — home">${logoMark()}${logoName()}</a>
      <p class="muted small">${esc(site.tagline)}</p>
      ${legalLine(site)}
    </div>
    <nav class="footer-nav" aria-label="Footer">
      <div>
        <h2 class="footer-heading">Site</h2>
        <ul>
          <li><a href="/">Home</a></li>
          <li><a href="/#projects">Projects</a></li>
          <li><a href="/apps/">Apps</a></li>
          ${hasGames ? '<li><a href="/games/">Games</a></li>' : ''}
          ${hasTools ? '<li><a href="/tools/">Tools</a></li>' : ''}
          ${hasDesign ? '<li><a href="/design/">Web design</a></li>' : ''}
          ${hasPartners ? '<li><a href="/partners/">Partners</a></li>' : ''}
          ${hasAbout ? '<li><a href="/about/">About Tommy</a></li>' : ''}
          <li><a href="/contact/">Contact</a></li>
          ${site.linkedin ? `<li><a href="${esc(site.linkedin)}" rel="noopener noreferrer me">LinkedIn</a></li>` : ''}
        </ul>
      </div>
      <div>
        <h2 class="footer-heading">Legal</h2>
        <ul>
          <li><a href="/privacy/">Privacy policies</a></li>
          <li><a href="/privacy/#website">Website privacy</a></li>
          <li><a href="/contact/#business">Business information</a></li>
        </ul>
      </div>
    </nav>
  </div>
  <div class="container footer-bottom">
    <p class="muted small">© ${year} ${esc(site.name)}. Google Play is a trademark of Google LLC.</p>
  </div>
</footer>
</body>
</html>
`;
}

function legalLine(site) {
  const parts = [site.legal.businessType];
  if (site.legal.cvr) parts.push(`CVR ${site.legal.cvr}`);
  return `<p class="muted small">${parts.map(esc).join(' · ')}</p>`;
}

export function emailLink(site, { subject, className = '', label } = {}) {
  if (!site.email) return '<span class="muted">[Contact email not configured — set "email" in content/site.json]</span>';
  const href = `mailto:${site.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return `<a${className ? ` class="${className}"` : ''} href="${esc(href)}">${label ?? esc(site.email)}</a>`;
}

// `eyebrow` is accepted for older callers but no longer shown: small capitals above every heading was a template look.
// eslint-disable-next-line no-unused-vars
export function pageHeader({ eyebrow, title, lead, extra = '' }) {
  return `<section class="page-header">
  <div class="container">
    <h1>${title}</h1>
    ${lead ? `<p class="lead">${lead}</p>` : ''}
    ${extra}
  </div>
</section>`;
}

export function sampleBadge(app) {
  return app.sample ? '<span class="badge badge-warn" title="Sample data — replace in content/apps.json">Sample</span>' : '';
}

export function playButton(app, className = 'btn btn-primary') {
  if (!app.playStoreUrl) {
    // An optional status in apps.json ("Under development") replaces the default wording.
    const label = app.sample ? 'Google Play link not set' : app.status ? `${app.status} · not on Google Play yet` : 'Coming soon to Google Play';
    return `<span class="${className} is-disabled" aria-disabled="true">${icons.play}${label}</span>`;
  }
  return `<a class="${className}" href="${esc(app.playStoreUrl)}" rel="noopener noreferrer">${icons.play}Get it on Google Play</a>`;
}

export function appCard(app) {
  return `<article class="card app-card">
  <a class="app-card-link" href="/apps/${app.slug}/" aria-label="${esc(app.name)} — details"></a>
  <div class="app-card-head">
    <img class="app-icon" src="${esc(app.icon)}" alt="" width="64" height="64" loading="lazy" decoding="async">
    <div>
      <h3 class="app-card-title">${esc(app.name)} ${sampleBadge(app)}</h3>
      <p class="muted small">${esc(app.category || 'Android app')}</p>
    </div>
  </div>
  <p class="app-card-tagline">${esc(app.tagline)}</p>
  <div class="app-card-links">
    <a href="/apps/${app.slug}/">Details ${icons.arrow}</a>
    ${app.playStoreUrl ? `<a href="${esc(app.playStoreUrl)}" rel="noopener noreferrer">Google Play ${icons.external}</a>` : ''}
    <a href="/privacy/${app.slug}/">Privacy</a>
  </div>
</article>`;
}

export function appGrid(apps) {
  if (!apps.length) return '<p class="muted">No applications have been added yet.</p>';
  return `<div class="grid app-grid">\n${apps.map(appCard).join('\n')}\n</div>`;
}

function projectCard(p) {
  const external = /^https?:\/\//.test(p.url || '');
  const rel = external ? ' rel="noopener noreferrer"' : '';
  const visual = p.logo
    ? `<span class="project-logo"><img src="${esc(p.logo)}" alt="${esc(p.name)} logo" width="96" height="39" loading="lazy" decoding="async"></span>`
    : p.icon
    ? `<img class="app-icon" src="${esc(p.icon)}" alt="" width="56" height="56" loading="lazy" decoding="async">`
    : `<span class="app-icon project-monogram" aria-hidden="true">${esc(p.name.charAt(0))}</span>`;
  return `<article class="card app-card project-card">
  ${p.url ? `<a class="app-card-link" href="${esc(p.url)}"${rel} aria-label="${esc(p.name)}"></a>` : ''}
  <div class="app-card-head">
    ${visual}
    <div>
      <h3 class="app-card-title">${esc(p.name)} ${p.sample ? '<span class="badge badge-warn">Sample</span>' : ''}</h3>
      <p class="muted small">${esc(p.type)}${p.status ? ` · <span class="status">${esc(p.status)}</span>` : ''}</p>
    </div>
  </div>
  <p class="app-card-tagline">${esc(p.description)}</p>
  ${p.url ? `<div class="app-card-links"><a href="${esc(p.url)}"${rel}>${esc(p.linkLabel || 'Visit')} ${external ? icons.external : icons.arrow}</a></div>` : ''}
</article>`;
}

export function projectGrid(projects) {
  if (!projects.length) return '<p class="muted">Nothing to show yet.</p>';
  return `<div class="grid app-grid">\n${projects.map(projectCard).join('\n')}\n</div>`;
}
