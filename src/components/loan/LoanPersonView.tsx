import React, { useMemo } from 'react';
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, MessageCircle, Phone } from 'lucide-react';
import { buildPersonLedger, getLoanBalance, getLoanDueStatus, LoanLedgerEntry, LoanPersonSummary } from '../../utils/loanCalculations';
import { formatCurrency } from '../../utils/formatters';
import { financeCard, formatAmount } from '../finance/financeUi';
import { balanceColor, dueColor, dueText, loanDate, LOAN_TEXT, LoanType, paidBackPercent, PersonAvatar } from './loanUi';

interface LoanPersonViewProps {
  person: LoanPersonSummary;
  today: string;
  onBack: () => void;
  onAddLoan: (type: LoanType) => void;
  onAddPayment: (type: LoanType) => void;
  onOpenEntry: (entry: LoanLedgerEntry) => void;
  onWhatsApp: () => void;
}

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem] sm:grid-cols-[minmax(0,1fr)_7rem_7rem] gap-x-2';

/** One person's khata: balance on top, then every entry with money out, money in and the running balance. */
export const LoanPersonView: React.FC<LoanPersonViewProps> = ({ person, today, onBack, onAddLoan, onAddPayment, onOpenEntry, onWhatsApp }) => {
  const rows = useMemo(() => buildPersonLedger(person.transactions), [person.transactions]);
  const net = person.netBalance;
  const due = dueText(person.dueStatus);
  const percent = paidBackPercent(person);
  const roundButton = 'w-11 h-11 shrink-0 rounded-full bg-[#102638] flex items-center justify-center hover:bg-[#16344d]';
  const payTypes = ([['given', person.totalGivenRemaining], ['taken', person.totalTakenRemaining]] as const).filter(([, left]) => left > 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} className={`${roundButton} lg:hidden text-[#F4F8FB]`} aria-label="Wapas list par">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-xl text-[#F4F8FB] truncate">{person.personName}</h2>
          {person.personPhone && <p className="text-xs text-[#A9BDCC] tabular-nums">{person.personPhone}</p>}
        </div>
        {person.personPhone && (
          <a href={`tel:${person.personPhone.replace(/[^0-9+]/g, '')}`} className={`${roundButton} text-[#39AFFF]`} aria-label={`${person.personName} ko call karein`}>
            <Phone className="w-[18px] h-[18px]" />
          </a>
        )}
        <button type="button" onClick={onWhatsApp} className={`${roundButton} text-[#14E6AA]`} aria-label="WhatsApp par hisaab bhejein">
          <MessageCircle className="w-[18px] h-[18px]" />
        </button>
      </div>

      <section className={`${financeCard} p-5 flex items-center gap-4`} aria-label="Baqaya">
        <div className="min-w-0 flex-1">
          <div className="text-sm text-[#A9BDCC]">{net > 0 ? 'Aap ne lena hai' : net < 0 ? 'Aap ne dena hai' : 'Hisaab barabar hai'}</div>
          <div className={`text-3xl font-extrabold tabular-nums mt-0.5 ${balanceColor(net)}`}>{formatCurrency(Math.abs(net))}</div>
          {due && (
            <div className={`text-xs font-semibold mt-1.5 ${dueColor(person.dueStatus)}`}>
              {due}{person.nextDueDate ? `, ${loanDate(person.nextDueDate)}` : ''}
            </div>
          )}
          {payTypes.length === 2 && (
            <div className="text-xs text-[#A9BDCC] mt-1.5">
              Lena {formatAmount(person.totalGivenRemaining)}, dena {formatAmount(person.totalTakenRemaining)}
            </div>
          )}
        </div>
        {net !== 0 && (
          <div className="text-center shrink-0">
            <PersonAvatar name={person.personName} net={net} percent={percent} size={64} />
            <div className="text-[11px] text-[#A9BDCC] mt-1">{percent}% wapas</div>
          </div>
        )}
      </section>

      <div className="space-y-2">
        {payTypes.length > 0 && (
          <div className="flex gap-2">
            {payTypes.map(([type]) => (
              <button
                key={type}
                type="button"
                onClick={() => onAddPayment(type)}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#18E6BE] hover:bg-[#23F2CB] text-[#06131F] font-bold text-sm"
              >
                {LOAN_TEXT[type].paid}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          {(['given', 'taken'] as const).map(type => (
            <button
              key={type}
              type="button"
              onClick={() => onAddLoan(type)}
              className="flex-1 min-h-[44px] rounded-2xl bg-[#102638] hover:bg-[#16344d] text-[#F4F8FB] font-semibold text-sm inline-flex items-center justify-center gap-1.5"
            >
              {type === 'given' ? <ArrowUpRight className="w-4 h-4 text-[#14E6AA]" /> : <ArrowDownLeft className="w-4 h-4 text-[#FF8296]" />}
              {LOAN_TEXT[type].title}
            </button>
          ))}
        </div>
      </div>

      <section className={`${financeCard} overflow-hidden`} aria-label="Khata">
        <div className={`${COLUMNS} px-4 py-3 bg-[#102638]/60 text-xs font-semibold text-[#A9BDCC]`}>
          <span>Khata</span>
          <span className="text-right">Diya</span>
          <span className="text-right">Mila</span>
        </div>
        <div className="divide-y divide-[#102638]">
          {rows.map(row => {
            const text = LOAN_TEXT[row.loan.type];
            const note = row.payment ? row.payment.note : row.loan.notes;
            const status = row.kind === 'loan' && getLoanBalance(row.loan) > 0 ? getLoanDueStatus(row.loan, today) : null;
            const rowDue = status && dueText(status);
            const amount = <span className="font-bold text-sm text-[#F4F8FB]">{formatAmount(row.amount)}</span>;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => onOpenEntry(row)}
                className={`${COLUMNS} w-full text-left px-4 py-3 items-start hover:bg-[#102638]/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#18E6BE]`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[#F4F8FB]">{row.kind === 'loan' ? text.title : text.paid}</span>
                  <span className="block text-xs text-[#A9BDCC] mt-0.5">
                    {loanDate(row.date)}
                    {rowDue && <span className={`font-semibold ${dueColor(status!)}`}> · {rowDue}</span>}
                  </span>
                  {note && <span className="block text-xs text-[#A9BDCC] mt-0.5 break-words">{note}</span>}
                  <span className="block text-xs text-[#6F899B] mt-1 tabular-nums">
                    {row.balance === 0
                      ? 'Hisaab barabar'
                      : <>Baqaya <span className={balanceColor(row.balance)}>{formatAmount(Math.abs(row.balance))}</span></>}
                  </span>
                </span>
                <span className="text-right tabular-nums">{row.direction === 'out' && amount}</span>
                <span className="text-right tabular-nums">{row.direction === 'in' && amount}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
