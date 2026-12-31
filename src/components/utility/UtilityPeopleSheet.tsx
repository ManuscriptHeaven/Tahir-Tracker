import React, { useState } from 'react';
import { Pencil, UserPlus } from 'lucide-react';
import { db } from '../../db/db';
import { UtilityPerson } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { FieldLabel, inputClass, primaryButton, Sheet } from '../loan/loanUi';

interface UtilityPeopleSheetProps {
  persons: UtilityPerson[];
  onClose: () => void;
  onSelect: (id: string) => void;
}

export const UtilityPeopleSheet: React.FC<UtilityPeopleSheetProps> = ({ persons, onClose, onSelect }) => {
  // null: the list, 'new': adding, otherwise the id being edited
  const [editing, setEditing] = useState<string | null>(persons.length === 0 ? 'new' : null);
  const [name, setName] = useState('');
  const [monthly, setMonthly] = useState('9500');
  const [error, setError] = useState<string | null>(null);

  const startEdit = (person: UtilityPerson | null) => {
    setName(person?.name || '');
    setMonthly(String(person ? person.monthlyExpectedContribution : 9500));
    setError(null);
    setEditing(person ? person.id : 'new');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(monthly || 0);
    if (!name.trim()) {
      setError('Naam likhein.');
      return;
    }
    if (!Number.isFinite(amount) || amount < 0) {
      setError('Mahana raqam theek likhein.');
      return;
    }
    const now = new Date().toISOString();
    try {
      if (editing === 'new') {
        const id = `p_${Date.now()}`;
        await db.utility_persons.add({ id, name: name.trim(), monthlyExpectedContribution: amount, currency: 'PKR', createdAt: now, updatedAt: now });
        onSelect(id);
      } else if (editing) {
        await db.utility_persons.update(editing, { name: name.trim(), monthlyExpectedContribution: amount, updatedAt: now });
        setEditing(null);
      }
    } catch (err) {
      console.error('Failed to save person:', err);
      setError('Save nahi hua. Dobara koshish karein.');
    }
  };

  if (editing) {
    return (
      <Sheet
        title={editing === 'new' ? 'Naya banda' : 'Banda badlein'}
        onClose={() => (persons.length === 0 || editing === 'new' ? onClose() : setEditing(null))}
        footer={
          <>
            {error && <p role="alert" className="text-sm font-semibold text-[#FF8296] mb-2">{error}</p>}
            <button type="submit" form="utility-person-form" className={primaryButton}>Save</button>
          </>
        }
      >
        <form id="utility-person-form" onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <FieldLabel htmlFor="utility-person-name">Naam</FieldLabel>
            <input id="utility-person-name" type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Jaise Saleem" className={inputClass} />
          </div>
          <div>
            <FieldLabel htmlFor="utility-person-monthly">Har mahine kitne dete hain?</FieldLabel>
            <input id="utility-person-monthly" type="number" inputMode="decimal" min="0" step="any" value={monthly} onChange={(e) => setMonthly(e.target.value)} className={inputClass} />
            <p className="text-xs text-[#A9BDCC] mt-2">Ye sirf naye bills par lagega. Purane mahine nahi badlenge.</p>
          </div>
        </form>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Bill dene wale"
      onClose={onClose}
      footer={
        <button type="button" onClick={() => startEdit(null)} className="w-full min-h-[48px] rounded-2xl bg-[#102638] hover:bg-[#16344d] text-[#F4F8FB] font-semibold text-sm inline-flex items-center justify-center gap-2">
          <UserPlus className="w-4 h-4 text-[#18E6BE]" aria-hidden="true" /> Naya banda
        </button>
      }
    >
      <ul className="divide-y divide-[#102638]">
        {persons.map(p => (
          <li key={p.id} className="flex items-center gap-2">
            <button type="button" onClick={() => onSelect(p.id)} className="flex-1 min-w-0 py-3 text-left">
              <span className="block font-semibold text-[#F4F8FB] truncate">{p.name}</span>
              <span className="block text-xs text-[#A9BDCC]">Har mahine {formatCurrency(p.monthlyExpectedContribution)}</span>
            </button>
            <button type="button" onClick={() => startEdit(p)} aria-label={`${p.name} badlein`} className="w-11 h-11 flex items-center justify-center rounded-full text-[#A9BDCC] hover:bg-[#102638]"><Pencil className="w-4 h-4" /></button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
};
