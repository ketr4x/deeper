// One character per base cell. Dots leave the terrain visible.
export const hubPalette: Record<string, string> = {
  '#': '#191831',
  A: '#080620',
  B: '#312960',
  C: '#433874',
  D: '#291754',
  E: '#514465',
  F: '#776b91',
  G: '#9b93ab',
  H: '#ded4bc',
  I: '#fffee6',
  J: '#ffd45c',
  K: '#ff996a',
  L: '#ff6454',
  M: '#bf3b41',
  N: '#f56e84',
  O: '#ff56ab',
  P: '#fe6be4',
  Q: '#803c84',
  R: '#934bce',
  S: '#a98cff',
  T: '#733fd6',
  U: '#455bf6',
  V: '#22bcee',
  W: '#56fff9',
  X: '#27637a',
  Y: '#1d376c',
  Z: '#2273a3',
  a: '#41bde1',
  b: '#26a9ce',
  c: '#baffef',
  d: '#165252',
  e: '#26a767',
  f: '#62d65d',
  g: '#a7ec53',
  h: '#72c844',
  i: '#c1ed62',
  j: '#83f7b0',
  k: '#51d89c',
  l: '#27b890',
  m: '#168079',
  n: '#984637',
  o: '#de7540',
  p: '#ffac49',
  q: '#ffe493',
  r: '#de9350',
  s: '#bbbcd0',
  t: '#56419b',
  u: '#242454',
  v: '#7c76cc',
  w: '#b956a6',
};

