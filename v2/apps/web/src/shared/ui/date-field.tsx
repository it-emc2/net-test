// Our own date and month fields (U-174): typed with the numeric keypad instead of Safari's date wheel.
// Rules (typing, reading, stored formats): date-rules.ts. The stored value is the browser's format
// (`JJJJ-MM-TT`, `JJJJ-MM`); the field shows `TT.MM.JJJJ`.
//  DateField   one date; `calendar` adds „Heute“ and a small month grid of our own (the offer date)
//  MonthField  month + year: twelve month tiles and the year typed („Pflegegrad seit“)
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../lib/cn.js";
import { Input, Label } from "./input.js";
import {
  DATE_TEXT, MONTHS_LONG, MONTHS_SHORT, WEEKDAYS_SHORT, addMonths, completeDate, leaveDate, monthGrid, monthHint, monthOfStored,
  readYear, showStoredDate, storedMonth, toDotted, toIso, todayYmd, typeDate, ymdOfIso, type DateKind, type Ymd,
} from "./date-rules.js";

const TEXT_FIELD = { autoComplete: "off", autoCorrect: "off", autoCapitalize: "off", spellCheck: false } as const;
const SMALL_BTN = "inline-flex min-h-12 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-2 border-control bg-card px-3 font-semibold text-foreground disabled:opacity-40 [&_svg]:size-5";

