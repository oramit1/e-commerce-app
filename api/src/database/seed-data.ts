import { UserRole } from '../modules/users/entities/user-role.enum.js';

export interface SeedUser {
  email: string;
  role: UserRole;
}

export interface SeedProduct {
  name: string;
  description: string;
  priceCents: number;
  stock: number;
  isActive: boolean;
}

export const SEED_USERS: readonly SeedUser[] = [
  { email: 'admin@shop.com', role: UserRole.ADMIN },
  { email: 'customer@shop.com', role: UserRole.CUSTOMER },
];

/** Name of the stock-1 product used to demo the "last unit" race. */
export const LAST_UNIT_PRODUCT_NAME = 'Limited Edition Mechanical Keyboard';

export const SEED_PRODUCTS: readonly SeedProduct[] = [
  {
    name: LAST_UNIT_PRODUCT_NAME,
    description: 'Hand-assembled, numbered run. Only one left.',
    priceCents: 24900,
    stock: 1,
    isActive: true,
  },
  {
    name: 'Wireless Noise-Cancelling Headphones',
    description: 'Over-ear, 30h battery, USB-C.',
    priceCents: 19999,
    stock: 25,
    isActive: true,
  },
  {
    name: 'Ergonomic Office Chair',
    description: 'Adjustable lumbar support and armrests.',
    priceCents: 34900,
    stock: 8,
    isActive: true,
  },
  {
    name: '27" 4K Monitor',
    description: 'IPS panel, 99% sRGB, height-adjustable stand.',
    priceCents: 32999,
    stock: 12,
    isActive: true,
  },
  {
    name: 'USB-C Docking Station',
    description: '11-in-1 hub with 100W pass-through charging.',
    priceCents: 8999,
    stock: 40,
    isActive: true,
  },
  {
    name: 'Ceramic Pour-Over Coffee Set',
    description: 'Dripper, carafe and two cups.',
    priceCents: 4500,
    stock: 30,
    isActive: true,
  },
  {
    name: 'Merino Wool Hoodie',
    description: 'Lightweight, temperature-regulating.',
    priceCents: 12900,
    stock: 15,
    isActive: true,
  },
  {
    name: 'Trail Running Shoes',
    description: 'Grippy outsole, breathable mesh.',
    priceCents: 13999,
    stock: 20,
    isActive: true,
  },
  {
    name: 'Smart LED Desk Lamp',
    description: 'Adjustable color temperature, wireless charger base.',
    priceCents: 5999,
    stock: 18,
    isActive: true,
  },
  {
    name: 'Vintage Film Camera',
    description: 'Refurbished 35mm rangefinder. Discontinued.',
    priceCents: 18900,
    stock: 3,
    isActive: false,
  },
];
