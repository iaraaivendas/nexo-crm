import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ApiCall, json, renderInRouter, stubApi } from "../../test/render.tsx";
import { Toaster } from "../ui/toast.tsx";
import { ImportPage } from "./import-page.tsx";

afterEach(() => vi.unstubAllGlobals());

const CONN = "0b7e2f0a-1111-4111-8111-000000000001";
const CONTACT = "0b7e2f0a-2222-4222-8222-000000000002";

const connection = {
  id: CONN,
  instanceName: "nexo-dev",
  provider: "uazapi",
  phone: "+5551990000000",
  profileName: "Recepção",
  status: "connected",
  lastEventAt: null,
  readOnly: false,
};

const contact = {
  id: CONTACT,
  name: "Maria Teste",
  phone: "+5551990000001",
  email: null,
  origin: null,
  tags: [],
  avatarUrl: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  lastMessageAt: null,
  deal: null,
};

const contactTotals = { criar: 1, atualizar: 1, igual: 0, recusar: 1 };
const historyTotals = { novas: 2, repetidas: 0, sistema: 0, recusadas: 0 };

const BATCH = "0b7e2f0a-3333-4333-8333-000000000003";
const undoSummary = {
  remove: { mensagens: 0, conversas: 0, contatos: 1, revertidos: 1 },
  keep: { conversas: 0, contatos: 1, revertidos: 0 },
};
const batch = (extra: Record<string, unknown> = {}) => ({
  id: BATCH,
  kind: "historico",
  format: "whatsapp",
  createdAt: "2026-12-27T17:05:00.000Z",
  createdByName: "Admin Teste",
  totals: historyTotals,
  status: "ativa",
  undoneAt: null,
  undoneByName: null,
  undoUntil: "2027-01-03T17:05:00.000Z",
  canUndo: true,
  result: null,
  ...extra,
});

function stub({
  connections = [connection],
  batches = [],
  undoPreview = () => json(undoSummary),
}: {
  connections?: unknown[];
  batches?: unknown[];
  undoPreview?: () => Response;
} = {}) {
  return stubApi(({ method, path }) => {
    if (path === "/api/org/connections") return json(connections);
    if (method === "GET" && path === "/api/org/imports") return json({ items: batches });
    if (method === "POST" && path === `/api/org/imports/${BATCH}/undo/preview`)
      return undoPreview();
    if (method === "POST" && path === `/api/org/imports/${BATCH}/undo`) return json(undoSummary);
    if (path === "/api/org/contacts") return json({ items: [contact], total: 1 });
    if (method === "POST" && path === "/api/org/imports/contacts/preview")
      return json({
        totals: contactTotals,
        rows: [
          { line: 2, action: "criar", name: "Maria Teste", phone: "+5551990000001" },
          {
            line: 3,
            action: "atualizar",
            name: "João Teste",
            phone: "+5551990000002",
            changes: ["e-mail", "tags"],
          },
          { line: 4, action: "recusar", reason: "Sem telefone" },
        ],
      });
    if (method === "POST" && path === "/api/org/imports/contacts")
      return json({ totals: contactTotals, batchId: BATCH });
    if (method === "POST" && path === "/api/org/imports/history/preview")
      return json({
        totals: historyTotals,
        conversations: { novas: 1, existentes: 0 },
        contactsToCreate: 0,
        refused: [],
      });
    if (method === "POST" && path === "/api/org/imports/history")
      return json({ totals: historyTotals, batchId: BATCH });
    return json({}, 404);
  });
}

const render = async () => {
  renderInRouter(
    <>
      <ImportPage />
      <Toaster />
    </>,
  );
  // o roteador monta a tela depois do primeiro quadro
  await screen.findByRole("tab", { name: "Contatos" });
};

const fileInput = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("sem campo de arquivo");
  return input;
};

const posts = (calls: ApiCall[]) => calls.filter((c) => c.method === "POST");

