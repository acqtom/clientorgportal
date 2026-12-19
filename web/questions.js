// The handoff form every client starts with. The server uses it too, when Claude fills a handoff in.
(function (root) {
  const list = ['What made them book the call?', 'Current situation', 'Monthly income', 'Main goal', 'Why now?', 'Biggest problem right now', 'What have they already tried?', 'What happens if nothing changes?', 'Money available to invest', 'Who else is part of the decision?', 'Objections so far', 'How did they find us?', 'Anything else the closer should know'];
  if (typeof module !== 'undefined') module.exports = list; else root.QUESTIONS = list;
})(globalThis);
