import { parseCsvTable } from "@nexo/shared";
import { Link } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useContactImport, useContactImportPreview } from "../../features/imports/api.ts";
import type {
  ContactAction,
  ContactField,
  ContactMapping,
  ContactPreviewRow,
} from "../../features/imports/types.ts";
import { formatPhone } from "../../lib/format.ts";
import { CfgCard } from "../config/parts.tsx";
import { errorMessage } from "../states.tsx";
import { Button } from "../ui/button.tsx";
import { Select } from "../ui/input.tsx";
import { Field } from "../ui/label.tsx";
import { toast } from "../ui/toast.tsx";
import { FilePick, type PickedFile } from "./file-pick.tsx";
import { DoneBox, ImportNotes, RefusedRows, TotalChips } from "./parts.tsx";
import { joinPt, plural } from "./read-file.ts";
import { UndoDialog } from "./undo-dialog.tsx";

const FIELDS: { key: ContactField; label: string; guesses: string[] }[] = [
  { key: "name", label: "Nome", guesses: ["nome", "name", "nomecompleto", "cliente", "paciente"] },
  {
    key: "phone",
    label: "Telefone",
    guesses: [
      "telefone",
      "celular",
      "whatsapp",
      "whats",
      "fone",
      "tel",
      "phone",
      "numero",
      "telefonecelular",
    ],
  },
  { key: "email", label: "E-mail", guesses: ["email", "mail"] },
  { key: "tags", label: "Tags", guesses: ["tags", "tag", "etiquetas", "etiqueta", "marcadores"] },
  { key: "origin", label: "Origem", guesses: ["origem", "fonte", "canal", "origin", "source"] },
  {
    key: "notes",
    label: "Observações",
    guesses: ["observacoes", "observacao", "obs", "notas", "anotacoes", "notes"],
  },
];

type Mapping = Record<ContactField, string>;

const simplify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Liga cada campo à coluna de nome conhecido ("Celular" → telefone); o resto fica de fora. */
function guessMapping(headers: string[]): Mapping {
  const used = new Set<string>();
  const out = {} as Mapping;
  for (const f of FIELDS) {
    const hit = headers.find((h) => !used.has(h) && f.guesses.includes(simplify(h)));
    out[f.key] = hit ?? "";
    if (hit) used.add(hit);
  }
  return out;
}

const toRequest = (m: Mapping): ContactMapping => {
  const out: ContactMapping = { phone: m.phone };
  for (const f of FIELDS) if (f.key !== "phone" && m[f.key]) out[f.key] = m[f.key];
  return out;
};

const DESCRIBE: Record<Exclude<ContactAction, "recusar">, (r: ContactPreviewRow) => string> = {
  criar: () => "Contato novo",
  atualizar: (r) => `Já existe: preenche ${joinPt(r.changes ?? [])}`,
  igual: () => "Já existe e nada muda",
};

