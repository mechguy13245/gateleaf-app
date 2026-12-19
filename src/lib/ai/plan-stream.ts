// Reads a streamed tool-input JSON document as it arrives and returns each
// completed element of its "days" array, plus the title once it is complete.
// Only finished elements are parsed, so a preview never shows a half-written
// day. Malformed elements are skipped; the final validated plan replaces the
// preview regardless.

export type StreamedParts = { title?: string; days: unknown[]; daysDone?: boolean };

export function createPlanScanner() {
  let text = "";
  let searchFrom = 0;
  let arrayAt = -1;
  let position = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let elementStart = -1;
  let finished = false;
  let title: string | undefined;

  function findTitle() {
    if (title !== undefined) return undefined;
    const match = text.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (!match) return undefined;
    try {
      title = JSON.parse(`"${match[1]}"`) as string;
      return title;
    } catch {
      return undefined;
    }
  }

  return {
    push(chunk: string): StreamedParts {
      text += chunk;
      const parts: StreamedParts = { days: [] };
      const found = findTitle();
      if (found) parts.title = found;
      if (arrayAt < 0) {
        // Quotes inside a JSON string are escaped, so this only matches a key.
        const key = /"days"\s*:\s*\[/g;
        key.lastIndex = Math.max(0, searchFrom - 12);
        const match = key.exec(text);
        searchFrom = text.length;
        if (!match) return parts;
        arrayAt = match.index + match[0].length;
        position = arrayAt;
      }
      while (!finished && position < text.length) {
        const char = text[position];
        if (inString) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') inString = false;
        } else if (char === '"') inString = true;
        else if (char === "{" || char === "[") {
          if (depth === 0) elementStart = position;
          depth++;
        } else if (char === "}" || char === "]") {
          if (depth === 0) {
            finished = true;
            parts.daysDone = true;
          }
          else {
            depth--;
            if (depth === 0 && elementStart >= 0) {
              try {
                parts.days.push(
                  JSON.parse(text.slice(elementStart, position + 1)),
                );
              } catch {
                // Skip a malformed element; validation happens at the end.
              }
              elementStart = -1;
            }
          }
        }
        position++;
      }
      return parts;
    },
    text: () => text,
  };
}
