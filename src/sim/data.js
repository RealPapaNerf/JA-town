// JA Town: the catalog. Everything the economy knows about goods, businesses and land
// lives here as plain data, so adding a new product or business type is a data change.

export const CFG = {
  tickMs: 3000,        // real milliseconds per game hour
  dayHours: 24,
  workStart: 8,        // production runs for 8 game hours a day
  workEnd: 16,
  workersPerHome: 2,   // workers in each household
  outsideWage: 4,      // $/hour a worker nets by commuting to a job out of town
  baseWage: 5,         // the going local wage that businesses start at
  markup: 1.25,        // normal markup over cost, used to derive "fair" base prices
  importMul: 1.5,      // price of bringing a good in from out of town, times base
  exportMul: 0.85,     // price out-of-town buyers pay, times base
  startCash: 150,      // a new player's pocket money
  backpack: 30,        // how many units a player can carry
  savingsRate: 0.005,  // bank interest per day on savings
  loanRate: 0.015,     // bank interest per day on loans
  loanBase: 400,       // credit limit before collateral
  rent: 12,            // default rent per household per day
  homeUpkeep: 4,       // repairs a landlord pays per household per day
  houseCap: 2,         // households in a house
  aptCap: 6,           // households in an apartment building
  mealQty: 2,          // units a household buys for one meal
  staffPerLevel: 3     // workers a business can use at once, per building level
};

// Goods. prod = units one worker makes in an hour. in = inputs used per unit made.
// need/value mark consumer goods: value is the typical dollars a household thinks a unit is worth.
export const GOODS = {
  wheat:   { name: 'Wheat',    icon: '🌾', prod: 12, in: {} },
  tomato:  { name: 'Tomatoes', icon: '🍅', prod: 10, in: {} },
  veggies: { name: 'Veggies',  icon: '🫑', prod: 6,  in: {}, need: 'meal', value: 4.2 },
  fruit:   { name: 'Fruit',    icon: '🍍', prod: 6,  in: {}, need: 'meal', value: 4.0 },
  milk:    { name: 'Milk',     icon: '🥛', prod: 8,  in: {} },
  meat:    { name: 'Meat',     icon: '🥓', prod: 2.5, in: {} },
  wood:    { name: 'Wood',     icon: '🪵', prod: 3,  in: {} },
  flour:   { name: 'Flour',    icon: '🥡', prod: 10, in: { wheat: 1.5 } },
  sauce:   { name: 'Sauce',    icon: '🥫', prod: 8,  in: { tomato: 2 } },
  cheese:  { name: 'Cheese',   icon: '🧀', prod: 6,  in: { milk: 2 } },
  bread:   { name: 'Bread',    icon: '🍞', prod: 5,  in: { flour: 1 }, need: 'meal', value: 6.5 },
  juice:   { name: 'Juice',    icon: '🧃', prod: 8,  in: { fruit: 1.5 }, need: 'treat', value: 5 },
  toys:    { name: 'Toys',     icon: '🧸', prod: 1.5, in: { wood: 1.5 }, need: 'fun', value: 13 },
  pizza:   { name: 'Pizza',    icon: '🍕', prod: 2,  in: { flour: 1, sauce: 1, cheese: 1, meat: 0.5, veggies: 0.5 }, need: 'meal', value: 0, noImport: true }
};
export const GOOD_IDS = Object.keys(GOODS);

// Base prices are derived, not typed in: cost of inputs plus labor at the going wage, plus a normal markup.
for (const id of GOOD_IDS) {
  const g = GOODS[id];
  let cost = CFG.baseWage / g.prod;
  for (const k in g.in) cost += g.in[k] * GOODS[k].base;
  g.base = Math.round(cost * CFG.markup * 100) / 100;
  g.imp = Math.round(g.base * CFG.importMul * 100) / 100;
  g.exp = Math.round(g.base * CFG.exportMul * 100) / 100;
}
GOODS.pizza.value = Math.round(GOODS.pizza.base * 1.12 * 10) / 10;

