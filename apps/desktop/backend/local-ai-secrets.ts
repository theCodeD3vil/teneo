import {
  possibleCredentialLabel,
  type SecretSpan,
} from "@teneo/shared/types/clipboard";

export type CredentialCandidate = SecretSpan & {
  /** Set when the model decides: the surrounding text, without the value. */
  context?: string;
};
export type CredentialAnswer = "possible_secret" | "no_signal" | null;

const scanLimit = 64 * 1024;
/** Login codes arrive in short messages. In logs and tables a 4-8 digit
 *  number is nearly always something else. */
const shortCodeTextLimit = 2_000;
const maxModelChecks = 32;
const contextLength = 115;

const passwordWords =
  "password|passwd|passphrase|passcode|contraseña|senha|mot de passe|mdp|passwort|kennwort|wachtwoord";
const explicit = new RegExp(
  String.raw`(?:^|[\s"'?&#,{])(?<key>(?:[\w.-]*[_-])?(?:${passwordWords}|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|secret[_ -]?key|auth[_ -]?token|credential|token))["']?[ \t]*[:=][ \t]*(?:"(?<double>(?:\\.|[^"\r\n])+)"|'(?<single>(?:\\.|[^'\r\n])+)'|(?<bare>[^"'\s,;&}]+))`,
  "dgim",
);
const bearer =
  /\bauthorization["']?[ \t]*[:=][ \t]*["']?(?:bearer|basic)[ \t]+(?<credential>[a-z\d+/_=.-]+)/dgi;
const statedCode =
  /(?:^|[.\n;]\s*)(?:(?:your|the|su|tu|votre|ton|ihr|dein)\s+)?(?:keypad pin|pin|passcode|(?:one.?time )?(?:login|security|access) code|one.?time (?:code|password)|(?:2fa|mfa) code|verification (?:number|code)|código de (?:verificación|acceso)|code de (?:vérification|connexion)|(?:anmelde|bestätigungs|prüf|sicherheits)code)[ \t]*(?:\b(?:is|es|est|ist|lautet)\b[ \t]*:?|[:=])[ \t]*(?<value>\d{3}[- ]\d{3}|\d{4,8})(?!\w)/dgi;
const yourCode =
  /\b(?:your|su|tu|votre|ton|ihr|dein)\s+(?:code|código)[ \t]*(?:\b(?:is|es|est|ist|lautet)\b[ \t]*:?|[:=])[ \t]*(?<value>\d{3}[- ]\d{3}|\d{4,8})(?!\w)/dgi;
const codeThenLabel =
  /(?<![\d.])(?<value>\d{3}[- ]\d{3}|\d{4,8})\s+(?:is your|est votre|es tu|es su|ist ihr)\s[^\n.]{0,40}(?:code|código|pin)/dgi;
const passwordInProse = new RegExp(
  String.raw`(?:${passwordWords})\s+(?<verb>(?:is|es|est|ist|lautet|é)\s+)?(?<value>[^\s"'<>]{6,})`,
  "dgi",
);

// The multilingual cues Teneo-V1 was trained and benchmarked with.
const accessCue =
  /login|sign.in|authenticat|authoriz|verify|verification|unlock|credential|passcode|password|keypad|\bpin\b|recover|access|connexion|connecter|vérifi|authentif|autorisa|accès|déverrou|identit|sesión|verifica|acceso|autentic|autoriz|desbloqu|identidad|código|contraseña|seña|sicherheit|anmeld|zugang|prüf|authentifiz|entsperr|kennwort|passwort|bestätig|\btan\b/i;
// "login" and "access" also appear around invoices, times and room numbers.
const shortCodeCue =
  /verify|verification|unlock|disarm|passcode|keypad|\bpins?\b|\bsms\b|recover|\bcode\s*$|vérifi|déverrou|désarm|récup|verifica|desbloqu|desactiva|recuper|código|entsperr|prüf|bestätig|\btan\b/i;
// Words that say nothing about a short number, such as "token 4096".
const keyCue =
  /(?:^|[^a-z\d])(?:bearer|passphrase|passwd|token|api[ _-]?key|client[ _-]?secret|(?:access|secret)[ _-]?key|x-(?:access|auth|api)(?:-[\w-]+)?)(?=$|[^a-z\d])/i;
const identifier =
  /[A-Za-z0-9][A-Za-z0-9_+/=-]{11,}|(?<![\w-])\d{4,8}(?![\w-])/g;

const tokenCount =
  /(?:^|[_.-])(?:max|min|num|total|count|prompt|completion|input|output|cached)[\w.-]*[_-]token$/i;
const notAValue =
  /^(?:string|str|number|int|bool|boolean|bytes|any|unknown|text|varchar|required|optional|missing|invalid|incorrect|wrong|must|should|cannot|can't)[|\])?.!]*$/i;
const instruction =
  /^(?:ask|contact|see|use|enter|type|choose|please|reset|forgot|forgotten|not|the|same|at|for|with|your|only|never)$/;
const codeReference =
  /^(?:process|os|env|req|request|res|response|config|this|self|props|ctx|context|options|opts|params|args|settings|session|state|import|secrets|vars)(?:\?)?[.[]/;

function isPlaceholder(value: string): boolean {
  return (
    /^(?:<[^>]+>|\[[^\]]+\]|\$\{[^}]+\}|\$[\w]+|%[\w]+%|\*{3,}|x{4,})$/i.test(
      value,
    ) ||
    /^(?:null|undefined|none|false|true|password|secret|token|changeme|redacted|placeholder|example|dummy|your(?:[_ -].+)|(?:insert|replace)(?:[_ -].+))$/i.test(
      value,
    )
  );
}

/** Must stay the format Teneo-V1 was trained on: other values are hidden too. */
function redactedContext(text: string, start: number, end: number): string {
  const redact = (part: string) =>
    part.replace(/\b[\w-]*\d[\w-]*\b/g, "[OTHER]");
  const before = text.slice(Math.max(0, start - contextLength), start);
  const after = text.slice(end, end + contextLength);
  return `${redact(before)}[VALUE]${redact(after)}`;
}

/** A path such as "acme/app/issues/48213", with no part long enough to be a key. */
function isPath(value: string): boolean {
  return value.includes("/") && value.split("/").every((p) => p.length < 12);
}

/** Part of a date, time, decimal, version, address or URL. */
function isPartOfLargerNumber(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 100), start);
  return (
    /\d[-/.,:]$|(?:localhost|\.[a-z]{2,}):$|https?:\/\/\S*$/i.test(before) ||
    /^[-/.,:]\d/.test(text.slice(end, end + 2))
  );
}

