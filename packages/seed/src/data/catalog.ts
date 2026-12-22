/**
 * Demo catalogue: ~50 SKUs across books, stationery, uniforms and accessories, plus 3 kits.
 * GST rates and HSN codes are ILLUSTRATIVE (DECISIONS D-018) — have them verified before go-live.
 * Prices are GST-inclusive rupees here and converted to paise by the seeder.
 */
export interface SeedCategory {
  key: string;
  name: string;
  slug: string;
  parent?: string;
  sort: number;
  returnPolicy?: 'damaged_or_wrong' | 'unused_with_tags' | 'none';
}

export const categories: SeedCategory[] = [
  { key: 'books', name: 'Books', slug: 'books', sort: 1 },
  { key: 'textbooks', name: 'Textbooks', slug: 'textbooks', parent: 'books', sort: 1 },
  { key: 'reference', name: 'Reference & Atlases', slug: 'reference', parent: 'books', sort: 2 },
  { key: 'stationery', name: 'Stationery', slug: 'stationery', sort: 2 },
  { key: 'notebooks', name: 'Notebooks', slug: 'notebooks', parent: 'stationery', sort: 1 },
  { key: 'writing', name: 'Writing & Drawing', slug: 'writing', parent: 'stationery', sort: 2 },
  {
    key: 'uniforms',
    name: 'Dress / Uniforms',
    slug: 'uniforms',
    sort: 3,
    returnPolicy: 'unused_with_tags',
  },
  { key: 'kits', name: 'Educational Kits', slug: 'kits', sort: 4 },
  { key: 'accessories', name: 'Bags & Accessories', slug: 'accessories', sort: 5 },
];

export interface SeedSku {
  key: string;
  title: string;
  options?: Record<string, string>;
  mrp: number;
  price: number;
  weightG: number;
}

export interface SeedProduct {
  key: string;
  name: string;
  category: string;
  hsn: string;
  gstBp: number;
  description: string;
  brand?: string;
  subject?: string;
  board?: string;
  language?: string;
  /** Book details (D-123). */
  author?: string;
  isbn?: string;
  edition?: string;
  /** Extra tags beyond board / subject / language: `kind:slug`, e.g. `stream:science-pcm`. */
  tags?: string[];
  grades?: number[];
  allSchools?: boolean;
  openBoxDefault?: boolean;
  /** Own brand (D-130). */
  privateLabel?: boolean;
  /** Offered as a cart / checkout add-on (D-130). */
  checkoutAddon?: boolean;
  /** Asks for a name to print (labels) or a note (covering). */
  personalised?: boolean;
  skus: SeedSku[];
}

const book = (grade: number, subject: string, mrp: number, weightG = 350): SeedProduct => ({
  key: `book-${subject.toLowerCase()}-${grade}`,
  name: `${subject} Textbook – Class ${grade} (CBSE)`,
  category: 'textbooks',
  hsn: '4901',
  gstBp: 0,
  description: `Prescribed ${subject} textbook for Class ${grade}, CBSE curriculum, current academic year.`,
  brand: 'Gurukulam Press',
  subject,
  board: 'CBSE',
  language: subject === 'Hindi' ? 'Hindi' : 'English',
  edition: '2027-28',
  tags: ['publisher:gurukulam-press'],
  grades: [grade],
  allSchools: true,
  skus: [
    { key: `book-${subject.toLowerCase()}-${grade}`, title: 'Paperback', mrp, price: mrp, weightG },
  ],
});

const sizes = (
  prefix: string,
  list: (string | number)[],
  mrp: (s: string | number) => number,
  weight: number,
): SeedSku[] =>
  list.map((s) => ({
    key: `${prefix}-${s}`,
    title: `Size ${s}`,
    options: { size: String(s) },
    mrp: mrp(s),
    price: mrp(s),
    weightG: weight,
  }));

