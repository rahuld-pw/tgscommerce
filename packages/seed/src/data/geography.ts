/**
 * Seed geography. PLACEHOLDER cities (DECISIONS D-012): replace with the cities where Gurukulam
 * schools operate. Everything else in the seed (stores, service areas, stock, users) is derived
 * from this file, so this is the only place to change.
 *
 * Pincode lat/lng values are approximate and only used for distance/ETA estimates.
 */
export interface SeedPincode {
  pincode: string;
  officeName: string;
  city: string;
  district: string;
  state: string;
  lat: number;
  lng: number;
}

export const pincodes: SeedPincode[] = [
  // Bengaluru
  {
    pincode: '560001',
    officeName: 'Bangalore GPO',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.9763,
    lng: 77.6033,
  },
  {
    pincode: '560034',
    officeName: 'Koramangala',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.9279,
    lng: 77.6271,
  },
  {
    pincode: '560038',
    officeName: 'Indiranagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.9719,
    lng: 77.6412,
  },
  {
    pincode: '560064',
    officeName: 'Yelahanka',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 13.1007,
    lng: 77.5963,
  },
  {
    pincode: '560078',
    officeName: 'JP Nagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.9063,
    lng: 77.5857,
  },
  {
    pincode: '560092',
    officeName: 'Sahakaranagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 13.0624,
    lng: 77.5886,
  },
  {
    pincode: '560094',
    officeName: 'RMV Extension II Stage',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 13.0358,
    lng: 77.5843,
  },
  {
    pincode: '560076',
    officeName: 'Bannerghatta Road',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.8893,
    lng: 77.5973,
  },
  {
    pincode: '560099',
    officeName: 'Bommasandra',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    lat: 12.8166,
    lng: 77.6942,
  },
  // Mysuru
  {
    pincode: '570001',
    officeName: 'Mysore HO',
    city: 'Mysuru',
    district: 'Mysuru',
    state: 'Karnataka',
    lat: 12.3106,
    lng: 76.6525,
  },
  {
    pincode: '570009',
    officeName: 'Saraswathipuram',
    city: 'Mysuru',
    district: 'Mysuru',
    state: 'Karnataka',
    lat: 12.3002,
    lng: 76.6262,
  },
  {
    pincode: '570017',
    officeName: 'Vijayanagar',
    city: 'Mysuru',
    district: 'Mysuru',
    state: 'Karnataka',
    lat: 12.3367,
    lng: 76.6168,
  },
  {
    pincode: '570023',
    officeName: 'Kuvempunagar',
    city: 'Mysuru',
    district: 'Mysuru',
    state: 'Karnataka',
    lat: 12.2858,
    lng: 76.6302,
  },
  // Courier-only cities (no Gurukulam store) to exercise "delivery only" availability
  {
    pincode: '600001',
    officeName: 'Chennai GPO',
    city: 'Chennai',
    district: 'Chennai',
    state: 'Tamil Nadu',
    lat: 13.0878,
    lng: 80.2785,
  },
  {
    pincode: '500001',
    officeName: 'Hyderabad GPO',
    city: 'Hyderabad',
    district: 'Hyderabad',
    state: 'Telangana',
    lat: 17.3871,
    lng: 78.4747,
  },
  {
    pincode: '400001',
    officeName: 'Mumbai GPO',
    city: 'Mumbai',
    district: 'Mumbai',
    state: 'Maharashtra',
    lat: 18.9388,
    lng: 72.8354,
  },
  {
    pincode: '110001',
    officeName: 'New Delhi GPO',
    city: 'New Delhi',
    district: 'New Delhi',
    state: 'Delhi',
    lat: 28.6328,
    lng: 77.2197,
  },
];

export interface SeedLocation {
  key: string;
  type: 'central_warehouse' | 'school_store';
  code: string;
  name: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  pickupEnabled: boolean;
  localDeliveryEnabled: boolean;
  /** Pincodes this store delivers to with its own staff (own_delivery). */
  ownDeliveryPincodes: string[];
  school?: { key: string; name: string; slug: string; board: string };
}

const weekdayHours: [string, string][] = [['09:00', '17:00']];
export const pickupHours = {
  mon: weekdayHours,
  tue: weekdayHours,
  wed: weekdayHours,
  thu: weekdayHours,
  fri: weekdayHours,
  sat: [['09:00', '13:00']] as [string, string][],
};

export const locations: SeedLocation[] = [
  {
    key: 'cwh-blr',
    type: 'central_warehouse',
    code: 'CWH-BLR',
    name: 'Gurukulam Central Warehouse',
    addressLine: 'Plot 12, Bommasandra Industrial Area',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560099',
    gstin: '29AAAAA0000A1Z5',
    pickupEnabled: false,
    localDeliveryEnabled: false,
    ownDeliveryPincodes: [],
  },
  {
    key: 'store-blr-north',
    type: 'school_store',
    code: 'GK-BLR-N',
    name: 'Gurukulam Store – Bengaluru North',
    addressLine: 'Gurukulam School Campus, RMV Extension',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560094',
    gstin: '29AAAAA0000A1Z5',
    pickupEnabled: true,
    localDeliveryEnabled: true,
    ownDeliveryPincodes: ['560001', '560038', '560064', '560092', '560094'],
    school: {
      key: 'school-blr-north',
      name: 'Gurukulam School, Bengaluru North',
      slug: 'gurukulam-bengaluru-north',
      board: 'CBSE',
    },
  },
  {
    key: 'store-blr-south',
    type: 'school_store',
    code: 'GK-BLR-S',
    name: 'Gurukulam Store – Bengaluru South',
    addressLine: 'Gurukulam School Campus, JP Nagar 7th Phase',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560078',
    gstin: '29AAAAA0000A1Z5',
    pickupEnabled: true,
    localDeliveryEnabled: true,
    ownDeliveryPincodes: ['560001', '560034', '560076', '560078', '560099'],
    school: {
      key: 'school-blr-south',
      name: 'Gurukulam School, Bengaluru South',
      slug: 'gurukulam-bengaluru-south',
      board: 'CBSE',
    },
  },
  {
    key: 'store-mys',
    type: 'school_store',
    code: 'GK-MYS',
    name: 'Gurukulam Store – Mysuru',
    addressLine: 'Gurukulam School Campus, Vijayanagar 2nd Stage',
    city: 'Mysuru',
    state: 'Karnataka',
    pincode: '570017',
    gstin: '29AAAAA0000A1Z5',
    pickupEnabled: true,
    localDeliveryEnabled: true,
    ownDeliveryPincodes: ['570001', '570009', '570017', '570023'],
    school: {
      key: 'school-mys',
      name: 'Gurukulam School, Mysuru',
      slug: 'gurukulam-mysuru',
      board: 'CBSE',
    },
  },
];
