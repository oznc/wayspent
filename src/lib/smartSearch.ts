import type { Spending, TripData } from './types';

// Offline "smart" search: works without AI, without a network and without limits.
// - spelling-tolerant ("Famly Mart" finds "Family Mart"), word order and punctuation don't matter
// - number words count as digits ("Seven Eleven" = "7 Eleven" = "7-11")
// - known brand nicknames and local words, only for the countries this trip visits
//   (in Japan "Donki" = Don Quijote, "Famima" = FamilyMart, "konbini" = any convenience store)

type Country = 'JP' | 'HK' | 'VN' | 'ANY';

/** Names that mean the same shop or thing. */
const SAME: { c: Country[]; names: string[] }[] = [
  { c: ['ANY'], names: ['7-Eleven', 'Seven Eleven', '7 Eleven', '711', 'Seven-Eleven', 'Sebun', 'Sebun Irebun', 'セブンイレブン', 'セブン', '7仔'] },
  { c: ['JP', 'VN'], names: ['FamilyMart', 'Family Mart', 'Famima', 'Famimart', 'ファミマ', 'ファミリーマート'] },
  { c: ['JP'], names: ['Lawson', 'Natural Lawson', 'Lawson 100', 'ローソン'] },
  { c: ['JP', 'VN'], names: ['Ministop', 'Mini Stop', 'ミニストップ'] },
  { c: ['JP'], names: ['Daily Yamazaki', 'Yamazaki', 'デイリーヤマザキ'] },
  { c: ['JP'], names: ['NewDays', 'New Days'] },
  { c: ['JP'], names: ['Seicomart', 'Seico Mart', 'Seico'] },
  { c: ['JP'], names: ['Don Quijote', 'Don Quixote', 'Donki', 'Donkihote', 'Don Ki', 'ドンキ', 'ドン・キホーテ'] },
  { c: ['JP'], names: ['Matsumoto Kiyoshi', 'Matsukiyo', 'Matsumotokiyoshi', 'マツキヨ'] },
  { c: ['JP'], names: ['Bic Camera', 'BicCamera', 'Bic'] },
  { c: ['JP'], names: ['Yodobashi', 'Yodobashi Camera', 'Yodobashi Akiba'] },
  { c: ['JP'], names: ['Tokyu Hands', 'Hands'] },
  { c: ['JP'], names: ['Daiso', '100 yen shop', 'Hyaku en', 'ダイソー'] },
  { c: ['JP'], names: ['Shinkansen', 'Bullet train', '新幹線'] },
  { c: ['JP'], names: ['Suica', 'Pasmo', 'ICOCA', 'IC card'] },
  { c: ['JP'], names: ['JR', 'Japan Rail', 'JR Pass'] },
  { c: ['ANY'], names: ["McDonald's", 'McDonalds', 'Mc Donalds', 'Makudo', 'Macca', 'Maccas'] },
  { c: ['ANY'], names: ['Starbucks', 'Sutaba', 'Starbux'] },
  { c: ['ANY'], names: ['Circle K', 'CircleK', 'OK shop'] },
  { c: ['HK'], names: ['MTR', 'Mass Transit Railway'] },
  { c: ['HK'], names: ['Octopus', 'Octopus card'] },
  { c: ['HK'], names: ['ParknShop', 'Park n Shop', 'Park and Shop', 'Park & Shop'] },
  { c: ['HK'], names: ['Wellcome', 'Welcome supermarket'] },
  { c: ['VN'], names: ['Grab', 'GrabCar', 'Grab Car', 'GrabBike', 'Grab Bike', 'GrabFood', 'Grab Food'] },
  { c: ['VN'], names: ['WinMart', 'Win Mart', 'WinMart+', 'VinMart', 'Vin Mart'] },
  { c: ['VN'], names: ['Highlands Coffee', 'Highlands'] },
  { c: ['VN'], names: ['Banh mi', 'Banhmi'] },
];

