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
const { parseGs1 } = await import('/home/oxyde/.hermes/git/RoadOptimiser/storage.js');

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

console.log('wasmReadAll (faux zxing-wasm)');
const res = await wasmReadAll(new ImageData(10, 10));
ok('formats:[] = tous', Array.isArray(lastOpts?.formats) && lastOpts.formats.length === 0);
ok('tryHarder + tryInvert', lastOpts?.tryHarder === true && lastOpts?.tryInvert === true);
ok('textes normalisés', res[0].text === '0101234567890128\x1d42064000', JSON.stringify(res[0]));
ok('2 codes renvoyés', res.length === 2);

console.log(`\n${pass} réussies, ${fail} échouées`);
assert.ok(fail === 0);
process.exit(fail ? 1 : 0);