/** keeps what a field shows in step with the stored value when it changes from outside (another field, „Weiter“, a reload) */
function useStored<T>(value: string, show: (v: string) => T, set: (shown: T) => void) {
  const last = useRef(value);
  useEffect(() => {
    if (value === last.current) return;
    last.current = value;
    set(show(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return last;
}

function ErrorLine({ id, text }: { id: string; text: string | null | undefined }) {
  return text ? <p id={`${id}-error`} role="alert" data-testid={`${id}-error`} className="m-0 font-semibold text-destructive">{text}</p> : null;
}

export function DateField({ id, label, value, onChange, kind = "offer", calendar = false, error, required, className, onFocus, onBlur }: {
  id: string; label: string;
  /** the stored value (`JJJJ-MM-TT`, "" when empty) */
  value: string; onChange: (stored: string) => void;
  /** the century of a two-digit year: birth date (past) or offer date (current century) */
  kind?: DateKind;
  /** „Heute“ and the month grid */
  calendar?: boolean;
  /** a message about the stored value from outside (e.g. a birth date in the future) */
  error?: string | null | undefined;
  required?: boolean | undefined; className?: string | undefined;
  onFocus?: () => void; onBlur?: (stored: string) => void;
}) {
  const [text, setText] = useState(() => showStoredDate(value, kind));
  const [own, setOwn] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const caret = useRef<number | null>(null);
  const last = useStored(value, (v) => showStoredDate(v, kind), (t) => { setText(t); setOwn(null); });
  const emit = (stored: string) => { last.current = stored; if (stored !== value) onChange(stored); };
  const set = (d: Ymd) => { setText(toDotted(d)); setOwn(null); emit(toIso(d)); };

  useLayoutEffect(() => {
    const el = input.current;
    if (caret.current == null || !el || document.activeElement !== el) return;
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const shown = own ?? error ?? null;
  const close = (focusToggle: boolean) => { setOpen(false); if (focusToggle) toggle.current?.focus(); };
  return (
    <div className={cn("relative grid gap-1.5", className)} data-testid={`${id}-field`} data-kind="date">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex min-w-0 items-stretch gap-2">
        <Input
          ref={input} id={id} type="text" inputMode="numeric" {...TEXT_FIELD} placeholder={DATE_TEXT.placeholder} maxLength={10}
          className="min-w-0 flex-1 tabular-nums" value={text} required={required}
          aria-invalid={shown ? true : undefined} aria-describedby={shown ? `${id}-error` : undefined}
          onFocus={onFocus}
          onChange={(e) => {
            const next = typeDate(text, e.target.value, e.target.selectionStart ?? e.target.value.length);
            setText(next.text);
            caret.current = next.caret;
            setOwn(null);
            const done = completeDate(next.text, kind);
            if (done) emit(toIso(done));
            else if (!next.text.trim()) emit("");
          }}
          onBlur={() => {
            const r = leaveDate(text, kind);
            setText(r.text);
            setOwn(r.error);
            emit(r.stored);
            onBlur?.(r.stored);
          }}
        />
        {calendar ? (
          <>
            <button type="button" className={SMALL_BTN} onClick={() => { set(todayYmd()); setOpen(false); }}>{DATE_TEXT.today}</button>
            <button
              ref={toggle} type="button" className={cn(SMALL_BTN, "w-12 px-0")} aria-label={open ? DATE_TEXT.closeCalendar : DATE_TEXT.openCalendar}
              aria-expanded={open} aria-controls={`${id}-calendar`} onClick={() => setOpen((o) => !o)}
            ><CalendarDays aria-hidden /></button>
          </>
        ) : null}
      </div>
      <ErrorLine id={id} text={shown} />
      {open ? (
        <>
          {/* a tap anywhere outside closes the calendar (no document listener: a transparent layer under it) */}
          <div aria-hidden className="fixed inset-0 z-30" data-testid={`${id}-calendar-outside`} onClick={() => close(false)} />
          <Calendar id={`${id}-calendar`} selected={ymdOfIso(value)} onPick={(d) => { set(d); close(true); }} onClose={() => close(true)} />
        </>
      ) : null}
    </div>
  );
}

/** a month grid that opens in place under the field: Monday first, today marked, previous / next month */
export function Calendar({ id, selected, onPick, onClose, now = new Date() }: { id: string; selected: Ymd | null; onPick: (d: Ymd) => void; onClose: () => void; now?: Date }) {
  const today = todayYmd(now);
  const [view, setView] = useState(() => ({ y: (selected ?? today).y, m: (selected ?? today).m }));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    (el?.querySelector<HTMLButtonElement>("[data-selected=true]") ?? el?.querySelector<HTMLButtonElement>("[aria-current=date]") ?? el?.querySelector<HTMLButtonElement>("[data-day]"))?.focus();
  }, []);
  const same = (a: Ymd | null, d: number) => !!a && a.y === view.y && a.m === view.m && a.d === d;
  const go = (by: number) => setView(addMonths(view.y, view.m, by));
  const NAV = "grid size-10 cursor-pointer place-items-center rounded-lg border-0 bg-transparent p-0 text-foreground hover:bg-muted [&_svg]:size-5";
  return (
    <div
      ref={box} id={id} role="dialog" aria-label={`${MONTHS_LONG[view.m - 1]} ${view.y}`} data-testid={id}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
      className="absolute left-0 top-full z-40 mt-1 w-[19.5rem] max-w-full rounded-xl border-2 border-border bg-card p-2 text-card-foreground shadow-xl"
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <button type="button" className={NAV} aria-label={DATE_TEXT.prevMonth} onClick={() => go(-1)}><ChevronLeft aria-hidden /></button>
        <span className="font-semibold" aria-live="polite" data-part="month">{MONTHS_LONG[view.m - 1]} {view.y}</span>
        <button type="button" className={NAV} aria-label={DATE_TEXT.nextMonth} onClick={() => go(1)}><ChevronRight aria-hidden /></button>
      </div>
      <table className="w-full border-collapse text-center">
        <thead>
          <tr>{WEEKDAYS_SHORT.map((w) => <th key={w} scope="col" className="pb-1 text-[0.85rem] font-semibold text-muted-foreground">{w}</th>)}</tr>
        </thead>
        <tbody>
          {monthGrid(view.y, view.m).map((week, i) => (
            <tr key={i}>
              {week.map((d, j) => (
                <td key={j} className="p-0.5">
                  {d ? (
                    <button
                      type="button" data-day={d} data-selected={same(selected, d) || undefined}
                      aria-label={`${d}. ${MONTHS_LONG[view.m - 1]} ${view.y}`} aria-pressed={same(selected, d)}
                      aria-current={same(today, d) ? "date" : undefined}
                      onClick={() => onPick({ y: view.y, m: view.m, d })}
                      className={cn(
                        "size-10 cursor-pointer rounded-lg border-2 p-0 text-base tabular-nums",
                        same(selected, d) ? "border-primary bg-primary font-bold text-primary-foreground" : same(today, d) ? "border-primary bg-card font-bold text-foreground" : "border-transparent bg-transparent text-foreground hover:bg-muted",
                      )}
                    >{d}</button>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** month + year („Pflegegrad seit“): twelve month tiles and the year typed; stored `JJJJ-MM` once both are there */
export function MonthField({ id, label, value, onChange, error, onFocus, onBlur }: {
  id: string; label: string; value: string; onChange: (stored: string) => void;
  error?: string | null | undefined; onFocus?: () => void; onBlur?: (stored: string) => void;
}) {
  const [month, setMonth] = useState<number | null>(() => monthOfStored(value).m);
  const [year, setYear] = useState(() => monthOfStored(value).y);
  const [left, setLeft] = useState(false);
  const last = useStored(value, monthOfStored, (p) => { setMonth(p.m); setYear(p.y); });
  const emit = (stored: string) => { last.current = stored; if (stored !== value) onChange(stored); };
  const hint = left ? monthHint(month, year) : null;
  const shown = hint ?? error ?? null;
  return (
    <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0" data-testid={`${id}-field`} data-kind="month" aria-describedby={shown ? `${id}-error` : undefined}>
      <legend id={`${id}-legend`} className="mb-1.5 p-0 font-semibold">{label}</legend>
      <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label={`${label}: Monat`}>
        {MONTHS_SHORT.map((t, i) => {
          const on = month === i + 1;
          return (
            <label key={t} data-part="month" data-checked={on ? "true" : "false"}
              className={cn("inline-flex min-h-10 cursor-pointer select-none items-center justify-center rounded-lg border-2 px-1 text-base font-medium has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                on ? "border-primary bg-primary text-primary-foreground" : "border-control bg-card text-foreground")}>
              <input type="radio" className="sr-only" name={`${id}-month`} value={String(i + 1)} checked={on} aria-label={MONTHS_LONG[i]}
                onFocus={onFocus} onChange={() => { setMonth(i + 1); emit(storedMonth(i + 1, year)); }} />
              {t}
            </label>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor={id} id={`${id}-year`} className="font-normal text-muted-foreground">{DATE_TEXT.year}</Label>
        <Input
          id={id} type="text" inputMode="numeric" {...TEXT_FIELD} maxLength={4} placeholder={DATE_TEXT.yearPlaceholder} className="w-28 tabular-nums"
          aria-labelledby={`${id}-legend ${id}-year`} value={year}
          aria-invalid={shown ? true : undefined} aria-describedby={shown ? `${id}-error` : undefined}
          onFocus={onFocus}
          onChange={(e) => {
            const y = e.target.value.replace(/\D/g, "").slice(0, 4);
            setYear(y);
            if (!y) emit("");
            else if (y.length === 4) emit(storedMonth(month, y));
          }}
          onBlur={() => {
            const y = readYear(year);
            const shownYear = y ? String(y) : year;
            setYear(shownYear);
            setLeft(true);
            const stored = storedMonth(month, shownYear);
            emit(stored);
            onBlur?.(stored);
          }}
        />
      </div>
      <ErrorLine id={id} text={shown} />
    </fieldset>
  );
}
