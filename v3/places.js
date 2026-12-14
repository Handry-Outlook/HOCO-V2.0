// Place names for "highest chance near …" (the same lists as the HOCO map).
export const PLACES = [['London',51.51,-0.13],['Brighton',50.82,-0.14],['Southampton',50.90,-1.40],['the Isle of Wight',50.69,-1.30],['Portsmouth',50.80,-1.09],
  ['Bournemouth',50.72,-1.88],['Exeter',50.72,-3.53],['Plymouth',50.37,-4.14],['Cornwall',50.30,-5.00],['Bristol',51.45,-2.59],['Cardiff',51.48,-3.18],
  ['Swansea',51.62,-3.94],['Mid Wales',52.40,-3.60],['North Wales',53.10,-3.80],['Birmingham',52.48,-1.90],['Oxford',51.75,-1.26],['Cambridge',52.21,0.12],
  ['Norwich',52.63,1.30],['Ipswich',52.06,1.15],['Kent',51.25,0.80],['Nottingham',52.95,-1.15],['Lincoln',53.23,-0.54],['Manchester',53.48,-2.24],
  ['Liverpool',53.41,-2.98],['Leeds',53.80,-1.55],['Sheffield',53.38,-1.47],['Hull',53.74,-0.33],['York',53.96,-1.08],['Newcastle',54.98,-1.61],
  ['the Lake District',54.46,-3.09],['Carlisle',54.89,-2.93],['Glasgow',55.86,-4.25],['Edinburgh',55.95,-3.19],['Aberdeen',57.15,-2.09],['Inverness',57.48,-4.22],
  ['Belfast',54.60,-5.93],['Dublin',53.35,-6.26],['Cork',51.90,-8.47],['Galway',53.27,-9.05],['the English Channel',50.25,-1.60],['the North Sea',53.80,2.50],
  ['the Irish Sea',53.80,-5.00],['the Bristol Channel',51.35,-4.00],['Lille',50.63,3.06],['Calais',50.95,1.86],['Brittany',48.20,-3.00],['Normandy',49.20,-0.40],
  ['the Netherlands',52.20,5.30],['Belgium',50.80,4.40]];
export const PLACES_BY = {
  France: [['Paris',48.86,2.35],['Lyon',45.76,4.84],['Marseille',43.30,5.37],['Toulouse',43.60,1.44],['Bordeaux',44.84,-0.58],['Nantes',47.22,-1.55],['Lille',50.63,3.06],['Strasbourg',48.57,7.75],
    ['Rennes',48.11,-1.68],['Brest',48.39,-4.49],['Rouen',49.44,1.10],['Caen',49.18,-0.37],['Dijon',47.32,5.04],['Clermont-Ferrand',45.78,3.09],['Limoges',45.83,1.26],['Tours',47.39,0.69],
    ['Orléans',47.90,1.90],['Reims',49.26,4.03],['Metz',49.12,6.18],['Nice',43.70,7.27],['Montpellier',43.61,3.88],['Grenoble',45.19,5.72],['Poitiers',46.58,0.34],['Biarritz',43.48,-1.56],
    ['Perpignan',42.70,2.90],['Corsica',42.15,9.10],['Besançon',47.24,6.02],['Calais',50.95,1.86],['the Alps',45.90,6.60],['the Pyrenees',42.80,0.50],['the Massif Central',45.30,2.90]],
  Germany: [['Berlin',52.52,13.40],['Hamburg',53.55,9.99],['Munich',48.14,11.58],['Cologne',50.94,6.96],['Frankfurt',50.11,8.68],['Stuttgart',48.78,9.18],['Düsseldorf',51.23,6.78],['Leipzig',51.34,12.37],
    ['Dresden',51.05,13.74],['Hanover',52.37,9.73],['Nuremberg',49.45,11.08],['Bremen',53.08,8.80],['Kiel',54.32,10.12],['Rostock',54.09,12.10],['Magdeburg',52.13,11.63],['Erfurt',50.98,11.03],
    ['Kassel',51.31,9.48],['Freiburg',47.99,7.84],['Saarbrücken',49.24,6.99],['Regensburg',49.01,12.10],['Augsburg',48.37,10.90],['Münster',51.96,7.63],['Dortmund',51.51,7.47],
    ['the Black Forest',48.30,8.20],['the Bavarian Alps',47.60,11.20],['the Harz',51.75,10.60]],
  Poland: [['Warsaw',52.23,21.01],['Kraków',50.06,19.94],['Łódź',51.76,19.46],['Wrocław',51.11,17.03],['Poznań',52.41,16.93],['Gdańsk',54.35,18.65],['Szczecin',53.43,14.55],['Bydgoszcz',53.12,18.01],
    ['Lublin',51.25,22.57],['Białystok',53.13,23.16],['Katowice',50.26,19.02],['Rzeszów',50.04,22.00],['Olsztyn',53.78,20.48],['Kielce',50.87,20.63],['Zielona Góra',51.94,15.51],['Opole',50.67,17.93],
    ['the Tatras',49.25,19.95]],
  Baltics: [['Vilnius',54.69,25.28],['Kaunas',54.90,23.90],['Klaipėda',55.70,21.14],['Šiauliai',55.93,23.32],['Riga',56.95,24.11],['Daugavpils',55.87,26.54],['Liepāja',56.51,21.01],['Ventspils',57.39,21.56],
    ['Valmiera',57.54,25.43],['Tallinn',59.44,24.75],['Tartu',58.38,26.72],['Pärnu',58.38,24.50],['Narva',59.38,28.19],['Saaremaa',58.40,22.50],['the Gulf of Riga',57.60,23.50]]
};
const ALL = [...PLACES, ...Object.values(PLACES_BY).flat()];
function closest(list, lat, lon) { let best = null, bd = 1e9; for (const [n, la, lo] of list) { const d = (la - lat) ** 2 + ((lo - lon) * Math.cos(lat * Math.PI / 180)) ** 2; if (d < bd) { bd = d; best = n; } } return [best, Math.sqrt(bd) * 111]; }
export function nearestPlace(region, lat, lon) {
  const own = PLACES_BY[region] || PLACES, [name, km] = closest(own, lat, lon);
  if (km <= 160 || own === PLACES) return name;
  const [other] = closest(ALL, lat, lon);
  return other === name ? `the coast off ${name}` : `${other} (outside ${region})`;
}