/** Class 11 stream books (NCERT), with author, ISBN and edition. */
const seniorBook = (
  key: string,
  name: string,
  subject: string,
  streams: string[],
  isbn: string,
  mrp: number,
): SeedProduct => ({
  key,
  name,
  category: 'textbooks',
  hsn: '4901',
  gstBp: 0,
  description: `NCERT ${subject} textbook for Class 11, CBSE.`,
  subject,
  board: 'CBSE',
  language: 'English',
  author: 'NCERT',
  isbn,
  edition: 'Reprint 2026-27',
  tags: ['publisher:ncert', ...streams.map((x) => `stream:${x}`)],
  grades: [11],
  allSchools: true,
  skus: [{ key, title: 'Paperback', mrp, price: mrp, weightG: 450 }],
});

export const products: SeedProduct[] = [
  seniorBook(
    'book-physics-11',
    'Physics Part I – Class 11 (NCERT)',
    'Physics',
    ['science-pcm', 'science-pcb'],
    '9788174505088',
    225,
  ),
  seniorBook(
    'book-accountancy-11',
    'Financial Accounting Part I – Class 11 (NCERT)',
    'Accountancy',
    ['commerce'],
    '9788174505644',
    190,
  ),
  // 12 textbooks
  ...[1, 5, 8].flatMap((g) => [
    book(g, 'Mathematics', 180 + g * 10),
    book(g, 'English', 160 + g * 10),
    book(g, 'Science', 170 + g * 12),
    book(g, 'Hindi', 120 + g * 8, 250),
  ]),
  {
    key: 'atlas',
    name: 'School Atlas (Physical & Political)',
    category: 'reference',
    hsn: '4905',
    gstBp: 0,
    description: 'Full-colour atlas for Classes 3–10.',
    brand: 'Gurukulam Press',
    grades: [5, 8],
    skus: [{ key: 'atlas', title: 'Paperback', mrp: 299, price: 279, weightG: 400 }],
  },
  // Notebooks: 3 products × 2 sizes = 6
  ...(['Ruled', 'Unruled', 'Square-ruled'] as const).map<SeedProduct>((kind) => ({
    key: `notebook-${kind.toLowerCase()}`,
    name: `${kind} Notebook`,
    category: 'notebooks',
    hsn: '4820',
    gstBp: 0,
    description: `${kind} notebook, 70 GSM paper, laminated cover.`,
    brand: 'Gurukulam',
    skus: [
      {
        key: `notebook-${kind.toLowerCase()}-172`,
        title: '172 pages',
        options: { pages: '172' },
        mrp: 60,
        price: 55,
        weightG: 300,
      },
      {
        key: `notebook-${kind.toLowerCase()}-96`,
        title: '96 pages',
        options: { pages: '96' },
        mrp: 40,
        price: 38,
        weightG: 170,
      },
    ],
  })),
  // Writing & drawing: 9
  {
    key: 'pencils-hb',
    name: 'HB Pencils (pack of 10)',
    category: 'writing',
    hsn: '9609',
    gstBp: 0,
    description: 'Dark, smooth HB pencils.',
    skus: [{ key: 'pencils-hb', title: 'Pack of 10', mrp: 50, price: 45, weightG: 80 }],
  },
  {
    key: 'eraser',
    name: 'Dust-free Eraser (pack of 5)',
    category: 'writing',
    hsn: '4016',
    gstBp: 0,
    description: 'Non-toxic erasers.',
    skus: [{ key: 'eraser', title: 'Pack of 5', mrp: 25, price: 25, weightG: 50 }],
  },
  {
    key: 'sharpener',
    name: 'Pencil Sharpener (pack of 5)',
    category: 'writing',
    hsn: '8214',
    gstBp: 0,
    description: 'Steel blade sharpeners.',
    skus: [{ key: 'sharpener', title: 'Pack of 5', mrp: 30, price: 28, weightG: 40 }],
  },
  {
    key: 'pens-blue',
    name: 'Blue Ball Pens (pack of 5)',
    category: 'writing',
    hsn: '9608',
    gstBp: 1800,
    description: 'Smooth-writing ball pens.',
    skus: [{ key: 'pens-blue', title: 'Pack of 5', mrp: 50, price: 45, weightG: 60 }],
  },
  {
    key: 'geometry-box',
    name: 'Geometry Box',
    category: 'writing',
    hsn: '9017',
    gstBp: 500,
    description: 'Compass, divider, protractor, set squares, scale.',
    skus: [{ key: 'geometry-box', title: 'Standard', mrp: 150, price: 135, weightG: 200 }],
  },
  {
    key: 'crayons-24',
    name: 'Wax Crayons (24 shades)',
    category: 'writing',
    hsn: '9609',
    gstBp: 0,
    description: 'Bright, non-toxic wax crayons.',
    grades: [1],
    skus: [{ key: 'crayons-24', title: '24 shades', mrp: 90, price: 85, weightG: 180 }],
  },
  {
    key: 'watercolours',
    name: 'Water Colour Cakes (12 shades)',
    category: 'writing',
    hsn: '3213',
    gstBp: 500,
    description: 'With brush.',
    skus: [{ key: 'watercolours', title: '12 shades', mrp: 120, price: 110, weightG: 120 }],
  },
  {
    key: 'ruler-30',
    name: 'Ruler 30 cm',
    category: 'writing',
    hsn: '9017',
    gstBp: 500,
    description: 'Clear plastic ruler.',
    skus: [{ key: 'ruler-30', title: '30 cm', mrp: 20, price: 20, weightG: 30 }],
  },
  {
    key: 'pencil-box',
    name: 'Pencil Box',
    category: 'writing',
    hsn: '3926',
    gstBp: 1800,
    description: 'Double-compartment pencil box.',
    skus: [{ key: 'pencil-box', title: 'Blue', mrp: 199, price: 179, weightG: 150 }],
  },
  // Uniforms: 7 + 5 + 4 + 1 + 2 = 19
  {
    key: 'uniform-shirt',
    name: 'Gurukulam Uniform Shirt – White',
    category: 'uniforms',
    hsn: '6205',
    gstBp: 500,
    description: 'Half-sleeve white shirt with embroidered school crest. Poly-cotton.',
    brand: 'Gurukulam',
    allSchools: true,
    openBoxDefault: true,
    skus: sizes('shirt', [22, 24, 26, 28, 30, 32, 34], (s) => 350 + (Number(s) - 22) * 10, 180),
  },
  {
    key: 'uniform-trousers',
    name: 'Gurukulam Uniform Trousers – Navy',
    category: 'uniforms',
    hsn: '6203',
    gstBp: 500,
    description: 'Navy blue trousers with elastic waist.',
    brand: 'Gurukulam',
    allSchools: true,
    openBoxDefault: true,
    skus: sizes('trousers', [24, 26, 28, 30, 32], (s) => 450 + (Number(s) - 24) * 15, 300),
  },
  {
    key: 'uniform-skirt',
    name: 'Gurukulam Uniform Skirt – Navy',
    category: 'uniforms',
    hsn: '6204',
    gstBp: 500,
    description: 'Navy blue pleated skirt.',
    brand: 'Gurukulam',
    allSchools: true,
    openBoxDefault: true,
    skus: sizes('skirt', [22, 24, 26, 28], (s) => 420 + (Number(s) - 22) * 15, 250),
  },
  {
    key: 'uniform-tie',
    name: 'School Tie',
    category: 'uniforms',
    hsn: '6215',
    gstBp: 500,
    description: 'Striped school tie.',
    allSchools: true,
    skus: [{ key: 'tie', title: 'Standard', mrp: 120, price: 120, weightG: 50 }],
  },
  {
    key: 'uniform-belt',
    name: 'School Belt',
    category: 'uniforms',
    hsn: '6217',
    gstBp: 500,
    description: 'Elastic belt with school buckle.',
    allSchools: true,
    skus: [
      { key: 'belt-s', title: 'Small', options: { size: 'S' }, mrp: 150, price: 150, weightG: 80 },
      { key: 'belt-m', title: 'Medium', options: { size: 'M' }, mrp: 150, price: 150, weightG: 90 },
    ],
  },
  // Accessories: 3
  {
    key: 'school-bag',
    name: 'School Backpack',
    category: 'accessories',
    hsn: '4202',
    gstBp: 1800,
    description: 'Ergonomic backpack with padded straps, 25 L.',
    skus: [
      {
        key: 'bag-blue',
        title: 'Blue',
        options: { colour: 'blue' },
        mrp: 1299,
        price: 1099,
        weightG: 700,
      },
      {
        key: 'bag-red',
        title: 'Red',
        options: { colour: 'red' },
        mrp: 1299,
        price: 1099,
        weightG: 700,
      },
    ],
  },
  {
    key: 'water-bottle',
    name: 'Steel Water Bottle 750 ml',
    category: 'accessories',
    hsn: '7323',
    gstBp: 1200,
    description: 'Insulated stainless-steel bottle.',
    skus: [{ key: 'bottle', title: '750 ml', mrp: 499, price: 449, weightG: 350 }],
  },
  // Own brand and add-on services (D-130). Stocked by their own seed receipt (GROWTH_PRODUCTS).
  {
    key: 'gk-notebook-long',
    name: 'Gurukulam Long Notebook – 172 pages (pack of 6)',
    category: 'notebooks',
    hsn: '4820',
    gstBp: 1200,
    description: 'Our own-brand long notebooks: 70 GSM paper, sewn binding, ruled. Pack of six.',
    brand: 'Gurukulam',
    privateLabel: true,
    allSchools: true,
    skus: [{ key: 'notebook-gk-long-6', title: 'Pack of 6', mrp: 390, price: 330, weightG: 1500 }],
  },
  {
    key: 'name-labels',
    name: 'Name Labels for Books (set of 40)',
    category: 'accessories',
    hsn: '4821',
    gstBp: 1200,
    description:
      'Waterproof printed name labels for books and notebooks. Type the student name, class and section in the cart; we print and pack them with the order.',
    brand: 'Gurukulam',
    privateLabel: true,
    checkoutAddon: true,
    personalised: true,
    skus: [{ key: 'name-labels-40', title: 'Set of 40', mrp: 199, price: 149, weightG: 40 }],
  },
  {
    key: 'book-covering',
    name: 'Book Covering and Labelling Service (per book)',
    category: 'accessories',
    hsn: '9988',
    gstBp: 1800,
    description:
      'We cover each book in clear plastic and stick a name label, ready on the first day. Add one per book and type the name to print.',
    brand: 'Gurukulam',
    privateLabel: true,
    checkoutAddon: true,
    personalised: true,
    skus: [{ key: 'covering-1', title: 'Per book', mrp: 30, price: 25, weightG: 20 }],
  },
];

