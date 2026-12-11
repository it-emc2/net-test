// U-174 (owner work order 2026-12-11): our own controls instead of Safari's — the date field (typed,
// „Heute“, the month grid), the month field (tiles + year), the list and the number field. What the
// user sees and what is stored (the stored formats are the ones of type="date" / type="month").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateField, ListSelect, MonthField, NumberInput, SelectField } from "../src/shared/ui/index.js";

function DateHarness({ start = "", seen, kind = "offer", calendar = false }: { start?: string; seen: string[]; kind?: "birth" | "offer"; calendar?: boolean }) {
  const [v, setV] = useState(start);
  return (
    <>
      <DateField id="d" label="Datum" value={v} kind={kind} calendar={calendar} onChange={(x) => { seen.push(x); setV(x); }} />
      <output data-testid="stored">{v}</output>
      <button type="button">anderswo</button>
    </>
  );
}
const field = () => screen.getByLabelText("Datum") as HTMLInputElement;
const stored = () => screen.getByTestId("stored").textContent;

describe("DateField", () => {
  it("typing digits gives the dotted date and stores the ISO date", async () => {
    const seen: string[] = [];
    render(<DateHarness seen={seen} kind="birth" />);
    expect(field()).toHaveAttribute("type", "text");
    expect(field()).toHaveAttribute("inputmode", "numeric");
    expect(field()).toHaveAttribute("placeholder", "TT.MM.JJJJ");
    await userEvent.type(field(), "01031945");
    expect(field()).toHaveValue("01.03.1945");
    expect(stored()).toBe("1945-03-01");
    expect(seen).toEqual(["1945-03-01"]);
  });

  it("a short form is read when the field is left (two-digit birth year in the past)", async () => {
    render(<DateHarness seen={[]} kind="birth" />);
    await userEvent.type(field(), "1.3.45");
    expect(stored()).toBe("");
    await userEvent.tab();
    expect(field()).toHaveValue("01.03.1945");
    expect(stored()).toBe("1945-03-01");
  });

  it("an impossible date shows the hint under the field and stores nothing; empty stays empty", async () => {
    render(<DateHarness start="2026-12-11" seen={[]} />);
    expect(field()).toHaveValue("11.12.2026");
    await userEvent.clear(field());
    expect(stored()).toBe("");
    await userEvent.type(field(), "31022026");
    await userEvent.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte ein gültiges Datum eingeben (TT.MM.JJJJ).");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAttribute("aria-describedby", "d-error");
    expect(stored()).toBe("");
    await userEvent.clear(field());
    await userEvent.tab();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stored()).toBe("");
  });

  it("a value stored from outside is shown", () => {
    const { rerender } = render(<DateField id="d" label="Datum" value="1945-03-01" onChange={() => {}} />);
    expect(field()).toHaveValue("01.03.1945");
    rerender(<DateField id="d" label="Datum" value="2026-12-11" onChange={() => {}} />);
    expect(field()).toHaveValue("11.12.2026");
  });

  describe("with „Heute“ and the calendar", () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 11, 9)); });
    afterEach(() => vi.useRealTimers());

    it("„Heute“ sets today's date", () => {
      render(<DateHarness seen={[]} calendar />);
      fireEvent.click(screen.getByRole("button", { name: "Heute" }));
      expect(field()).toHaveValue("11.12.2026");
      expect(stored()).toBe("2026-12-11");
    });

    it("the calendar opens in place, Monday first, today marked; a tapped day is set and closes it", () => {
      render(<DateHarness start="2026-11-20" seen={[]} calendar />);
      fireEvent.click(screen.getByRole("button", { name: "Kalender öffnen" }));
      const cal = screen.getByRole("dialog", { name: "November 2026" });
      expect([...cal.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]);
      expect(screen.getByRole("button", { name: "20. November 2026" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: "20. November 2026" })).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: "Nächster Monat" }));
      expect(screen.getByRole("button", { name: "11. Dezember 2026" })).toHaveAttribute("aria-current", "date");
      fireEvent.click(screen.getByRole("button", { name: "Vorheriger Monat" }));
      fireEvent.click(screen.getByRole("button", { name: "Vorheriger Monat" }));
      expect(screen.getByText("Oktober 2026")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "3. Oktober 2026" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(field()).toHaveValue("03.10.2026");
      expect(stored()).toBe("2026-10-03");
      expect(screen.getByRole("button", { name: "Kalender öffnen" })).toHaveFocus();
    });

    it("Escape and a tap outside close the calendar without a change", () => {
      render(<DateHarness start="2026-11-20" seen={[]} calendar />);
      fireEvent.click(screen.getByRole("button", { name: "Kalender öffnen" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Kalender öffnen" }));
      fireEvent.click(screen.getByTestId("d-calendar-outside"));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(stored()).toBe("2026-11-20");
    });
  });
});

