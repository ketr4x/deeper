import { hubs, hubPalette } from './hubs';

/** Hand-placed map artwork in world cells. It sits underneath every paint layer. */
const ink: Record<string, string> = {
  '#': '#202038',
  W: '#fffef2',
  s: '#e1ddec',
  S: '#a6a4c1',
  o: '#ffae46',
  O: '#ef712b',
  p: '#ffa2a2',
  P: '#f56e84',
  r: '#ff494c',
  R: '#bd303e',
  y: '#ffe468',
  Y: '#ffb234',
  b: '#a65639',
  B: '#6e3631',
  l: '#ffc477',
  t: '#e78947',
  a: '#96f4ff',
  u: '#43c5f3',
  U: '#3985e5',
  v: '#4650a5',
  w: '#dafdff',
  d: '#165252',
  D: '#146354',
  g: '#26a767',
  G: '#62d65d',
  h: '#a7ec53',
  H: '#e0fb74',
  f: '#fff7b5',
  k: '#85c545',
  m: '#37c58c',
};

const tree = `
.....ddd
....dhhgd
....dhGgd
...dhhGGgd
..dhhGGGggd
..dhGGGgggd
.dhGGGggggDd
dGGGggggDDDDd
ddggDDDDDDddd
..dhGgggggd
.dhGGgggggDd
dGGggggDgDDDd
dggggDDDDDDDd
.ddddDbBDddd
.....DbBD
.....ddd`;
const bush = `
...ddd
..dhhgd
.ddhGGgdd
dhGGgggggd
dGgggDDgDd
.dddddddd`;
const flower = `
..W
.WyW
..W
.gdg`;
const pink = flower.replaceAll('W', 'P');
const stone = `
..ddd
.dssSd
dsSSSSd
dSSSSvd
.ddddd`;
const mushroom = `
.......#######
.....##rrrrRrr##
....#rrrWWWrrrrR#
...#WrrWWWWWrrrrR#
..#WWWrWWWWWrrWWRR#
..#WWrrrWWWrrWWWWR#
.#rrrrrrrrrrrWWWWRR#
.#rrrrrrrrrrrrWWRRR#
#rrWWrrrrrWWWrrrrRRR#
#rWWWWrrrWWWWWrrrRRR#
#rWWWWrrrWWWWWrrRRRR#
#RrWWrrrrrWWWrrRRRRR#
.##RRR#########RRR##
...###lfffffffl###
.....#fffWfWfff#
.....#f#fffff#f#
.....#f#fffff#f#
.....#ppff#ffpp#
......#lfffffl#
.......#######`;
const cabin = `
.................###
..........###....#b#
.........#yyr#...#b#
........#yrrrr#..#b#
.......#yrrRrrr###b#
......#yrrBRRrrr#rb#
.....#yrrBlBRRrrrrr#
....#yrrBlllBRRrrrrr#
...#yrrBllfllBRRrrrrr#
..#yrrBll###llBRRrrRrr#
.#yrrBlll#u#lllBRRrrrrr#
#yrrBllll###llllBRRrrrrr#
####ttttttttttttt########
..#BllllllllyylllBbbbbB#
..#BllllBBBBBllllBlttlB#
..#BlfflBbbbBlfflBl##lB#
..#Bl#ulBbbbBlu#lBl#ulB#
..#BlsslBbbYBlsslBlsslB#
..#BllllBbbbBllllBttttB#
..#BttttBbbbBttttBbbbbB#
..######################`;
const duck = `
.......#######
.....##fffffff#
....#ffWWWfffff#
...#ffWWfffff#yf#
...#ffffffffffyy###
...#fffyyypyyyttttt#
.#..#yyyyyyyyyOOOO#
#y###yyyyyyyyYY#
#yyyyyyyyyyyyyY#
.#yYyffffffyyyY#
.#yYyyyyyyyYyYY#
..#YYYYYYYYYYY#
...###########
.wwwaaawwwwwwawww`;
const boat = `
.........####
........#rrrR#
........#####
.......W#W
......WW#WW
.....WWW#WWs
....WWWW#WWss
...WWWWW#WWWss
..WWWWWW#WWWWss
.WWWWWWW#WWWWsss
ssssssss#ssssssss
........#
###################
.#tllllllttttttbb#
..#bbbbbbbbbbbbb#
...#############
.wwww...aaaaa.wwww`;
const whale = `
.........w.....w
..........w...w
............w
.........#######
......###uuuuuuU###
....##uaaaaauuuuuuU##
...#uaaaauuuuuuuuuuUU#......###
..#uaauuuuuuuuuuuuuuUU#..###uu#
..#auuuuuuuuuuuuuuuuUU#.#uuuU#
.#uuuuuuuuuuuuuuuuuuuUU#uuuU#
.#uuu##uuuuuuuuuuuuuuUUUuuuU#
.#uu#W##uuuuuuuuuUuuuUUUuuUU#
.#uu####uuuuuuuuU#uuuUUUUUUU#
.#uuu##uuuuuuuuU#uuuUUUUU###U#
.#upppuuuuuuuuUU#uuUUU###..#UU#
.#uuppuuuuuuUUUUU##U##......###
..#uuu#uuuUUsWWWWss#
...###W###WWWWsss##
......###########
..wwwwwaaaaawwwwww`;
export const face = `
....#####....
...#ooooo#...
..#oyyyooo#..
.#ooooooooo#.
.##O#######..
.#Wlllllll#..
.#ll#lll#l#..
.#tl#lll#l#..
.#tpppllpp#..
..#ttllltt#..
.##U#####U##.
#uuUUUUUUUuu#`;

