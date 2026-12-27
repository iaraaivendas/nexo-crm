import { decodeImportFile } from "@nexo/shared";

/** O mesmo limite da API: acima disso, a tela pede para dividir o arquivo. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export class ImportFileError extends Error {}

/** Lê o arquivo no navegador (UTF-8 ou Windows-1252). Nada é enviado nesta etapa. */
export function readImportFile(file: File): Promise<string> {
  if (file.size > MAX_IMPORT_BYTES) {
    return Promise.reject(
      new ImportFileError(
        "O arquivo passa de 5 MB. Divida em partes menores e importe uma de cada vez.",
      ),
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new ImportFileError("Não foi possível ler o arquivo."));
    reader.onload = () => {
      const bytes = new Uint8Array(reader.result as ArrayBuffer);
      resolve(decodeImportFile(bytes).text);
    };
    reader.readAsArrayBuffer(file);
  });
}

/** "1 contato" / "2 contatos". */
export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

/** "e-mail, tags e origem". */
export function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`;
}
