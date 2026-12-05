import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';

const MAX = 500;

interface AskFieldProps {
  label: string;
  hint?: string;
  placeholder: string;
  busy: boolean;
  onAsk: (question: string) => void;
}

export function AskField({ label, hint, placeholder, busy, onAsk }: AskFieldProps) {
  const [value, setValue] = useState('');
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
      <label className="ask-label" htmlFor={id}>
        {label}
        {hint && <span className="hint"> {hint}</span>}
      </label>
      <div className="ask">
        <textarea
          id={id}
          rows={2}
          maxLength={MAX}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKey}
          aria-describedby={`${id}-count`}
        />
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Answering…' : 'Ask'}
        </button>
      </div>
      <div className="ask-foot">
        <span>Press Enter to ask. Shift and Enter starts a new line.</span>
        <span id={`${id}-count`}>
          {value.length}/{MAX}
        </span>
      </div>
    </form>
  );
}