describe("importação de contatos", { timeout: 20_000 }, () => {
  const CSV =
    "Nome;Celular;E-mail;Etiquetas\n" +
    "Maria Teste;(51) 99000-0001;maria@exemplo.com;vip\n" +
    "João Teste;(51) 99000-0002;;\n" +
    "Sem Número;;;\n";

  it("adivinha as colunas, mostra a prévia com o motivo da recusa e importa", async () => {
    const calls = stub();
    await render();
    await userEvent.upload(fileInput(), new File([CSV], "contatos.csv", { type: "text/csv" }));

    expect(await screen.findByText(/contatos\.csv/)).toBeInTheDocument();
    expect(screen.getByText(/3 linhas/)).toBeInTheDocument();
    expect(screen.getByLabelText("Telefone")).toHaveValue("Celular");
    expect(screen.getByLabelText("Nome")).toHaveValue("Nome");
    expect(screen.getByLabelText("E-mail")).toHaveValue("E-mail");
    expect(screen.getByLabelText("Tags")).toHaveValue("Etiquetas");
    expect(screen.getByLabelText("Origem")).toHaveValue("");

    await userEvent.click(screen.getByRole("button", { name: "Ver prévia" }));
    expect(await screen.findByText("Sem telefone")).toBeInTheDocument();
    expect(screen.getByText("Linha 4")).toBeInTheDocument();
    expect(screen.getByText("1 novo")).toBeInTheDocument();
    expect(screen.getByText("1 atualizado")).toBeInTheDocument();
    expect(screen.getByText("1 recusado")).toBeInTheDocument();
    expect(screen.getByText(/preenche e-mail e tags/)).toBeInTheDocument();
    expect(posts(calls)).toEqual([
      {
        method: "POST",
        path: "/api/org/imports/contacts/preview",
        body: {
          content: CSV,
          mapping: { name: "Nome", phone: "Celular", email: "E-mail", tags: "Etiquetas" },
        },
      },
    ]);

    await userEvent.click(screen.getByRole("button", { name: "Importar 2 contatos" }));
    expect(await screen.findByText("Importação concluída")).toBeInTheDocument();
    expect(posts(calls).at(-1)?.path).toBe("/api/org/imports/contacts");
  });

  it("lê planilha salva pelo Excel em Windows-1252", async () => {
    const calls = stub();
    await render();
    // "Nome;Telefone\nJosé;51990000001\n" com o é em Windows-1252 (0xE9)
    const bytes = new Uint8Array([
      ...new TextEncoder().encode("Nome;Telefone\nJos"),
      0xe9,
      ...new TextEncoder().encode(";51990000001\n"),
    ]);
    await userEvent.upload(fileInput(), new File([bytes], "excel.csv", { type: "text/csv" }));
    await userEvent.click(await screen.findByRole("button", { name: "Ver prévia" }));
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toMatchObject({ content: "Nome;Telefone\nJosé;51990000001\n" });
  });

  it("pede a coluna do telefone antes da prévia", async () => {
    const calls = stub();
    await render();
    await userEvent.upload(
      fileInput(),
      new File(["Coluna A;Coluna B\nMaria;51990000001\n"], "x.csv", { type: "text/csv" }),
    );
    const previewButton = await screen.findByRole("button", { name: "Ver prévia" });
    expect(previewButton).toBeDisabled();
    expect(screen.getByText("Escolha a coluna do telefone.")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Telefone"), "Coluna B");
    expect(previewButton).toBeEnabled();
    expect(posts(calls)).toEqual([]);
  });

  it("recusa arquivo acima de 5 MB sem enviar nada", async () => {
    const calls = stub();
    await render();
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "grande.csv", {
      type: "text/csv",
    });
    await userEvent.upload(fileInput(), big);
    expect(await screen.findByRole("alert")).toHaveTextContent("passa de 5 MB");
    expect(posts(calls)).toEqual([]);
  });
});

