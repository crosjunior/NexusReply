/**
 * Helpers para inputs `<input type="datetime-local">` sem deslocamento de fuso horário.
 *
 * O valor exibido em `datetime-local` é sempre no horário local do navegador (`YYYY-MM-DDTHH:mm`),
 * enquanto o banco armazena ISO-8601 com fuso/UTC (`timestamptz`). Usar `.toISOString().slice(0, 16)`
 * diretamente fazia o campo exibir horário UTC (+3h no Brasil) diferente do horário escolhido.
 */

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Converte ISO/Date (ou string local) para `YYYY-MM-DDTHH:mm` no fuso local do usuário. */
export function toLocalDateTimeInput(v: string | null | undefined): string {
  if (!v) return "";
  const trimmed = String(v).trim();
  if (!trimmed) return "";

  // Já está em formato local sem indicador de fuso (Z ou +/-HH:MM)
  const localMatch = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(trimmed);
  if (localMatch && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    return localMatch[1];
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Converte o valor local `YYYY-MM-DDTHH:mm` de `<input type="datetime-local">` para ISO UTC. */
export function fromLocalDateTimeInput(v: string | null | undefined): string | null {
  if (!v) return null;
  const trimmed = String(v).trim();
  if (!trimmed) return null;

  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(trimmed);
  if (m && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const d = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6] || "0"),
      0,
    );
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
