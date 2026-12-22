// The handoff form every client starts with. The server uses it too, when Claude fills a handoff in.
(function (root) {
  const list = ['Pain', 'Goals', 'Why now', 'Red flags', 'Additional notes'];
  if (typeof module !== 'undefined') module.exports = list; else root.QUESTIONS = list;
})(globalThis);
