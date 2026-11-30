import { alertLevel, type AlertState, alertText, alertToSend, isAlertHour } from '#app/stats/alert-rules.js';

const MINUTE_MS = 60_000;

describe('alertLevel', () => {
  it('is ok for the usual numbers', () => {
    expect(alertLevel({ status: 'newChats', counts: [0, 1, 1] })).toBe('ok');
    expect(alertLevel({ status: 'productChoice', counts: [2, 4, 5] })).toBe('ok');
    expect(alertLevel({ status: 'newChats', counts: [] })).toBe('ok');
  });

  it('asks for attention when the limit stays for 30 minutes, not for one measurement', () => {
    expect(alertLevel({ status: 'newChats', counts: [1, 3, 3, 4] })).toBe('attention');
    expect(alertLevel({ status: 'newChats', counts: [1, 1, 3] })).toBe('ok');
    expect(alertLevel({ status: 'productChoice', counts: [2, 6, 6, 7] })).toBe('attention');
  });

  it('is critical at once above the critical limit', () => {
    expect(alertLevel({ status: 'newChats', counts: [0, 5] })).toBe('critical');
    expect(alertLevel({ status: 'productChoice', counts: [1, 8] })).toBe('critical');
    expect(alertLevel({ status: 'productChoice', counts: [1, 7] })).toBe('ok');
  });

  it('is critical when "Вибір товару" keeps 5 and more for a whole hour', () => {
    expect(alertLevel({ status: 'productChoice', counts: [5, 5, 6, 5, 5, 5] })).toBe('critical');
    expect(alertLevel({ status: 'productChoice', counts: [5, 5, 4, 5, 5, 5] })).toBe('ok');
  });
});

describe('alertToSend', () => {
  const state = (level: AlertState['level'], sentAt = 0): AlertState => ({ level, sentAt });

  it('tells when the level gets worse', () => {
    expect(alertToSend({ previous: undefined, level: 'attention', nowMs: 1 })).toBe('attention');
    expect(alertToSend({ previous: state('ok'), level: 'critical', nowMs: 1 })).toBe('critical');
    expect(alertToSend({ previous: state('attention'), level: 'critical', nowMs: 1 })).toBe('critical');
  });

  it('does not repeat the same level at once', () => {
    expect(alertToSend({ previous: state('attention'), level: 'attention', nowMs: 1 })).toBeUndefined();
    expect(alertToSend({ previous: state('critical', 0), level: 'critical', nowMs: 10 * MINUTE_MS })).toBeUndefined();
    expect(alertToSend({ previous: state('critical'), level: 'attention', nowMs: 1 })).toBeUndefined();
  });

  it('repeats a critical level once an hour', () => {
    expect(alertToSend({ previous: state('critical', 0), level: 'critical', nowMs: 61 * MINUTE_MS })).toBe('critical');
  });

  it('tells once that a critical level is over', () => {
    expect(alertToSend({ previous: state('critical'), level: 'ok', nowMs: 1 })).toBe('recovered');
    expect(alertToSend({ previous: state('attention'), level: 'ok', nowMs: 1 })).toBeUndefined();
  });
});

describe('alert texts and hours', () => {
  it('names the status and both numbers', () => {
    const text = alertText({ kind: 'critical', status: 'productChoice', unanswered: 9, total: 160 });
    expect(text).toContain('Вибір товару');
    expect(text).toContain('9 без відповіді');
    expect(text).toContain('160');
  });

  it('allows alerts from 10:00 Kyiv time', () => {
    expect(isAlertHour(9)).toBe(false);
    expect(isAlertHour(10)).toBe(true);
    expect(isAlertHour(23)).toBe(true);
    expect(isAlertHour(3)).toBe(false);
  });
});
