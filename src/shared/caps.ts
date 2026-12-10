// Greek in capitals carries no accents: ΣΥΝΕΝΤΕΥΞΗ ΤΥΠΟΥ, never ΣΥΝΈΝΤΕΥΞΗ Τ'ΥΠΟΥ (Alex, 10 Dec 2026). The dialytika
// stays (ΑΫΠΝΙΑ). Chrome and Firefox drop the tonos themselves under CSS text-transform when the page is lang="el",
// Safari does not, so every text RoarList shows in capitals goes through caps() as well.
const ACCENT = /([Ͱ-Ͽἀ-῿]̈?)[̀́̓̔͂ͅ]+/g
export const noTonos = (s: string) => String(s ?? '').normalize('NFD').replace(ACCENT, '$1').normalize('NFC')
export const caps = (s: string) => noTonos(String(s ?? '').toUpperCase())
