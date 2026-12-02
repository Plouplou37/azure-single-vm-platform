// The lines of a conseil, read-only: a table from md up, cards on phones
import { Table, TBody, Td, Th, THead, Tr } from "@/shared/ui";
import { type AdviceLine, lineAmount, lineLabel, SIDE_TEXT } from "../model/types";

export function AdviceLines({ lines }: { lines: AdviceLine[] }) {
  if (lines.length === 0) return <p className="text-sm text-content-secondary">Aucune ligne.</p>;
  return (
    <Table caption="Lignes du conseil">
      <THead>
        <Th>Instrument ou thème</Th>
        <Th>Sens</Th>
        <Th className="text-right">Quantité</Th>
      </THead>
      <TBody>
        {lines.map((l, i) => (
          <Tr key={i}>
            <Td main>
              <div className="min-w-0">
                <div className="font-medium">{lineLabel(l)}</div>
                {l.instrument && l.isin && <div className="font-mono text-xs text-content-secondary">{l.isin}</div>}
              </div>
            </Td>
            <Td label="Sens">{l.side ? SIDE_TEXT[l.side] : "—"}</Td>
            <Td label="Quantité" className="tabular-nums md:text-right">
              {lineAmount(l)}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}