/** Identify exact values first. Only ambiguous values go to the model, with
 * the value itself replaced. The reply cannot echo text or invent offsets. */
export function credentialCandidates(text: string): CredentialCandidate[] {
  const sample = text.slice(0, scanLimit);
  const spans: CredentialCandidate[] = [];
  let modelChecks = 0;
  const add = (start: number, end: number, ambiguous = false) => {
    const value = sample.slice(start, end);
    if (value.length < 3 || isPlaceholder(value)) return;
    if (spans.some((span) => span.start < end && start < span.end)) return;
    // Past the limit a value stays masked without being checked.
    const context =
      ambiguous && modelChecks++ < maxModelChecks
        ? redactedContext(sample, start, end)
        : undefined;
    spans.push({ start, end, label: possibleCredentialLabel, context });
  };

  for (const match of sample.matchAll(bearer)) {
    const range = match.indices?.groups?.credential;
    if (range) add(...range);
  }
  for (const match of sample.matchAll(explicit)) {
    const groups = match.indices?.groups;
    const range = groups?.double ?? groups?.single ?? groups?.bare;
    if (!range || tokenCount.test(match.groups?.key ?? "")) continue;
    if (!groups?.bare) {
      add(...range);
      continue;
    }
    // Typed as "password: a&b" rather than in a query string or object.
    if (/:[ \t]+$/.test(sample.slice(Math.max(0, range[0] - 4), range[0]))) {
      const rest = /^[^\s"']+/.exec(sample.slice(range[0], range[0] + 256));
      range[1] = range[0] + rest![0].replace(/[,;}\])]+$/, "").length;
    }
    const value = sample.slice(...range);
    // An unquoted shell/env reference and an unquoted <placeholder with spaces>.
    if (/^[<[$%]/.test(value)) continue;
    // Common expressions assign a variable or function call, not its value.
    if (/^[A-Za-z_$][\w$.]*\([^)]*\)$/.test(value)) continue;
    // The model never sees a value, so types and references are ruled out here.
    if (notAValue.test(value) || codeReference.test(value)) continue;
    // "password: contact your admin" is a sentence, "password: hunter" isn't.
    const startsSentence =
      /^\p{Ll}+$/u.test(value) &&
      /^[ \t]+\p{Ll}/u.test(sample.slice(range[1], range[1] + 8));
    if (startsSentence && instruction.test(value)) continue;
    add(...range, startsSentence);
  }
  for (const pattern of [statedCode, yourCode, codeThenLabel]) {
    for (const match of sample.matchAll(pattern)) {
      const range = match.indices?.groups?.value;
      if (range) add(...range);
    }
  }
  for (const match of sample.matchAll(passwordInProse)) {
    const range = match.indices?.groups?.value;
    if (!range) continue;
    const value = sample.slice(...range).replace(/[.,;:)]+$/, "");
    if (!/\p{L}/u.test(value) || !/\d/.test(value)) continue;
    // Without "is", only a mixed value reads as one: not "password SHA256".
    if (
      !match.groups?.verb &&
      !(/\p{Ll}/u.test(value) && /\p{Lu}/u.test(value))
    )
      continue;
    add(range[0], range[0] + value.length, true);
  }

  // In prose or an unfamiliar format a nearby credential cue isn't enough
  // to treat an identifier as a secret. Let the model look at the context.
  for (const match of sample.matchAll(identifier)) {
    const value = match[0];
    const start = match.index;
    const end = start + value.length;
    const isShortCode = /^\d{4,8}$/.test(value);
    if (isShortCode) {
      if (
        text.length > shortCodeTextLimit ||
        isPartOfLargerNumber(sample, start, end)
      )
        continue;
    } else if (!/\d/.test(value) || !/[A-Z_+/=]/.test(value) || isPath(value)) {
      continue;
    }
    let before = sample.slice(Math.max(0, start - contextLength), start);
    let after = sample.slice(end, end + contextLength);
    // "WVG-87900-ZQ4" is usually a reference: only its own line counts.
    if (!isShortCode && !/[a-z]/.test(value)) {
      before = before.slice(before.lastIndexOf("\n") + 1);
      after = after.split("\n", 1)[0]!;
    }
    const nearby = `${before} ${after}`;
    const hasCue = isShortCode
      ? shortCodeCue.test(before) || shortCodeCue.test(after)
      : accessCue.test(nearby) || keyCue.test(nearby);
    if (hasCue) {
      add(start, end, true);
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** The candidates to send to the model, in the order of its answers. */
export function ambiguousCandidates(
  candidates: CredentialCandidate[],
): Array<CredentialCandidate & { context: string }> {
  return candidates.filter(
    (candidate): candidate is CredentialCandidate & { context: string } =>
      candidate.context !== undefined,
  );
}

/** Drop only what the model cleared: a value without an answer stays masked. */
export function applyCredentialAnswers(
  candidates: CredentialCandidate[],
  answers: CredentialAnswer[],
): SecretSpan[] {
  const cleared = new Set(
    ambiguousCandidates(candidates).filter(
      (_, index) => answers[index] === "no_signal",
    ),
  );
  return candidates
    .filter(
      (candidate) =>
        !cleared.has(candidate as CredentialCandidate & { context: string }),
    )
    .map(({ start, end, label }) => ({ start, end, label }));
}

/** Spans the model is about to check again, so an old answer is not kept. */
export function withoutRechecked(
  spans: SecretSpan[],
  candidates: CredentialCandidate[],
): SecretSpan[] {
  const rechecked = ambiguousCandidates(candidates);
  return spans.filter(
    (span) =>
      !rechecked.some(
        (candidate) =>
          candidate.start === span.start && candidate.end === span.end,
      ),
  );
}

/** Preserve earlier protection when a copy is bumped, or rules are refreshed.
 * Keep spans sorted and disjoint for the preview masker. */
export function mergeCredentialSpans(
  current: SecretSpan[],
  retained: SecretSpan[],
): SecretSpan[] {
  const result: SecretSpan[] = [];
  for (const span of [...current, ...retained].sort(
    (a, b) => a.start - b.start || b.end - a.end,
  )) {
    const last = result.at(-1);
    if (last && span.start < last.end) {
      if (span.end > last.end) {
        last.end = span.end;
        if (span.label === possibleCredentialLabel) last.label = span.label;
      }
    } else {
      result.push({ ...span });
    }
  }
  return result;
}
