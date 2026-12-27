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

// "password of the wifi", "mot de passe du wifi", "Passwort für den Drucker".
const purpose = String.raw`(?:\s+(?:for|of|on|du|des|de|del|della|dello|di|da|do|van|voor|für|vom|von|pour|para|per)(?:['’]|(?=\s))(?:\s*[\p{L}\d'’._-]+){1,3}?|\s+d['’][\p{L}\d_-]+)`;
const secretLabels = String.raw`${passwordWords}|palavra-passe|clave|pass|pwd|pw|secret|(?:api|webhook|signing|client|app)[_ -]?secret|(?:private|signing|encryption|deploy|license|master|vault|unseal|api|access)[_ -]?key|token|api-schlüssel|geheimschlüssel|zugriffstoken|clé (?:api|secrète|privée)|jeton(?: d['’](?:accès|api))?|clave (?:api|secreta|privada)|chiave (?:api|segreta|privata)|chave (?:api|secreta|privada)|api-sleutel|geheime sleutel`;
const labelledValue = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${secretLabels})["']?(?<purpose>${purpose})?[ \t]*[:=][ \t]*["'\x60]?(?<value>[^\s"'\x60<>,;]{6,})`,
  "dgiu",
);
const passwordSentence = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${passwordWords}|palavra-passe|clave|chave|chiave|clé|sleutel|schlüssel)${purpose}?\s+(?:is|es|est|ist|lautet|é|è|to|auf|a|à|en|in)\s+(?:(?:now|jetzt|ahora|maintenant|agora|adesso|nu)\s+)?(?<value>[^\s"'<>]{6,})`,
  "dgiu",
);
// Case matters here: "mysql -P" is a port.
const commandPasswords = [
  /\bmysql(?:dump|admin)?\b[^\n|;]{0,200}?\s-p["']?(?<value>[^\s"']{4,})/dg,
  /\bcurl\b[^\n|;]{0,200}?\s(?:-u|--user)[ =]["']?[^\s:"']+:(?<value>[^\s"']{4,})/dg,
  /\bdocker login\b[^\n|;]{0,200}?\s-p[ =]?["']?(?<value>[^\s"']{4,})/dg,
  /\s--(?:password|token|api-key|secret)[ ]["']?(?<value>(?=[^\s"']*\d)(?=[^\s"']*[A-Za-z])[^\s"'-][^\s"']{5,})/dg,
];
// Codes in groups, "4471 9023" or "K7QM-29XT", right after what they are for.
const splitCode = String.raw`(?:\d{3}[- ]\d{3}|\d{4}[- ]\d{4}|[A-Z\d]{4,5}(?:-[A-Z\d]{4,5})+)(?![- ]?[\p{L}\d])`;
const splitCodes = new RegExp(
  String.raw`(?:[Bb]ackup|[Rr]ecovery|[Ee]mergency|[Vv]erification|[Ss]ecurity|[Ll]ogin|[Oo]ne.time|2FA|OTP|[Ss]ecours|[Rr]écupération|[Vv]érification|[Rr]espaldo|[Rr]ecuperación|[Vv]erificación|[Nn]otfall|[Ee]rsatz|[Ww]iederherstellungs|[Bb]estätigungs)[ -]?(?:[Cc]odes?|[Kk]ey|[Pp]hrase|[Ss]chlüssel)?[^\d\n]{0,40}?\n?[ \t]*(?<codes>${splitCode}(?:[\s,;]+${splitCode})*)`,
  "dgu",
);

/** Words that make the scanner ask about a value nearby. */
interface Cues {
  access: RegExp;
  /** Not for short numbers: "token 4096" is a count. */
  key: RegExp;
  shortCode: RegExp;
}
/** Without Teneo-V2 a doubtful value stays masked, so ask about few. */
const narrowCues: Cues = {
  access:
    /login|sign.in|authenticat|authoriz|verify|verification|unlock|credential|passcode|password|keypad|\bpin\b|recover|access|connexion|connecter|vérifi|authentif|autorisa|accès|déverrou|identit|sesión|verifica|acceso|autentic|autoriz|desbloqu|identidad|código|contraseña|seña|sicherheit|anmeld|zugang|prüf|authentifiz|entsperr|kennwort|passwort|bestätig|\btan\b/i,
  key: /(?:^|[^a-z\d])(?:bearer|passphrase|passwd|token|api[ _-]?key|client[ _-]?secret|(?:access|secret)[ _-]?key|x-(?:access|auth|api)(?:-[\w-]+)?)(?=$|[^a-z\d])/i,
  shortCode:
    /verify|verification|unlock|disarm|passcode|keypad|\bpins?\b|\bsms\b|recover|\bcode\s*$|vérifi|déverrou|désarm|récup|verifica|desbloqu|desactiva|recuper|código|entsperr|prüf|bestätig|\btan\b/i,
};
/** Teneo-V2 was trained to clear the order numbers and room codes these add. */
const wideCues: Cues = {
  access:
    /login|sign.in|authenticat|authoriz|verify|verification|unlock|credential|passcode|password|keypad|\bpin\b|recover|access|connexion|connecter|vérifi|authentif|autorisa|accès|déverrou|clé|identit|sesión|verifica|acceso|autentic|autoriz|desbloqu|identidad|código|contraseña|seña|sicherheit|anmeld|zugang|prüf|authentifiz|entsperr|kennwort|passwort|bestätig|\btan\b|schlüssel|clave|senha|chave|chiave|codice|accedere|accesso|wachtwoord|sleutel|inlog|bevestig|toegang/i,
  key: /(?:^|[^a-z\d])(?:bearer|passphrase|passwd|token|jeton|secret|key|api[ _-]?key|client[ _-]?secret|(?:access|secret)[ _-]?key|x-(?:access|auth|api)(?:-[\w-]+)?)(?=$|[^a-z\d])/i,
  shortCode: new RegExp(
    [
      String.raw`code|codice|código|\botp\b|\b[2m]fa\b|two.(?:step|factor)|\bpins?\b|\btan\b|\bsms\b|texted|passwor[dt]|passcode|kennwort|contraseña|senha|wachtwoord|mot de passe`,
      String.raw`verif|vérif|confirm|approve|authori[sz]|unlock|disarm|recover|keypad|combination|\b(?:sign|log)(?:s|ed|ged|ging|ing)?[ -]?in\b|\b(?:door|gate|safe|vault|alarm|padlock|locker|lockbox|bike lock|key box)\b|get in(?:to)?\b`,
      String.raw`entsperr|prüf|bestätig|einlogg|anmeld|freigeb|freizugeb|tresor|schloss|schlüssel|alarm|\btür|\btor\b`,
      String.raw`déverrou|désarm|récup|connecter|valider|coffre|cadenas|\bporte\b|portail|s'ouvre`,
      String.raw`desbloqu|desactiva|recuper|iniciar sesión|para entrar|aprobar|validar|caja fuerte|candado|puerta|verja`,
      String.raw`cofre|portão|\bporta\b|cassaforte|cancello|accedere|sblocc|\bdeur|poort|kluis|inlog|te loggen|bevestig|ontgrendel`,
    ].join("|"),
    "i",
  ),
};
/** A mixed value near a password word: "try Tulip2031 as the password". */
const nearPassword = new RegExp(
  String.raw`${passwordWords}|palavra-passe|\b(?:pass|pw|pwd)\b|wi-?fi|wlan`,
  "i",
);
// Bounded lookaheads: a long text without spaces must stay fast to scan.
const mixedWord =
  /(?<![^\s"'(:=])(?=[^\s"'<>]{0,63}\p{Ll})(?=[^\s"'<>]{0,63}\p{Lu})(?=[^\s"'<>]{0,63}\d)[^\s"'<>()/]{6,64}(?![^\s"')])/gu;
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

