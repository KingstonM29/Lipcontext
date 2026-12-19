import { listProblem, readList } from "./phrasebook.js";
import { loadPhrases, savePhrases } from "./settings.js";

const common = `
Can you call me later?
I’m in a meeting right now.
I’ll be there in ten minutes.
I’m running a little late.
Where do you want to eat?
What time are you coming home?
Can you pick me up?
I’ll text you when I’m done.
That sounds good to me.
Let me get back to you.
Thank you for your help.
I don’t know what you mean.
Can you send me the address?
I’m on my way now.
Do you need anything from the store?
I’ll talk to you tomorrow.
Please give me a minute.
I can’t talk right now.
How was your day today?
Have a good night.
`;
const $ = (id) => document.getElementById(id);
const say = (text) => ($("message").textContent = text);
const count = (n) => (n === 1 ? "1 phrase" : n + " phrases");

$("save").onclick = async () => {
  const list = readList($("list").value);
  const trouble = listProblem(list);
  if (trouble) return say(trouble);
  try {
    await savePhrases(list);
    $("list").value = list.join("\n");
    say("Saved " + count(list.length) + ".");
  } catch (e) {
    say("Not saved. " + (e.message || e));
  }
};
$("common").onclick = () => {
  $("list").value = readList($("list").value + "\n" + common).join("\n");
  say("Remove any you would not use, then save.");
};
$("list").oninput = () => say("Not saved yet.");

const list = await loadPhrases();
$("list").value = list.join("\n");
for (const id of ["list", "save", "common"]) $(id).disabled = false;
say(list.length ? count(list.length) + " saved." : "No phrases yet.");