// Business types. zone says which kind of lot it needs. out = what it makes.
// A 'resell' business makes nothing: it buys goods and sells them on at a markup.
export const TYPES = {
  wheatfarm:  { name: 'Wheat Farm',    zone: 'farm', out: 'wheat',   build: 320, upkeep: 8,  verb: 'Harvest wheat',  crop: 0xd9b441, blurb: 'Grows wheat. Mills grind it into flour.' },
  tomatofarm: { name: 'Tomato Farm',   zone: 'farm', out: 'tomato',  build: 320, upkeep: 8,  verb: 'Pick tomatoes',  crop: 0xc0392b, blurb: 'Grows tomatoes for pizza sauce.' },
  veggiefarm: { name: 'Veggie Farm',   zone: 'farm', out: 'veggies', build: 320, upkeep: 8,  verb: 'Pick veggies',   crop: 0x3f8f3a, blurb: 'Grows vegetables. Families eat them and pizza shops top pizzas with them.' },
  orchard:    { name: 'Orchard',       zone: 'farm', out: 'fruit',   build: 340, upkeep: 8,  verb: 'Pick fruit',     crop: 0xe6952e, blurb: 'Grows fruit to eat or press into juice.' },
  dairyfarm:  { name: 'Dairy Farm',    zone: 'farm', out: 'milk',    build: 380, upkeep: 10, verb: 'Milk the cows',  crop: 0x8fc26b, blurb: 'Cows give milk. A cheese maker turns it into cheese.' },
  ranch:      { name: 'Ranch',         zone: 'farm', out: 'meat',    build: 420, upkeep: 10, verb: 'Tend the herd',  crop: 0x9aa35b, blurb: 'Raises animals for pepperoni and ham.' },
  lumber:     { name: 'Lumber Yard',   zone: 'farm', out: 'wood',    build: 360, upkeep: 9,  verb: 'Cut lumber',     crop: 0x2f6b3a, blurb: 'Cuts wood for toys and for building.' },
  mill:       { name: 'Flour Mill',    zone: 'shop', out: 'flour',   build: 420, upkeep: 10, verb: 'Grind flour',    wall: 0xd8c7a0, trim: 0x8a5a35, blurb: 'Grinds wheat into flour.' },
  cannery:    { name: 'Sauce Kitchen', zone: 'shop', out: 'sauce',   build: 420, upkeep: 10, verb: 'Cook sauce',     wall: 0xe0a090, trim: 0x9b1c1c, blurb: 'Cooks tomatoes into pizza sauce.' },
  creamery:   { name: 'Cheese Maker',  zone: 'shop', out: 'cheese',  build: 460, upkeep: 11, verb: 'Make cheese',    wall: 0xf2e2a0, trim: 0xc99a1e, blurb: 'Turns milk into cheese.' },
  bakery:     { name: 'Bakery',        zone: 'shop', out: 'bread',   build: 440, upkeep: 11, verb: 'Bake bread',     wall: 0xe6c79a, trim: 0x7a4a22, blurb: 'Bakes flour into bread for families.' },
  juicebar:   { name: 'Juice Bar',     zone: 'shop', out: 'juice',   build: 400, upkeep: 10, verb: 'Press juice',    wall: 0xf7d07a, trim: 0xe6712e, blurb: 'Presses fruit into juice, a treat.' },
  toyshop:    { name: 'Toy Workshop',  zone: 'shop', out: 'toys',    build: 460, upkeep: 11, verb: 'Build a toy',    wall: 0xa9c5d9, trim: 0x2472b5, blurb: 'Carves wood into toys.' },
  pizzeria:   { name: 'Pizza Shop',    zone: 'shop', out: 'pizza',   build: 600, upkeep: 14, verb: 'Make a pizza',   wall: 0xa4432f, trim: 0xb3261e, blurb: 'Makes pizza. Needs flour, sauce, cheese, meat and veggies.' },
  store:      { name: 'General Store', zone: 'shop', resell: ['bread', 'veggies', 'fruit', 'juice', 'toys'], build: 380, upkeep: 10, verb: 'Stock shelves', wall: 0xb8d0a8, trim: 0x2f6b3a, blurb: 'Buys goods from makers or from out of town and sells them to families.' }
};
export const TYPE_IDS = Object.keys(TYPES);
export const outputsOf = t => TYPES[t].resell || [TYPES[t].out];
export const inputsOf = t => TYPES[t].resell ? {} : GOODS[TYPES[t].out].in;

