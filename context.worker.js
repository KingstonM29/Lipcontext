import { correct } from "./context.js";
import { predict, prepare } from "./language.js";
import { punctuate } from "./punctuation.js";
let punctuationAvailable = true;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      await prepare();
      self.postMessage({ ready: true });
      return;
    }
    const text = await correct(data, (sentence, words) =>
      predict(sentence, words, true),
    );
    let tags = [];
    if (punctuationAvailable) {
      try {
        tags = await punctuate(text);
      } catch (e) {
        punctuationAvailable = false;
        console.warn("Using basic punctuation", e);
      }
    }
    self.postMessage({ text, tags, punctuationAvailable });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};
