import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 9, 6, 12, 0).getTime();

let app;
const run = (code) => app.run(code);
const setState = (s) => run(`state = hydrate(${JSON.stringify(s)}); rankCache = null`);
const logsAt = (...ts) => ts.map((t, i) => ({ id: `l${i}`, ts: t }));

beforeEach(async () => {
  app = await loadApp({ now: NOW });
});

describe('níveis', () => {
  it('rankFor escolhe o nível pelo tempo acumulado', () => {
    expect(run('rankFor(0).rank.id')).toBe('fumaca');
    expect(run(`rankFor(${8 * HOUR - 1}).rank.id`)).toBe('fumaca');
    expect(run(`rankFor(${8 * HOUR}).rank.id`)).toBe('bronze');
    expect(run(`rankFor(${8 * HOUR}).next.id`)).toBe('prata');
    expect(run(`rankFor(${400 * DAY}).rank.id`)).toBe('lenda');
    expect(run(`rankFor(${400 * DAY}).next`)).toBeNull();
  });

  it('o 3º cigarro zera o progresso', () => {
    const start = NOW - 2 * DAY;
    setState({ settings: { startDate: start }, logs: logsAt(start + HOUR, start + 2 * HOUR, start + 3 * HOUR) });
    const r = run('rankReplay()');
    expect(r.progress).toBe(0);
    expect(r.smoke).toBe(0);
    expect(r.peak).toBe(3 * HOUR);
    // 45h desde o 3º cigarro → Prata
    expect(run('rankNow().rank.id')).toBe('prata');
  });

  it('fumaça acumula enquanto não sobe de nível', () => {
    setState({ settings: { startDate: NOW - 2 * HOUR }, logs: logsAt(NOW - 90 * MIN, NOW - 60 * MIN) });
    const r = run('rankNow()');
    expect(r.rank.id).toBe('fumaca');
    expect(r.smoke).toBe(2);
    expect(r.progress).toBe(90 * MIN);
    expect(run('rankSmokeText().short')).toBe('💨 fumaça 2/3');
  });

  it('subir de nível dissipa a fumaça', () => {
    const start = NOW - 3 * DAY;
    setState({ settings: { startDate: start }, logs: logsAt(start + HOUR, start + 10 * HOUR) });
    // No 2º cigarro já tinha passado de 8h (Bronze): fumaça limpa e esse conta 1.
    expect(run('rankReplay().smoke')).toBe(1);
    // Agora, 72h acumuladas → Ouro, fumaça zerada.
    expect(run('rankNow().rank.id')).toBe('ouro');
    expect(run('rankNow().smoke')).toBe(0);
  });

  it('friendRank usa o resumo publicado no perfil', () => {
    const rankAt = new Date(NOW - 16 * HOUR).toISOString();
    const r = run(`friendRank({ rank_ms: ${8 * HOUR}, rank_at: '${rankAt}', smoke: 2 })`);
    expect(r.rank.id).toBe('prata');
    expect(r.smoke).toBe(0);

    const old = run(`friendRank({ streak_base: '${new Date(NOW - 2 * HOUR).toISOString()}' })`);
    expect(old.rank.id).toBe('fumaca');
    expect(old.progress).toBe(2 * HOUR);
  });

  it('bestStreak acha o maior intervalo sem fumar', () => {
    setState({ settings: { startDate: NOW - 10 * DAY }, logs: logsAt(NOW - 9 * DAY, NOW - 2 * DAY) });
    expect(run('bestStreak()')).toBe(7 * DAY);
  });
});

describe('perfil', () => {
  it('NICK_RE aceita 3 a 20 letras, números, _ . -', () => {
    for (const ok of ['ana', 'João_1', 'a.b-c', 'x'.repeat(20)]) expect(run(`NICK_RE.test(${JSON.stringify(ok)})`)).toBe(true);
    for (const bad of ['ab', 'x'.repeat(21), 'com espaço', 'a@b']) expect(run(`NICK_RE.test(${JSON.stringify(bad)})`)).toBe(false);
  });
});
