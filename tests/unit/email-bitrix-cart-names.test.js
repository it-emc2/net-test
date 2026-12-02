/**
 * @jest-environment jsdom
 *
 * Owner 2026-12-01: every cart file filed in Bitrix at send time carries the send's date and
 * time (Europe/Berlin) — Hassmann_Warenkorb_<Nr>_<YYYY-MM-DD>_<HHMM>.csv, likewise Badolux and
 * winwall (csv + json) — one time per send, and that name wins over the server's download name.
 * DOCX, Kalkulation and the online-order note keep the server's name. Used by the e-mail send
 * and, via window.__collectBitrixDocs, by the postal send.
 */
import { jest } from '@jest/globals';
import { initEmailManager } from '../../src/public/EmailManager.js';

const SERVER_NAMES = {
  '/docx-template': 'ANG2026-1201-101500.docx',
  '/material-overview/hassmann-cart': 'Hassmann_Warenkorb_ANG2026-1201-101500.csv',
  '/kalkulation/pdf-v2': 'Kalkulation_ANG2026-1201-101500.pdf',
  '/material-overview/badolux-cart?format=csv': 'Badolux_Warenkorb_ANG2026-1201-101500.csv',
  '/material-overview/badolux-cart?format=json': 'Badolux_Warenkorb_ANG2026-1201-101500.json',
  '/material-overview/winwall-cart?format=csv': 'winwall_Warenkorb_ANG2026-1201-101500.csv',
  '/material-overview/winwall-cart?format=json': 'winwall_Warenkorb_ANG2026-1201-101500.json',
  '/material-overview/online-orders': 'Bestellhinweise_Online-Handel_ANG2026-1201-101500.txt',
};

beforeAll(() => {
  document.body.innerHTML = `
    <button id="sendOfferMail"></button><input id="offerNumber" value="ANG2026-1201-101500">
    <input id="mailTo"><input id="mailCc"><input id="mailSubject"><textarea id="mailBody"></textarea>
    <iframe id="mailHtmlPreview"></iframe><input id="mailAuftragId"><input id="auftragId">
    <input type="checkbox" id="mailAntragGestellt"><input type="file" id="mailAttachments">
    <input type="file" id="mailEditedDocx"><div id="mailAttachmentList"></div><div id="mailStatus"></div>`;
  initEmailManager({ hooks: {} });
  global.fetch = jest.fn(async (endpoint) => ({
    ok: true, status: 200,
    headers: { get: (h) => (h.toLowerCase() === 'content-disposition' ? `attachment; filename="${SERVER_NAMES[endpoint]}"` : null) },
    blob: async () => new Blob(['x']),
  }));
});

const names = async (payload, now) =>
  (await window.__collectBitrixDocs(payload, 'ANG2026-1201-101500', null, { now })).map((d) => d.filename);

test('cart files carry the send time (Berlin, winter); the other documents keep the server name', async () => {
  // 09:05 UTC = 10:05 in Berlin (CET)
  expect(await names({ activeOffer: 'bu' }, new Date('2026-12-01T09:05:00Z'))).toEqual([
    'ANG2026-1201-101500.docx',
    'Hassmann_Warenkorb_ANG2026-1201-101500_2026-12-01_1005.csv',
    'Kalkulation_ANG2026-1201-101500.pdf',
    'Badolux_Warenkorb_ANG2026-1201-101500.csv',
    'Badolux_Warenkorb_ANG2026-1201-101500.json',
    'winwall_Warenkorb_ANG2026-1201-101500.csv',
    'winwall_Warenkorb_ANG2026-1201-101500.json',
    'Bestellhinweise_Online-Handel_ANG2026-1201-101500.txt',
  ]);
});

test('summer time and the date across midnight follow Berlin', async () => {
  // 22:30 UTC on 30 June = 00:30 on 1 July in Berlin (CEST)
  const n = await names({ activeOffer: 'bu' }, new Date('2026-06-30T22:30:00Z'));
  expect(n[1]).toBe('Hassmann_Warenkorb_ANG2026-1201-101500_2026-07-01_0030.csv');
});

test('service-only offer: no Hassmann cart; the Badolux / winwall carts keep their names', async () => {
  const n = await names({ activeOffer: 'wd' }, new Date('2026-12-01T09:05:00Z'));
  expect(n.some((x) => x.startsWith('Hassmann_'))).toBe(false);
  expect(n.filter((x) => /_Warenkorb_/.test(x)).some((x) => /_2026-12-01_1005\./.test(x))).toBe(false);
});
