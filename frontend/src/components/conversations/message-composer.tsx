"use client";

import type { Employee } from "@hivemind/contracts";
import { Button, cn } from "@/components/ui";
import { ArrowUp } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";

/** The "@…" being typed just before the caret, if any. */
function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|\s)@([\p{L}\p{N} .'-]{0,40})$/u.exec(text.slice(0, caret));
  if (!match) return null;
  return { start: caret - match[2]!.length - 1, query: match[2]! };
}

/**
 * Writes a message. Enter sends, Shift+Enter adds a line. Typing "@" offers
 * the company's employees; arrow keys pick one, Enter or Tab inserts them.
 */
export function MessageComposer({
  employees,
  placeholder,
  onSend,
  disabled = false,
  autoFocus = false,
}: {
  employees: Employee[];
  placeholder: string;
  onSend: (content: string) => Promise<unknown>;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const options = mention
    ? employees
        .filter(
          (employee) =>
            employee.active &&
            employee.name.toLowerCase().startsWith(mention.query.trimStart().toLowerCase()),
        )
        .slice(0, 6)
    : [];
  const open = options.length > 0;

  const update = (value: string, caret: number) => {
    setText(value);
    setMention(mentionAt(value, caret));
    setHighlight(0);
  };

  const insert = (employee: Employee) => {
    if (!mention) return;
    const caret = area.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${employee.name} ${text.slice(caret)}`;
    const position = mention.start + employee.name.length + 2;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(position, position);
    });
  };

  const send = async () => {
    const content = text.trim();
    if (!content || sending || disabled) return;
    setSending(true);
    try {
      await onSend(content);
      setText("");
      setMention(null);
    } finally {
      setSending(false);
      area.current?.focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setHighlight((index) => (index + step + options.length) % options.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        insert(options[highlight]!);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div className="relative">
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Employees"
          className="border-line bg-surface absolute bottom-full left-0 z-20 mb-2 w-72 overflow-hidden rounded-xl border p-1 shadow-lg"
        >
          {options.map((employee, index) => (
            <li
              key={employee.id}
              id={`${listId}-${employee.id}`}
              role="option"
              aria-selected={index === highlight}
              onMouseDown={(event) => {
                event.preventDefault();
                insert(employee);
              }}
              onMouseEnter={() => setHighlight(index)}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5",
                index === highlight && "bg-ink/6",
              )}
            >
              <EmployeeAvatar name={employee.name} color={employee.avatarColor} size="sm" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{employee.name}</span>
                <span className="text-muted block truncate text-xs">{employee.title}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="border-line bg-surface focus-within:border-accent focus-within:outline-accent/25 flex items-end gap-2 rounded-2xl border p-2 focus-within:outline-2">
        <textarea
          ref={area}
          value={text}
          rows={1}
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open ? `${listId}-${options[highlight]!.id}` : undefined}
          onChange={(event) => update(event.target.value, event.target.selectionStart)}
          onKeyDown={onKeyDown}
          onClick={(event) =>
            setMention(mentionAt(text, (event.target as HTMLTextAreaElement).selectionStart))
          }
          className="placeholder:text-muted/70 field-sizing-content max-h-48 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 leading-relaxed outline-none"
        />
        <Button
          size="icon"
          className="size-10 shrink-0 rounded-xl"
          aria-label="Send"
          loading={sending}
          disabled={!text.trim() || disabled}
          onClick={() => void send()}
        >
          <ArrowUp className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
