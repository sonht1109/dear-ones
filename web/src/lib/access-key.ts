import { localizeError } from "../i18n/errors.ts";
import { normalizeAccessKey } from "./crypto.ts";

// The server owner or a thief can try keys for years, so ask for more than a normal login does.
const MIN_GUESSES_LOG10 = 12;

async function loadEstimator() {
  const [{ ZxcvbnFactory }, common, en] = await Promise.all([
    import("@zxcvbn-ts/core"),
    import("@zxcvbn-ts/language-common"),
    import("@zxcvbn-ts/language-en"),
  ]);
  return new ZxcvbnFactory({
    graphs: common.adjacencyGraphs,
    dictionary: { ...common.dictionary, ...en.dictionary },
  });
}

let estimator: ReturnType<typeof loadEstimator> | undefined;

function words(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

/** Returns a message if the hint shows a part of the access key. */
export function checkHint(accessKey: string, hint: string): string | null {
  const hintWords = new Set(words(hint));
  const joinedKey = words(accessKey).join("");
  const shown =
    words(accessKey).some((w) => w.length >= 4 && hintWords.has(w)) ||
    (joinedKey !== "" && words(hint).join("").includes(joinedKey));
  return shown
    ? localizeError("hint_shows_key", "The hint contains a part of the access key. Write a different hint.")
    : null;
}

/**
 * Returns a message if the access key is easy to guess.
 * "about" has names and other facts that a person close to the owner knows.
 */
export async function checkAccessKey(accessKey: string, about: string[]): Promise<string | null> {
  estimator ??= loadEstimator();
  let check;
  try {
    check = await estimator;
  } catch {
    estimator = undefined;
    return localizeError("key_not_checked", "The app could not check this key. Try again, or use a suggested key.");
  }
  const { guessesLog10 } = check.check(normalizeAccessKey(accessKey), about.flatMap(words));
  return guessesLog10 < MIN_GUESSES_LOG10
    ? localizeError("weak_key", "This key is too easy to guess. Add more words, or use a suggested key.")
    : null;
}