export interface SeedKit {
  key: string;
  name: string;
  school: string;
  grade: number;
  stockMode: 'virtual' | 'preassembled' | 'packed';
  pricing:
    { mode: 'fixed'; price: number } | { mode: 'components_minus_discount'; percentBp: number };
  components: { sku: string; qty: number; optional?: boolean }[];
  /** Packed kits (D-124): no components, their own MRP, GST, contents list and tags. */
  packed?: { mrp: number; gstBp: number; hsn: string; contents: string[] };
  tags?: string[];
}

export const kits: SeedKit[] = [
  {
    key: 'kit-blr-north-1',
    name: 'Class 1 CBSE Kit – Gurukulam Bengaluru North',
    school: 'school-blr-north',
    grade: 1,
    stockMode: 'virtual',
    pricing: { mode: 'fixed', price: 1150 },
    components: [
      { sku: 'book-mathematics-1', qty: 1 },
      { sku: 'book-english-1', qty: 1 },
      { sku: 'book-science-1', qty: 1 },
      { sku: 'book-hindi-1', qty: 1 },
      { sku: 'notebook-unruled-96', qty: 4 },
      { sku: 'crayons-24', qty: 1 },
      { sku: 'pencils-hb', qty: 1 },
      { sku: 'eraser', qty: 1, optional: true },
    ],
  },
  {
    key: 'kit-blr-south-5',
    name: 'Class 5 CBSE Kit – Gurukulam Bengaluru South',
    school: 'school-blr-south',
    grade: 5,
    stockMode: 'virtual',
    pricing: { mode: 'components_minus_discount', percentBp: 500 },
    components: [
      { sku: 'book-mathematics-5', qty: 1 },
      { sku: 'book-english-5', qty: 1 },
      { sku: 'book-science-5', qty: 1 },
      { sku: 'book-hindi-5', qty: 1 },
      { sku: 'notebook-ruled-172', qty: 6 },
      { sku: 'geometry-box', qty: 1 },
      { sku: 'pens-blue', qty: 1 },
      { sku: 'atlas', qty: 1, optional: true },
    ],
  },
  {
    key: 'kit-mys-8',
    name: 'Class 8 CBSE Kit – Gurukulam Mysuru',
    school: 'school-mys',
    grade: 8,
    stockMode: 'preassembled',
    pricing: { mode: 'fixed', price: 1650 },
    components: [
      { sku: 'book-mathematics-8', qty: 1 },
      { sku: 'book-english-8', qty: 1 },
      { sku: 'book-science-8', qty: 1 },
      { sku: 'book-hindi-8', qty: 1 },
      { sku: 'notebook-ruled-172', qty: 8 },
      { sku: 'notebook-square-ruled-172', qty: 2 },
      { sku: 'geometry-box', qty: 1 },
      { sku: 'atlas', qty: 1 },
    ],
  },
  {
    key: 'kit-blr-north-11-pcm-lab',
    name: 'Class 11 Science (PCM) Practical Kit – Gurukulam Bengaluru North',
    school: 'school-blr-north',
    grade: 11,
    stockMode: 'packed',
    pricing: { mode: 'fixed', price: 899 },
    components: [],
    packed: {
      mrp: 999,
      gstBp: 1200,
      hsn: '4820',
      contents: [
        'Physics practical record (200 pages)',
        'Chemistry practical record (200 pages)',
        'Graph book (A4, 40 sheets)',
        'Lab coat (size M) and safety goggles',
        'Scientific calculator',
      ],
    },
    tags: ['board:cbse', 'stream:science-pcm', 'section:a', 'section:b'],
  },
];

