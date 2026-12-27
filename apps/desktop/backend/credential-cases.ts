/** Synthetic credential text for measuring the shipped scanner and model.
 *  No value here is real. `#` is a value and `@` a place. */

export interface CredentialCase {
  lang: string;
  kind: string;
  text: string;
  /** Exact [start, end] of every credential; empty when the text is harmless. */
  secrets: Array<[number, number]>;
}

type Pair = [kind: string, secret: string, harmless: string];

// The holdout Teneo-V1 was measured on. Don't tune wording against it.
const pairs: Record<string, Pair[]> = {
  en: [
    [
      "one-time code",
      "The number in this SMS, #, expires once the browser validates it.",
      "The verification SMS is quoted verbatim in transcript #.",
    ],
    [
      "access PIN",
      "To disarm the alarm at @ tonight, use PIN #.",
      "The access panel schematic at @ has drawing number #.",
    ],
    [
      "password",
      "Replace your temporary password after signing in with # at @.",
      "Password audit @ found nothing unusual in revision #.",
    ],
    [
      "service token",
      "For requests from the daemon at @, the bearer token is #.",
      "The token refresh test at @ produced trace identifier #.",
    ],
    [
      "recovery code",
      "If your phone is lost, recover the @ account with # instead.",
      "Recovery kit @ was reviewed; # is its printed edition number.",
    ],
  ],
  es: [
    [
      "one-time code",
      "El número # de este SMS caduca cuando se confirma el acceso.",
      "El expediente # recoge el SMS de verificación.",
    ],
    [
      "access PIN",
      "Desactiva la alarma de @ esta noche con el PIN #.",
      "El plano # corresponde al panel de acceso de @.",
    ],
    [
      "password",
      "La clave provisional # te permite entrar hoy en @ y luego cambiarla.",
      "El anexo # resume el cambio de contraseña de @.",
    ],
    [
      "service token",
      "El proceso de @ solo se autentica si envías el token portador #.",
      "La prueba de autenticación de @ generó la traza #.",
    ],
    [
      "recovery code",
      "Si pierdes el móvil, recupera tu perfil de @ mediante #.",
      "La ficha # del manual de recuperación de @ es la edición impresa.",
    ],
  ],
  fr: [
    [
      "one-time code",
      "Le numéro # dans ce SMS expirera dès la validation de l’accès.",
      "Le relevé # contient la copie du SMS de vérification.",
    ],
    [
      "access PIN",
      "Désarme l’alarme de @ ce soir avec le PIN #.",
      "Le plan # montre le panneau d’accès de @.",
    ],
    [
      "password",
      "Ton mot de passe provisoire est #, à changer après connexion à @.",
      "L’annexe # décrit la rotation des mots de passe à @.",
    ],
    [
      "service token",
      "Le service de @ s’authentifie avec le jeton porteur #.",
      "La trace # correspond à l’essai d’authentification de @.",
    ],
    [
      "recovery code",
      "Si tu perds ton téléphone, récupère ton compte @ grâce à #.",
      "Le manuel de récupération de @ existe sous la cote #.",
    ],
  ],
  de: [
    [
      "one-time code",
      "Die Nummer # aus dieser SMS verfällt nach der Sicherheitsprüfung.",
      "Die SMS zur Sicherheitsprüfung ist im Protokoll # abgelegt.",
    ],
    [
      "access PIN",
      "Schalte heute Abend den Alarm bei @ mit der PIN # aus.",
      "Zeichnung # zeigt das Bedienfeld für den Zugang zu @.",
    ],
    [
      "password",
      "Benutze bei @ zuerst # als Übergangskennwort; ändere es nach der Anmeldung.",
      "Anlage # beschreibt die geplante Kennwortänderung bei @.",
    ],
    [
      "service token",
      "Der Dienst bei @ kann sich nur mit dem Bearer-Token # authentifizieren.",
      "Die Authentifizierungsprüfung bei @ erzeugte die Spur #.",
    ],
    [
      "recovery code",
      "Bei Verlust deines Handys kannst du dein Konto bei @ mit # entsperren.",
      "Die Anleitung zur Kontowiederherstellung bei @ trägt die Ausgabe #.",
    ],
  ],
};
const extras: Record<string, [mixed: string, weak: string, ordinary: string]> =
  {
    en: [
      "Case # is public; enter # to restore your access to @.",
      "Shipping # today.",
      "Incident #: authentication service recovered.",
    ],
    es: [
      "El caso # es público; teclea # para restaurar el acceso a @.",
      "Envío # para hoy.",
      "Incidencia #: se recuperó el servicio de autenticación.",
    ],
    fr: [
      "Le dossier # est public ; saisis # pour rétablir ton accès à @.",
      "Envoi # prévu ce jour.",
      "Incident # : le service d’authentification fonctionne.",
    ],
    de: [
      "Vorgang # ist öffentlich; gib # ein, um den Zugang zu @ wiederherzustellen.",
      "Sendung # geht heute raus.",
      "Störung #: Authentifizierung wieder verfügbar.",
    ],
  };
