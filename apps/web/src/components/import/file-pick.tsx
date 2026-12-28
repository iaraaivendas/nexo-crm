import { FileUp } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { ImportFileError, readImportFile } from "./read-file.ts";

export interface PickedFile {
  name: string;
  text: string;
}

/**
 * Botão que lê o arquivo no próprio navegador. O conteúdo só sai daqui quando a pessoa
 * pede a prévia ou confirma; o Nexo não guarda cópia.
 */
export function FilePick({
  accept,
  file,
  onFile,
  label = "Escolher arquivo",
}: {
  accept: string;
  file: PickedFile | null;
  onFile: (file: PickedFile) => void;
  label?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setError(null);
    setReading(true);
    try {
      onFile({ name: picked.name, text: await readImportFile(picked) });
    } catch (e) {
      setError(e instanceof ImportFileError ? e.message : "Não foi possível ler o arquivo.");
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="imp-file">
      <input
        ref={input}
        id={`${id}-arquivo`}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button disabled={reading} onClick={() => input.current?.click()}>
        <FileUp aria-hidden="true" />
        {file ? "Trocar arquivo" : label}
      </Button>
      {file ? <span className="imp-file-name ellipsis">{file.name}</span> : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