export function ContactImport() {
  const id = useId();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const preview = useContactImportPreview();
  const apply = useContactImport();
  const [undoing, setUndoing] = useState<string | null>(null);

  const table = useMemo(() => (file ? parseCsvTable(file.text) : null), [file]);
  const headers = table?.headers.filter(Boolean) ?? [];

  const reset = () => {
    preview.reset();
    apply.reset();
  };
  const onFile = (f: PickedFile) => {
    reset();
    setFile(f);
    setMapping(guessMapping(parseCsvTable(f.text).headers));
  };
  const setField = (key: ContactField, value: string) => {
    reset();
    setMapping((m) => (m ? { ...m, [key]: value } : m));
  };
  const startOver = () => {
    reset();
    setFile(null);
    setMapping(null);
  };

  const body = file && mapping?.phone ? { content: file.text, mapping: toRequest(mapping) } : null;
  const totals = preview.data?.totals;
  const toImport = totals ? totals.criar + totals.atualizar : 0;

  if (apply.data) {
    const t = apply.data.totals;
    const batchId = apply.data.batchId;
    return (
      <CfgCard labelledBy={`${id}-titulo`} title="Contatos">
        <DoneBox
          actions={
            <>
              <Button onClick={startOver}>Importar outro arquivo</Button>
              {batchId ? (
                <Button variant="ghost" className="btn--danger" onClick={() => setUndoing(batchId)}>
                  Desfazer esta importação
                </Button>
              ) : null}
              <Button asChild variant="ghost">
                <Link to="/contatos">Ver contatos</Link>
              </Button>
            </>
          }
        >
          <p>
            {plural(t.criar, "contato criado", "contatos criados")},{" "}
            {plural(t.atualizar, "atualizado", "atualizados")} e{" "}
            {plural(t.recusar, "linha recusada", "linhas recusadas")}.
          </p>
        </DoneBox>
        <UndoDialog batchId={undoing} onClose={() => setUndoing(null)} onUndone={startOver} />
      </CfgCard>
    );
  }

  return (
    <CfgCard
      labelledBy={`${id}-titulo`}
      title="Contatos"
      description="Planilha CSV com separador vírgula ou ponto e vírgula, em UTF-8 ou Windows-1252 (o padrão do Excel). Até 5 MB e 20 mil linhas."
    >
      <FilePick accept=".csv,text/csv,text/plain" file={file} onFile={onFile} />

      {table && mapping ? (
        <>
          <p className="muted imp-meta">
            {plural(table.rows.length, "linha", "linhas")} · separador{" "}
            {table.delimiter === ";" ? "ponto e vírgula" : "vírgula"}
          </p>
          <fieldset className="imp-map">
            <legend className="field-label">Qual coluna é cada campo</legend>
            {FIELDS.map((f) => {
              const fid = `${id}-${f.key}`;
              return (
                <Field
                  key={f.key}
                  label={f.label}
                  htmlFor={fid}
                  hint={
                    f.key === "phone"
                      ? mapping.phone
                        ? "É por ele que o Nexo reconhece quem já existe."
                        : "Escolha a coluna do telefone."
                      : undefined
                  }
                >
                  <Select
                    id={fid}
                    value={mapping[f.key]}
                    onChange={(e) => setField(f.key, e.target.value)}
                  >
                    <option value="">
                      {f.key === "phone" ? "Escolha a coluna" : "Não importar"}
                    </option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </Field>
              );
            })}
          </fieldset>
          <div className="imp-actions">
            <Button
              variant={totals ? "secondary" : "primary"}
              disabled={!body || preview.isPending}
              onClick={() => body && preview.mutate(body)}
            >
              Ver prévia
            </Button>
          </div>
        </>
      ) : null}

      {preview.error ? (
        <p className="field-error" role="alert">
          {errorMessage(preview.error)}
        </p>
      ) : null}

      {preview.data && totals ? (
        <section className="imp-preview" aria-labelledby={`${id}-previa`}>
          <h3 id={`${id}-previa`} className="section-title">
            Prévia
          </h3>
          <TotalChips
            label="Resumo da prévia"
            items={[
              { n: totals.criar, one: "novo", many: "novos", tone: "ok" },
              { n: totals.atualizar, one: "atualizado", many: "atualizados", tone: "info" },
              { n: totals.igual, one: "sem mudança", many: "sem mudança", tone: "mute" },
              { n: totals.recusar, one: "recusado", many: "recusados", tone: "danger" },
            ]}
          />
          <RefusedRows rows={preview.data.rows.filter((r) => r.action === "recusar")} />
          <PlannedRows rows={preview.data.rows.filter((r) => r.action !== "recusar")} />
          {preview.data.rows.length <
          totals.criar + totals.atualizar + totals.igual + totals.recusar ? (
            <p className="cfg-note muted">
              A prévia mostra as primeiras 200 linhas de cada tipo e todas as recusadas.
            </p>
          ) : null}
          {apply.error ? (
            <p className="field-error" role="alert">
              {errorMessage(apply.error)}
            </p>
          ) : null}
          <div className="imp-actions">
            {toImport ? (
              <Button
                variant="primary"
                disabled={!body || apply.isPending}
                onClick={() =>
                  body && apply.mutate(body, { onSuccess: () => toast("Contatos importados.") })
                }
              >
                {`Importar ${plural(toImport, "contato", "contatos")}`}
              </Button>
            ) : (
              <p className="muted">Nada para importar: tudo já está no Nexo ou foi recusado.</p>
            )}
          </div>
        </section>
      ) : null}

      <ImportNotes
        items={[
          "O Nexo lê o arquivo, mostra a prévia e descarta: nenhuma cópia fica guardada.",
          "Contato que já existe (mesmo telefone) só ganha o que está vazio, e as tags se somam. Nome, e-mail, origem e observações que já estão lá não mudam.",
          "Ninguém entra como tendo aceitado receber mensagens.",
        ]}
      />
    </CfgCard>
  );
}

function PlannedRows({ rows }: { rows: ContactPreviewRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="imp-rows" aria-label="Contatos do arquivo">
      {rows.map((r) => (
        <li key={r.line} className="imp-row">
          <span className="imp-row-line num">Linha {r.line}</span>
          <span className="imp-row-main">
            <span className="ellipsis">{r.name}</span>
            <span className="mono muted">{formatPhone(r.phone)}</span>
          </span>
          <span className="imp-row-what muted">
            {r.action === "recusar" ? r.reason : DESCRIBE[r.action](r)}
          </span>
        </li>
      ))}
    </ul>
  );
}
