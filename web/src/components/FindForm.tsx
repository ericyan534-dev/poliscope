import { useState, type ReactNode } from 'react';

interface FindFormProps {
  id: string;
  label: string;
  placeholder: string;
  initial: string;
  onFind: (q: string) => void;
  children?: ReactNode;
}

/** A search box that starts from the query in the address; remount it with a key when that query changes. */
export function FindForm({ id, label, placeholder, initial, onFind, children }: FindFormProps) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="find-form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim().length >= 2) onFind(text.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        list={children ? `${id}-list` : undefined}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
      />
      {children}
      <button className="btn" type="submit">
        Find
      </button>
    </form>
  );
}
