// Sends invite and password links through Resend. Returns '' when sent, or the reason it wasn't.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
module.exports = async function sendEmail(user, link) {
  const { RESEND_API_KEY, MAIL_FROM, RESEND_URL = 'https://api.resend.com/emails' } = process.env;
  if (!RESEND_API_KEY || !MAIL_FROM) return 'Email isn’t set up yet.';
  const joined = !!user.password, action = joined ? 'Choose a new password' : 'Create your password';
  const intro = joined ? 'Use this link to choose a new password for the paidcoaching.com portal.' : 'You’ve been invited to the paidcoaching.com portal. Create your password to get in.';
  const note = 'The link works once and expires in 7 days. If you weren’t expecting this, you can ignore it.';
  try {
    const r = await fetch(RESEND_URL, {
      method: 'POST', signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: MAIL_FROM, to: [user.email], subject: joined ? 'Choose a new password' : 'You’re invited to the paidcoaching.com portal',
        text: `Hi ${user.name},\n\n${intro}\n\n${link}\n\n${note}`,
        html: `<div style="font:15px/1.6 Inter,Arial,sans-serif;color:#17181c;max-width:460px;margin:0 auto;padding:24px"><p>Hi ${esc(user.name)},</p><p>${intro}</p><p style="margin:26px 0"><a href="${esc(link)}" style="background:#4b6ae6;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">${action}</a></p><p style="color:#6d717c;font-size:13px">${note}</p></div>`,
      }),
    });
    if (r.ok) return '';
    console.error('Resend refused an email:', r.status, (await r.text()).slice(0, 300));
    return 'The email service refused it.';
  } catch (e) { console.error('Email failed:', e.message); return 'The email service couldn’t be reached.'; }
};
