import React from 'react';
import { X } from 'lucide-react';
import { formatDate } from '../../utils/formatters';
import { getTodayLocalDateStr } from '../../utils/dateTime';
import { LoanDueStatus, LoanPersonSummary } from '../../utils/loanCalculations';

export type LoanType = 'given' | 'taken';

/** teal = lena hai (they owe you), rose = dena hai (you owe them). */
export const LOAN_TEXT = {
  given: {
    title: 'Udhaar diya',
    hint: 'Wo wapas karenge',
    paid: 'Wapas mila',
    payTitle: 'Paisa wapas mila',
    settle: 'Poora mil gaya'
  },
  taken: {
    title: 'Udhaar liya',
    hint: 'Aap wapas karenge',
    paid: 'Wapas kiya',
    payTitle: 'Paisa wapas kiya',
    settle: 'Poora de diya'
  }
} as const;

export const balanceColor = (net: number) =>
  net > 0 ? 'text-[#14E6AA]' : net < 0 ? 'text-[#FF8296]' : 'text-[#A9BDCC]';

export const balanceWord = (net: number) => (net > 0 ? 'Lena hai' : net < 0 ? 'Dena hai' : 'Barabar');

/** Short date, with the year only when it is not this year. */
export const loanDate = (dateStr: string) =>
  dateStr.slice(0, 4) === getTodayLocalDateStr().slice(0, 4) ? formatDate(dateStr, 'short') : formatDate(dateStr, 'medium');

export function dueText(status: LoanDueStatus): string | null {
  switch (status.kind) {
    case 'overdue': return `${Math.abs(status.days!)} din late`;
    case 'due_today': return 'Aaj wapsi hai';
    case 'due_soon':
    case 'upcoming': return `${status.days} din baqi`;
    default: return null;
  }
}

export const dueColor = (status: LoanDueStatus) =>
  status.kind === 'overdue' ? 'text-[#FF8296]' : status.kind === 'due_today' || status.kind === 'due_soon' ? 'text-[#F7B733]' : 'text-[#A9BDCC]';

/** How much of this person's open side has been paid back, 0-100. */
export function paidBackPercent(group: LoanPersonSummary): number {
  const [paid, total] = group.netBalance < 0
    ? [group.totalTakenRepaid, group.totalTaken]
    : [group.totalGivenReceived, group.totalGiven];
  return total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
}

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2)).toUpperCase();
};

/** Round avatar whose ring fills up as the money comes back. */
export const PersonAvatar: React.FC<{ name: string; net: number; percent?: number; size?: number }> = ({ name, net, percent = 0, size = 44 }) => {
  const r = 20.5;
  const length = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0 inline-flex items-center justify-center" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 44 44" className="absolute inset-0 w-full h-full -rotate-90">
        <circle cx="22" cy="22" r={r} fill="#102638" stroke="#1D3A50" strokeWidth="2.5" />
        {net !== 0 && percent > 0 && (
          <circle
            cx="22" cy="22" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round"
            stroke={net > 0 ? '#14E6AA' : '#FF8296'}
            strokeDasharray={`${(length * percent) / 100} ${length}`}
          />
        )}
      </svg>
      <span className="relative font-bold text-[#F4F8FB]" style={{ fontSize: size * 0.3 }}>{initials(name)}</span>
    </span>
  );
};

/** Bottom sheet on phones, centred dialog on larger screens. */
export const Sheet: React.FC<{ title: string; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }> = ({ title, subtitle, onClose, children, footer }) => (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
    <div
      className="bg-[#0B1D2C] w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[rgba(70,150,180,0.25)] shadow-2xl max-h-[92vh] flex flex-col"
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-[#F4F8FB] text-lg leading-tight">{title}</h3>
          {subtitle && <p className="text-xs text-[#A9BDCC] mt-1">{subtitle}</p>}
        </div>
        <button type="button" onClick={onClose} className="w-10 h-10 -mt-1.5 -mr-2 flex items-center justify-center text-[#A9BDCC] hover:text-white rounded-full hover:bg-[#102638]" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
      {footer && (
        <div className="px-5 pt-3 border-t border-[#102638]" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 1rem)' }}>
          {footer}
        </div>
      )}
    </div>
  </div>
);

export const inputClass =
  'w-full px-3.5 py-3 bg-[#071724] border border-[#1D3A50] rounded-2xl text-sm [color-scheme:dark] text-[#F4F8FB] placeholder-[#6F899B] focus:outline-none focus:border-[#18E6BE]';

export const primaryButton =
  'w-full min-h-[48px] rounded-2xl bg-[#18E6BE] hover:bg-[#23F2CB] text-[#06131F] font-bold text-sm';

export const chipClass = (selected: boolean) =>
  `min-h-[40px] px-3.5 rounded-full text-xs font-bold border whitespace-nowrap ${
    selected ? 'bg-[#18E6BE] text-[#06131F] border-[#18E6BE]' : 'bg-[#071724] text-[#A9BDCC] border-[#1D3A50]'
  }`;

export const FieldLabel: React.FC<{ children: React.ReactNode; htmlFor?: string }> = ({ children, htmlFor }) => (
  <label htmlFor={htmlFor} className="block text-xs font-semibold text-[#A9BDCC] mb-2">{children}</label>
);

export const AmountInput: React.FC<{ value: string; onChange: (value: string) => void; autoFocus?: boolean }> = ({ value, onChange, autoFocus }) => (
  <div className="flex items-baseline gap-2 border-b-2 border-[#1D3A50] focus-within:border-[#18E6BE] pb-1">
    <span className="text-lg font-bold text-[#6F899B]">Rs</span>
    <input
      type="number"
      inputMode="decimal"
      min="1"
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="0"
      aria-label="Raqam"
      className="w-full min-w-0 bg-transparent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none text-4xl font-extrabold tabular-nums text-[#F4F8FB] placeholder-[#2A4A60] focus:outline-none"
      autoFocus={autoFocus}
      required
    />
  </div>
);
