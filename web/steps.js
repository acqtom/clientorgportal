// The checklist every client starts with on Today: who does it, the step, and when. The server reads it too, for the
// pre-call checks in a handoff post. Steps that were renamed keep the ticks they had under the old name.
(function (root) {
  const STEPS = [['setter', 'Groupchat', 'On the call'], ['setter', 'Confirmation page', 'On the call'], ['closer', 'Closer vid', 'On the call'], ['setter', 'Resource #1', '3 h after'], ['setter', 'Resource #2', '7 PM day before'], ['closer', 'Morning asset', '9 AM call day'], ['closer', 'Prep text', '2 h before'], ['closer', 'Prep text + video', '20 min before'], ['call', 'Handoff', ''], ['call', 'Confirmed', '']];
  const RENAMED = { 'setter:Groupchat': 'setter:Groupchat made', 'closer:Prep text': 'closer:2hr before prep text', 'closer:Prep text + video': 'closer:20 min prep text + video' };
  // A checklist edited before steps had an order is kept as it was: setter, closer, then call.
  const stepsOf = (own) => own?.steps || (own?.checks ? ['setter', 'closer', 'call'].flatMap((w) => own.checks[w].map((l) => [w, l, ''])) : STEPS);
  const ticked = (c, k) => !!(c.checks?.[k] ?? c.checks?.[RENAMED[k]]);
  const api = { STEPS, RENAMED, stepsOf, ticked };
  if (typeof module !== 'undefined') module.exports = api; else root.Steps = api;
})(globalThis);