export function stamp(ctx: CanvasRenderingContext2D, art: string, x: number, y: number, palette = ink) {
  art
    .trimEnd()
    .replace(/^\n/, '')
    .split('\n')
    .forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const color = palette[row[i]!];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(x + i, y + j, 1, 1);
        }
      }
    });
}

export const SEA = '#81d4f7';
export function makeMap() {
  const tile = document.createElement('canvas');
  tile.width = 224;
  tile.height = 144;
  let c = tile.getContext('2d')!;
  c.translate(112, 72);
  function box(x: number, y: number, width: number, height: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, y, width, height);
  }
  box(-112, -72, 224, 144, SEA);
  function wave(x: number, y: number, bright = false) {
    box(x, y, 4, 1, bright ? '#d8fbff' : '#a2e8ff');
    box(x + 4, y - 1, 3, 1, bright ? '#bbf2ff' : '#a2e8ff');
    box(x - 1, y + 1, 4, 1, '#6bc6f0');
  }
  for (const [x, y] of [
    [-98, -44],
    [-82, -31],
    [-62, -42],
    [-41, -35],
    [-20, -44],
    [0, -36],
    [31, -44],
    [70, -37],
    [88, -23],
    [-92, -11],
    [-70, -17],
    [-47, -6],
    [-61, 2],
    [-83, 11],
    [-88, 33],
    [-73, 47],
    [-43, 45],
    [-20, 38],
    [0, 47],
    [16, 38],
    [35, 43],
    [49, 32],
    [72, 39],
    [83, 21],
    [70, 4],
    [87, -4],
    [42, 4],
    [31, 22],
    [21, -29],
    [-33, 29],
    [-56, -59],
    [41, -59],
    [12, 61],
    [-86, 61],
    [90, 54],
    [-101, 23],
    [-42, 57],
    [68, -53],
  ] as const)
    wave(x, y, true);
  for (const [x, y] of [
    [-60, -30],
    [-35, -46],
    [-30, -29],
    [6, -50],
    [9, -31],
    [31, -36],
    [56, -43],
    [-82, -41],
    [-76, -21],
    [-48, -14],
    [-71, -4],
    [-90, 1],
    [-51, 6],
    [-76, 23],
    [-63, 39],
    [-33, 37],
    [-15, 31],
    [10, 32],
    [34, 30],
    [54, 41],
    [67, 28],
    [78, 13],
    [60, -1],
    [78, -13],
    [45, 13],
    [38, -6],
    [-99, 45],
    [-28, 53],
    [97, 32],
    [-14, -56],
    [84, -46],
    [-101, -28],
    [68, 55],
  ] as const)
    wave(x, y);
  const surface = document.createElement('canvas');
  surface.width = tile.width;
  surface.height = tile.height;
  surface.getContext('2d')!.drawImage(tile, 0, 0);
  tile.width = 672;
  tile.height = 432;
  c = tile.getContext('2d')!;
  c.translate(336, 216);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) c.drawImage(surface, i * 224 - 112, j * 144 - 72);
  // Bands describe the terraced shoreline, from the waterline up to the turf.
  function island(bands: [number, number, number, number][]) {
    for (const [pad, drop, color] of [
      [7, 2, '#62c9ee'],
      [6, 2, '#64dfea'],
      [5, 2, '#b6f9ee'],
      [4, 2, '#348c9d'],
      [4, 1, '#cb8650'],
      [4, 0, '#ffcb71'],
      [3, 0, '#ffe694'],
      [2, -1, '#ffefa8'],
      [1, 0, '#4e9b48'],
      [1, -1, '#98cf48'],
      [0, -1, '#c3ee67'],
      [0, 0, '#a4e562'],
    ] as const) {
      for (const [x, y, w, h] of bands) box(x - pad, y - pad + drop, w + 2 * pad, h + 2 * pad, color);
    }
  }
  island([
    [-31, -8, 62, 18],
    [-28, -13, 55, 27],
    [-23, -17, 43, 35],
    [-15, -21, 28, 41],
    [-8, -22, 14, 43],
    [-34, -4, 10, 9],
    [18, -11, 15, 12],
    [23, -8, 12, 9],
    [-27, 11, 15, 5],
    [5, 11, 19, 5],
    [14, 9, 14, 4],
  ]);
  island([
    [44, -27, 20, 11],
    [41, -24, 26, 6],
    [48, -30, 11, 15],
  ]);
  island([
    [-65, 19, 23, 9],
    [-62, 16, 16, 15],
    [-67, 22, 29, 4],
    [-61, 18, 21, 11],
  ]);
  island([
    [-109, -68, 34, 11],
    [-113, -57, 19, 6],
    [83, 44, 55, 34],
    [77, 51, 14, 20],
    [93, 38, 31, 10],
    [7, -81, 28, 12],
    [12, -85, 18, 19],
    [4, -79, 33, 7],
    [-112, 40, 12, 17],
    [-101, 51, 7, 9],
  ]);
  // Tiny wooden jetty and moorings.
  for (let i = 0; i < 7; i++) {
    box(-48 + i * 2, -3, 2, 6, '#87432e');
    box(-48 + i * 2, -3, 1, 5, '#ffb45c');
    box(-48 + i * 2, -3, 1, 1, '#ffdc81');
  }
  for (const x of [-48, -38])
    for (const y of [-4, 1]) {
      box(x, y, 2, 3, '#693939');
      box(x, y, 2, 1, '#ed9849');
    }
  function tuft(x: number, y: number) {
    box(x, y, 1, 1, '#68bf4b');
    box(x + 1, y + 1, 1, 1, '#68bf4b');
    box(x + 2, y, 1, 1, '#68bf4b');
    box(x + 1, y - 1, 1, 1, '#d6f780');
  }
  for (const [x, y] of [
    [-31, -4],
    [-18, -9],
    [-12, -17],
    [3, -19],
    [21, -8],
    [27, -5],
    [18, 1],
    [-20, 1],
    [-24, 10],
    [-17, 14],
    [-10, 16],
    [3, 17],
    [16, 12],
    [23, 9],
    [11, -13],
    [29, 0],
    [0, -17],
    [-30, 4],
    [-46, 25],
    [-60, 28],
    [60, -18],
    [44, -22],
    [86, 49],
    [95, 43],
    [-55, 27],
    [-64, 22],
  ] as const)
    tuft(x, y);
  function put(art: string, x: number, y: number) {
    stamp(c, art, x, y);
  }
  function shadow(x: number, y: number, w: number) {
    box(x, y, w, 2, '#79c54b');
    box(x + 2, y - 1, w - 4, 4, '#79c54b');
  }
  shadow(-29, -8, 14);
  shadow(18, -6, 12);
  shadow(-62, 24, 17);
  put(tree, -31, -22);
  put(tree, -22, -25);
  put(bush, -25, -11);
  put(tree, 17, -20);
  put(bush, 24, -10);
  put(bush, 14, 5);
  put(stone, -29, 3);
  put(stone, 19, 6);
  put(stone, 88, 45);
  put(tree, 82, 35);
  put(tree, 92, 32);
  put(tree, -102, -69);
  put(tree, 57, -38);
  put(cabin, 40, -39);
  put(bush, 59, -24);
  put(mushroom, -64, 6);
  put(bush, -49, 17);
  put(flower, -22, 5);
  put(flower, 26, 3);
  put(flower, 12, 12);
  put(flower, -45, 22);
  put(flower, 43, -21);
  put(pink, -16, 10);
  put(pink, -29, -6);
  put(pink, 14, -7);
  put(pink, -62, 24);
  put(pink, 62, -21);
  put(boat, -63, -24);
  put(whale, 43, 9);
  put(tree, 11, -94);
  put(tree, 23, -91);
  put(bush, 18, -80);
  put(stone, 9, -75);
  put(flower, 21, -72);
  put(pink, 31, -76);
  put(duck, -28, -81);
  put(duck, -16, 56);
  put(duck, 5, 61);
  put(tree, -109, 31);
  put(bush, -102, 48);
  put(tree, 111, 30);
  put(tree, 98, 51);
  put(stone, 94, 53);
  for (const hub of hubs) stamp(c, hub.art, hub.x + hub.left, hub.y + hub.top, hubPalette);
  return { islands: tile, sea: surface };
}
