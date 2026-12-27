# Tenny

Tenny is the small on-device model [Teneo](https://github.com/theCodeD3vil/teneo)
uses to decide whether a copied value is a secret, such as a password, a login
code or an API key. It runs offline on a Mac.

## How it works

Teneo's own rules first look for values that could be secret. Tenny only decides
the doubtful ones. It never sees the value, just the text around it:

```text
Side door code: [VALUE]          -> possible secret
Order code [VALUE] has shipped   -> no sign of a secret
```

- Up to 115 characters on each side of the value, at most 128 tokens in all.
- Other words containing digits are replaced with `[OTHER]`.
- One score comes out. At or above the version's cutoff, the value counts as a
  possible secret.

## Versions

| Version | Release        | Cutoff                |
| ------- | -------------- | --------------------- |
| 2.0.0   | `tenny-v2.0.0` | `-3.3241499496459963` |

The model before Tenny, Teneo-V1, is in the `q12-v1` release.

Teneo checks the exact size and SHA-256 of both files before using them. Check
your own copy with `shasum -a 256 -c SHA256SUMS`.

## Results

Version 2.0.0 together with Teneo's rules, on made-up text:

| Test                                | Secrets caught | Harmless texts masked |
| ----------------------------------- | -------------- | --------------------- |
| Everyday text, not used in training | 65 of 70       | 7 of 102              |
| Generated benchmark, 4 languages    | 1,920 of 2,304 | 456 of 1,536          |

Teneo's makers wrote both tests, so expect lower scores on real text.

## Limits

- It makes mistakes in both directions. Don't use it as your only protection.
- It was trained mostly on English, German, French and Spanish, with a little
  Portuguese, Italian and Dutch. Other languages are untested.
- It often masks links to help articles about passwords.
- Without surrounding text it has nothing to judge.

## Training data

Tenny was fine-tuned on synthetic text only. No clipboard contents or user data
were used. The model it is based on was trained by its author on MultiNLI and
XNLI. XNLI is published under CC BY-NC 4.0, which allows non-commercial use only.

## License

[Apache 2.0](LICENSE). [NOTICE](NOTICE) credits the works Tenny is based on.
