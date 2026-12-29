// Puts the drawings on project pages: every <div data-architecture="..."> whose text the build has already written
// (architectureSection in src/build.mjs). The text stays for visitors without JavaScript.
const base = new URL('..', import.meta.url), at = (p) => new URL(p, base).href;

async function mount(el) {
  const [{ mountView }, { ARCHITECTURES }] = await Promise.all([import('./view.js'), import('./architectures.js')]);
  const css = await (await fetch(at('view.css'))).text();
  // Fonts have to be declared in the page itself to work inside a shadow tree.
  await Promise.allSettled([400, 600, 700].map(async (w) => document.fonts.add(await new FontFace('Overpass', `url(${at(`fonts/overpass-${w}.woff2`)})`, { weight: String(w) }).load())));
  el.replaceChildren();
  const root = el.attachShadow({ mode: 'open' }), style = document.createElement('style'), box = document.createElement('div');
  style.textContent = css; root.append(style, box);
  mountView(box, ARCHITECTURES[el.dataset.architecture]);
}
// Loaded when it is nearly in sight, so it costs nothing for those who never scroll that far.
const watch = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { watch.unobserve(e.target); mount(e.target).catch(() => {}); } }, { rootMargin: '400px' });
document.querySelectorAll('[data-architecture]').forEach((el) => watch.observe(el));
