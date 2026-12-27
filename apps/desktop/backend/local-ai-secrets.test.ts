import { expect, test } from "bun:test";

import { findSecrets } from "@teneo/shared/detection/secrets";
import { possibleCredentialLabel } from "@teneo/shared/types/clipboard";
import { maskSecrets } from "@teneo/ui/utils/secrets";

import { everydayCases, holdoutCases } from "./credential-cases";
import {
  ambiguousCandidates,
  applyCredentialAnswers,
  credentialCandidates,
  mergeCredentialSpans,
  withoutRechecked,
} from "./local-ai-secrets";

test("selects exact values in unfamiliar credential fields", () => {
  const text = [
    "🔒 Password: FrostyKite93!",
    "DATABASE_PASSWORD='a pass with spaces'",
    '{"access_token":"unprefixedZs394nxV4Mx61"}',
    "Authorization: Bearer mW7JOh9_kYe406Cz2QR",
  ].join("\r\n");
  expect(findSecrets(text)).toEqual([]);
  expect(
    credentialCandidates(text).map(({ start, end, context }) => [
      text.slice(start, end),
      context,
    ]),
  ).toEqual([
    ["FrostyKite93!", undefined],
    ["a pass with spaces", undefined],
    ["unprefixedZs394nxV4Mx61", undefined],
    ["mW7JOh9_kYe406Cz2QR", undefined],
  ]);
});

test("only sends redacted context for a candidate in prose", () => {
  const value = "mW7JOh9_kYe406Cz2QR";
  const text = `Send ${value} in the X-Access header.`;
  const [candidate] = credentialCandidates(text);
  expect(candidate?.context).toBe("Send [VALUE] in the X-Access header.");
  expect(text.slice(candidate?.start, candidate?.end)).toBe(value);
});

test("does not flag documented placeholders or ordinary identifiers", () => {
  expect(
    credentialCandidates(
      [
        'PASSWORD="<your password here>"',
        "PASSWORD=$PASSWORD_FROM_VAULT",
        "PASSWORD=your_password_here",
        'password="<put the value here>"',
        "const password = getPassword()",
        "Order reference: WVG-87900-ZQ4-P9M",
      ].join("\n"),
    ),
  ).toEqual([]);
});

test("keeps rule hits and hides the whole value when a contextual span includes the prefix", () => {
  const token = "ghp_" + "a".repeat(36);
  const text = `TOKEN=${token}`;
  const known = findSecrets(text);
  expect(known[0]?.label).toBe("GitHub token");
  const merged = mergeCredentialSpans(known, credentialCandidates(text));
  expect(merged).toHaveLength(1);
  expect(merged[0]?.label).toBe(possibleCredentialLabel);
  expect(
    maskSecrets(text, merged)
      .map((part) => part.text)
      .join(""),
  ).toBe("TOKEN=********");
  expect(mergeCredentialSpans(known, [])).toEqual(known);
});

const found = (text: string) =>
  credentialCandidates(text).map(({ start, end }) => text.slice(start, end));

test("ignores types, references and token counts in code", () => {
  for (const text of [
    "interface Props { token: string; password: string | null }",
    "const token = request.headers.token",
    "api_key = os.environ['KEY']",
    "password: required",
    "max_token: 4096",
    "The password: must be 8 characters",
    "password: contact your administrator to reset it",
  ])
    expect(found(text), text).toEqual([]);
});

test("only looks for short codes near a code cue, and not inside dates or addresses", () => {
  for (const text of [
    "Flight BA2490 departs at 1425. Lounge access is included.",
    "Verify it by 2026-01-14",
    "Unlock it at http://localhost:8080/start",
    `Verification log\n${"row 4821 ok\n".repeat(400)}`,
  ])
    expect(found(text), text).toEqual([]);
  expect(found("Your verification code is 482913.")).toEqual(["482913"]);
});

test("keeps every character of a password typed after a label", () => {
  expect(found("password: Tr0ub4dor&3")).toEqual(["Tr0ub4dor&3"]);
  expect(found("{ password: hunter22 }, x")).toEqual(["hunter22"]);
  expect(found("https://a.test/?token=abc123xyz&page=2")).toEqual([
    "abc123xyz",
  ]);
});

test("applies one answer to each uncertain value and hides it from the others", () => {
  const text =
    "Docs page kP9_xR4vN2mQ8zL7wT5 covers login. Send mW7JOh9_kYe406Cz2QR as the bearer.";
  const candidates = credentialCandidates(text);
  const contexts = ambiguousCandidates(candidates).map((c) => c.context);
  expect(contexts).toHaveLength(2);
  for (const context of contexts) {
    expect(context).toContain("[OTHER]");
    expect(context).not.toMatch(/kP9_|mW7J/);
  }
  const kept = applyCredentialAnswers(candidates, [
    "no_signal",
    "possible_secret",
  ]);
  expect(kept.map(({ start, end }) => text.slice(start, end))).toEqual([
    "mW7JOh9_kYe406Cz2QR",
  ]);
  // No answer means no unmasking.
  expect(applyCredentialAnswers(candidates, [null, null])).toHaveLength(2);
  expect(withoutRechecked(kept, candidates)).toEqual([]);
});

test("limits model checks and keeps the rest masked", () => {
  const text = Array.from(
    { length: 50 },
    (_, i) => `bearer mW7JOh9_kYe406Cz${100 + i}`,
  ).join("\n");
  const candidates = credentialCandidates(text);
  expect(candidates).toHaveLength(50);
  expect(ambiguousCandidates(candidates)).toHaveLength(32);
});

// The model can only clear what the scanner finds, so these are upper limits
// on detection. Raise them when the scanner improves; never lower them.
test("finds the credentials Teneo-V1 was benchmarked on", () => {
  const scores = new Map<string, { secrets: number; caught: number }>();
  for (const item of [...holdoutCases(), ...everydayCases()]) {
    const score = scores.get(item.kind) ?? { secrets: 0, caught: 0 };
    scores.set(item.kind, score);
    const spans = [
      ...findSecrets(item.text),
      ...credentialCandidates(item.text),
    ];
    for (const [start, end] of item.secrets) {
      score.secrets += 1;
      if (spans.some((span) => span.start <= start && span.end >= end)) {
        score.caught += 1;
      }
    }
  }
  const minimums: Record<string, [caught: number, secrets: number]> = {
    "one-time code": [256, 512],
    "access PIN": [512, 512],
    password: [448, 512],
    "service token": [512, 512],
    "recovery code": [192, 256],
    secret: [24, 24],
    "unseen secret": [11, 12],
  };
  for (const [kind, [caught, secrets]] of Object.entries(minimums)) {
    expect(scores.get(kind)?.secrets, kind).toBe(secrets);
    expect(scores.get(kind)?.caught, kind).toBeGreaterThanOrEqual(caught);
  }
});
