import type { EmailMessage } from '../services/interfaces/IEmailService.js';
import type { ReportLinks } from '../../../shared/types/api.js';
import { escapeHtml } from '../services/renderer.js';

const wrap = (title: string, body: string) =>
  `<!doctype html><html><body style="font-family:Inter,Segoe UI,Arial,sans-serif;color:#14202E;background:#F5F6F8;padding:24px">
<div style="max-width:560px;margin:auto;background:#fff;border:1px solid #D9DEE5;border-radius:6px">
<div style="background:#1B365D;color:#fff;padding:14px 20px;font-weight:600">parcelscrub</div>
<div style="padding:20px"><h2 style="margin-top:0">${escapeHtml(title)}</h2>${body}</div>
<div style="padding:12px 20px;color:#5E6B7A;font-size:12px">Public records from NYC Open Data; not legal advice.</div></div></body></html>`;

export function reportReadyEmail(to: string, orderNo: string, subject: string, links: ReportLinks): EmailMessage {
  const list = (['pdf', 'csv', 'json'] as const)
    .map((f) => `<li><a href="${escapeHtml(links[f])}">${f.toUpperCase()}</a></li>`)
    .join('');
  return {
    to,
    subject: `Your parcelscrub dossier is ready — ${subject}`,
    html: wrap(`Dossier ready: ${subject}`, `<p>Order ${escapeHtml(orderNo)}</p><ul>${list}</ul><p>Links expire ${escapeHtml(links.expiresAt.slice(0, 10))}.</p>`),
    text: `Your dossier for ${subject} (order ${orderNo}) is ready.\nPDF: ${links.pdf}\nCSV: ${links.csv}\nJSON: ${links.json}\nLinks expire ${links.expiresAt.slice(0, 10)}.`,
  };
}

export function watchConfirmEmail(to: string, address: string, confirmUrl: string, unsubscribeUrl: string): EmailMessage {
  return {
    to,
    subject: `Confirm alerts for ${address}`,
    html: wrap('Confirm your free alert preview', `<p>Click to start receiving change alerts for <b>${escapeHtml(address)}</b>.</p><p><a href="${escapeHtml(confirmUrl)}">Confirm alerts</a></p><p style="font-size:12px"><a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe</a></p>`),
    text: `Confirm alerts for ${address}: ${confirmUrl}\nUnsubscribe: ${unsubscribeUrl}`,
  };
}

export function portalEmail(to: string, portalUrl: string): EmailMessage {
  return {
    to,
    subject: 'Manage your parcelscrub subscription',
    html: wrap('Manage your subscription', `<p><a href="${escapeHtml(portalUrl)}">Open the billing portal</a>. This link is single-use and expires shortly.</p>`),
    text: `Manage your subscription: ${portalUrl}`,
  };
}

export function apiKeyEmail(to: string, tierName: string, apiKey: string, quota: number): EmailMessage {
  return {
    to,
    subject: `Your parcelscrub API key (${tierName})`,
    html: wrap('Your developer API key', `<p>Tier: <b>${escapeHtml(tierName)}</b> · ${quota.toLocaleString('en-US')} requests/month</p><p><code>${escapeHtml(apiKey)}</code></p><p>Store it securely — it is shown only once. Send it as the <code>X-API-Key</code> header.</p>`),
    text: `Tier: ${tierName} (${quota} requests/month)\nAPI key: ${apiKey}\nSend it as the X-API-Key header. It is shown only once.`,
  };
}
