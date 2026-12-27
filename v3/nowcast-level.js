// The level of the chances in Germany, France, Poland and the Baltics. The Nowcast learned from days in the UK and Ireland, where air that looks the same gives far more storms than it does on the continent: there its chances were nearly twice too high.
// So the log odds x of each chance become a + b x + w (c + d x), with w 1 within 35 km of a strike in the last hour and 0 from 65 km. Learned from 32 starts on 29 days (May to September 2026) in all four regions, and checked by leaving days out:
// skill 0.23 to 0.41 in hour 1, 0.09 to 0.22 in hour 2, -0.04 to 0.13 in hour 3; better in every region and hour. The strikes it learned from miss no more lightning there than in England (compared with the satellite's).
export const WHERE = ['Germany', 'France', 'Poland', 'Baltics'];
const FIT = [[-1.389, 1.026, .175, -.145], [-1.008, 1.056, .028, -.309], [-.943, 1, -.283, -.472]];   // a, b, c, d for hours 1, 2 and 3
// maps: one hour each, starting every 15 minutes; isNew: 0 beside live storms to 1 where nothing has come
export function level(maps, isNew) {
  return maps.map((p, i) => { if (!p) return p; const h = Math.min(2, i / 4), n = Math.floor(h), f = h - n, [a, b, c, d] = FIT[n].map((v, j) => v * (1 - f) + FIT[Math.min(2, n + 1)][j] * f), o = new Float32Array(p.length);
    for (let k = 0; k < p.length; k++) { if (p[k] < .002) continue; const v = Math.min(.999, p[k]), x = Math.log(v / (1 - v)), w = 1 - isNew[k]; o[k] = 1 / (1 + Math.exp(-(a + b * x + w * (c + d * x)))); } return o; });
}