// Land. Each lot is a place something can be built. f is the way the front door faces (+1 = toward +z).
export const LOTS = [];
const lot = (zone, x, z, f, extra) => LOTS.push(Object.assign({ id: LOTS.length, zone, x, z, f }, extra));
lot('pizza', 0, -13, 1);                                   // lot 0: the original pizza place
lot('civic', -25, 54, -1, { civic: 'bank' });              // lot 1
lot('civic', 0, 54, -1, { civic: 'hall' });                // lot 2
lot('civic', 25, 54, -1, { civic: 'post' });               // lot 3
for (const x of [50, 75, 100, 125, 150]) { lot('shop', x, 17, 1); lot('shop', -x, 17, 1); }
for (const x of [50, 95, 120, 145, 170]) { lot('shop', x, 55, -1); lot('shop', -x, 55, -1); }
for (const x of [15, -30, 60, -75, 105, -120, 150, -165]) lot('farm', x, -74, 1);
const STREETS = [[86, 1, 'Maple Street'], [115, -1, 'Oak Street'], [146, 1, 'Pine Street'], [175, -1, 'Elm Street']];
const HOUSE_X = [-18, 18, -48, 48, -95, 95, -125, 125, -155, 155];
STREETS.forEach(([z, f, street], row) => HOUSE_X.forEach((x, i) =>
  lot('home', x, z, f, { addr: (11 + i * 11 + row) + ' ' + street, row })));
export const HOME_LOTS = LOTS.filter(l => l.zone === 'home');
export const LAND = { shop: 150, farm: 120, home: 90 };
export const HOUSE_COST = 380, APT_COST = 900;

export const NPC_NAMES = ['Rosa', 'Sam', 'Mei', 'Omar', 'Nia', 'Luca', 'Priya', 'Hank', 'Zoe', 'Abe', 'Ines', 'Kofi'];

// Short lessons the game can attach to things that happen.
export const LESSONS = {
  scarcity: ['Scarcity', 'There is not enough of something for everyone who wants it. When a good is scarce, its price goes up.'],
  supply: ['Supply and demand', 'When sellers have more than buyers want, prices fall. When buyers want more than sellers have, prices rise.'],
  competition: ['Competition', 'When two businesses sell the same thing, each tries to win customers with a lower price or better service.'],
  profit: ['Profit', 'Money in minus money out. A business that pays more for ingredients, wages and rent than it earns is losing money.'],
  trade: ['Imports and exports', 'Buying from out of town is an import. It costs more because of shipping. Selling out of town is an export and brings new money into town.'],
  chain: ['Supply chain', 'A pizza needs flour, sauce and cheese. Flour needs wheat. Each business in the chain depends on the ones before it.'],
  labor: ['Wages', 'A wage is the price of work. If a business cannot find workers, it has to offer more pay.'],
  tax: ['Taxes', 'The town collects a little of every sale. That money pays for houses, parks and schools everyone shares.'],
  interest: ['Interest', 'A bank pays you interest for saving and charges interest for borrowing. A loan lets you start now and pay back later.'],
  invest: ['Investment', 'Spending money now on something that earns money later, like a farm or a shop. It is a risk: it might not pay off.'],
  opportunity: ['Opportunity cost', 'Whatever you give up when you choose. An hour picking wheat is an hour you did not spend delivering pizza.'],
  growth: ['Growth', 'When a town has jobs, homes and good prices, more families move in. More families means more customers.'],
  inflation: ['Price level', 'The cost of a basket of everyday goods. If it rises, each dollar buys less.']
};
