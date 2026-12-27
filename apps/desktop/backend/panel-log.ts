// How long each opening of the panel took, in the app's logs folder. Timings
// only, nothing from the history, and it never leaves the Mac.
import { appPaths } from "./paths";

const maxLines = 500;

/** Whether the page had drawn the latest list when the panel was opened, drew
 *  it while the panel waited, or was too late for it */
export type ListState = "ready" | "waited" | "late";

export interface PanelOpening {
  trigger: string;
  /** from the click to the panel being shown */
  shownMs: number;
  /** from the click to the page's first frame, null if it never said so */
  drawnMs: number | null;
  list: ListState;
}

let previousOpening: number | null = null;

export function panelOpeningLine(
  { trigger, shownMs, drawnMs, list }: PanelOpening,
  now: Date,
  previous: number | null,
): string {
  const idle =
    previous === null
      ? "first"
      : `${Math.round((now.getTime() - previous) / 1000)}s`;
  const drawn = drawnMs === null ? "no answer" : `${drawnMs}ms`;
  return `${now.toISOString()} ${trigger} shown=${shownMs}ms drawn=${drawn} list=${list} since-last=${idle}`;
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
