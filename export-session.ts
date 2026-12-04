import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

type Finding = {
  id?: string;
  category?: string;
  agent?: string;
  content?: string;
  evidence?: unknown[];
};

type Session = {
  findings?: Finding[];
  [key: string]: unknown;
};

async function main(): Promise<void> {
  const sessionId = process.argv[2];
  if (!sessionId || !/^[A-Za-z0-9_-]+$/.test(sessionId)) {
    throw new Error("Usage: npx tsx export-session.ts <session-id>");
  }

  const baseUrl = process.env.LAVERN_BASE_URL ?? "http://localhost:5173";
  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/api/sessions/${encodeURIComponent(sessionId)}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) {
    throw new Error(`Session request failed: ${response.status} ${response.statusText}`);
  }

  const session = (await response.json()) as Session;
  if (!Array.isArray(session.findings)) {
    throw new Error("Session response does not contain a findings array.");
  }

  const exportDir = join(process.cwd(), "run-exports");
  await mkdir(exportDir, { recursive: true });

  const substantive = session.findings.filter((finding) =>
    ["workstream-output", "direct-answer"].includes(finding.category ?? ""),
  );

  const sections = [
    "# Analytical findings",
    "",
    `Session: ${sessionId}`,
    "",
    "Generated analysis only. Check claims against the original documents.",
    "Confidence and severity labels are recorded model assessments.",
    "",
  ];

  for (const finding of substantive) {
    sections.push(
      `## ${finding.id ?? "Unknown ID"} | ${finding.category ?? ""} | ${finding.agent ?? ""}`,
      "",
      finding.content ?? "",
      "",
      "### Recorded evidence",
      "",
      ...(finding.evidence ?? []).map((item) =>
        `- ${typeof item === "string" ? item : JSON.stringify(item)}`,
      ),
      "",
      "---",
      "",
    );
  }

  const files: Array<[string, string]> = [
    [`${sessionId}-session.json`, JSON.stringify(session, null, 2) + "\n"],
    [`${sessionId}-findings.json`, JSON.stringify(session.findings, null, 2) + "\n"],
    [`${sessionId}-analysis.md`, sections.join("\n")],
  ];

  for (const [name, content] of files) {
    await writeFile(join(exportDir, name), content, { encoding: "utf8", flag: "wx" });
    console.log(`Saved ${name}`);
  }
  console.log(`Exported ${substantive.length} substantive findings.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