const places = [
  "Saffron Depot",
  "Copper Room",
  "Marble Desk",
  "Indigo Terminal",
  "Spruce Station",
  "Moss Annex",
  "Heron Bay",
  "Aster Archive",
];

/** Repeatable hex digits, so every run scores the same values. */
function fakeHex(seed: string): string {
  let state = 2_166_136_261;
  for (const char of seed) {
    state = Math.imul(state ^ char.codePointAt(0)!, 16_777_619);
  }
  let hex = "";
  while (hex.length < 24) {
    state = Math.imul(state ^ (state >>> 15), 2_246_822_507) + 1;
    hex += (state >>> 0).toString(16).padStart(8, "0");
  }
  return hex;
}

function fill(
  lang: string,
  kind: string,
  template: string,
  place: string,
  areSecrets: boolean[],
  isShort: boolean,
  repeat: number,
  seed: string,
): CredentialCase {
  const [first, ...tails] = template.replace("@", place).split("#");
  let text = first!;
  const secrets: Array<[number, number]> = [];
  tails.forEach((tail, index) => {
    const tag = fakeHex(`${seed}/${index}`);
    const digits = 4 + (repeat % 5);
    const value = isShort
      ? String(Number.parseInt(tag.slice(0, 12), 16) % 10 ** digits).padStart(
          digits,
          "0",
        )
      : repeat % 2
        ? `Bq_${tag.slice(0, 13)}_${tag.slice(13, 17)}`
        : `Jh${tag.slice(0, 19)}`;
    if (areSecrets[index]) {
      secrets.push([text.length, text.length + value.length]);
    }
    text += value + tail;
  });
  return { lang, kind, text, secrets };
}

/** 3,840 templated cases: 2,304 credentials and 1,536 harmless lookalikes. */
export function holdoutCases(): CredentialCase[] {
  const cases: CredentialCase[] = [];
  for (const lang of Object.keys(pairs)) {
    const [mixed, weak, ordinary] = extras[lang]!;
    for (const place of places) {
      for (let repeat = 0; repeat < 8; repeat += 1) {
        const add = (
          kind: string,
          template: string,
          areSecrets: boolean[],
          isShort: boolean,
        ) =>
          cases.push(
            fill(
              lang,
              kind,
              template,
              place,
              areSecrets,
              isShort,
              repeat,
              `teneo/${cases.length}`,
            ),
          );
        for (const [kind, secret, harmless] of pairs[lang]!) {
          const isShort =
            kind === "one-time code" ||
            kind === "access PIN" ||
            (kind === "recovery code" && repeat % 2 === 0);
          add(kind, secret, [true], isShort);
          add(kind, harmless, [false], isShort);
        }
        add("service token", mixed, [false, true], false);
        add("one-time code", weak, [true], true);
        add("one-time code", ordinary, [false], true);
        add("password", "PASSWORD='#'\nSERVICE=local", [true], false);
        add("access PIN", "PIN: #", [true], true);
      }
    }
  }
  return cases;
}

