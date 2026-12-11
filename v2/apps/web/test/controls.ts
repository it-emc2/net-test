// Test helpers for our own controls (U-174): the replay tests recorded today's UI with the browser's
// date / month fields and <select>s; these put the same stored value into our controls, the way a user does.
import { fireEvent, screen } from "@testing-library/react";

const esc = (v: string) => v.replace(/["\\]/g, "\\$&");
/** `JJJJ-MM-TT` → what is typed (`TT.MM.JJJJ`); anything else as given */
const typed = (v: string) => { const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return r ? `${r[3]}.${r[2]}.${r[1]}` : v; };

/** puts a stored value into our date or month field that holds `input`; false when `input` is in neither */
export function fillOwnField(input: HTMLElement, value: string): boolean {
  const box = input.closest<HTMLElement>("[data-kind]");
  if (box?.dataset.kind === "date") {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: typed(value) } });
    fireEvent.blur(input);
    return true;
  }
  if (box?.dataset.kind === "month") {
    setMonth(box, value);
    return true;
  }
  return false;
}

/** our month field (`box`: its fieldset) to a stored `JJJJ-MM` ("" empties it) */
export function setMonth(box: HTMLElement, value: string) {
  const r = /^(\d{4})-(\d{1,2})$/.exec(value);
  const year = box.querySelector<HTMLInputElement>("input[type=text]")!;
  if (r) fireEvent.click(box.querySelector<HTMLInputElement>(`input[type=radio][value="${Number(r[2])}"]`)!);
  fireEvent.focus(year);
  fireEvent.change(year, { target: { value: r ? r[1] : "" } });
  fireEvent.blur(year);
}

/** our list (a combobox) or chips (a group of radios) named `name` */
export const choiceControl = (name: string, root: { queryByRole: typeof screen.queryByRole; getByRole: typeof screen.getByRole } = screen): HTMLElement =>
  root.queryByRole("combobox", { name }) ?? root.getByRole("group", { name });

/** chooses `value` in our list or chips (the element from `choiceControl`, or a combobox found otherwise) */
export function choose(control: HTMLElement, value: string) {
  if (control.getAttribute("role") === "combobox") {
    fireEvent.click(control);
    const list = document.getElementById(control.getAttribute("aria-controls")!)!;
    fireEvent.click(list.querySelector<HTMLElement>(`[data-value="${esc(value)}"]`)!);
    return;
  }
  fireEvent.click(control.querySelector<HTMLInputElement>(`input[type=radio][value="${esc(value)}"]`)!);
}

/** the answers of our list (opened and closed again to read them) or chips: value + text, in order */
export function choiceOptions(control: HTMLElement): { value: string; label: string }[] {
  const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  if (control.getAttribute("role") === "combobox") {
    fireEvent.click(control);
    const list = document.getElementById(control.getAttribute("aria-controls")!)!;
    const out = Array.from(list.querySelectorAll<HTMLElement>("[role=option]")).map((o) => ({ value: o.dataset.value ?? "", label: flat(o.textContent) }));
    fireEvent.keyDown(list, { key: "Escape" });
    return out;
  }
  return Array.from(control.querySelectorAll<HTMLInputElement>("input[type=radio]")).map((o) => ({ value: o.value, label: flat(o.closest("label")?.textContent) }));
}

/** the chosen value of our list or chips */
export const chosenValue = (control: Element): string =>
  control.getAttribute("role") === "combobox" ? control.getAttribute("data-value") ?? "" : control.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value ?? "";