// The center is the travel destination. Offsets place each sprite relative to it.
export const hubs = [
  {
    name: 'The Deepwell',
    x: 0,
    y: 0,
    left: -25,
    top: -26,
    art: `
..............#.....................#
.............#I#...................#I#
.............#I#...................#I#
............#IWT#........#........#IWT#
............#WWT#.......#I#.......#WWT#
............#VVT#.......#I#.......#VVT#
.............#V#.......#IWT#.......#V#
.............#V#.......#IWT#.......#V#
............#####..J..#IWWTT#.....#####
............#####..J..#IWWTT#.....#####
...........#HHHHH#JIJ#WWWWTTT#...#HHHHH#
...........#GFFBB#.J..#VVVTT#....#GFFBB#
...........#GFFBB#.J..#VVVTT#....#GFFBB#
...........#GWWWB#.....#VVT#...J.#GWWWB#
...........#GFWBB#.....#VVT#...J.#GFWBB#
...........#GFWBB#......#V#...JIJ#GFWBB#
.J....#....#GFFBB#...HEH#V#HEH.J.#GFFBB#....#
.J...#I#...#####EHHHHHE#####EHHJHE######...#I#...J
JIJ..#I#...EEEEHHE##DDDDDWDIWVV#EHHHEEEE...#I#...J
.J..#IWT#..##HHE#DTUUVVVVWUUTDIWVT#EHH##..#IWT#.JIJ
.J..#WWT#..HEEETUVWIJDDDDWIWVVTDIVUTEEEH..#WWT#..J
....#VVT#.HHH#UVWDDTJUVVVUUTDIWUTDWUT#HHH.#VVT#..J
.....#V#..HHEUWDTUVJIJDDDIIWUTDWVTDVUDEHH..#V#
.....#V#.EEEUWDTVWDTJUVVVUTDIVTDWUDIVTIEEE.#V#
....#####HHEWDTVWDTVJDD#####DWUTIVTIVTDEHH#####
....####HHEVITUWDTVIDU##AAA##IVTIVTDVTDWEHH####
...#HHHHEEEVDTVITUWDU###AIA###UDWUTIVTDVEEEHHHH#
...#GFF#HHEWDTVDTVITVI#######UDIVJDWUTIVEHH#FBB#
...#GFdddHHEDTVITVITUWD#####DDWVTJWVTDWEHHF#FBB#
...#GdggedEEITVIDUWDTVIDTUVVVUTTJIJTDWUEEEF#ddd#
...#ddgffNddEDUVDTVWDTUWIDDDDDIWVJTDWUEHHu#dgged
...dgffeNJNed#TUWDTUWIDTUUVVVUUTDJWVU#HHHuddgffNdd
...dfeeedNeddEETUVIDTVVWIDDDDDDIWVUTEEEJFdgffeNJNed
...#ddddededuHHE#TVWIDTUUVVVVVUUTD#EHHuF#dfeeedNedd
...EEEEE#E##uGFHHHE#VVWIDDDDDDD##EHHFFuG#Eddddeded
...######JJ#uFFFFEHHHHE#####EHHHHHEFFFu#E#######
...########EdddFFuFFFHEHHHHHEHFFFFuF##uddd######
.....hhhhh#dgged#uGF#HHFHHHHHH#FF#uG#Edggedhhh
......hhhhddgffNdd###FFFFFFFFF#JJ#uEEddgffNdd
.......hhdgffeNJNed#HHHHHHHFHHH#EEuEdgffeNJNed
........hdfeeedNedd#FFFFFFFFFFF#E###JfeeedNedd
.........hddddedJd#HHHHFHHHHHHHH##hhJddddeded
...........hhhhhJh#FFFFFFFFFFFFF#hhJIJhh
.............hhJIJHHHHHHHHHFHHHHH#hhJh
................J#FFFFFFFFFFFFFFF#h.J
................J#################`,
  },
  {
    name: 'The Tidekeeper',
    x: -133,
    y: 77,
    left: -27,
    top: -22,
    art: `
.............................#LLL
.............................#LLL
...........................####
..........................#LLLL#
.........................#LLLLLL#
........................#LLLLLLLL#..........II.II
.........................#JIIIJo#.............I
...........II.II..IIIIII.#JIIIJo#.IIIIII
.............I...........#JJJJJo#
.......................############
.......................#FFFFFFFFFF#.d............II.II
......II.II.......d....############.d..............I
........I.........d...d..#III#Is#..dgd..d
.................dgd..d..#III#Is#..dgd..d
.................dgd.dgd.#LLLLLM#.dffeddgd
.I..............dffeddgd.#LLLLLM#.dffeddgd
.I..............dffedffed#LLLLLM#.dffedffed
III.............dffedffed#IIIIIs#dfffedffed
.I.............dfffedffed#III#Is#dfffedffed
.I......#####..dfffdfffee#IIIIIs#iii#dfffeed
......#kjjjkm###hi#dfIfee#LL##LL#iiiNdfffeed#
....#kjHHHHjjk#hhh#iIJIii#LL##LL#iiNJNii#hhh#
....kjjjjjjjj#eehhhhiI#ii########iiiNiih#hhee####
...#jjjjjjj####eehhhedehhiiiiiiiiihedehhhhee##ll#
...kjjjjjj#I####eeehhhhhhhhhhhhhhhhhhhhheee###ll#...I
..#kjXjXjj####no###eeeeehhhhhhhhhhheeeee###on####...I
..#kkjjjjj##Z##nopp#####eeeeeeeeeee#####poon#####a.III
.a#mkkqq#qq##kk#nnppponp###########ponpppnn#####bcaaI
aa######qqqKKKkm##JJJooJJJooJJJooJJJooJJJ######ZbbcaI
acbqqqqqqqqqqqmmm###nnnnnooooooooonnnnn##p####ZZZbbca
aac#qqqqqqqqqmmm#qrq#####nnnnnnnnn#####p#####ZZZbbcaa
.aac###qqqqmmmm##p#jlXll###########jlXll####ZZbbbcaa
...acc##mmmmm##Z##jllll##ppppppp####jllll#bbcccccI
.....aIc#####bbb#jllll##########ZZb##jllll#ccccccI
......Iaaaaccccc#jXl###bbbcccbbbbccc###jXl#aaa..III
.....III....aaa#jll##cccccccIcccccaaaa##jll#ccc..I
......Icc.....#jmm##aaacaaaaIaccca.cccc##jmm#....I
......I.......#X###........III..........###X#
.............#j##...........I.............##j#
.............###............I..............###`,
  },
  {
    name: 'Midnight Arcade',
    x: 273,
    y: -35,
    left: -30,
    top: -28,
    art: `
......................O
......................#.......I
......................#.......I...OOOOO
......................#......IIIOOJJJJJOOO
....................#####.....IJJJJJJJJJJJO
....................#WWW#....KIJJJJJJJJJJJJK.......I
............I.......#vuu#...KJJJJJJJJJJJJJJJK......I
............I.......#vuu#..KJJJJJJJJJJJJJJJJJK....III
...........III......#vuu#.OKJJJJJJJJJJJJJJJ######..I
............I.....###vuu##OKJJJJJJJJJJJJJJJ#OOOO#..I
............I.....#J######KKKJJJJJJJJJJJJJJ#vuuu#
..................#vCCuuu#KKKKJJJJJJJJJJJJJ#vuSS#
..................#vCSSuu#QQQQQQQQQQQQQQ####vuuu##
......I....########vCCuuu#OKKKKKKKJJJJJK#WW#######
......I....#OOOOOO#vCCuuu#OKKKKKKKKKKKKK#vCCCCuuu#...I
.....III####vCCCCu#vCJJuu#QQQQQQQQQQQQQQ#vCWWCWWu#...I
......I.#WW#vCBBCJ#vCCuuu#OOKKKKK######K#vCCCCuuu#..III
......I.#vu#vCCCC##vCCuuu#OWWWWWW#OOOO#K#vCCCCuuu#...I
........#vu#vCCCC##vCWWuu#W######W#####Q#vCOOCBBu#...I
........#vu#vCBBC##vCCuuuW#WW#SWW#W#S##O#vCCCCuuu#####
........#vu#vCCCC##vCCuuuW#WW#CWW#W#u####vCCCCuuu#WWW#
........#vu#vCCCC##vCWWuuW####C###W#u##J#vCJJCSS#######
.......############vCCuuu#W#WWWW#W#####v#vCCCCuu#JJJJJ#
.......#WWWWWWWWW##vCCuuu##W####W##SSS#v#vCCCCuu#vCuuu#
.......#vCCCCCuuu##vCJJuu#v##BCO###SIS#v#vCSSCJJ#vCWWu#
......b#vCBBCJJuu#########################CCCCuu#vC#####
......b#vCCCCCuuu###OOOOOOOOOOOOOOOOOOOOO#CCCCuu#vC#JJJ#
.....bX#vCCCCCuuu###IIIIIIIIIIIIIIIIIIIII#CSSCSS#vC#JIJ#
.....bX#vCWWCJJuu###OOOOOOOOOOOOOOOOOOOOO#CCCCuu#vC#JJJ#
....bXX#vCCCCCuuu#########################CCCCuu#vC#JIJ#
....bXu#vCCC######u##ttttt#RRRRRRR#ttttt#######B#vC#JJJ#X
...bXXC#vCOO#JIJ##B##t###t#RPPPPPR#t###t###JIJ#u#vC#JIJ#X..I
...bXuC#vCCC#JIJ#####t#J#t#RPPPPPR#t#J#t###JIJ#u#vC#JJJ#XX.I
...XXuC#vCCC#JIJ##C##t#J#t#RPIIIPR#t#J#t###JIJ###vC#JJJ#XXIII
...XXuu#vCBB######C##t###t#RPIIIPR#t###t#######C########XX.I
..cQXXu#######O###C##ttttt#RPIIIPR#ttttt##CCOCCCCCCCuXXXXQcI
.aYwXXuuCCCCCC#CCCC#####WWWWWWWWWWWWW#####CC#CCCCCCuuXXXXwYa
.IYCQXXuuuCCCC#CCCCCCCCCCCW#######OCCCCCCCCC#CCCCuuuXXXXQCYc
aIYYwQXXuuuuCC#CCCCCCCCCCCW###J###OCCCCCCCCC#CCuuuuXXXXQwYYca
IIIYCwQXXXuuuu#CCCCCCCCCCW####J####OCCCCCCCC#uuuuXXXXXQwCYZca
aIcYYCwQQXXXuu#uuuCCCCCCCW#########OCCCCCuuu#uuXXXXXQQwCYYcaa
.IcZYYCwwQQXXXuuuuuuuuuuW#####J#####OuuuuuuuuXXXXXQQwwCYYZca
.aacZYYCCwwQQQXXXXuuuuuuW#####J#####OuuuuXXXXXXQQQwwCCYYZcaa
..aacZZYYCCwwwQQQJXXXXXW#############OXXXXXQQQQwwwCCYYZZcaa
...aaccZYYYWOOwwwwQSQQQWS#####J#####WWQQQOQwwwwCCCYYYZccaa
....aaccZZZSSSCCCCwwwwW#######JSSSW###WwwWWCCCCYYYZZZccaa
......aacccZZYYYYYCCCCW#########OO####OCCCWWYYYWWWcccaa
........aaaccZZZZYYYYOYOOOCWWCCCCCCCCYYYYYYYOOZZccaaa
..........aaaacccZZZZZZZYYYYYYYYWYYYYZZZZZZZcccaaaa
.............aaaacccccccZZZZSJZZZZZZZcccccccaaaa
.................aaaaaaacccccccccccccaaaaaaa
........................aaaaaaaaaaaaa`,
  },
] as const;
export type Hub = (typeof hubs)[number];
