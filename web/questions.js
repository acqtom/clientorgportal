// The handoff form every client starts with, and the lead buckets a setter can pick. The server uses them too, when Claude fills a handoff in.
(function (root) {
  const list = ['Pain', 'Goals', 'Why now', 'Red flags', 'Additional notes'];
  const buckets = ['#1 The Burned Skeptic', '#2 The Family Provider', '#3 The Hungry Starter', '#4 The ROI Analyst'];
  if (typeof module !== 'undefined') { module.exports = list; module.exports.BUCKETS = buckets; } else { root.QUESTIONS = list; root.BUCKETS = buckets; }
})(globalThis);
