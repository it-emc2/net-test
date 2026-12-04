// „Automatischer Vorschlag“: the work items with their time, the sum, and „Vorschlag übernehmen“.
import { Button, Card, CardTitle } from "../../../shared/ui/index.js";
import { NO_SUGGESTION, suggestionTable } from "./suggestion-rules.js";

type Fields = Record<string, unknown>;
const CELL = "px-2 py-2 align-top";

export function SuggestionTable({ suggestion, onApply }: { suggestion: Fields; onApply: () => void }) {
  const { rows, total } = suggestionTable(suggestion);
  return (
    <Card aria-labelledby="az-suggestion" data-testid="az-suggestion">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle id="az-suggestion">Automatischer Vorschlag</CardTitle>
        <Button variant="secondary" disabled={!rows.length} onClick={onApply}>Vorschlag übernehmen</Button>
      </div>
      {rows.length ? (
        <table className="w-full border-collapse" aria-labelledby="az-suggestion">
          <thead>
            <tr className="text-left text-[0.9rem] text-muted-foreground">
              <th className={`${CELL} font-semibold`}>Arbeit</th>
              <th className={`${CELL} text-right font-semibold`}>Menge</th>
              <th className={`${CELL} text-right font-semibold`}>Dauer</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.key}-${i}`} className="border-t border-border" data-testid="az-suggestion-row">
                <td className={`${CELL} break-words`}>{r.label}</td>
                <td className={`${CELL} text-right tabular-nums`}>{r.qty}</td>
                <td className={`${CELL} whitespace-nowrap text-right tabular-nums${r.missing ? " text-destructive" : ""}`}>{r.duration}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-border">
              <td className={`${CELL} font-semibold`}>Summe</td>
              <td className={CELL} />
              <td className={`${CELL} text-right font-bold tabular-nums`} data-testid="az-suggestion-total">{total}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <p className="m-0 text-muted-foreground">{NO_SUGGESTION}</p>
      )}
    </Card>
  );
}
