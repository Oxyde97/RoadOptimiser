// harness-v511 — scanner universel : normalisation, GS1, classification, wasmReadAll
// (node pur, données synthétiques — aucun PII)
import assert from 'node:assert';

globalThis.ImageData = class ImageData {
  constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
};
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ({ getImageData: (x, y, w, h) => new ImageData(w, h) }) }),
  head: { appendChild() {} }, body: { appendChild() {} }, getElementById: () => null,
};
let lastOpts = null;
globalThis.window = {
  ZXingWASM: {
    setZXingModuleOverrides() {},
    async readBarcodesFromImageData(im, opts) {
      lastOpts = opts;
      return [
        { text: ']C10101234567890128\u241d42064000', format: 'DataMatrix' },
        { text: 'PLAIN-CODE-9', format: 'Code128' },
      ];
    },
  },
};

const { normalizeScanText, classifyScanCode, looksLikeGs1, wasmReadAll } = await import('/home/oxyde/.hermes/git/RoadOptimiser/pod.js');
const { parseGs1, extractAddressFromText, hasPostalAddress, parseLabelPayload } = await import('/home/oxyde/.hermes/git/RoadOptimiser/storage.js');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + ' ' + extra); } };

console.log('normalizeScanText');
ok('séparateurs visibles -> contrôles', normalizeScanText('a\u241db\u241ec\u241fd\u2420e') === 'a\x1db\x1ec\x1fd e');
ok('préfixe AIM retiré', normalizeScanText(']C1[)>0102') === '[)>0102');
ok('préfixe ]d2 retiré', normalizeScanText(']d2(01)123') === '(01)123');
ok('octets nuls retirés', normalizeScanText('ab\u0000cd') === 'abcd');

console.log('classifyScanCode / GS1');
const gs1raw = '\x1d0101234567890128\x1d42064000';
const gs1paren = '(01)01234567890128(420)64000';
const gs1compact = '010123456789012842064000';
ok('GS1 brut -> gs1', classifyScanCode(gs1raw) === 'gs1');
ok('GS1 lisible (parenthèses) -> gs1', classifyScanCode(gs1paren) === 'gs1');
ok('GS1 compact -> gs1', classifyScanCode(gs1compact) === 'gs1');
ok('AIM + GS1 -> gs1', classifyScanCode(']d2' + gs1paren) === 'gs1');
ok('looksLikeGs1 url -> false', looksLikeGs1('https://exemple.fr/?a=1') === false);
ok('GEPIR -> label', classifyScanCode('[)>0102\x1dGEOP\x1dG03') === 'label');
ok('suivi simple -> tracking', classifyScanCode('XU527855863652') === 'tracking');
ok('url -> other', classifyScanCode('https://exemple.fr/colis/12') === 'other');

console.log('parseGs1');
const a = parseGs1(gs1raw);
ok('SSCC/GTIN + CP', a?.tracking === '01234567890128' && a?.recipient?.zip === '64000', JSON.stringify(a));
const b = parseGs1(gs1paren);
ok('parenthèses', b?.tracking === '01234567890128' && b?.recipient?.zip === '64000', JSON.stringify(b));
const c = parseGs1(gs1compact);
ok('compact', c?.tracking === '01234567890128' && c?.recipient?.zip === '64000', JSON.stringify(c));
const d = parseGs1('\x1d00' + '123456789012345678' + '\x1d42064530');
ok('SSCC 18 prioritaire', d?.tracking === '123456789012345678' && d?.recipient?.zip === '64530', JSON.stringify(d));
ok('CP invalide ignoré', parseGs1('\x1d0101234567890128\x1d42099999')?.recipient?.zip === undefined);
ok('non-GS1 -> null', parseGs1('XU527855863652') === null);


console.log('extractAddressFromText (QR libre / URL / vCard / clé-valeur)');
const e1 = extractAddressFromText('12 Rue Carnot 64000 Pau');
ok('rue + CP + ville', e1?.street === '12 Rue Carnot' && e1?.zip === '64000' && e1?.city === 'Pau', JSON.stringify(e1));
const e2 = extractAddressFromText('Nom: Martin Livraison\nAdresse: 5 rue de la République, 64160 Morlaàs\nTél: 06 12 34 56 78');
ok('clé-valeur nom/adresse/tél', e2?.name === 'Martin Livraison' && /5 rue de la R[ée]publique/i.test(e2?.street || '') && e2?.zip === '64160' && e2?.phone === '06 12 34 56 78', JSON.stringify(e2));
const e3 = extractAddressFromText('https://exemple.fr/livr?adresse=12+rue+de+la+Paix+75002+Paris&dest=Jean');
ok('URL param adresse', e3?.street === '12 rue de la Paix' && e3?.zip === '75002' && e3?.city === 'Paris' && e3?.name === 'Jean', JSON.stringify(e3));
const e4 = extractAddressFromText('BEGIN:VCARD\nFN:Jean Dupont\nTEL:0611223344\nADR:;;10 rue du Port;64200;BIARRITZ;France\nEND:VCARD');
ok('vCard', e4?.name === 'Jean Dupont' && e4?.street === '10 rue du Port' && e4?.zip === '64200' && e4?.phone === '0611223344', JSON.stringify(e4));
ok('hasPostalAddress rue', hasPostalAddress('12 Rue Carnot 64000 Pau') === true);
ok('hasPostalAddress CP seul', hasPostalAddress('Livrer au 64000') === true);
ok('hasPostalAddress url sans adr', hasPostalAddress('https://exemple.fr/?id=42') === false);
ok('hasPostalAddress bruit', hasPostalAddress('bonjour') === false);

