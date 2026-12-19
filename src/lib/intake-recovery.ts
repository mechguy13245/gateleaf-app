export type IntakeFile = Pick<File, "name" | "type" | "size" | "lastModified">;
export type FileRejection = { name: string; reason: string };

function fileKey(file: IntakeFile) {
  return JSON.stringify([file.name, file.type, file.size, file.lastModified]);
}

/** Keep the usable part of a selection; never lose an existing upload queue. */
export function selectTravelFiles<T extends IntakeFile>(
  current: readonly T[],
  incoming: readonly T[],
) {
  const files = [...current];
  const rejected: FileRejection[] = [];
  const keys = new Set(files.map(fileKey));
  let accepted = 0;
  for (const file of incoming) {
    let reason = "";
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      reason = /\.(?:txt|md|csv)$/i.test(file.name)
        ? "Paste this file’s travel text into Notes or document text below. Text files cannot be uploaded."
        : "Choose a PDF, JPG or PNG copy of this file.";
    } else if (!file.size) {
      reason = "This file is empty. Choose a copy that contains your document.";
    } else if (
      file.size >
      (file.type === "application/pdf" ? 4 : 3.5) * 1048576
    ) {
      reason =
        file.type === "application/pdf"
          ? "This PDF is larger than 4 MiB. Split it into smaller PDFs or paste the travel text."
          : "This image is larger than 3.5 MiB. Resize it or choose a smaller copy.";
    } else if (keys.has(fileKey(file))) {
      reason = "Already in your list. It will be reviewed once.";
    } else if (files.length >= 6) {
      reason =
        "The six-file limit is reached. Remove a queued file or review these files first.";
    }
    if (reason) rejected.push({ name: file.name, reason });
    else {
      files.push(file);
      keys.add(fileKey(file));
      accepted++;
    }
  }
  return { files, rejected, accepted };
}

/** Only clear requests for new suggestions bypass the factual document reader. */
export function isPlanningRequest(value: string) {
  const text = value.normalize("NFKC").trim();
  return (
    /^(?:(?:hi|hello)[,.!]?\s+)?(?:(?:can|could|would)\s+you\s+)?(?:please\s+)?(?:help\s+me\s+)?(?:plan|build|create|suggest|recommend|design|make)\b[\s\S]{0,120}\b(?:trip|journey|holiday|vacation|itinerary|travel|visit)\b/i.test(
      text,
    ) ||
    /^i(?:['’]d\s+like|\s+would\s+like|\s+want|\s+hope)\s+to\s+(?:travel|visit|plan|explore)\b/i.test(
      text,
    )
  );
}
