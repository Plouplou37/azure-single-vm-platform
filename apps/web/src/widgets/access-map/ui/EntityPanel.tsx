"use client";
// A range, a fund, an organisation or an account opened on its own in the map's column: from a
// link of another sheet, from the address (/admin?fonds=12), or once created. Its sheet, the same
// as when its node is clicked.
import { AccountSheet, FundSheet, OrganisationSheet, RangeSheet, type Account, type CreateRequest } from "@/features/admin";
import { Loading } from "@/shared/ui";
import type { MapData } from "../model/tree";

export type View = { kind: "range" | "fund" | "organisation" | "account"; id: number };

type Props = {
  view: View;
  data: MapData;
  accounts: Account[];
  meId: number;
  readOnly: boolean;
  onChanged: () => void;
  onOpen: (view: View) => void;
  onCreate: (request: CreateRequest) => void;
  onClosed: () => void; // what it showed is gone (a range deleted)
};

export function EntityPanel({ view, data, accounts, meId, readOnly, onChanged, onOpen, onCreate, onClosed }: Props) {
  const ranges = data.ranges.map((r) => ({ id: r.id, name: r.name }));
  switch (view.kind) {
    case "range":
      return (
        <RangeSheet
          key={view.id}
          rangeId={view.id}
          organisations={data.organisations}
          readOnly={readOnly}
          onChanged={onChanged}
          onOpenFund={(id) => onOpen({ kind: "fund", id })}
          onAddFund={() => onCreate({ kind: "fund", rangeId: view.id })}
          onDeleted={onClosed}
        />
      );
    case "fund":
      return <FundSheet key={view.id} fundId={view.id} ranges={ranges} readOnly={readOnly} onChanged={onChanged} onOpenRange={(id) => onOpen({ kind: "range", id })} />;
    case "organisation": {
      const org = data.organisations.find((o) => o.id === view.id);
      if (!org) return <Loading />; // just created: the map is loading again
      return (
        <div className="flex flex-col gap-4">
          <h3 className="text-base font-medium">{org.name}</h3>
          <OrganisationSheet
            key={org.id}
            organisation={org}
            members={data.users.filter((u) => u.organisationId === org.id && u.active).length}
            readOnly={readOnly}
            onChanged={onChanged}
            onAddAccount={() => onCreate({ kind: "account", organisationId: org.id })}
          />
        </div>
      );
    }
    case "account": {
      const account = accounts.find((a) => a.id === view.id);
      if (!account) return <Loading />;
      return <AccountSheet key={account.id} account={account} organisations={data.organisations} meId={meId} readOnly={readOnly} onChanged={onChanged} title />;
    }
  }
}