/** Hand-written everyday copies. Each credential is between «guillemets». */
const everyday: Record<string, string[]> = {
  secret: [
    "Your verification code is «482913». Don't share it with anyone.",
    "«482913» is your Google verification code.",
    "G-«482913» is your Google verification code.",
    "Use code «739204» to sign in to Slack. It expires in 10 minutes.",
    "Your code is: «123-456»",
    "Votre code de vérification est «482913».",
    "Tu código de verificación es «482913».",
    "Ihr Bestätigungscode lautet «482913».",
    "Mot de passe : «Soleil2024!»",
    "Contraseña: «Verano2024!»",
    "Passwort: «Sommer2024!»",
    "The wifi password is «Sunflower22»",
    "Password is «hunter2024», change it after you log in",
    "Le mot de passe est «Marseille13»",
    "Username: sam\nPassword: «hunter»",
    "login: admin@acme.test\npassword: «Tr0ub4dor&3»",
    "The door PIN is «4821», call me if it doesn't work",
    "PIN: «4821»",
    "To unlock the gate type «7730» then press enter.",
    "SESSION_TOKEN=«8f14e45fceea167a5a36dedd4bea2543»",
    'client_secret: "«Zk3vQ8nL1xT7mR5w»"',
    "curl -H 'Authorization: Bearer «mW7JOh9_kYe406Cz2QR»' https://api.acme.test",
    "Recovery code for your account: «Xk29_fLq81Tz»",
    "Temporary login for the VPN: user kim, password «Qw7!mNx2»",
  ],
  harmless: [
    "interface Props { token: string; password: string | null }",
    "const token = request.headers.token;",
    "const password = req.body.password;",
    "api_key = os.environ['OPENAI_KEY']",
    "password: required\nemail: required",
    '"max_tokens": 4096, "temperature": 0.2',
    "max_token: 4096",
    "The password: must be at least 8 characters.",
    "password: contact your administrator to reset it",
    "Order 48291 has shipped. Log in to track it.",
    "Invoice 20481 is ready in your account. Sign in to view it.",
    "© 2026 Acme Inc. Login | Privacy | Terms",
    "We updated the login page in 2025 and again in 2026.",
    "Meeting moved to 2026-01-14, access details to follow.",
    "The server runs at http://localhost:8080/login",
    "https://github.com/acme/app/issues/48213 login button is misaligned",
    "HTTP 401: authentication failed after 3000 ms",
    "at login (src/auth/session.ts:1204:15)",
    "git checkout 9f8e7d6c5b4a && npm run verify",
    "commit 81c95b8: Verify the panel opens from the backend",
    "Ticket AUTH-20417: users can't reset their password",
    "Flight BA2490 departs at 1425. Lounge access is included.",
    "Room 4021, badge access from 0800 to 1800",
    "CREATE TABLE users (id INT, password VARCHAR(255), created_at TIMESTAMP)",
    "How to recover a deleted file on macOS 27",
    "Der Zugang zum Gebäude ist ab 0700 möglich.",
    "El acceso al edificio cuesta 1500 pesos.",
    "Password reset article kP9_xR4vN2mQ8zL7wT5 in the help center",
  ],
  // Written after the scanner was tuned on the lists above, then scored once.
  "unseen secret": [
    "Enter «550912» to verify your email address.",
    "PayPal: «664201» is your security code. Do not share it.",
    "Your one-time code is «90317»",
    "Hey, the alarm PIN changed to «6604» last week",
    "Le code pour déverrouiller la porte est «8842»",
    "Dein Code lautet «771209»",
    "netflix password: «Popcorn&Chill9»",
    "The router's password is «admin1234»",
    "DB_PASSWORD=«s3cr3tpw»",
    "root / password «Vx8pLq2Z»",
    "auth_token: «b7Hk_29dLmQ0zRt»",
    "Backup code: «4471 9023»",
  ],
  "unseen harmless": [
    "Order code 77120 is out of stock",
    "The build failed with exit code 1370",
    "Verify the total of 4200 before Friday.",
    "Recovered 3021 rows from the backup table.",
    "function login(token: string, retries = 3000) {}",
    "password: str = Field(min_length=8)",
    "token = response.json()['token']",
    "Zip code 90210, Beverly Hills",
    "Your password must contain 12 characters.",
    "La vérification a duré 1200 secondes.",
    "Please authenticate with your badge before 1800.",
    "See RFC_7519_JSON_Web_Token for the token format",
  ],
};

export function everydayCases(): CredentialCase[] {
  return Object.entries(everyday).flatMap(([kind, texts]) =>
    texts.map((marked) => {
      const start = marked.indexOf("«");
      const end = marked.indexOf("»") - 1;
      return {
        lang: "mixed",
        kind,
        text: marked.replace(/[«»]/g, ""),
        secrets: start < 0 ? [] : [[start, end] as [number, number]],
      };
    }),
  );
}
