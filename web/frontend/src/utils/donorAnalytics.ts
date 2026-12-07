import type { InvestmentHistoryItem } from '../api/investor.api';

export function donorAnalytics(investments: InvestmentHistoryItem[]) {
  const completed = investments.filter(item => item.investmentStatus === 'completed')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const round = (value: number) => Math.round(value * 100) / 100;
  const days = new Map<string, { date: string; monto: number; acumulado: number }>();
  const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' });
  const labelFormatter = new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', year: 'numeric', month: 'short', day: 'numeric' });
  let total = 0;
  for (const item of completed) {
    const instant = new Date(item.createdAt);
    const key = dayFormatter.format(instant);
    const day = days.get(key) ?? { date: labelFormatter.format(instant), monto: 0, acumulado: 0 };
    total = round(total + item.amount);
    day.monto = round(day.monto + item.amount);
    day.acumulado = total;
    days.set(key, day);
  }
  const refunded = investments.filter(item => ['refunded', 'partially_refunded'].includes(item.investmentStatus));
  return {
    average: completed.length ? total / completed.length : 0,
    refunded: round(refunded.reduce((sum, item) => sum + (item.refundedAmount ?? (item.investmentStatus === 'refunded' ? item.amount : 0)), 0)),
    timeline: [...days.values()],
  };
}
