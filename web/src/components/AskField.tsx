import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';

const MAX = 500;

interface AskFieldProps {
  no: string;
  label: string;
  hint?: string;
  placeholder: string;
  busy: boolean;
  onAsk: (question: string) => void;
  initial?: string;
  autoFocus?: boolean;
}

export function AskField({ no, label, hint, placeholder, busy, onAsk, initial = '', autoFocus }: AskFieldProps) {
  const [value, setValue] = useState(initial);
  const id = useId();
  const trimmed = value.trim();

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (trimmed.length < 2) {
      document.getElementById(id)?.focus();
      return;
    }
    onAsk(trimmed);
    setValue('');
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <form onSubmit={submit} aria-busy={busy}>
      <label className="label" htmlFor={id}>
        <span className="no">{no}</span>
        <span>{label}</span>
        {hint && <span className="hint">{hint}</span>}
      </label>
      <div className="field">
        <textarea
          id={id}
          rows={2}
          maxLength={MAX}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKey}
          autoFocus={autoFocus}
          aria-describedby={`${id}-count`}
        />
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Answering…' : 'Ask PoliScope'}
        </button>
      </div>
      <div className="field-foot">
        <span>Press Enter to ask. Shift and Enter starts a new line.</span>
        <span id={`${id}-count`} className="typed">
          {value.length}/{MAX}
        </span>
      </div>
    </form>
  );
}
