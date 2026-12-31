import React from 'react';
import { ChevronRight, Droplets, Flame, MessageCircle, Zap } from 'lucide-react';
import { UtilityPayment } from '../../types';
import { hasCustomTotal, UtilityMonth } from '../../utils/utilityKhata';
import { formatAmount } from '../finance/financeUi';
import { balanceColor, loanDate, primaryButton } from '../loan/loanUi';

/** What a month's balance means, from the user's side. */
export const monthStatus = (balance: number) => (balance > 0 ? 'Lena baqi' : balance < 0 ? 'Zyada mile' : 'Barabar');

/** Notes the app writes itself, shown in plain words. */
const paymentLabel = (payment: UtilityPayment) =>
  payment.note === 'Default Monthly Contribution' ? 'Mahana raqam' : payment.note === 'Recorded via AI Voice Assistant' ? 'Bol kar likha' : payment.note;

interface UtilityMonthDetailProps {
  personName: string;
  month: UtilityMonth;
  electricityDiff: number | null;
  onEditPayment: (payment: UtilityPayment) => void;
}

export const UtilityMonthDetail: React.FC<UtilityMonthDetailProps> = ({ personName, month, electricityDiff, onEditPayment }) => {
  const { bill } = month;
  const custom = hasCustomTotal(bill);
  return (
    <div className="space-y-5">
      <div>
        <div className="text-sm text-[#A9BDCC]">{monthStatus(month.balance)}</div>
        <div className={`text-4xl leading-tight font-extrabold tabular-nums ${balanceColor(month.balance)}`}>
          {formatAmount(Math.abs(month.balance))} <span className="text-base font-bold text-[#A9BDCC]">PKR</span>
        </div>
      </div>

      <section aria-label="Bill ka hisaab">
        <h4 className="font-bold text-[#F4F8FB] mb-1">Bill</h4>
        <dl className="text-sm divide-y divide-[#102638]">
          {([
            { label: 'Bijli', icon: Zap, color: 'text-[#F7B733]', value: bill.electricity },
            { label: 'Gas', icon: Flame, color: 'text-[#FF8296]', value: bill.gas },
            { label: 'Paani', icon: Droplets, color: 'text-[#39AFFF]', value: bill.water }
          ]).map(({ label, icon: Icon, color, value }) => (
            <div key={label} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="flex items-center gap-2.5 text-[#A9BDCC]"><Icon className={`w-4 h-4 ${color}`} aria-hidden="true" />{label}</dt>
              <dd className="text-right tabular-nums font-semibold text-[#F4F8FB]">
                {formatAmount(value)}
                {label === 'Bijli' && electricityDiff !== null && electricityDiff !== 0 && (
                  <span className="block text-xs font-normal text-[#A9BDCC]">pichle mahine se {formatAmount(Math.abs(electricityDiff))} {electricityDiff > 0 ? 'zyada' : 'kam'}</span>
                )}
              </dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-[#A9BDCC]">
              <span className="font-semibold text-[#F4F8FB]">{personName} ka bill</span>
              <span className="block text-xs">{custom ? 'Khud likha hua' : `Bijli poori + gas aur paani ka teesra hissa (${formatAmount(bill.saleemWaterGasShare)})`}</span>
            </dt>
            <dd className="tabular-nums font-extrabold text-base text-[#F4F8FB]">{formatAmount(month.total)}</dd>
          </div>
        </dl>
      </section>

      <section aria-label="Mile hue paise">
        <div className="flex justify-between items-baseline mb-1">
          <h4 className="font-bold text-[#F4F8FB]">Paise mile</h4>
          <span className="font-extrabold tabular-nums text-[#F4F8FB]">{formatAmount(month.paid)}</span>
        </div>
        {month.payments.length === 0 ? (
          <p className="text-sm text-[#A9BDCC] py-2">Is mahine abhi kuch nahi mila.</p>
        ) : (
          <ul className="divide-y divide-[#102638]">
            {month.payments.map(p => (
              <li key={p.id}>
                <button type="button" onClick={() => onEditPayment(p)} className="w-full min-h-[48px] py-2 flex items-center gap-3 text-left text-sm hover:bg-[#102638]/50">
                  <span className="flex-1 min-w-0">
                    <span className="block text-[#F4F8FB]">{loanDate(p.paymentDate)}</span>
                    {p.note && <span className="block text-xs text-[#A9BDCC] truncate">{paymentLabel(p)}</span>}
                  </span>
                  <span className="font-semibold tabular-nums text-[#F4F8FB]">{formatAmount(p.amount)}</span>
                  <ChevronRight className="w-4 h-4 text-[#6F899B]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {bill.notes && <p className="text-sm text-[#A9BDCC] break-words"><span className="font-semibold text-[#F4F8FB]">Note:</span> {bill.notes}</p>}
    </div>
  );
};

export const UtilityMonthActions: React.FC<{ onPay: () => void; onWhatsApp: () => void; onEdit: () => void; onDelete: () => void }> = ({ onPay, onWhatsApp, onEdit, onDelete }) => (
  <div className="space-y-2">
    <div className="flex gap-2">
      <button type="button" onClick={onWhatsApp} className="flex-1 min-h-[48px] rounded-2xl bg-[#102638] hover:bg-[#16344d] text-[#F4F8FB] font-semibold text-sm inline-flex items-center justify-center gap-2">
        <MessageCircle className="w-4 h-4 text-[#14E6AA]" aria-hidden="true" /> WhatsApp
      </button>
      <button type="button" onClick={onPay} className={`${primaryButton} flex-1`}>Paise mile</button>
    </div>
    <div className="flex gap-2">
      <button type="button" onClick={onEdit} className="flex-1 min-h-[44px] rounded-2xl text-sm font-semibold text-[#A9BDCC] hover:bg-[#102638]">Edit</button>
      <button type="button" onClick={onDelete} className="flex-1 min-h-[44px] rounded-2xl text-sm font-semibold text-[#FF8296] hover:bg-[#102638]">Delete</button>
    </div>
  </div>
);
