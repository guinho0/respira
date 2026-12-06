// Carrega index.html + app.js + social.js num jsdom, como o navegador faria,
// mas sem o Supabase (config vazia) e sem rodar o init() do app.
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const html = read('index.html').replace(/<script\b[\s\S]*?<\/script>/g, '');
const sources = [read('app.js'), read('social.js')];

/**
 * @param {{ now?: number, state?: object }} opts
 *   now: relógio fixo (Date.now) dentro do app; state: estado salvo no localStorage.
 */
export async function loadApp({ now = Date.now(), state } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e));

  const dom = new JSDOM(html, { url: 'https://respira.test/', runScripts: 'dangerously', virtualConsole });
  const w = dom.window;
  // O DOMContentLoaded precisa passar antes dos scripts, senão o init() roda.
  if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r));

  const clock = { now };
  w.Date.now = () => clock.now;
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  if (state) w.localStorage.setItem('respira:v1', JSON.stringify(state));

  for (const code of sources) {
    const s = w.document.createElement('script');
    s.textContent = code;
    w.document.body.appendChild(s);
  }
  if (errors.length) throw errors[0];

  return {
    window: w,
    /** Avalia uma expressão no escopo global do app (acessa state, funções, constantes). */
    run: (code) => w.eval(code),
    setNow: (ts) => { clock.now = ts; },
  };
}
