import type {FundingPlanItem} from '../types/campaign.types';

export function fundingPlanTotals(items:Pick<FundingPlanItem,'amount'>[],goal:number) {
  const totalCents=items.reduce((sum,item)=>sum+cents(item.amount),0n);
  const goalCents=cents(goal);
  return {total:Number(totalCents)/100,remaining:Number(goalCents-totalCents)/100,totalCents,remainingCents:goalCents-totalCents,percentage:ratio(totalCents,goalCents)};
}

export function fundingPlanPercentage(amount:number,goal:number):number {
  return ratio(cents(amount),cents(goal));
}

function cents(value:number):bigint {return Number.isFinite(value)?BigInt(Math.round(value*100)):0n;}
function ratio(amount:bigint,goal:bigint):number {return goal>0n?Number((amount*20000n+goal)/(2n*goal))/100:0;}

export function formatBudgetMoney(value:number|bigint,currency='BOB'):string {
  const minor=typeof value==='bigint'?value:cents(value);
  const absolute=minor<0n?-minor:minor;
  const whole=new Intl.NumberFormat('es-BO',{maximumFractionDigits:0}).format(absolute/100n);
  const decimal=new Intl.NumberFormat('es-BO',{minimumFractionDigits:1}).formatToParts(1.1).find(part=>part.type==='decimal')?.value??',';
  return `${currency==='BOB'?'Bs.':currency} ${minor<0n?'-':''}${whole}${decimal}${(absolute%100n).toString().padStart(2,'0')}`;
}

export function orderFundingPlan(items:FundingPlanItem[]):FundingPlanItem[] {
  return [...items].sort((a,b)=>a.sortOrder-b.sortOrder || a.id.localeCompare(b.id));
}