function MonthHarness({ start = "", seen }: { start?: string; seen: string[] }) {
  const [v, setV] = useState(start);
  return <><MonthField id="m" label="Pflegegrad seit" value={v} onChange={(x) => { seen.push(x); setV(x); }} /><output data-testid="stored">{v}</output></>;
}

describe("MonthField", () => {
  it("twelve month tiles and the year typed: stored JJJJ-MM once both are there", async () => {
    const seen: string[] = [];
    render(<MonthHarness seen={seen} />);
    const tiles = screen.getAllByRole("radio");
    expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual(["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]);
    expect(screen.getByRole("group", { name: "Pflegegrad seit" })).toHaveTextContent("JanFebMärAprMaiJunJulAugSepOktNovDez");
    fireEvent.click(screen.getByRole("radio", { name: "März" }));
    expect(stored()).toBe("");
    const year = screen.getByRole("textbox", { name: "Pflegegrad seit Jahr" });
    expect(year).toHaveAttribute("inputmode", "numeric");
    await userEvent.type(year, "2024");
    expect(stored()).toBe("2024-03");
    fireEvent.click(screen.getByRole("radio", { name: "Mai" }));
    expect(stored()).toBe("2024-05");
    expect(seen).toEqual(["2024-03", "2024-05"]);
  });

  it("a stored month is shown; a year without a month gets the hint when left", async () => {
    render(<MonthHarness start="2019-07" seen={[]} />);
    expect(screen.getByRole("radio", { name: "Juli" })).toBeChecked();
    expect(screen.getByRole("textbox", { name: "Pflegegrad seit Jahr" })).toHaveValue("2019");
    cleanup();
    render(<MonthHarness seen={[]} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Pflegegrad seit Jahr" }), "2024");
    await userEvent.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Bitte Monat und Jahr angeben.");
    expect(stored()).toBe("");
  });
});

describe("SelectField / ListSelect", () => {
  const LONG = Array.from({ length: 9 }, (_, i) => ({ value: `v${i}`, label: `Eintrag Nummer ${i + 1}` }));
  function Harness({ options, seen }: { options: { value: string; label: string }[]; seen: string[] }) {
    const [v, setV] = useState("");
    return <><SelectField label="Auswahl" id="s" value={v} options={options} onChange={(x) => { seen.push(x); setV(x); }} /><output data-testid="stored">{v}</output></>;
  }

  it("a few short answers are chips (the empty „Bitte wählen“ is no chip)", () => {
    const seen: string[] = [];
    render(<Harness seen={seen} options={[{ value: "", label: "Bitte wählen" }, { value: "Herr", label: "Herr" }, { value: "Frau", label: "Frau" }]} />);
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual(["Herr", "Frau"]);
    fireEvent.click(screen.getByRole("radio", { name: "Frau" }));
    expect(seen).toEqual(["Frau"]);
    expect(document.querySelector("select")).toBeNull();
  });

  it("a longer list opens in place, a tap chooses and closes; a tap outside closes", () => {
    const seen: string[] = [];
    render(<Harness seen={seen} options={LONG} />);
    const box = screen.getByRole("combobox", { name: "Auswahl" });
    expect(box).toHaveTextContent("Bitte wählen");
    fireEvent.click(box);
    expect(screen.getAllByRole("option")).toHaveLength(9);
    fireEvent.click(screen.getByRole("option", { name: "Eintrag Nummer 4" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(seen).toEqual(["v3"]);
    expect(box).toHaveTextContent("Eintrag Nummer 4");
    fireEvent.click(box);
    expect(screen.getByRole("option", { name: "Eintrag Nummer 4" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByTestId("list-outside"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(seen).toEqual(["v3"]);
    expect(document.querySelector("select")).toBeNull();
  });

  it("works with the keyboard: ↓ opens, ↓ / ↑ move, Enter chooses, Escape closes", () => {
    const seen: string[] = [];
    render(<ListSelect label="Liste" value="v1" options={LONG} onChange={(v) => seen.push(v)} />);
    const box = screen.getByRole("combobox", { name: "Liste" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    const list = screen.getByRole("listbox");
    expect(list).toHaveFocus();
    expect(list).toHaveAttribute("aria-activedescendant", expect.stringMatching(/-1$/));
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "ArrowUp" });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(seen).toEqual(["v2"]);
    expect(box).toHaveFocus();
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(seen).toEqual(["v2"]);
  });
});

describe("NumberInput", () => {
  it("decimal keypad, a comma is kept on screen and stored as a point; no spinner field", async () => {
    const seen: string[] = [];
    function H() { const [v, setV] = useState("3.2"); return <NumberInput aria-label="Länge" decimals value={v} onValue={(x) => { seen.push(x); setV(x); }} />; }
    render(<H />);
    const input = screen.getByRole("textbox", { name: "Länge" });
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(input).toHaveValue("3.2");
    await userEvent.clear(input);
    await userEvent.type(input, "25,5x");
    expect(input).toHaveValue("25,5");
    expect(seen.at(-1)).toBe("25.5");
  });
});