/** Must stay the format Teneo-V2 was trained on: other values are hidden too. */
export function redactedContext(
  text: string,
  start: number,
  end: number,
): string {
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

const hasLetterAndDigit = (value: string) =>
  /\p{L}/u.test(value) && /\d/.test(value);

/** Part of a date, time, decimal, version, address or URL. */
function isPartOfLargerNumber(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 100), start);
  return (
    /\d[-/.,:]$|(?:localhost|\.[a-z]{2,}):$|https?:\/\/\S*$/i.test(before) ||
    /^[-/.,:]\d/.test(text.slice(end, end + 2))
  );
}

const measure =
  /^\s?(?:ms|milli\w+|sec\w*|sek\w*|segundos?|second[ios]|min(?:ute|uto|uti)?[nsi]?|hours?|heures?|horas?|stunden?|days?|bytes?|[kmg]b|px|mm|cm|k[gm]|euros?|dollars?|tokens?|rows?|%|€|\$)(?![\p{L}\d])/iu;
const publicCode =
  /(?:\b(?:error|exit|status|return|reason|http|stop|zip|post(?:al)?|area|country|dial|airport|promo|discount|coupon|voucher|product|item|course|colou?r) code|\bzip|fehlercode|postleitzahl|gutscheincode|code (?:d['’]erreur|erreur|postal|promo)|código (?:de error|postal|promocional)|codice postale|foutcode|postcode)(?: (?:is|was|ist|est|es|è))?:?\s$/i;
const yearBefore =
  /\b(?:in|since|from|until|by|early|late|seit|jahr|ab|en|depuis|desde|dal|sinds|©|copyright)\s$/i;

/** A duration, amount, public code or year is never a login code. */
function isEverydayNumber(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 40), start);
  return (
    measure.test(text.slice(end, end + 16)) ||
    publicCode.test(before) ||
    (/^(?:19|20)\d\d$/.test(text.slice(start, end)) && yearBefore.test(before))
  );
}

/** A generated key or password copied on its own. There is no text around it to
 * judge, so only its shape counts: mixed characters that spell no words. */
function isGeneratedValue(value: string): boolean {
  // A key looks just like a commit id or checksum here: mask them all.
  if (/^[\da-f]{32,1000}$/i.test(value)) return true;
  if (
    !/^[\w+/=~!@#$%^&*-]{12,256}$/.test(value) ||
    !/[a-z]/.test(value) ||
    !/[A-Z]/.test(value) ||
    !/\d/.test(value) ||
    /^sha\d+-/.test(value) ||
    isPath(value)
  )
    return false;
  const withoutWords = value.replace(
    /[A-Z][a-z]{2,}|[a-z]{3,}|\d{4,}|[_-]/g,
    "",
  );
  return withoutWords.length / value.length >= 0.5;
}

/** Identify exact values first. Only ambiguous values go to the model, with
 * the value itself replaced. The reply cannot echo text or invent offsets. */
export function credentialCandidates(
  text: string,
  hasTeneoV2 = false,
): CredentialCandidate[] {
  const cues = hasTeneoV2 ? wideCues : narrowCues;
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
  // Less certain labels and sentences count only with a value that looks like
  // a password, and the model decides when other words sit in between.
  for (const pattern of [labelledValue, passwordSentence]) {
    for (const match of sample.matchAll(pattern)) {
      const range = match.indices?.groups?.value;
      if (!range) continue;
      const value = sample.slice(...range).replace(/[.,;:)\]}]+$/, "");
      if (
        value.length < 6 ||
        !hasLetterAndDigit(value) ||
        /^[<[$%{]|\(|:\/\//.test(value) ||
        codeReference.test(value)
      )
        continue;
      const isDirect =
        pattern === labelledValue && match.groups?.purpose === undefined;
      add(range[0], range[0] + value.length, !isDirect);
    }
  }
  for (const pattern of commandPasswords) {
    for (const match of sample.matchAll(pattern)) {
      const range = match.indices?.groups?.value;
      if (range && !/^[$%<]/.test(match.groups!.value!)) add(...range);
    }
  }
  if (text.length <= shortCodeTextLimit) {
    for (const match of sample.matchAll(splitCodes)) {
      const start = match.indices?.groups?.codes?.[0];
      if (start === undefined) continue;
      for (const code of match.groups!.codes!.matchAll(
        new RegExp(splitCode, "gu"),
      )) {
        if (/\d/.test(code[0]))
          add(start + code.index, start + code.index + code[0].length, true);
      }
    }
  }

  // In prose or an unfamiliar format a nearby credential cue isn't enough
  // to treat an identifier as a secret. Let the model look at the context.
  for (const match of sample.matchAll(identifier)) {
    const value = match[0];
    const start = match.index;
    const end = start + value.length;
    // "$DEPLOY_TOKEN_2" names a variable.
    if (/\$\{?$/.test(sample.slice(Math.max(0, start - 2), start))) continue;
    const isShortCode = /^\d{4,8}$/.test(value);
    if (isShortCode) {
      if (
        text.length > shortCodeTextLimit ||
        isPartOfLargerNumber(sample, start, end) ||
        isEverydayNumber(sample, start, end)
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
      ? cues.shortCode.test(before) || cues.shortCode.test(after)
      : cues.access.test(nearby) || cues.key.test(nearby);
    if (hasCue) {
      add(start, end, true);
    }
  }
  for (const match of hasTeneoV2 ? sample.matchAll(mixedWord) : []) {
    const value = match[0].replace(/[.,;:!?]+$/, "");
    const start = match.index;
    const end = start + value.length;
    const line = `${sample
      .slice(Math.max(0, start - 60), start)
      .split("\n")
      .at(-1)} ${sample.slice(end, end + 60).split("\n", 1)[0]}`;
    if (value.length >= 6 && nearPassword.test(line)) add(start, end, true);
  }
  const copied = text.length <= 1_000 ? text.trim() : "";
  if (!spans.length && isGeneratedValue(copied)) {
    const start = text.indexOf(copied);
    add(start, start + copied.length);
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