/** Example catalogue lists (D-123); admins edit them under Catalogue → Boards and subjects. */
export const catalogTerms: { kind: string; name: string; slug: string; sort: number }[] = [
  ...['CBSE', 'ICSE', 'Karnataka State Board'].map((name, i) => ({ kind: 'board', name, sort: i })),
  ...['Science (PCM)', 'Science (PCB)', 'Commerce', 'Humanities'].map((name, i) => ({
    kind: 'stream',
    name,
    sort: i,
  })),
  ...['Mathematics', 'English', 'Science', 'Hindi', 'Physics', 'Accountancy'].map((name, i) => ({
    kind: 'subject',
    name,
    sort: i,
  })),
  ...['English', 'Hindi', 'Kannada'].map((name, i) => ({ kind: 'medium', name, sort: i })),
  ...['Gurukulam Press', 'NCERT'].map((name, i) => ({ kind: 'publisher', name, sort: i })),
  ...['A', 'B', 'C', 'D'].map((name, i) => ({ kind: 'section', name, sort: i })),
].map((x) => ({
  ...x,
  slug: x.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, ''),
}));

/** Products added after first launches: stocked by their own receipt so older databases get them. */
export const GROWTH_PRODUCTS = new Set(['gk-notebook-long', 'name-labels', 'book-covering']);
