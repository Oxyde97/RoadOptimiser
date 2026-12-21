# Tests scan etiquettes (v5.9 → v5.11)

## harness-v59.mjs - unit (node pur)
node harness-v59.mjs   # attend /tmp/roopt-test/scan_payloads.json (payloads GEPIR reels)
Couvre: classifyScanCode (GEPIR visibles/controles/compact, Code128 avec %...),
parseLabelPayload (payloads Chronofresh reels + repli compact), parseParcelBarcode,
hardDecodeSource avec faux ZXingWASM (pleine image -> Code128, tuile 972x1536 -> Aztec).

PIEGE HISTORIQUE: les faux ZXing des harness injectaient decodeFromCanvas - methode
ABSENTE du bundle vendored (API zxing 0.x) -> le mode photo etait mort en prod sans que
les tests le voient. Toujours verifier l'API REELLE du bundle (grep le fichier) avant
de mocker.

## e2e.html + run_pw.py - vrai navigateur (Playwright chromium, ~/.hermes/venvs/playwright)
Servir le dossier web de l'app (ou une copie avec pod.js, storage.js, zxing*.js,
zxing_reader.wasm) sur http://127.0.0.1:18099 avec photo1.jpg/photo2.jpg
(etiquettes de test NON commitees - PII) puis: python3 run_pw.py
Attendu: P1/P2 label=true + tracking + addr + dest.
C'est LE test bout-en-bout: crop 1:1 -> cubique Keys -> zxing-wasm -> seuil gaussien 31
-> GEPIR -> parseLabelPayload. Ne jamais regresser un maillon: le resize canvas (meme
quality high) floute trop, zxing ne verrouille PAS l'Aztec; l'approx box-blur du seuil
adaptatif echoue sur JPEG bruites.

## harness-v511.mjs - unit scanner universel (node pur, synthetique)
node harness-v511.mjs
Couvre: normalizeScanText (AIM ]C1/]d2, symboles U+241D..), classifyScanCode
(label GEPIR / gs1 / tracking / other), looksLikeGs1, parseGs1 (brut, parentheses
HRI, compact, SSCC 18, CP invalide), wasmReadAll (formats:[] = tous, tryInvert,
normalisation des textes).

## e2e navigateur avec VRAIE camera simulee (v5.11)
Prerequis: bwip-js (test seulement) pour generer les codes, ffmpeg non requis.
1. Generer les PNG (QR, DataMatrix, Aztec, Code128, PDF417) via bwip-js.
2. Fabriquer une video Y4M (640x480, code a ~45% / 22% / 12% de la largeur) :
   convertir RGB -> YUV420, entete "YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420jpeg".
3. Chromium avec --use-fake-device-for-media-stream --use-fake-ui-for-media-stream
   --use-file-for-fake-video-capture=<fichier.y4m> + permissions=['camera'].
4. Page de test: import { openScanner } from './pod.js'; openScanner({}, {onScan}).
Resultat mesure v5.11: QR/DataMatrix/Aztec/Code128/PDF417 decodes en live, y compris
Aztec 76x76 px dans une frame 640x480. preferLabel=true: un QR non-etiquette affiche
le bouton « Utiliser ce code » (pas de rejet).