console.log('parseLabelPayload — adresse complétée par extraction générique');
const fakeGepir = '[)>01020064420\u241dGEOP\u241dG03\u241fSociete Test\u241f\u241f\u241f0638409620\u241f\u241d12 Rue Carnot\u241d64000 PAU\u241e07\u241dG03\u241fXU527855863652';
const lg = parseLabelPayload(fakeGepir);
ok('adresse récupérée hors segment 01', Boolean(lg && lg.fullAddress && /rue Carnot/i.test(lg.fullAddress) && lg.recipient.city === 'PAU'), JSON.stringify(lg && { a: lg.fullAddress, c: lg.recipient.city }));


console.log('parseLabelPayload — étiquette Chronopost 2026 (01: rue/ville/nom, LV=suivi, XX=consignation)');
const cpLabel = '[)>\x1e01\x1d02\x1d0064260\x1d901\x1d835\x1dXX118180844336\x1dGEOP\x1d19535803\x1d293\x1dLV0726139051\x1d1/1\x1d12.6KG\x1dN\x1d3 B Chemin Bielho Borde\x1dBUZY\x1d\x1dCEDRIC MORENO\x1d\x1e07\x1dG03\x1d0\x1d0\x1d0\x1d\x1f\x1fCEDRIC MORENO\x1f0101010101\x1f\x1f\x1fvv63g84lg020z75@marketplace.amazon.fr\x1f\x1f\x1f\x1d\x1d12.6KG\x1d\x1d\x1dLV0726139051\x1d\x1dN\x1dA\x1d\x1d0\x1d\x1d\x1e07\x1dS010\x1dDYADEM S.A.S\x1f247291075\x1fDYADEM S.A.S\x1f\x1fZ.A. N 1 DU PAPILLON\x1f185 RUE HENRI POTEZ\x1fPARCAY MESLAY\x1f37210\x1f250\x1d\x1e07\x1dD001011\x1d201026\x1dXX118180844JB\x1d7\x1d0\x1d\x1d\x1d0\x1d\x1d\x1e\x04';
const cp = parseLabelPayload(cpLabel);
ok('suivi = LV…', cp?.tracking === 'LV0726139051', JSON.stringify(cp?.tracking));
ok('consignation XX…', cp?.consignment === 'XX118180844336');
ok('nom destinataire (3e mot du 01)', cp?.recipient?.name === 'CEDRIC MORENO');
ok('rue + CP + ville', cp?.recipient?.street === '3 B Chemin Bielho Borde' && cp?.recipient?.zip === '64260' && cp?.recipient?.city === 'BUZY', JSON.stringify(cp?.fullAddress));
ok('poids + colis + date', cp?.weightKg === 12.6 && cp?.pieces === '1/1' && cp?.shipDateFR === '20/10/2026', JSON.stringify({ w: cp?.weightKg, p: cp?.pieces, d: cp?.shipDateFR }));
ok('téléphone + email', cp?.recipient?.phone === '0101010101' && cp?.recipient?.email === 'vv63g84lg020z75@marketplace.amazon.fr');
ok('fullAddress', cp?.fullAddress === '3 B Chemin Bielho Borde, 64260 BUZY', cp?.fullAddress);

console.log('wasmReadAll (faux zxing-wasm)');
const res = await wasmReadAll(new ImageData(10, 10));
ok('formats:[] = tous', Array.isArray(lastOpts?.formats) && lastOpts.formats.length === 0);
ok('tryHarder + tryInvert', lastOpts?.tryHarder === true && lastOpts?.tryInvert === true);
ok('textes normalisés', res[0].text === '0101234567890128\x1d42064000', JSON.stringify(res[0]));
ok('2 codes renvoyés', res.length === 2);

console.log(`\n${pass} réussies, ${fail} échouées`);
assert.ok(fail === 0);
process.exit(fail ? 1 : 0);
