// Short everyday sentences for silent practice. Words that look alike on the
// lips appear in sentences that tell them apart. Every fifth phrase is held
// back for scoring and must never be used for tuning. Keep the order stable:
// saved recordings refer to a phrase by its position.
export const lookalikes = [
  ["pat", "bat", "mat"],
  ["park", "bark", "mark"],
  ["pie", "buy", "my"],
  ["fan", "van"],
  ["few", "view"],
  ["ferry", "very"],
  ["time", "dime", "nine"],
  ["town", "down"],
  ["sip", "zip"],
  ["shoes", "choose"],
  ["cheap", "sheep", "jeep"],
  ["coat", "goat"],
  ["white", "ride"],
];

const texts = `
Please pat the dog before we leave.
The baseball bat is in the garage.
Wipe your feet on the mat.
Can you call me after lunch?
I will meet you at the front door.
We can park behind the building.
The dogs bark whenever the bell rings.
Mark the date on your calendar.
I would like a slice of apple pie.
She wants to know where we are going.
I need to buy milk and bread.
My phone is almost out of battery.
Turn on the fan, it is warm in here.
The van is full of moving boxes.
Thank you for helping me yesterday.
Only a few people came to the meeting.
The view from the top was beautiful.
We took the ferry across the bay.
That was a very good idea.
Let me think about it for a minute.
What time does the movie start?
I found a dime under the couch.
There are nine chairs in the room.
The whole town came to the parade.
Could you send me the address again?
Please sit down and have some tea.
Take a sip of water first.
Zip up your jacket before you go out.
These shoes are too small for me.
I am running about ten minutes late.
You can choose whichever one you want.
The flight was cheap but very long.
We saw sheep and horses on the farm.
He drove the jeep through the mud.
Do you want to get coffee tomorrow?
Hang your coat by the front door.
The goat climbed over the fence.
I painted the bedroom wall white.
Give me a ride to the airport.
They said it might rain this afternoon.
How was your day at work?
I do not understand the question.
Both of them went through the north gate.
Breathe in slowly and count to three.
Please keep your voice down in here.
Who left the window open all night?
The blue boat moved through the fog.
You should wear something warmer.
I usually walk to school on Friday.
Is there anything else you need from me?
My brother plays the guitar every evening.
Put the books back on the shelf.
We have enough food for everyone.
Follow the river until you reach the bridge.
I forgot my password this morning.
The children laughed at the funny hat.
Five of us shared one large pizza.
Leave the keys on the kitchen table.
The doctor will see you now.
What would you like to have for dinner?
The music was much too loud.
Watch your step on the ice.
Our train leaves from platform seven.
She found a gold ring in the garden.
I think we should wait a little longer.
He gave a short speech at the wedding.
Push the button and hold it.
The noise from the street annoyed everyone.
I have never been to Japan.
Please do not tell anyone about this.
Those oranges look fresh and juicy.
Your package should arrive on Thursday.
We usually watch the news together.
The boy threw the ball over the roof.
It was nice to finally meet you.
Choose a number between one and twenty.
The teacher asked us to be quiet.
Wash your hands with soap and water.
I will finish the report by noon.
Can we talk about this somewhere else?
The bird flew out of the cage.
He usually takes his vision test in June.
Are you feeling any better today?
There is a spider on the ceiling.
I agree with most of what you said.
We should leave before the traffic gets bad.
The lake was calm and clear.
Try both and tell me which is better.
My favourite colour is yellow.
Would you mind closing the door?
Nobody knew the answer to the last question.
Three thin trees grew beside the path.
I love the smell of fresh coffee.
The measure of success is up to you.
I will be home around six.
Make sure the oven is turned off.
Just give me a moment to check.
The weather changed faster than we thought.
Point to the one you enjoyed most.
Sorry, I missed what you were saying.
`
  .trim()
  .split("\n");

export const phrases = texts.map((text, i) => ({
  id: "p" + String(i + 1).padStart(3, "0"),
  text,
  group: i % 5 === 4 ? "test" : "tune",
}));
