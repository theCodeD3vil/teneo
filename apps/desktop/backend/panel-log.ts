// How long each opening of the panel took, in the app's logs folder. Timings
// only, nothing from the history, and it never leaves the Mac.
import { appPaths } from "./paths";

const maxLines = 500;

export interface PanelOpening {
  trigger: string;
  /** from the click to the panel being shown */
  shownMs: number;
  /** from the click to the page being ready, null if it never said so */
  pageMs: number | null;
}

let previousOpening: number | null = null;

export function panelOpeningLine(
  { trigger, shownMs, pageMs }: PanelOpening,
  now: Date,
  previous: number | null,
): string {
  const idle =
    previous === null
      ? "first"
      : `${Math.round((now.getTime() - previous) / 1000)}s`;
  const page = pageMs === null ? "no answer" : `${pageMs}ms`;
  return `${now.toISOString()} ${trigger} shown=${shownMs}ms page=${page} since-last=${idle}`;
}

export async function logPanelOpening(
  app: TinyApp,
  opening: PanelOpening,
): Promise<void> {
  const now = new Date();
  const line = panelOpeningLine(opening, now, previousOpening);
  previousOpening = now.getTime();

  const { logs } = await appPaths(app);
  await tjs.makeDir(logs, { recursive: true });
  const path = `${logs}/panel-openings.log`;
  const earlier = await tjs.readFile(path).then(
    (bytes) => new TextDecoder().decode(bytes).split("\n").filter(Boolean),
    () => [], // no log yet
  );
  const lines = [...earlier, line].slice(-maxLines);
  await tjs.writeFile(path, new TextEncoder().encode(`${lines.join("\n")}\n`));
}
