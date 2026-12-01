import React from 'react';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { formatDayList, formatKg, type MilkReportData, type MilkReportDay } from '../../utils/milkReport';

interface MilkReportProps {
  report: MilkReportData;
  monthLabel: string;
}

const statusBadge: Record<MilkReportData['status'], { label: string; className: string }> = {
  paid: { label: 'Paid', className: 'bg-emerald-600 text-white' },
  partial: { label: 'Partly paid', className: 'bg-amber-500 text-white' },
  unpaid: { label: 'Unpaid', className: 'bg-rose-600 text-white' }
};

const dayCellClass: Record<MilkReportDay['status'], string> = {
  normal: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  missed: 'bg-rose-600 text-white border-rose-600',
  less: 'bg-amber-100 text-amber-900 border-amber-400',
  more: 'bg-sky-100 text-sky-900 border-sky-400',
  'not-started': 'bg-slate-50 text-slate-300 border-slate-100'
};

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="text-sm font-black uppercase tracking-wide text-slate-800 mb-2">{children}</h2>
);

export const MilkReport: React.FC<MilkReportProps> = ({ report, monthLabel }) => {
  const badge = statusBadge[report.status];
  const isSettled = report.remaining <= 0;

  return (
    <div className="milk-report space-y-5 mt-3 text-slate-900">
      {/* 1. Money summary: the one number that matters first, then how it adds up. */}
      <section className="rounded-2xl border border-slate-200 overflow-hidden print-avoid-break">
        <div className="grid sm:grid-cols-2">
          <div className={`p-4 ${isSettled ? 'bg-emerald-50' : 'bg-rose-50'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className={`text-xs font-bold uppercase tracking-wide ${isSettled ? 'text-emerald-800' : 'text-rose-800'}`}>
                {isSettled ? 'Balance' : 'Remaining to pay'}
              </div>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${badge.className}`}>{badge.label}</span>
            </div>
            <div className={`text-3xl sm:text-4xl font-black mt-1 ${isSettled ? 'text-emerald-700' : 'text-rose-700'}`}>
              {formatCurrency(report.remaining)}
            </div>
            <div className="text-sm text-slate-600 mt-1">
              {isSettled ? `${monthLabel} is fully paid.` : `Baqaya for ${monthLabel}`}
            </div>
          </div>

          <dl className="p-4 text-sm space-y-1.5 bg-white">
            <div className="flex justify-between gap-3">
              <dt className="text-slate-600">
                This month <span className="text-slate-400">({formatKg(report.totalKg)} × {report.rate})</span>
              </dt>
              <dd className="font-bold tabular-nums">{formatCurrency(report.bill)}</dd>
            </div>
            {report.previousBalance !== 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">Previous balance</dt>
                <dd className="font-bold tabular-nums">+ {formatCurrency(report.previousBalance)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-slate-600">
                Paid{report.paid > 0 && report.paymentMethod ? ` (${report.paymentMethod})` : ''}
              </dt>
              <dd className="font-bold tabular-nums text-emerald-700">− {formatCurrency(report.paid)}</dd>
            </div>
            {report.adjustment !== 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">Manual adjustment</dt>
                <dd className="font-bold tabular-nums">
                  {report.adjustment > 0 ? '+' : '−'} {formatCurrency(Math.abs(report.adjustment))}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-1.5 mt-1.5">
              <dt className="font-bold text-slate-900">Remaining</dt>
              <dd className={`font-black tabular-nums ${isSettled ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatCurrency(report.remaining)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="grid grid-cols-3 border-t border-slate-200 bg-slate-50 divide-x divide-slate-200 text-center">
          <div className="p-3">
            <div className="text-[11px] font-bold uppercase text-slate-500">Total milk</div>
            <div className="text-lg font-black">{formatKg(report.totalKg)}</div>
          </div>
          <div className="p-3">
            <div className="text-[11px] font-bold uppercase text-slate-500">Rate</div>
            <div className="text-lg font-black">{report.rate}<span className="text-xs font-bold text-slate-500">/kg</span></div>
          </div>
          <div className="p-3">
            <div className="text-[11px] font-bold uppercase text-slate-500">Missed days</div>
            <div className={`text-lg font-black ${report.totalMissedDays > 0 ? 'text-rose-700' : ''}`}>{report.totalMissedDays}</div>
          </div>
        </div>
      </section>

      {/* 2. Per person: amount first, then only the days that were different. */}
      <section>
        <SectionTitle>Per person</SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 milk-person-grid">
          {report.people.map(person => (
            <div key={person.id} className="rounded-2xl border border-slate-200 p-3.5 print-avoid-break">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-base font-black break-words">{person.name}</div>
                  <div className="text-xs text-slate-500">
                    {formatKg(person.quota)} per day
                    {person.startDate !== `${report.month}-01` && ` · from ${formatDate(person.startDate, 'short')}`}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-lg font-black tabular-nums">{formatCurrency(person.cost)}</div>
                  <div className="text-xs font-bold text-slate-600">{formatKg(person.suppliedKg)}</div>
                </div>
              </div>

              <div className="mt-2.5 space-y-1 text-sm">
                {person.missed.length === 0 && person.changed.length === 0 ? (
                  <div className="text-emerald-700 font-semibold">✓ Full milk every day</div>
                ) : (
                  <>
                    {person.missed.length > 0 && (
                      <div>
                        <span className="font-bold text-rose-700">
                          Missed {person.missed.length} day{person.missed.length === 1 ? '' : 's'}:
                        </span>{' '}
                        <span className="text-slate-700">{formatDayList(person.missed)}</span>
                      </div>
                    )}
                    {person.changed.map(group => (
                      <div key={group.kg}>
                        <span className={`font-bold ${group.kg < person.quota ? 'text-amber-700' : 'text-sky-700'}`}>
                          {formatKg(group.kg)} on {group.days.length} day{group.days.length === 1 ? '' : 's'}:
                        </span>{' '}
                        <span className="text-slate-700">{formatDayList(group.days)}</span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between items-center rounded-xl bg-slate-900 text-white px-3.5 py-2.5 text-sm font-bold">
          <span>Total · {report.people.length} {report.people.length === 1 ? 'person' : 'people'}</span>
          <span className="tabular-nums">{formatKg(report.totalKg)} · {formatCurrency(report.bill)}</span>
        </div>
      </section>

      {/* 3. Daily record as a compact calendar strip per person. */}
      <section className="print-avoid-break">
        <SectionTitle>Daily record · {monthLabel}</SectionTitle>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mb-3">
          <span className="flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded border bg-emerald-50 border-emerald-200" />Full quota</span>
          <span className="flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded bg-rose-600" />Missed</span>
          <span className="flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded border bg-amber-100 border-amber-400" />Less (kg shown)</span>
          <span className="flex items-center gap-1.5"><i className="w-3.5 h-3.5 rounded border bg-sky-100 border-sky-400" />More (kg shown)</span>
        </div>
        <div className="space-y-3">
          {report.people.map(person => (
            <div key={person.id}>
              <div className="text-sm font-bold mb-1">
                {person.name} <span className="font-normal text-slate-500">· {formatKg(person.quota)}/day</span>
              </div>
              <div
                className="milk-day-grid"
                style={{ '--milk-days': report.daysInMonth } as React.CSSProperties}
              >
                {person.days.map(d => (
                  <div
                    key={d.day}
                    className={`rounded-md border text-center leading-none py-1 ${dayCellClass[d.status]}`}
                    title={`${d.date}: ${d.status === 'missed' ? 'missed' : d.status === 'not-started' ? 'not started' : formatKg(d.kg)}`}
                  >
                    <div className="text-xs font-bold">{d.day}</div>
                    <div className="text-[10px] font-bold mt-0.5 h-2.5">
                      {d.status === 'missed' ? '✕' : d.status === 'less' || d.status === 'more' ? d.kg : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