/** Words that stand for a whole kind of thing: searching for the word also finds each member. */
const KINDS: { c: Country[]; words: string[]; members: string[] }[] = [
  {
    c: ['JP'], words: ['konbini', 'conbini', 'kombini', 'combini', 'convenience store', 'convenience', 'コンビニ'],
    members: ['7-Eleven', 'FamilyMart', 'Lawson', 'Ministop', 'Daily Yamazaki', 'NewDays', 'Seicomart', 'konbini', 'convenience store'],
  },
  { c: ['HK'], words: ['convenience store', 'convenience'], members: ['7-Eleven', 'Circle K', 'convenience store'] },
  { c: ['VN'], words: ['convenience store', 'convenience'], members: ['Circle K', 'WinMart', 'FamilyMart', 'Ministop', '7-Eleven', 'GS25', 'convenience store'] },
  { c: ['JP'], words: ['drugstore', 'drug store', 'pharmacy'], members: ['Matsumoto Kiyoshi', 'Sundrug', 'Tsuruha', 'Welcia', 'Cocokara', 'Sugi', 'drugstore', 'pharmacy'] },
  { c: ['HK'], words: ['drugstore', 'drug store', 'pharmacy'], members: ['Mannings', 'Watsons', 'drugstore', 'pharmacy'] },
  { c: ['HK'], words: ['supermarket', 'groceries'], members: ['ParknShop', 'Wellcome', 'supermarket', 'groceries'] },
  { c: ['VN'], words: ['supermarket', 'groceries'], members: ['WinMart', 'Bach Hoa Xanh', 'Co.opmart', 'Lotte Mart', 'supermarket', 'groceries'] },
  { c: ['JP'], words: ['electronics'], members: ['Bic Camera', 'Yodobashi', 'electronics'] },
  { c: ['ANY'], words: ['taxi', 'cab'], members: ['taxi', 'cab', 'Uber', 'Grab', 'Xanh SM', 'Vinasun', 'Mai Linh', 'GO taxi'] },
  { c: ['ANY'], words: ['train', 'metro', 'subway'], members: ['train', 'metro', 'subway', 'MTR', 'JR', 'Shinkansen', 'Suica'] },
  { c: ['ANY'], words: ['coffee', 'cafe'], members: ['coffee', 'cafe', 'café', 'latte', 'cappuccino', 'espresso', 'Starbucks', 'Highlands Coffee', 'Phuc Long', 'Tully', 'Doutor'] },
];

const ZONE_COUNTRY: Record<string, Country> = {
  'Asia/Tokyo': 'JP', 'Asia/Hong_Kong': 'HK', 'Asia/Ho_Chi_Minh': 'VN', 'Asia/Saigon': 'VN',
};

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};

const SPLIT = /[\s\-_.,;:!?'"`’‘()[\]{}/\\|+&*#@%^~<>=・、。「」]+/;

export function normalize(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/[đĐ]/g, 'd').toLowerCase();
}

export function tokens(s: string): string[] {
  return normalize(s).split(SPLIT).filter(Boolean).map((t) => NUMBER_WORDS[t] ?? t);
}

const compact = (s: string) => tokens(s).join('');

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Does one search word match one word of the spending? Exact, start of word, or a small typo. */
function wordMatches(q: string, t: string): boolean {
  if (q === t) return true;
  if (q.length >= 3 && t.startsWith(q)) return true;
  const allowed = q.length >= 9 ? 2 : q.length >= 5 ? 1 : 0;
  return allowed > 0 && editDistance(q, t, allowed) <= allowed;
}

/** Does a search term match this text? The whole term inside the text, or every word of it matching some word. */
export function termMatches(term: string, text: string): boolean {
  const ct = compact(term);
  if (ct.length < 2) return false;
  if (compact(text).includes(ct)) return true;
  const tt = tokens(text);
  const qt = tokens(term);
  return qt.length > 0 && qt.every((q) => tt.some((t) => wordMatches(q, t)));
}

export function tripCountries(data: TripData): Set<Country> {
  const set = new Set<Country>(['ANY']);
  for (const l of data.locations) {
    const c = ZONE_COUNTRY[l.time_zone];
    if (c) set.add(c);
  }
  return set;
}

export function countryNames(data: TripData): string[] {
  const names: Record<string, string> = { JP: 'Japan', HK: 'Hong Kong', VN: 'Vietnam' };
  return [...tripCountries(data)].filter((c) => c !== 'ANY').map((c) => names[c]);
}

/** The other names the query also stands for on this trip (empty if none). */
export function expandQuery(query: string, data: TripData): string[] {
  const countries = tripCountries(data);
  const q = compact(query);
  if (q.length < 2) return [];
  const hit = (name: string) => {
    const n = compact(name);
    return n === q || (n.length >= 4 && q.includes(n));
  };
  const out = new Set<string>();
  for (const k of KINDS) {
    if (k.c.some((c) => countries.has(c)) && k.words.some(hit)) k.members.forEach((m) => out.add(m));
  }
  // Brand nicknames, also for each member of a kind (so "konbini" finds "Famima" too).
  const seeds = [query, ...out];
  for (const g of SAME) {
    if (!g.c.some((c) => countries.has(c))) continue;
    if (seeds.some((s) => g.names.some((n) => compact(n) === compact(s) || (compact(n).length >= 4 && compact(s).includes(compact(n)))))) {
      g.names.forEach((n) => out.add(n));
    }
  }
  return [...out].filter((n) => compact(n) !== q);
}

/** The text a spending is searched by: notes, category, payment type and city. */
export function spendingText(s: Spending, data: TripData): string {
  const type = data.types.find((t) => t.id === s.spending_type_id)?.name;
  const loc = data.locations.find((l) => l.id === s.location_id)?.name;
  return [s.notes, s.category, type, loc].filter(Boolean).join(' · ');
}

export function smartSearch(query: string, spendings: Spending[], data: TripData): { results: Spending[]; alsoSearched: string[] } {
  const q = query.trim();
  if (!q) return { results: [], alsoSearched: [] };
  const alsoSearched = expandQuery(q, data);
  const terms = [q, ...alsoSearched];
  const results = spendings.filter((s) => {
    const text = spendingText(s, data);
    return terms.some((t) => termMatches(t, text));
  });
  return { results, alsoSearched };
}
