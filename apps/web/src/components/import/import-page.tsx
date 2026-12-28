import { useState } from "react";
import { SlidingTabs } from "../ui/tabs.tsx";
import { ContactImport } from "./contacts-import.tsx";
import { HistoryImport } from "./history-import.tsx";
import { RecentImports } from "./recent-imports.tsx";

type Tab = "contatos" | "historico";

const TABS: { value: Tab; label: string }[] = [
  { value: "contatos", label: "Contatos" },
  { value: "historico", label: "Histórico de conversas" },
];

/** Importação (só admin): contatos de uma planilha e conversas antigas do WhatsApp ou da Ana. */
export function ImportPage() {
  const [tab, setTab] = useState<Tab>("contatos");
  return (
    <div className="cfg-stack imp">
      <SlidingTabs label="O que importar" idBase="imp" items={TABS} value={tab} onChange={setTab} />
      <div role="tabpanel" id={`imp-panel-${tab}`} aria-labelledby={`imp-tab-${tab}`}>
        {tab === "contatos" ? <ContactImport /> : <HistoryImport />}
      </div>
      <RecentImports />
    </div>
  );
}
