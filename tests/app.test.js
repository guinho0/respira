import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 9, 6, 12, 0).getTime(); // 06/10/2026 12:00, hora local

let app;
const run = (code) => app.run(code);
const setState = (s) => run(`state = hydrate(${JSON.stringify(s)})`);
const logsAt = (...ts) => ts.map((t, i) => ({ id: `l${i}`, ts: t }));

beforeEach(async () => {
  app = await loadApp({ now: NOW });
});

describe('utilidades', () => {
  it('duration formata dias, horas, minutos e segundos', () => {
    expect(run(`duration(${2 * DAY + 3 * HOUR + 5 * MIN})`)).toBe('2d 3h 5min');
    expect(run(`duration(${HOUR + 30 * MIN})`)).toBe('1h 30min');
    expect(run(`duration(${4 * MIN + 7000}, true)`)).toBe('4min 07s');
    expect(run(`duration(${4 * MIN})`)).toBe('4 min');
    expect(run('duration(-5000)')).toBe('0 min');
  });

  it('dayKey e startOfDay usam o dia local', () => {
    expect(run(`dayKey(${NOW})`)).toBe('2026-10-06');
    expect(run(`startOfDay(${NOW})`)).toBe(new Date(2026, 9, 6).getTime());
    expect(run(`startOfDay(${NOW}, 1)`)).toBe(new Date(2026, 9, 7).getTime());
  });

  it('esc escapa HTML', () => {
    expect(run(`esc('<b a="1">&\\'</b>')`)).toBe('&lt;b a=&quot;1&quot;&gt;&amp;&#39;&lt;/b&gt;');
    expect(run('esc(null)')).toBe('');
  });
});

describe('estado', () => {
  it('hydrate completa campos ausentes e mantém os existentes', () => {
    const s = run(`hydrate({ settings: { packPrice: 15 }, logs: [{ id: 'a', ts: 1 }] })`);
    expect(s.settings.packPrice).toBe(15);
    expect(s.settings.perPack).toBe(20);
    expect(s.logs).toHaveLength(1);
    expect(s.notified.milestones).toEqual([]);
  });

  it('load volta ao padrão quando o localStorage está corrompido', () => {
    app.window.localStorage.setItem('respira:v1', '{quebrado');
    const s = run('load()');
    expect(s.onboarded).toBe(false);
    expect(s.logs).toEqual([]);
  });
});

describe('cálculos', () => {
  it('pricePerCig divide o maço e não divide por zero', () => {
    setState({ settings: { packPrice: 12, perPack: 20 } });
    expect(run('pricePerCig()')).toBeCloseTo(0.6);
    setState({ settings: { packPrice: 12, perPack: 0 } });
    expect(run('pricePerCig()')).toBe(0);
  });

  it('savings compara com o consumo de antes', () => {
    setState({
      settings: { startDate: NOW - 2 * DAY, baselinePerDay: 10, packPrice: 10, perPack: 20 },
      logs: logsAt(...[1, 2, 3, 4, 5].map((h) => NOW - h * HOUR)),
    });
    const sv = run('savings()');
    expect(sv.expected).toBe(20);
    expect(sv.actual).toBe(5);
    expect(sv.avoided).toBe(15);
    expect(sv.value).toBeCloseTo(7.5);
  });

  it('avgPerDay conta os últimos 7 dias, incluindo hoje', () => {
    const ts = [];
    for (let d = 0; d < 7; d++) ts.push(NOW - d * DAY - HOUR, NOW - d * DAY - 2 * HOUR);
    setState({ settings: { startDate: NOW - 30 * DAY }, logs: logsAt(...ts.sort((a, b) => a - b)) });
    expect(run('avgPerDay(7)')).toBe(2);
  });

  it('avgPerDay não conta dias antes do início', () => {
    setState({ settings: { startDate: NOW - HOUR }, logs: logsAt(NOW - 30 * MIN, NOW - 10 * MIN) });
    expect(run('avgPerDay(7)')).toBe(2);
  });
});

describe('registros', () => {
  it('distributeLogs espalha cigarros estimados entre dois instantes, em ordem', () => {
    setState({ logs: logsAt(NOW - HOUR) });
    run(`distributeLogs(3, ${NOW - 4 * HOUR}, ${NOW})`);
    const logs = run('state.logs');
    expect(logs.map((l) => l.ts)).toEqual([NOW - 3 * HOUR, NOW - 2 * HOUR, NOW - HOUR, NOW - HOUR]);
    expect(logs.filter((l) => l.estimated)).toHaveLength(3);
  });

  it('endParty completa a conta pelo maço', () => {
    const start = NOW - 5 * HOUR;
    setState({
      onboarded: true,
      logs: logsAt(NOW - 4 * HOUR, NOW - 2 * HOUR),
      party: { start, packStart: 20, reminderMin: 30, lastReminder: NOW },
    });
    run('endParty({ packEnd: 12, bought: 0, others: 1 })');
    const logs = run('state.logs');
    expect(logs).toHaveLength(9); // 20 - 12 do maço + 1 de outros
    expect(logs.filter((l) => l.estimated)).toHaveLength(7);
    expect(logs.every((l) => l.ts >= start && l.ts <= NOW)).toBe(true);
    expect(run('state.party')).toBeNull();
  });
});

describe('alertas', () => {
  it('avisa ao chegar no limite diário e de novo ao passar dele', () => {
    setState({ settings: { dailyLimit: 3 }, logs: logsAt(NOW - 5 * HOUR, NOW - 3 * HOUR, NOW - HOUR) });
    run('checkConsumptionAlerts()');
    expect(run('banner.kind')).toBe('warn');

    run('banner = null; addLog({ ts: Date.now() - 1000 }); checkConsumptionAlerts()');
    expect(run('banner.kind')).toBe('danger');
    expect(run('banner.text')).toContain('1 acima do seu limite');
  });

  it('avisa quando há muitos cigarros em pouco tempo', () => {
    setState({ settings: { dailyLimit: 0, burstCount: 3, burstMinutes: 60 }, logs: logsAt(NOW - 40 * MIN, NOW - 20 * MIN, NOW - MIN) });
    run('checkConsumptionAlerts()');
    expect(run('banner.text')).toContain('3 cigarros nos últimos 60 min');
  });

  it('checkMilestones marca em silêncio o que já passou e comemora só os novos', () => {
    setState({ onboarded: true, settings: { startDate: NOW - 2 * DAY - MIN } });
    run('checkMilestones()');
    expect(run('state.notified.milestones')).toEqual(['20m', '8h', '1d', '2d']);
    expect(run(`$('#dlg-milestone').open`)).toBe(false);

    app.setNow(NOW + DAY);
    run('checkMilestones()');
    expect(run(`$('#dlg-milestone').open`)).toBe(true);
    expect(run(`$('#ms-title').textContent`)).toBe('Você está há 3 dias sem fumar!');
  });
});
