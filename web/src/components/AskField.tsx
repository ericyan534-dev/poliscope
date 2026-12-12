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
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const trimmed = value.trim();

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (trimmed.length < 2) {
      setInvalid(true);
      document.getElementById(id)?.focus();
      return;
    }
    onAsk(trimmed);
    setValue('');
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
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
          onChange={(e) => { setValue(e.target.value); setInvalid(false); }}
          aria-invalid={invalid}
          onKeyDown={onKey}
          aria-describedby={invalid ? `${id}-error` : `${id}-count`}
        />
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Answering…' : 'Ask'}
        </button>
      </div>
      {invalid && <p id={`${id}-error`} role="alert">Enter at least two characters, such as a bill number or topic.</p>}
      <div className="ask-foot">
        <span>Press Enter to ask. Shift and Enter starts a new line.</span>
        <span id={`${id}-count`}>
          {value.length}/{MAX}
        </span>
      </div>
    </form>
  );
}
