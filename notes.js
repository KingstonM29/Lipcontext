// Keep note commands separate from the words being scored by the language model.
const groceries = new Set(
  "lettuce tomatoes tomato onion onions garlic milk eggs bread butter cheese rice beans carrots potatoes spinach mushrooms celery cucumbers cucumber apples bananas pears oranges blueberries strawberries chicken beef salmon pork shrimp pasta yogurt flour sugar salt pepper coffee tea water juice cereal oats broccoli avocado avocados peppers lemons limes grapes bacon corn oil soap toothpaste shampoo".split(
    " ",
  ),
);
const compounds = [
  "extra virgin olive oil",
  "peanut butter",
  "olive oil",
  "green beans",
  "spring onions",
  "green onions",
  "ice cream",
  "paper towels",
  "toilet paper",
  "baking soda",
  "baking powder",
  "almond milk",
  "oat milk",
  "orange juice",
  "ground beef",
  "brown rice",
  "bell peppers",
  "cherry tomatoes",
  "cream cheese",
  "soy sauce",
  "dish soap",
  "washing up liquid",
  "chicken breast",
  "chicken breasts",
  "garlic powder",
  "black pepper",
  "sweet potatoes",
  "iceberg lettuce",
  "romaine lettuce",
];
const modifier =
  /^(?:red|white|yellow|green|blue|black|brown|fresh|frozen|whole|organic|large|small|ripe|chopped|sliced|dried|unsalted|low|fat|free|a|an|one|two|three|four|five|six|seven|eight|nine|ten|dozen|bags?|cans?|cartons?|bottles?|packs?|pounds?|kilos?|boxes|box|of|\d+)$/;
const task =
  /^(?:call|email|text|send|buy|pick|book|wash|clean|walk|finish|pay|schedule|read|write|check|order|return|take|drop|make|do|visit|bring|cancel)$/;
function items(body) {
  const words = body.trim().split(/\s+/).filter(Boolean);
  const list = [];
  for (let i = 0; i < words.length; ) {
    if (words[i] === "and" || words[i] === "then") {
      i++;
      continue;
    }
    if (task.test(words[i])) {
      const from = i++;
      while (
        i < words.length &&
        !task.test(words[i]) &&
        words[i] !== "and" &&
        words[i] !== "then"
      )
        i++;
      list.push(words.slice(from, i).join(" "));
      continue;
    }
    const from = i;
    while (i < words.length) {
      const compound = compounds.find(
        (c) => words.slice(i, i + c.split(" ").length).join(" ") === c,
      );
      if (compound) {
        i += compound.split(" ").length;
        break;
      }
      const word = words[i++];
      if (!modifier.test(word) || words[i] === "and") break;
    }
    list.push(words.slice(from, i).join(" "));
  }
  return list;
}
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function note(text, active = false) {
  let body = text.trim();
  const end = /\b(?:end (?:the )?list|stop (?:the )?list|back to sentences)$/;
  const ends = end.test(body);
  if (ends) body = body.replace(end, "").trim();
  const cue = body.match(
    /^(?:(?:please )?add (?:these|this|the following) to (?:what i need|my (?:shopping |grocery |to do )?list)|(?:start |make |create )?(?:a |my |the )?(?:shopping list|grocery list|to do list|bullet list|new list)|what i need(?: is)?|i need to buy|add to (?:my |the )?list)\b/,
  );
  if (cue) body = body.slice(cue[0].length).trim();
  const intro = body.match(/^i need (.+)$/);
  const parts = items(intro ? intro[1] : body);
  const recognizable = parts.filter(
    (p) => groceries.has(p.split(" ").at(-1)) || compounds.includes(p),
  ).length;
  const automatic =
    parts.length >= 3 &&
    recognizable >= 2 &&
    recognizable >= parts.length - 1 &&
    !/\b(?:is|are|i|you|they|we|he|she|it|like|want|have|with|put|on|in|for)\b/.test(
      intro ? intro[1] : body,
    );
  if (!cue && !active && !automatic && !ends) return null;
  const header = cue?.[0].includes("to do")
    ? "To do"
    : cue || intro
      ? "What I need"
      : "";
  const rows = parts.map((p) => "• " + capitalize(p));
  if (header) rows.unshift(header);
  return { text: rows.join("\n"), continues: !ends && !!(active || cue) };
}

export function formatWords(text, tags = [], final = true) {
  const words = text.split(" ");
  let start = true;
  return words.map((word, i) => {
    const tag = tags[i] || "OO";
    const upper =
      start ||
      (tag[1] === "U" &&
        !/^(?:do|did|can|are|the|is|it|have|a|and|to|in|on|you)$/.test(word)) ||
      /^i('|$)/.test(word);
    let mark = ".,!?".includes(tag[0]) ? tag[0] : "";
    if (
      i < words.length - 1 &&
      /[.?!]/.test(mark) &&
      tags[i + 1]?.[1] !== "U" &&
      !/^(?:who|what|when|where|why|how|i)$/.test(words[i + 1])
    )
      mark = "";
    if (i === words.length - 1) {
      if (!final) mark = "";
      else if (!/[.?!]/.test(mark))
        mark =
          /^(?:who|what|when|where|why|how|can you|could you|would you|do you|did you|are you|is it)\b/.test(
            text,
          )
            ? "?"
            : ".";
    }
    start = /[.?!]/.test(mark);
    return (upper ? capitalize(word) : word) + mark;
  });
}