describe("importação de histórico", { timeout: 20_000 }, () => {
  const TXT =
    "12/03/2026 09:15 - Recepção Teste: Olá, tudo bem?\n" +
    "12/03/2026 09:16 - Maria Teste: Tudo sim\n";

  const openHistory = async () => {
    await render();
    await userEvent.click(screen.getByRole("tab", { name: "Histórico de conversas" }));
  };

  it("importa a conversa exportada do WhatsApp com a clínica e o contato escolhidos", async () => {
    const calls = stub();
    await openHistory();
    expect(await screen.findByLabelText("Número da clínica")).toHaveValue(CONN);
    await userEvent.upload(fileInput(), new File([TXT], "Conversa.txt", { type: "text/plain" }));

    await userEvent.click(await screen.findByRole("radio", { name: "Recepção Teste" }));
    await userEvent.click(await screen.findByRole("button", { name: /Maria Teste/ }));
    await userEvent.click(screen.getByRole("button", { name: "Ver prévia" }));

    expect(await screen.findByText("2 mensagens novas")).toBeInTheDocument();
    expect(posts(calls)).toEqual([
      {
        method: "POST",
        path: "/api/org/imports/history/preview",
        body: {
          format: "whatsapp",
          content: TXT,
          contactId: CONTACT,
          connectionId: CONN,
          clinicAuthor: "Recepção Teste",
        },
      },
    ]);

    await userEvent.click(screen.getByRole("button", { name: "Importar 2 mensagens" }));
    expect(await screen.findByText("Importação concluída")).toBeInTheDocument();
    expect(screen.getByText(/entram como lidas/)).toBeInTheDocument();
    expect(posts(calls).at(-1)?.path).toBe("/api/org/imports/history");
  });

  it("avisa que grupos não entram e não deixa pedir a prévia", async () => {
    stub();
    await openHistory();
    const group = `${TXT}12/03/2026 09:17 - Pedro Teste: Eu também\n`;
    await userEvent.upload(fileInput(), new File([group], "Grupo.txt", { type: "text/plain" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("mais de duas pessoas");
    expect(screen.getByRole("button", { name: "Ver prévia" })).toBeDisabled();
  });

  it("importa a planilha com os autores que são o contato", async () => {
    const calls = stub();
    await openHistory();
    await userEvent.click(screen.getByRole("radio", { name: /Planilha CSV/ }));
    const csv =
      "telefone,data,autor,texto\n" +
      "+5551990000001,2026-03-12 09:15,lead,Oi\n" +
      "+5551990000001,2026-03-12 09:16,Ana,Olá! Como posso ajudar?\n";
    await userEvent.upload(fileInput(), new File([csv], "mensagens.csv", { type: "text/csv" }));

    expect(await screen.findByRole("checkbox", { name: "lead" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Ana" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Ver prévia" }));

    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toEqual({
      format: "csv",
      content: csv,
      connectionId: CONN,
      contactAuthors: ["lead"],
    });
  });

  it("diz quais colunas faltam na planilha", async () => {
    stub();
    await openHistory();
    await userEvent.click(screen.getByRole("radio", { name: /Planilha CSV/ }));
    await userEvent.upload(
      fileInput(),
      new File(["telefone,data,autor\n+5551990000001,2026-03-12 09:15,lead\n"], "x.csv"),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Faltam as colunas: texto");
    expect(screen.getByRole("button", { name: "Ver prévia" })).toBeDisabled();
  });

  it("sem número conectado, manda para Conexões", async () => {
    stub({ connections: [] });
    await openHistory();
    expect(await screen.findByText("Conecte um número primeiro")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir conexões" })).toHaveAttribute(
      "href",
      "/whatsapp/conexoes",
    );
  });
});

describe("desfazer importação", { timeout: 20_000 }, () => {
  const CSV = "Nome;Telefone\nMaria Teste;51990000001\n";

  it("a conclusão oferece desfazer, mostra antes o que sai e o que fica, e desfaz", async () => {
    const calls = stub();
    await render();
    await userEvent.upload(fileInput(), new File([CSV], "contatos.csv", { type: "text/csv" }));
    await userEvent.click(await screen.findByRole("button", { name: "Ver prévia" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importar 2 contatos" }));
    await userEvent.click(await screen.findByRole("button", { name: "Desfazer esta importação" }));

    const dialog = await screen.findByRole("dialog", { name: "Desfazer esta importação?" });
    const sai = await within(dialog).findByRole("list", { name: "Sai do Nexo" });
    expect(sai).toHaveTextContent("1 contato criado");
    expect(sai).toHaveTextContent("1 contato volta a ficar como era antes");
    expect(within(dialog).getByRole("list", { name: "Fica como está" })).toHaveTextContent(
      "1 contato que alguém editou ou que já tem conversa, card ou agendamento",
    );
    expect(posts(calls).at(-1)?.path).toBe(`/api/org/imports/${BATCH}/undo/preview`);

    await userEvent.click(within(dialog).getByRole("button", { name: "Desfazer importação" }));
    expect(await screen.findByText("Importação desfeita.")).toBeInTheDocument();
    expect(posts(calls).at(-1)?.path).toBe(`/api/org/imports/${BATCH}/undo`);
    expect(await screen.findByRole("button", { name: "Escolher arquivo" })).toBeInTheDocument();
  });

  it("lista as últimas importações, com o prazo, e só oferece desfazer enquanto dá", async () => {
    stub({
      batches: [
        batch(),
        batch({
          id: "0b7e2f0a-4444-4444-8444-000000000004",
          kind: "contatos",
          format: "csv",
          totals: contactTotals,
          status: "desfeita",
          undoneAt: "2026-12-27T18:00:00.000Z",
          undoneByName: "Admin Teste",
          canUndo: false,
        }),
      ],
    });
    await render();
    const list = await screen.findByRole("list", { name: "Últimas importações" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Histórico do WhatsApp (.txt)");
    expect(rows[0]).toHaveTextContent("Admin Teste");
    expect(rows[0]).toHaveTextContent("2 mensagens");
    expect(rows[0]).toHaveTextContent(/Dá para desfazer até 3 jan/);
    expect(rows[1]).toHaveTextContent("Contatos (planilha)");
    expect(rows[1]).toHaveTextContent(/Desfeita em .* por Admin Teste/);
    expect(within(list).getAllByRole("button", { name: /Desfazer importação/ })).toHaveLength(1);
  });

  it("sem importação ainda, explica que dá para desfazer por 7 dias", async () => {
    stub();
    await render();
    expect(await screen.findByText("Nenhuma importação ainda")).toBeInTheDocument();
  });

  it("depois do prazo, a confirmação explica e não deixa desfazer", async () => {
    stub({ batches: [batch()], undoPreview: () => json({ error: "import_expired" }, 409) });
    await render();
    await userEvent.click(await screen.findByRole("button", { name: /Desfazer importação: / }));
    const dialog = await screen.findByRole("dialog", { name: "Desfazer esta importação?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Passou o prazo de 7 dias para desfazer esta importação.",
    );
    expect(within(dialog).getByRole("button", { name: "Desfazer importação" })).toBeDisabled();
  });
});
