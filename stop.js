// An error whose message is safe to show to the person using the portal.
class Stop extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Stop(status, message); };
module.exports = { Stop, need };
